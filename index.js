const express = require('express');
const https = require('https');
const yts = require('yt-search');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
const SUPABASE_KEY = (process.env.SUPABASE_KEY || '').trim();
const BUCKET = 'faixas';
const CACHE_DIR = '/tmp/musicas';

let ultimoLog = 'Nenhum pedido ainda';

if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
}

app.get('/ping', (req, res) => {
    res.status(200).send('OK');
});

app.get('/debug', (req, res) => {
    res.send(`URL: ${SUPABASE_URL} | KEY_LEN: ${SUPABASE_KEY.length} | LOG: ${ultimoLog}`);
});

function limparTexto(texto) {
    return (texto || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7E]/g, '')
        .replace(/\|/g, '-')
        .substring(0, 60);
}

// Verifica em 0.2s se a musica ja foi salva antes no Supabase
function existeNoSupabase(publicUrl) {
    return new Promise((resolve) => {
        const urlObj = new URL(publicUrl);
        const req = https.request({
            hostname: urlObj.hostname,
            path: urlObj.pathname,
            method: 'HEAD'
        }, (resp) => {
            resolve(resp.statusCode === 200);
        });
        req.on('error', () => resolve(false));
        req.end();
    });
}

function baixarLocal(hashId, buscaOficial) {
    const arquivoMp3 = path.join(CACHE_DIR, `${hashId}.mp3`);
    if (fs.existsSync(arquivoMp3) && fs.statSync(arquivoMp3).size > 10000) {
        return Promise.resolve(arquivoMp3);
    }

    return new Promise((resolve, reject) => {
        // Tentativa 1: Baixa MP3 direto SEM abrir FFmpeg (leva ~1.5 segundo!)
        execFile('yt-dlp', [
            '-f', 'http_mp3_128/mp3',
            '--ignore-errors',
            '--max-downloads', '1',
            '--match-filter', 'duration > 60 & duration < 600',
            '--reject-title', 'cover|sax|karaoke|instrumental|playback',
            '-o', arquivoMp3,
            `scsearch3:${buscaOficial}`
        ], { timeout: 20000 }, () => {
            if (fs.existsSync(arquivoMp3) && fs.statSync(arquivoMp3).size > 10000) {
                return resolve(arquivoMp3);
            }

            // Tentativa 2 (Fallback): Converte rapido em qualidade 9 (leve para CPU do Render)
            execFile('yt-dlp', [
                '-x',
                '--audio-format', 'mp3',
                '--audio-quality', '9',
                '--ignore-errors',
                '--max-downloads', '1',
                '--match-filter', 'duration > 60 & duration < 600',
                '--reject-title', 'cover|sax|karaoke|instrumental|playback',
                '-o', path.join(CACHE_DIR, `${hashId}.%(ext)s`),
                `scsearch3:${buscaOficial}`
            ], { timeout: 45000 }, (err, stdout, stderr) => {
                if (fs.existsSync(arquivoMp3) && fs.statSync(arquivoMp3).size > 10000) {
                    return resolve(arquivoMp3);
                }
                const motivo = (stderr || err?.message || 'Erro desconhecido').split('\n').filter(Boolean).slice(-2).join(' | ');
                reject(new Error(`yt-dlp falhou: ${motivo}`));
            });
        });
    });
}

function uploadSupabase(arquivoMp3, nomeArquivo) {
    return new Promise((resolve, reject) => {
        const buffer = fs.readFileSync(arquivoMp3);
        const urlObj = new URL(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${nomeArquivo}`);

        const opcoes = {
            hostname: urlObj.hostname,
            path: urlObj.pathname,
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${SUPABASE_KEY}`,
                'apikey': SUPABASE_KEY,
                'Content-Type': 'audio/mpeg',
                'Content-Length': buffer.length,
                'x-upsert': 'true'
            }
        };

        const req = https.request(opcoes, (resp) => {
            let body = '';
            resp.on('data', chunk => body += chunk);
            resp.on('end', () => {
                if (resp.statusCode >= 200 && resp.statusCode < 300) {
                    const publicUrl = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${nomeArquivo}`;
                    resolve(publicUrl);
                } else {
                    reject(new Error(`Supabase HTTP ${resp.statusCode}: ${body}`));
                }
            });
        });

        req.on('error', reject);
        req.write(buffer);
        req.end();
    });
}

app.get('/buscar', async (req, res) => {
    const query = req.query.q;
    if (!query) {
        return res.status(400).send('ERRO|Digite o nome da musica');
    }

    try {
        const result = await yts(query);
        const video = result.videos[0];

        const buscaOficial = video ? video.title : query;
        const duracao = video ? video.timestamp : '03:00';
        const tituloLimpo = limparTexto(buscaOficial);

        const hashId = crypto.createHash('md5').update(query.toLowerCase().trim()).digest('hex').substring(0, 12);
        const nomeArquivo = `${hashId}.mp3`;
        const publicUrl = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${nomeArquivo}`;

        // Se ja esta no Supabase, responde e nao baixa de novo!
        const jaExiste = await existeNoSupabase(publicUrl);
        if (jaExiste) {
            ultimoLog = `CACHE SUPABASE (Instantaneo): ${buscaOficial}`;
            return res.send(`OK|${tituloLimpo}|${duracao}|${publicUrl}`);
        }

        ultimoLog = `Iniciando: ${buscaOficial}`;
        res.send(`OK|${tituloLimpo}|${duracao}|${publicUrl}`);

        baixarLocal(hashId, query)
            .then(arq => {
                ultimoLog = `Baixado local, enviando ao Supabase...`;
                return uploadSupabase(arq, nomeArquivo);
            })
            .then(url => {
                ultimoLog = `SUCESSO: ${url}`;
                fs.unlink(path.join(CACHE_DIR, nomeArquivo), () => {});
            })
            .catch(err => {
                ultimoLog = `ERRO: ${err.message}`;
                console.error(ultimoLog);
            });
    } catch (error) {
        ultimoLog = `ERRO BUSCA: ${error.message}`;
        res.status(500).send('ERRO|Falha ao buscar musica');
    }
});

app.listen(PORT, () => {
    console.log(`API JBL + Supabase (Turbo) rodando na porta ${PORT}`);
});

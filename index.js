const express = require('express');
const https = require('https');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const HOST_DEEZER = 'api.' + 'deezer.com';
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

function buscarNoDeezer(query) {
    return new Promise((resolve, reject) => {
        const opcoes = {
            hostname: HOST_DEEZER,
            path: `/search?q=${encodeURIComponent(query)}&limit=1`,
            headers: { 'User-Agent': 'SAMP-JBL-Bot/1.0' }
        };
        https.get(opcoes, (resp) => {
            let data = '';
            resp.on('data', chunk => data += chunk);
            resp.on('end', () => {
                try {
                    resolve(JSON.parse(data));
                } catch (e) {
                    reject(e);
                }
            });
        }).on('error', reject);
    });
}

function formatarDuracao(segundos) {
    const total = Math.floor(Number(segundos) || 0);
    if (total <= 0) return '03:00';
    const min = Math.floor(total / 60);
    const seg = total % 60;
    return `${String(min).padStart(2, '0')}:${String(seg).padStart(2, '0')}`;
}

function limparTexto(texto) {
    return (texto || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7E]/g, '')
        .replace(/\|/g, '-')
        .substring(0, 60);
}

function baixarLocal(hashId, buscaOficial) {
    const arquivoMp3 = path.join(CACHE_DIR, `${hashId}.mp3`);
    if (fs.existsSync(arquivoMp3) && fs.statSync(arquivoMp3).size > 10000) {
        return Promise.resolve(arquivoMp3);
    }

    return new Promise((resolve, reject) => {
        execFile('yt-dlp', [
            '-f', 'http_mp3_128/mp3',
            '--no-playlist',
            '--no-warnings',
            '-o', arquivoMp3,
            `scsearch1:${buscaOficial}`
        ], { timeout: 25000 }, (errFast) => {
            if (!errFast && fs.existsSync(arquivoMp3) && fs.statSync(arquivoMp3).size > 10000) {
                return resolve(arquivoMp3);
            }
            execFile('yt-dlp', [
                '-f', 'bestaudio',
                '-x',
                '--audio-format', 'mp3',
                '--audio-quality', '7',
                '--no-playlist',
                '-o', path.join(CACHE_DIR, `${hashId}.%(ext)s`),
                `scsearch1:${buscaOficial}`
            ], { timeout: 45000 }, (errSlow) => {
                if (!errSlow && fs.existsSync(arquivoMp3) && fs.statSync(arquivoMp3).size > 10000) {
                    return resolve(arquivoMp3);
                }
                reject(new Error('Falha ao baixar audio no yt-dlp'));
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
        const json = await buscarNoDeezer(query);
        let buscaOficial = query;
        let duracao = '03:00';

        if (json && json.data && json.data.length > 0) {
            const track = json.data[0];
            const artista = track.artist?.name || '';
            const musica = track.title || query;
            buscaOficial = `${artista} - ${musica}`;
            duracao = formatarDuracao(track.duration);
        }

        const tituloLimpo = limparTexto(buscaOficial);
        const hashId = crypto.createHash('md5').update(buscaOficial.toLowerCase()).digest('hex').substring(0, 12);
        const nomeArquivo = `${hashId}.mp3`;
        const publicUrl = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${nomeArquivo}`;

        ultimoLog = `Iniciando: ${buscaOficial}`;
        res.send(`OK|${tituloLimpo}|${duracao}|${publicUrl}`);

        baixarLocal(hashId, buscaOficial)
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
    console.log(`API JBL + Supabase rodando na porta ${PORT}`);
});

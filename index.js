const express = require('express');
const https = require('https');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const HOST_DEEZER = 'api.' + 'deezer.com';
const CACHE_DIR = '/tmp/musicas';

if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
}

const downloadsAtivos = new Map();
const mapaMusicas = new Map();

app.get('/ping', (req, res) => {
    res.status(200).send('OK');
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

function garantirMp3(hashId, buscaOficial) {
    const arquivoMp3 = path.join(CACHE_DIR, `${hashId}.mp3`);
    if (fs.existsSync(arquivoMp3)) {
        return Promise.resolve(arquivoMp3);
    }
    if (downloadsAtivos.has(hashId)) {
        return downloadsAtivos.get(hashId);
    }

    const promessa = new Promise((resolve, reject) => {
        execFile('yt-dlp', [
            '-f', 'http_mp3_128/mp3',
            '--no-playlist',
            '--no-warnings',
            '-o', arquivoMp3,
            `scsearch1:${buscaOficial}`
        ], { timeout: 25000 }, (errFast) => {
            if (!errFast && fs.existsSync(arquivoMp3)) {
                downloadsAtivos.delete(hashId);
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
                downloadsAtivos.delete(hashId);
                if (!errSlow && fs.existsSync(arquivoMp3)) {
                    return resolve(arquivoMp3);
                }
                reject(new Error('Falha ao obter audio'));
            });
        });
    });

    downloadsAtivos.set(hashId, promessa);
    return promessa;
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
        mapaMusicas.set(hashId, buscaOficial);

        const host = req.get('host');
        // Link 100% limpo terminando em .mp3 (sem ?q=... no final!)
        const streamUrl = `https://${host}/play/${hashId}.mp3`;

        garantirMp3(hashId, buscaOficial).catch(() => {});

        res.send(`OK|${tituloLimpo}|${duracao}|${streamUrl}`);
    } catch (error) {
        console.error('Erro busca:', error);
        res.status(500).send('ERRO|Falha ao buscar musica');
    }
});

app.get('/play/:hash.mp3', async (req, res) => {
    const hashId = req.params.hash;
    const buscaOficial = mapaMusicas.get(hashId) || '';

    try {
        const arquivoMp3 = await garantirMp3(hashId, buscaOficial);
        res.sendFile(arquivoMp3);
    } catch (error) {
        res.status(404).end();
    }
});

app.listen(PORT, () => {
    console.log(`API JBL rodando na porta ${PORT}`);
});

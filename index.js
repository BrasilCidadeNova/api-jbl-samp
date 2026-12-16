const express = require('express');
const https = require('https');
const { execFile } = require('child_process');

const app = express();
const PORT = process.env.PORT || 3000;
const HOST_DEEZER = 'api.' + 'deezer.com';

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

app.get('/buscar', async (req, res) => {
    const query = req.query.q;
    if (!query) {
        return res.status(400).send('ERRO|Digite o nome da musica');
    }

    try {
        // 1. Pega o nome oficial do artista e musica no Deezer (0.2s)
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

        // 2. Pega a URL direta do MP3 (sem passar pelo SSL do Render)
        execFile('yt-dlp', [
            '-f', 'http_mp3_128/mp3',
            '-g',
            '--no-playlist',
            '--no-warnings',
            `scsearch1:${buscaOficial}`
        ], { timeout: 9000 }, (err, stdout) => {
            const urlDireta = (stdout || '').trim().split('\n')[0];

            if (err || !urlDireta || !urlDireta.startsWith('http')) {
                return res.status(404).send('ERRO|Audio direto indisponivel para esta faixa');
            }

            // Troca https por http se o servidor de origem suportar, ou envia a URL direta
            res.send(`OK|${tituloLimpo}|${duracao}|${urlDireta}`);
        });
    } catch (error) {
        console.error('Erro busca:', error);
        res.status(500).send('ERRO|Falha ao buscar musica');
    }
});

app.listen(PORT, () => {
    console.log(`API JBL Direct rodando na porta ${PORT}`);
});

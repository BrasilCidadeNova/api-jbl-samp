const express = require('express');
const https = require('https');

const app = express();
const PORT = process.env.PORT || 3000;
const AUDIUS_API = 'https://' + 'api.audius.co';
const DEEZER_API = 'https://' + 'https://deezer.com';

app.get('/ping', (req, res) => {
    res.status(200).send('OK');
});

function fetchJson(url, redirects = 0) {
    return new Promise((resolve, reject) => {
        if (redirects > 5) return reject(new Error('Muitos redirecionamentos'));
        https.get(url, { headers: { 'User-Agent': 'SAMP-JBL-Bot/1.0' } }, (resp) => {
            if (resp.statusCode >= 300 && resp.statusCode < 400 && resp.headers.location) {
                return resolve(fetchJson(resp.headers.location, redirects + 1));
            }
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

function streamComRange(url, req, res, redirects = 0) {
    if (redirects > 5) return res.status(500).end();

    const headersReq = { 'User-Agent': 'SAMP-JBL-Bot/1.0' };
    if (req.headers.range) {
        headersReq['Range'] = req.headers.range;
    }

    https.get(url, { headers: headersReq }, (resp) => {
        if (resp.statusCode >= 300 && resp.statusCode < 400 && resp.headers.location) {
            return streamComRange(resp.headers.location, req, res, redirects + 1);
        }

        res.status(resp.statusCode || 200);
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Accept-Ranges', 'bytes');

        if (resp.headers['content-length']) {
            res.setHeader('Content-Length', resp.headers['content-length']);
        }
        if (resp.headers['content-range']) {
            res.setHeader('Content-Range', resp.headers['content-range']);
        }

        resp.pipe(res);
    }).on('error', () => res.status(500).end());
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
        const host = req.get('host');

        // 1. Filtra resultados no Audius priorizando faixas que NAO sejam cover/instrumental/karaoke
        const searchUrl = `${AUDIUS_API}/v1/tracks/search?query=${encodeURIComponent(query)}&limit=10&app_name=SAMP_JBL`;
        const json = await fetchJson(searchUrl);

        if (json && json.data && json.data.length > 0) {
            const proibidas = ['cover', 'karaoke', 'instrumental', 'sax', 'piano', 'playback', '8d', 'slowed'];
            const qLower = query.toLowerCase();

            // Tenta achar a faixa mais fiel (ignorando covers a menos que o player tenha pedido cover)
            let escolhida = json.data.find(t => {
                const tit = (t.title || '').toLowerCase();
                return !proibidas.some(p => tit.includes(p) && !qLower.includes(p));
            }) || json.data[0];

            const tituloLimpo = limparTexto(`${escolhida.user?.name || ''} - ${escolhida.title || query}`);
            const duracao = formatarDuracao(escolhida.duration);
            const streamUrl = `https://${host}/play/${escolhida.id}.mp3`;

            return res.send(`OK|${tituloLimpo}|${duracao}|${streamUrl}`);
        }

        return res.status(404).send('ERRO|Musica nao encontrada');
    } catch (error) {
        console.error('Erro busca:', error);
        res.status(500).send('ERRO|Falha ao buscar musica');
    }
});

app.get('/play/:id.mp3', (req, res) => {
    const trackId = req.params.id;
    if (!trackId) return res.status(400).send('ID invalido');

    const streamOrigem = `${AUDIUS_API}/v1/tracks/${trackId}/stream?app_name=SAMP_JBL`;
    streamComRange(streamOrigem, req, res);
});

app.listen(PORT, () => {
    console.log(`API JBL Filtrada rodando na porta ${PORT}`);
});

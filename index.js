const express = require('express');
const https = require('https');

const app = express();
const PORT = process.env.PORT || 3000;
const AUDIUS_API = 'https://' + 'api.audius.co';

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

app.get('/buscar', async (req, res) => {
    const query = req.query.q;
    if (!query) {
        return res.status(400).send('ERRO|Digite o nome da musica');
    }

    try {
        const searchUrl = `${AUDIUS_API}/v1/tracks/search?query=${encodeURIComponent(query)}&app_name=SAMP_JBL`;
        const json = await fetchJson(searchUrl);

        if (!json || !json.data || json.data.length === 0) {
            return res.status(404).send('ERRO|Musica nao encontrada');
        }

        const track = json.data[0];
        const tituloBruto = `${track.user?.name || ''} - ${track.title || query}`;
        const tituloLimpo = tituloBruto
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^\x20-\x7E]/g, '')
            .replace(/\|/g, '-')
            .substring(0, 60);

        const duracao = formatarDuracao(track.duration);
        const host = req.get('host');
        const streamUrl = `https://${host}/play/${track.id}.mp3`;

        res.send(`OK|${tituloLimpo}|${duracao}|${streamUrl}`);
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
    console.log(`API JBL com Range (igual Dropbox) rodando na porta ${PORT}`);
});

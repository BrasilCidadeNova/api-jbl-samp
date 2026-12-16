const express = require('express');
const https = require('https');

const app = express();
const PORT = process.env.PORT || 3000;

app.get('/ping', (req, res) => {
    res.status(200).send('OK');
});

// Funcao auxiliar para fazer GET HTTPS em JSON
function fetchJson(url) {
    return new Promise((resolve, reject) => {
        https.get(url, { headers: { 'User-Agent': 'SAMP-JBL-Bot/1.0' } }, (resp) => {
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

app.get('/buscar', async (req, res) => {
    const query = req.query.q;
    if (!query) {
        return res.status(400).send('ERRO|Digite o nome da musica');
    }

    try {
        const hostApi = 'https://audius.co';
        const searchUrl = `${hostApi}/v1/tracks/search?query=${encodeURIComponent(query)}&app_name=SAMP_JBL`;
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
        // Cria um proxy direto de stream MP3 sem baixar arquivo no disco
        const streamUrl = `http://${host}/tocar?id=${track.id}`;

        res.send(`OK|${tituloLimpo}|${duracao}|${streamUrl}`);
    } catch (error) {
        console.error('Erro busca:', error);
        res.status(500).send('ERRO|Falha ao buscar musica');
    }
});

// Rota que retransmite o MP3 direto para o celular/PC do jogador em tempo real
app.get('/tocar', (req, res) => {
    const trackId = req.query.id;
    if (!trackId) return res.status(400).send('ID invalido');

    const streamOrigem = `https://audius.co{trackId}/stream?app_name=SAMP_JBL`;

    // Segue o redirecionamento do Audius e entrega o MP3 direto
    https.get(streamOrigem, (resp1) => {
        const finalUrl = resp1.headers.location || streamOrigem;
        https.get(finalUrl, (resp2) => {
            res.setHeader('Content-Type', 'audio/mpeg');
            if (resp2.headers['content-length']) {
                res.setHeader('Content-Length', resp2.headers['content-length']);
            }
            resp2.pipe(res);
        }).on('error', () => res.status(500).end());
    }).on('error', () => res.status(500).end());
});

app.listen(PORT, () => {
    console.log(`API JBL Instantanea rodando na porta ${PORT}`);
});

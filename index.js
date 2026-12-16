const express = require('express');
const yts = require('yt-search');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const CACHE_DIR = '/tmp/musicas';

if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
}

app.use('/audio', express.static(CACHE_DIR));
app.get('/ping', (req, res) => {
    res.status(200).send('OK');
});

app.get('/buscar', async (req, res) => {
    const query = req.query.q;
    if (!query) {
        return res.status(400).send('ERRO|Digite o nome da musica');
    }

    try {
        // 1. Busca instantanea em Node.js puro (leva 0.3 segundo!)
        const result = await yts(query);
        const video = result.videos[0];

        if (!video) {
            return res.status(404).send('ERRO|Musica nao encontrada');
        }

        const tituloLimpo = video.title
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^\x20-\x7E]/g, '')
            .replace(/\|/g, '-')
            .substring(0, 60);

        const hashId = crypto.createHash('md5').update(query.toLowerCase().trim()).digest('hex').substring(0, 12);
        const arquivoMp3 = path.join(CACHE_DIR, `${hashId}.mp3`);
        const host = req.get('host');
        const streamUrl = `http://${host}/audio/${hashId}.mp3`;

        // Responde IMEDIATAMENTE ao open.mp (em menos de 1 segundo!)
        res.send(`OK|${tituloLimpo}|${video.timestamp}|${streamUrl}`);

        // 2. Baixa o audio do SoundCloud em segundo plano para tocar na JBL
        if (!fs.existsSync(arquivoMp3)) {
            execFile('yt-dlp', [
                '-f', 'http_mp3_128/mp3/bestaudio',
                '-x',
                '--audio-format', 'mp3',
                '--audio-quality', '128K',
                '--no-playlist',
                '-o', path.join(CACHE_DIR, `${hashId}.%(ext)s`),
                `scsearch1:${query}`
            ], { timeout: 55000 }, (errDown) => {
                if (errDown) console.error('Erro bg download:', errDown);
                else console.log(`MP3 pronto para tocar: ${tituloLimpo}`);
            });
        }
    } catch (error) {
        console.error(error);
        res.status(500).send('ERRO|Falha ao buscar musica');
    }
});

app.listen(PORT, () => {
    console.log(`API JBL Ultra-Fast rodando na porta ${PORT}`);
});

const express = require('express');
const yts = require('yt-search');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const CACHE_DIR = '/tmp/musicas';

if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
}

app.use('/audio', express.static(CACHE_DIR));

// Rota de diagnostico para ver o erro exato se houver
app.get('/status', (req, res) => {
    res.send('API JBL ONLINE - OK');
});

app.get('/buscar', async (req, res) => {
    const query = req.query.q;
    if (!query) {
        return res.status(400).send('ERRO|Digite o nome da musica');
    }

    try {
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

        const arquivoMp3 = path.join(CACHE_DIR, `${video.videoId}.mp3`);
        const host = req.get('host');
        const streamUrl = `http://${host}/audio/${video.videoId}.mp3`;

        if (fs.existsSync(arquivoMp3)) {
            return res.send(`OK|${tituloLimpo}|${video.timestamp}|${streamUrl}`);
        }

        const base = 'https://youtube.com';
        const youtubeUrl = `${base}/watch?v=${video.videoId}`;

        // Usa cliente tv_embedded e ios que contornam o bloqueio de bot do YouTube em VPS
        execFile('yt-dlp', [
            '-f', 'bestaudio[ext=m4a]/bestaudio',
            '-x',
            '--audio-format', 'mp3',
            '--audio-quality', '128K',
            '--no-playlist',
            '--geo-bypass',
            '--extractor-args', 'youtube:player_client=ios,tv_embedded',
            '-o', path.join(CACHE_DIR, `${video.videoId}.%(ext)s`),
            youtubeUrl
        ], { timeout: 50000 }, (error, stdout, stderr) => {
            if (error || !fs.existsSync(arquivoMp3)) {
                console.error('Erro yt-dlp:', stderr || error);
                return res.status(500).send('ERRO|YouTube bloqueou o download desta musica');
            }
            res.send(`OK|${tituloLimpo}|${video.timestamp}|${streamUrl}`);
        });
    } catch (error) {
        console.error(error);
        res.status(500).send('ERRO|Falha ao buscar no YouTube');
    }
});

app.listen(PORT, () => {
    console.log(`API JBL rodando na porta ${PORT}`);
});

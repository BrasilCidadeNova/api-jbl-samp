const express = require('express');
const yts = require('yt-search');
const { spawn } = require('child_process');

const app = express();
const PORT = process.env.PORT || 3000;

// Rota 1: O open.mp chama essa rota para buscar a musica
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

        const tituloLimpo = video.title.replace(/\|/g, '-').substring(0, 60);
        const host = req.get('host');
        const streamUrl = `https://${host}/stream?id=${video.videoId}`;

        res.send(`OK|${tituloLimpo}|${video.timestamp}|${streamUrl}`);
    } catch (error) {
        console.error(error);
        res.status(500).send('ERRO|Falha ao buscar no YouTube');
    }
});

// Rota 2: O PlayAudioStreamForPlayer conecta aqui para ouvir o MP3
app.get('/stream', (req, res) => {
    const videoId = req.query.id;
    if (!videoId) {
        return res.status(400).send('ID invalido');
    }

    const base = 'https://youtube.com';
    const youtubeUrl = `${base}/watch?v=${videoId}`;

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Transfer-Encoding', 'chunked');

    const ytdlp = spawn('yt-dlp', [
        '-f', 'bestaudio',
        '--extractor-args', 'youtube:player_client=android',
        '-o', '-',
        youtubeUrl
    ]);

    const ffmpeg = spawn('ffmpeg', [
        '-i', 'pipe:0',
        '-f', 'mp3',
        '-ab', '128k',
        '-ar', '44100',
        '-loglevel', 'error',
        'pipe:1'
    ]);

    ytdlp.stdout.pipe(ffmpeg.stdin);
    ffmpeg.stdout.pipe(res);

    req.on('close', () => {
        ytdlp.kill('SIGKILL');
        ffmpeg.kill('SIGKILL');
    });
});

app.listen(PORT, () => {
    console.log(`API JBL rodando na porta ${PORT}`);
});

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

// Serve os arquivos MP3 prontos com Content-Length (100% compativel com SA-MP Android e PC)
app.use('/audio', express.static(CACHE_DIR));

// Limpa arquivos com mais de 15 minutos para nao encher a memoria
setInterval(() => {
    fs.readdir(CACHE_DIR, (err, files) => {
        if (err) return;
        const agora = Date.now();
        files.forEach(file => {
            const filePath = path.join(CACHE_DIR, file);
            fs.stat(filePath, (errStat, stats) => {
                if (!errStat && (agora - stats.mtimeMs) > 15 * 60 * 1000) {
                    fs.unlink(filePath, () => {});
                }
            });
        });
    });
}, 5 * 60 * 1000);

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

        // Remove acentos para nao bugar no chat do SA-MP (ex: NAO em vez de NÃ£o)
        const tituloLimpo = video.title
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^\x20-\x7E]/g, '')
            .replace(/\|/g, '-')
            .substring(0, 60);

        const arquivoMp3 = path.join(CACHE_DIR, `${video.videoId}.mp3`);
        const host = req.get('host');
        const streamUrl = `https://${host}/audio/${video.videoId}.mp3`;

        // Se a musica ja foi baixada recentemente, responde na hora
        if (fs.existsSync(arquivoMp3)) {
            return res.send(`OK|${tituloLimpo}|${video.timestamp}|${streamUrl}`);
        }

        const base = 'https://youtube.com';
        const youtubeUrl = `${base}/watch?v=${video.videoId}`;

        // Baixa e converte para MP3 real antes de responder ao servidor
        execFile('yt-dlp', [
            '-x',
            '--audio-format', 'mp3',
            '--audio-quality', '128K',
            '--max-filesize', '15M',
            '--extractor-args', 'youtube:player_client=android',
            '-o', path.join(CACHE_DIR, `${video.videoId}.%(ext)s`),
            youtubeUrl
        ], { timeout: 45000 }, (error) => {
            if (error || !fs.existsSync(arquivoMp3)) {
                console.error('Erro yt-dlp:', error);
                return res.status(500).send('ERRO|Falha ao baixar audio da musica');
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

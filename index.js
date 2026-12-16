const express = require('express');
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

function formatarDuracao(segundos) {
    const total = Math.floor(Number(segundos) || 0);
    if (total <= 0) return '03:00';
    const min = Math.floor(total / 60);
    const seg = total % 60;
    return `${String(min).padStart(2, '0')}:${String(seg).padStart(2, '0')}`;
}

app.get('/buscar', (req, res) => {
    const query = req.query.q;
    if (!query) {
        return res.status(400).send('ERRO|Digite o nome da musica');
    }

    const hashId = crypto.createHash('md5').update(query.toLowerCase().trim()).digest('hex').substring(0, 12);
    const arquivoMp3 = path.join(CACHE_DIR, `${hashId}.mp3`);
    const host = req.get('host');
    const streamUrl = `http://${host}/audio/${hashId}.mp3`;

    // 1. Pega apenas o titulo e duracao (leva menos de 2 segundos!)
    execFile('yt-dlp', [
        '--print', '%(title)s|%(duration)s',
        '--no-playlist',
        `scsearch1:${query}`
    ], { timeout: 10000 }, (errInfo, stdout) => {
        if (errInfo || !stdout) {
            return res.status(404).send('ERRO|Musica nao encontrada');
        }

        const partes = stdout.trim().split('\n')[0].split('|');
        const tituloBruto = partes[0] || query;
        const tituloLimpo = tituloBruto
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^\x20-\x7E]/g, '')
            .replace(/\|/g, '-')
            .substring(0, 60);
        const duracao = formatarDuracao(partes[1]);

        // Responde IMEDIATAMENTE para o open.mp nao dar timeout!
        res.send(`OK|${tituloLimpo}|${duracao}|${streamUrl}`);

        // 2. Se o MP3 ainda nao existe, baixa em segundo plano agora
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
                else console.log(`MP3 pronto: ${tituloLimpo}`);
            });
        }
    });
});

app.listen(PORT, () => {
    console.log(`API JBL (Fast Async) rodando na porta ${PORT}`);
});

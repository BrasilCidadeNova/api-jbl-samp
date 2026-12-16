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

// Limpa musicas antigas a cada 15 minutos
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

    // Passo 1: Busca o titulo e duracao no SoundCloud (scsearch1)
    execFile('yt-dlp', [
        '--dump-json',
        '--no-playlist',
        `scsearch1:${query}`
    ], { timeout: 20000 }, (errInfo, stdout) => {
        if (errInfo || !stdout) {
            console.error('Erro busca SoundCloud:', errInfo);
            return res.status(404).send('ERRO|Musica nao encontrada');
        }

        let info;
        try {
            info = JSON.parse(stdout.trim().split('\n')[0]);
        } catch (e) {
            return res.status(500).send('ERRO|Falha ao ler dados da musica');
        }

        const tituloLimpo = (info.title || query)
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^\x20-\u037E]/g, '')
            .replace(/\|/g, '-')
            .substring(0, 60);

        const duracao = formatarDuracao(info.duration);

        if (fs.existsSync(arquivoMp3)) {
            return res.send(`OK|${tituloLimpo}|${duracao}|${streamUrl}`);
        }

        // Passo 2: Baixa o MP3 direto do SoundCloud (sem bloqueio de IP)
        execFile('yt-dlp', [
            '-x',
            '--audio-format', 'mp3',
            '--audio-quality', '128K',
            '--no-playlist',
            '-o', path.join(CACHE_DIR, `${hashId}.%(ext)s`),
            info.webpage_url
        ], { timeout: 35000 }, (errDown) => {
            if (errDown || !fs.existsSync(arquivoMp3)) {
                console.error('Erro download SoundCloud:', errDown);
                return res.status(500).send('ERRO|Falha ao baixar audio da musica');
            }
            res.send(`OK|${tituloLimpo}|${duracao}|${streamUrl}`);
        });
    });
});

app.listen(PORT, () => {
    console.log(`API JBL (SoundCloud) rodando na porta ${PORT}`);
});

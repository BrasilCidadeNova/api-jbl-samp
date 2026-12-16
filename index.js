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

    // Faz busca + download em um unico comando (muito mais rapido!)
    execFile('yt-dlp', [
        '-f', 'http_mp3_128/mp3/bestaudio',
        '-x',
        '--audio-format', 'mp3',
        '--audio-quality', '128K',
        '--no-playlist',
        '--max-downloads', '1',
        '--print', 'after_move:%(title)s|%(duration)s',
        '-o', path.join(CACHE_DIR, `${hashId}.%(ext)s`),
        `scsearch1:${query}`
    ], { timeout: 55000 }, (err, stdout, stderr) => {
        if (!fs.existsSync(arquivoMp3)) {
            console.error('Erro yt-dlp:', stderr || err);
            const detalhe = (stderr || '').split('\n').filter(l => l.includes('ERROR')).join(' ').substring(0, 80);
            return res.status(500).send(`ERRO|Falha: ${detalhe || 'Erro ao baixar audio'}`);
        }

        const linhas = (stdout || '').trim().split('\n');
        const ultimaLinha = linhas[linhas.length - 1] || '';
        const partes = ultimaLinha.split('|');

        const tituloBruto = partes[0] || query;
        const tituloLimpo = tituloBruto
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^\x20-\x7E]/g, '')
            .replace(/\|/g, '-')
            .substring(0, 60);

        const duracao = formatarDuracao(partes[1]);
        res.send(`OK|${tituloLimpo}|${duracao}|${streamUrl}`);
    });
});

app.listen(PORT, () => {
    console.log(`API JBL (SoundCloud Fast) rodando na porta ${PORT}`);
});

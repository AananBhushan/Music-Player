const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { parseFile } = require('music-metadata');
const { supabase } = require('../config/supabase');
const authMiddleware = require('../middleware/auth');

const router = express.Router();

/* ── Ensure Upload Directories ── */
const songsDir = path.join(__dirname, '..', 'uploads', 'songs');
const thumbsDir = path.join(__dirname, '..', 'uploads', 'thumbnails');
if (!fs.existsSync(songsDir)) fs.mkdirSync(songsDir, { recursive: true });
if (!fs.existsSync(thumbsDir)) fs.mkdirSync(thumbsDir, { recursive: true });

/* ── Multer Config ── */
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, file.fieldname === 'thumbnail' ? thumbsDir : songsDir);
  },
  filename: (req, file, cb) => {
    cb(null, `${uuidv4()}${path.extname(file.originalname)}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const audioExts = ['.mp3', '.wav', '.ogg', '.flac', '.aac', '.m4a', '.webm'];
    const imageExts = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
    const ext = path.extname(file.originalname).toLowerCase();
    const allowed = file.fieldname === 'thumbnail' ? imageExts : audioExts;
    cb(null, allowed.includes(ext));
  },
});

/* ── Escape LIKE wildcards ── */
function esc(str) {
  return str.replace(/[%_\\]/g, '\\$&');
}

/* ── Upload Song ── */
router.post(
  '/upload',
  authMiddleware,
  upload.fields([
    { name: 'song', maxCount: 1 },
    { name: 'thumbnail', maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const { title, artist } = req.body;
      const songFile = req.files?.song?.[0];
      const thumbFile = req.files?.thumbnail?.[0];

      if (!songFile) return res.status(400).json({ error: 'Song file is required' });

      /* Verify file has content */
      const fileStat = fs.statSync(songFile.path);
      if (fileStat.size === 0) {
        fs.unlinkSync(songFile.path);
        return res.status(400).json({ error: 'Uploaded file is empty' });
      }

      /* Extract metadata */
      let duration = 0;
      let metaTitle = title;
      let metaArtist = artist || 'Unknown Artist';

      try {
        const meta = await parseFile(songFile.path);
        duration = Math.round(meta.format.duration || 0);
        if (!metaTitle && meta.common.title) metaTitle = meta.common.title;
        if (!artist && meta.common.artist) metaArtist = meta.common.artist;
      } catch (e) {
        console.warn('Metadata parse failed:', e.message);
      }

      if (!metaTitle) metaTitle = path.parse(songFile.originalname).name;

            /* Insert into database — use supabaseAdmin to bypass RLS */
      const { data, error } = await supabaseAdmin
        .from('songs')
        .insert({
          title: metaTitle,
          artist: metaArtist,
          file_url: songUrl,
          thumbnail_url: thumbUrl,
          duration,
          user_id: req.user.id,
        })
        .select()
        .single();

      if (error) throw error;
      res.status(201).json(data);
    } catch (err) {
      if (req.files?.song?.[0]) fs.unlink(req.files.song[0].path, () => {});
      if (req.files?.thumbnail?.[0]) fs.unlink(req.files.thumbnail[0].path, () => {});
      res.status(500).json({ error: err.message || 'Upload failed' });
    }
  }
);

/* ── Get All Songs ── */
router.get('/', async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('songs')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw error;
    res.json(data || []);
  } catch (err) {
    console.error('[Songs GET]', err);
    res.status(502).json({ error: 'Database connection failed.' });
  }
});

/* ── Search Songs ── */
router.get('/search', async (req, res) => {
  try {
    const q = req.query.q?.trim();
    if (!q) return res.json([]);

    const safe = esc(q);
    const { data, error } = await supabase
      .from('songs')
      .select('*')
      .or(`title.ilike.%${safe}%,artist.ilike.%${safe}%`)
      .order('created_at', { ascending: false });

    if (error) throw error;
    res.json(data || []);
  } catch (err) {
    console.error('[Songs Search]', err);
    res.status(502).json({ error: 'Database connection failed.' });
  }
});

/* ════════════════════════════════════════════════
   STREAM — fully Express-compatible, no writeHead
   ════════════════════════════════════════════════ */
router.get('/stream/:id', async (req, res) => {
  try {
    const { data: song, error } = await supabase
      .from('songs')
      .select('file_url')
      .eq('id', req.params.id)
      .single();

    if (error || !song) {
      return res.status(404).json({ error: 'Song not found' });
    }

    const filePath = path.join(songsDir, song.file_url);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Audio file missing from disk' });
    }

    const stat = fs.statSync(filePath);

    /* Reject empty files */
    if (stat.size === 0) {
      return res.status(500).json({ error: 'Audio file is empty (0 bytes)' });
    }

    const fileSize = stat.size;
    const range = req.headers.range;

    /* Detect MIME type */
    const ext = path.extname(filePath).toLowerCase();
    const mimeMap = {
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
      '.ogg': 'audio/ogg',
      '.flac': 'audio/flac',
      '.aac': 'audio/aac',
      '.m4a': 'audio/mp4',
      '.webm': 'audio/webm',
    };
    const contentType = mimeMap[ext] || 'audio/mpeg';

    if (range) {
      /* Parse Range header: "bytes=start-end" */
      const parts = range.replace(/bytes=/, '').split('-');
      const start = Math.max(0, parseInt(parts[0], 10) || 0);
      const end = parts[1] ? Math.min(fileSize - 1, parseInt(parts[1], 10)) : fileSize - 1;

      if (start >= fileSize || end < start) {
        res.set('Content-Range', `bytes */${fileSize}`);
        return res.status(416).json({ error: 'Requested range not satisfiable' });
      }

      const chunkSize = end - start + 1;

      res.status(206);
      res.set({
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=604800',
      });

      const stream = fs.createReadStream(filePath, { start, end });
      stream.on('error', (err) => {
        console.error('[Stream read error]', err);
        if (!res.headersSent) res.status(500).end();
        else res.end();
      });
      stream.pipe(res);

    } else {
      /* No Range header — send full file */
      res.status(200);
      res.set({
        'Content-Length': fileSize,
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=604800',
      });

      const stream = fs.createReadStream(filePath);
      stream.on('error', (err) => {
        console.error('[Stream read error]', err);
        if (!res.headersSent) res.status(500).end();
        else res.end();
      });
      stream.pipe(res);
    }

  } catch (err) {
    console.error('[Stream error]', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Stream failed' });
    }
  }
});

/* ── Serve Thumbnail ── */
router.get('/thumbnail/:filename', (req, res) => {
  const decodedName = decodeURIComponent(req.params.filename);
  const fp = path.join(thumbsDir, decodedName);

  /* Prevent directory traversal */
  if (!path.resolve(fp).startsWith(path.resolve(thumbsDir))) {
    return res.status(403).send('Forbidden');
  }

  if (!fs.existsSync(fp)) return res.status(404).send('Not found');

  const ext = path.extname(fp).toLowerCase();
  const mimeMap = {
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  };

  res.set({
    'Content-Type': mimeMap[ext] || 'image/jpeg',
    'Cache-Control': 'public, max-age=604800',
  });
  res.sendFile(fp);
});

/* ── Delete Song ── */
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const { data: song, error } = await supabase
      .from('songs')
      .select('*')
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .single();

    if (error || !song) return res.status(404).json({ error: 'Song not found or not yours' });

    if (song.file_url) fs.unlink(path.join(songsDir, song.file_url), () => {});
    if (song.thumbnail_url) fs.unlink(path.join(thumbsDir, song.thumbnail_url), () => {});

    await supabase.from('songs').delete().eq('id', song.id);
    res.json({ message: 'Deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;

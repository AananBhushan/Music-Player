// #routes/songs.js
const express = require('express');
const multer = require('multer');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { parseBuffer } = require('music-metadata');
const { supabaseAdmin } = require('../config/supabase'); // ONLY importing admin client now
const authMiddleware = require('../middleware/auth');

const router = express.Router();

const SONGS_BUCKET = 'songs';
const THUMBS_BUCKET = 'thumbnails';

/* ── Memory Storage ── */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const audioExts = ['.mp3', '.wav', '.ogg', '.flac', '.aac', '.m4a', '.webm'];
    const imageExts = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
    const ext = path.extname(file.originalname).toLowerCase();
    const allowed = file.fieldname === 'thumbnail' ? imageExts : audioExts;
    cb(null, allowed.includes(ext));
  },
});

/* ── Bucket helpers ── */

async function ensureBuckets() {
  const { data: buckets } = await supabaseAdmin.storage.listBuckets();
  const names = new Set(buckets?.map((b) => b.name) || []);

  if (!names.has(SONGS_BUCKET)) {
    const { error } = await supabaseAdmin.storage.createBucket(SONGS_BUCKET, {
      public: true,
      fileSizeLimit: 52428800,
      allowedMimeTypes: [
        'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/flac',
        'audio/aac', 'audio/mp4', 'audio/webm',
      ],
    });
    if (!error) console.log(`  ✓ Created storage bucket "${SONGS_BUCKET}"`);
    else console.warn(`  ⚠ Bucket "${SONGS_BUCKET}": ${error.message}`);
  }

  if (!names.has(THUMBS_BUCKET)) {
    const { error } = await supabaseAdmin.storage.createBucket(THUMBS_BUCKET, {
      public: true,
      fileSizeLimit: 10485760,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
    });
    if (!error) console.log(`  ✓ Created storage bucket "${THUMBS_BUCKET}"`);
    else console.warn(`  ⚠ Bucket "${THUMBS_BUCKET}": ${error.message}`);
  }
}

async function uploadToStorage(bucket, userId, filename, buffer, contentType) {
  const filePath = `${userId}/${filename}`;
  const { error } = await supabaseAdmin.storage
    .from(bucket)
    .upload(filePath, buffer, { contentType, upsert: false });
  if (error) throw new Error(`Storage upload failed: ${error.message}`);
  return filePath;
}

function getPublicUrl(bucket, filePath) {
  const { data } = supabaseAdmin.storage.from(bucket).getPublicUrl(filePath);
  return data.publicUrl;
}

async function removeFromStorage(bucket, filePath) {
  if (!filePath) return;
  const { error } = await supabaseAdmin.storage.from(bucket).remove([filePath]);
  if (error) console.warn(`[Storage] remove warning: ${error.message}`);
}

function extractStoragePath(publicUrl) {
  if (!publicUrl) return null;
  const match = publicUrl.match(/\/object\/public\/[^/]+\/(.+)$/);
  return match ? match[1] : null;
}

/* ── Escape LIKE wildcards ── */
function esc(str) {
  return str.replace(/[%_\\]/g, '\\$&');
}

/* ════════════════════════════════════════════════
   UPLOAD
   ════════════════════════════════════════════════ */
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
      if (!songFile.buffer || songFile.size === 0) {
        return res.status(400).json({ error: 'Uploaded file is empty' });
      }

      let duration = 0;
      let metaTitle = title;
      let metaArtist = artist || 'Unknown Artist';

      try {
        const meta = await parseBuffer(songFile.buffer, songFile.mimetype);
        duration = Math.round(meta.format.duration || 0);
        if (!metaTitle && meta.common.title) metaTitle = meta.common.title;
        if (!artist && meta.common.artist) metaArtist = meta.common.artist;
      } catch (e) {
        console.warn('Metadata parse failed:', e.message);
      }

      if (!metaTitle) metaTitle = path.parse(songFile.originalname).name;

      const songExt = path.extname(songFile.originalname);
      const songFilename = `${uuidv4()}${songExt}`;
      const songPath = await uploadToStorage(
        SONGS_BUCKET, req.user.id, songFilename,
        songFile.buffer, songFile.mimetype
      );
      const songUrl = getPublicUrl(SONGS_BUCKET, songPath);

      let thumbUrl = null;
      let thumbPath = null;
      if (thumbFile?.buffer && thumbFile.size > 0) {
        const thumbExt = path.extname(thumbFile.originalname);
        const thumbFilename = `${uuidv4()}${thumbExt}`;
        thumbPath = await uploadToStorage(
          THUMBS_BUCKET, req.user.id, thumbFilename,
          thumbFile.buffer, thumbFile.mimetype
        );
        thumbUrl = getPublicUrl(THUMBS_BUCKET, thumbPath);
      }

      /* >>> USING supabaseAdmin TO BYPASS RLS <<< */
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

      if (error) {
        await removeFromStorage(SONGS_BUCKET, songPath);
        await removeFromStorage(THUMBS_BUCKET, thumbPath);
        throw error;
      }

      res.status(201).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message || 'Upload failed' });
    }
  }
);

/* ── Get All Songs ── */
router.get('/', async (_req, res) => {
  try {
    /* >>> USING supabaseAdmin TO BYPASS RLS <<< */
    const { data, error } = await supabaseAdmin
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
    /* >>> USING supabaseAdmin TO BYPASS RLS <<< */
    const { data, error } = await supabaseAdmin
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

/* ── Delete Song ── */
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    /* >>> USING supabaseAdmin TO BYPASS RLS <<< */
    const { data: song, error } = await supabaseAdmin
      .from('songs')
      .select('*')
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .single();

    if (error || !song) return res.status(404).json({ error: 'Song not found or not yours' });

    const songStoragePath = extractStoragePath(song.file_url);
    const thumbStoragePath = extractStoragePath(song.thumbnail_url);
    await removeFromStorage(SONGS_BUCKET, songStoragePath);
    await removeFromStorage(THUMBS_BUCKET, thumbStoragePath);

    await supabaseAdmin.from('songs').delete().eq('id', song.id);
    res.json({ message: 'Deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = { router, ensureBuckets };

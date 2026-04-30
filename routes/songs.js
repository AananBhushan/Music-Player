// #routes/songs.js
const express = require('express');
const multer = require('multer');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { parseBuffer } = require('music-metadata');
const { supabaseAdmin } = require('../config/supabase');
const authMiddleware = require('../middleware/auth');

const router = express.Router();

const SONGS_BUCKET = 'songs';
const THUMBS_BUCKET = 'thumbnails';

/* ── Guaranteed MIME Types ── */
const AUDIO_MIME_MAP = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',
  '.m4a': 'audio/mp4',
  '.webm': 'audio/webm',
};
const IMAGE_MIME_MAP = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webm',
  '.gif': 'image/gif',
};

/* ── Memory Storage ── */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const audioExts = Object.keys(AUDIO_MIME_MAP);
    const imageExts = Object.keys(IMAGE_MIME_MAP);
    const ext = path.extname(file.originalname).toLowerCase();
    const allowed = file.fieldname === 'thumbnail' ? imageExts : audioExts;
    cb(null, allowed.includes(ext));
  },
});

/* ── Bucket helpers ── */

async function ensureBuckets() {
  const { data: buckets, error: listError } = await supabaseAdmin.storage.listBuckets();
  if (listError) {
    console.warn('[Storage] Cannot list buckets:', listError.message);
    return;
  }

  const existing = new Map(buckets?.map(b => [b.name, b.public]) || []);

  for (const name of [SONGS_BUCKET, THUMBS_BUCKET]) {
    const isPublic = existing.get(name);

    if (!existing.has(name)) {
      const { error } = await supabaseAdmin.storage.createBucket(name, { public: true });
      if (error) console.warn(`  ⚠ Create "${name}": ${error.message}`);
      else console.log(`  ✓ Created public bucket "${name}"`);
      
    } else if (!isPublic) {
      const { error } = await supabaseAdmin.storage.updateBucket(name, { public: true });
      if (error) console.warn(`  ⚠ Update "${name}": ${error.message}`);
      else console.log(`  ✓ Updated "${name}" from private to public`);
      
    } else {
      console.log(`  ✓ Bucket "${name}" is public and ready`);
    }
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

      /* Upload song - FORCE correct MIME type based on extension */
      const songExt = path.extname(songFile.originalname).toLowerCase();
      const songFilename = `${uuidv4()}${songExt}`;
      const songPath = await uploadToStorage(
        SONGS_BUCKET, 
        req.user.id, 
        songFilename,
        songFile.buffer, 
        AUDIO_MIME_MAP[songExt] || 'audio/mpeg' // <-- FORCED MIME TYPE
      );
      const songUrl = getPublicUrl(SONGS_BUCKET, songPath);

      let thumbUrl = null;
      let thumbPath = null;
      if (thumbFile?.buffer && thumbFile.size > 0) {
        const thumbExt = path.extname(thumbFile.originalname).toLowerCase();
        const thumbFilename = `${uuidv4()}${thumbExt}`;
        thumbPath = await uploadToStorage(
          THUMBS_BUCKET, 
          req.user.id, 
          thumbFilename,
          thumbFile.buffer, 
          IMAGE_MIME_MAP[thumbExt] || 'image/jpeg' // <-- FORCED MIME TYPE
        );
        thumbUrl = getPublicUrl(THUMBS_BUCKET, thumbPath);
      }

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

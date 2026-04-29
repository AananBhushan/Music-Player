const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const songsRouter = require('./routes/songs');
const authRouter = require('./routes/auth');

const app = express();
const PORT = process.env.PORT || 3000;

/* ── Middleware ── */
app.use(cors());
app.use(express.json({ limit: '50mb' }));

/* ── API Routes ── */
app.use('/api/auth', authRouter);
app.use('/api/songs', songsRouter);

/* ── Serve Frontend ── */
app.use(express.static(path.join(__dirname, 'public')));

/* ── SPA Fallback ── */
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

/* ── Global Error Handler ── */
app.use((err, _req, res, _next) => {
  console.error('[Server Error]', err.message || err);

  if (err.name === 'MulterError') {
    return res.status(400).json({ error: err.message });
  }
  if (err.message?.includes('Invalid') || err.message?.includes('required')) {
    return res.status(400).json({ error: err.message });
  }

  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`\n  Resonance running at http://localhost:${PORT}\n`);
});
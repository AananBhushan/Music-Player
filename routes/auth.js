const express = require('express');
const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();
const { supabase, supabaseAdmin } = require('../config/supabase');
const authMiddleware = require('../middleware/auth');

const router = express.Router();

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_ANON_KEY;

/* User-scoped client for RLS-protected queries */
function userClient(token) {
  return createClient(URL, KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

/* ── Sign Up — Admin API, no rate limits, no email confirmation ── */
router.post('/signup', async (req, res) => {
  const { email, password, username } = req.body;

  if (!email || !password || password.length < 6) {
    return res.status(400).json({ error: 'Valid email and password (6+ chars) required' });
  }

  try {
    /* Create user via Admin API — bypasses rate limits & email confirmation */
    const { data: userData, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { username: username || email.split('@')[0] },
    });

    if (createError) throw createError;

    const user = userData.user;

    /* Insert profile via admin (bypasses RLS) */
    await supabaseAdmin.from('profiles').upsert({
      id: user.id,
      username: username || email.split('@')[0],
    });

    /* Sign in immediately to get a session token */
    const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (signInError) throw signInError;

    res.status(201).json({
      token: signInData.session.access_token,
      user: {
        id: user.id,
        email: user.email,
        username: username || email.split('@')[0],
      },
    });
  } catch (err) {
    /* Handle "already registered" gracefully */
    if (err.message?.includes('already registered') || err.message?.includes('already been registered')) {
      return res.status(409).json({ error: 'This email is already registered. Try logging in instead.' });
    }
    res.status(400).json({ error: err.message });
  }
});

/* ── Log In ── */
router.post('/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;

    const user = data.user;
    const token = data.session.access_token;

    const uc = userClient(token);
    const { data: profile } = await uc
      .from('profiles')
      .select('username')
      .eq('id', user.id)
      .single();

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        username: profile?.username || email.split('@')[0],
      },
    });
  } catch (err) {
    res.status(401).json({ error: err.message });
  }
});

/* ── Get Current User ── */
router.get('/me', authMiddleware, async (req, res) => {
  try {
    const rawToken = req.headers.authorization?.slice(7);
    const uc = userClient(rawToken);

    const { data: profile, error } = await uc
      .from('profiles')
      .select('username, avatar_url')
      .eq('id', req.user.id)
      .single();

    if (error && error.code !== 'PGRST116') throw error;

    res.json({
      user: {
        id: req.user.id,
        email: req.user.email,
        username: profile?.username || req.user.email?.split('@')[0],
        avatar_url: profile?.avatar_url || null,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
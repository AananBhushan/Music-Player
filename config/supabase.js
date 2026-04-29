const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || url.includes('placeholder')) {
  console.error('FATAL: SUPABASE_URL not set in .env');
  process.exit(1);
}
if (!anonKey || anonKey.includes('placeholder')) {
  console.error('FATAL: SUPABASE_ANON_KEY not set in .env');
  process.exit(1);
}
if (!serviceKey || serviceKey.includes('placeholder')) {
  console.error('FATAL: SUPABASE_SERVICE_ROLE_KEY not set in .env');
  process.exit(1);
}

/* Regular client — uses anon key, respects RLS */
const supabase = createClient(url, anonKey);

/* Admin client — uses service key, bypasses RLS and rate limits */
const supabaseAdmin = createClient(url, serviceKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

module.exports = { supabase, supabaseAdmin };
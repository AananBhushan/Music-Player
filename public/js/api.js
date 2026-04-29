const API = (() => {
  const BASE = '/api';

  /* Core request wrapper */
  async function request(endpoint, opts = {}) {
    const token = getStoredToken();
    const headers = { ...opts.headers };

    if (!(opts.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const res = await fetch(`${BASE}${endpoint}`, { ...opts, headers });
    const data = await res.json().catch(() => ({}));

    if (res.status === 401) {
      clearToken();
      throw new Error(data.error || 'Session expired');
    }

    if (!res.ok) {
      throw new Error(data.error || data.message || `Request failed (${res.status})`);
    }

    return data;
  }

  /* Token helpers */
  function getStoredToken() {
    const t = localStorage.getItem('resonance_token');
    return t && t !== 'null' && t !== 'undefined' ? t : null;
  }
  function clearToken() {
    localStorage.removeItem('resonance_token');
  }
  function setToken(t) {
    if (t && t !== 'null' && t !== 'undefined') {
      localStorage.setItem('resonance_token', t);
    } else {
      clearToken();
    }
  }

  /* ── Auth ── */
  const login = async (email, password) => {
    const data = await request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (data.token) setToken(data.token);
    return data;
  };

  const signup = async (email, password, username) => {
    const data = await request('/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, username }),
    });
    if (data.token) setToken(data.token);
    return data;
  };

  const logout = () => {
    clearToken();
  };

  /* Silent session restore — never throws, returns null on failure */
  const getMe = async () => {
    const token = getStoredToken();
    if (!token) return null;

    try {
      const res = await fetch(`${BASE}/auth/me`, {
        headers: { 'Authorization': `Bearer ${token}` },
      });
      if (!res.ok) {
        clearToken();
        return null;
      }
      return await res.json();
    } catch {
      clearToken();
      return null;
    }
  };

  /* ── Songs ── */
  const getSongs = () => request('/songs');
  const searchSongs = (q) => request(`/songs/search?q=${encodeURIComponent(q)}`);
  const uploadSong = (formData) => request('/songs/upload', { method: 'POST', body: formData });
  const deleteSong = (id) => request(`/songs/${id}`, { method: 'DELETE' });

  /* ── Helpers ── */
  const streamUrl = (id) => `${BASE}/songs/stream/${id}`;
  const thumbUrl = (filename) =>
    filename ? `${BASE}/songs/thumbnail/${encodeURIComponent(filename)}` : null;

  return {
    login, signup, logout, getMe,
    getSongs, searchSongs, uploadSong, deleteSong,
    streamUrl, thumbUrl,
  };
})();
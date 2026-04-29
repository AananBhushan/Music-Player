/* ================================================================
   RESONANCE — App Controller
   ================================================================ */

let currentUser = null;
let allSongs = [];
let searchDebounce = null;

document.addEventListener('DOMContentLoaded', init);

async function init() {
  /* Restore session silently */
  const result = await API.getMe();
  if (result?.user) {
    currentUser = result.user;
  }

  renderSidebarUser();
  bindPlayerControls();
  bindSeekBar();
  bindVolumeBar();
  bindAuthModal();
  bindKeyboard();

  Player.on('change', updatePlayerUI);
  Player.on('progress', updateProgressUI);
  Player.on('volume', updateVolumeUI);

  window.addEventListener('hashchange', route);
  route();
}

/* ════════════════════════════════════════════
   ROUTING
   ════════════════════════════════════════════ */

function route() {
  const hash = location.hash || '#/';
  const main = document.getElementById('mainInner');

  document.querySelectorAll('.nav-link, .mob-link').forEach((el) => {
    const page = el.dataset.page;
    if (!page) return;
    const isActive =
      (page === 'home' && (hash === '#/' || hash === '#')) ||
      (page === 'search' && hash.startsWith('#/search')) ||
      (page === 'upload' && hash.startsWith('#/upload'));
    el.classList.toggle('active', isActive);
  });

  if (hash.startsWith('#/search')) renderSearchPage(main);
  else if (hash.startsWith('#/upload')) renderUploadPage(main);
  else renderHomePage(main);
}

/* ════════════════════════════════════════════
   HOME PAGE
   ════════════════════════════════════════════ */

async function renderHomePage(container) {
  container.innerHTML = `
    <div class="page-header">
      <h1 class="page-title">Your Library</h1>
      <p class="page-desc">Loading tracks...</p>
    </div>
    <div id="songListContainer">${skeletonHTML()}</div>
  `;

  try {
    allSongs = await API.getSongs();
    const listEl = document.getElementById('songListContainer');
    if (!listEl) return;

    const descEl = container.querySelector('.page-desc');
    if (descEl) {
      descEl.textContent = allSongs.length
        ? `${allSongs.length} track${allSongs.length > 1 ? 's' : ''} available`
        : 'Upload your first track to get started';
    }

    if (allSongs.length === 0) {
      listEl.innerHTML = emptyStateHTML('fa-music', 'No music yet',
        'Upload your favorite tracks and they will appear here.', 'Upload a track');
      listEl.querySelector('.empty-action')?.addEventListener('click', () => { location.hash = '#/upload'; });
    } else {
      listEl.innerHTML = `<div class="song-grid">${allSongs.map(songCardHTML).join('')}</div>`;
      bindSongCards(listEl);
    }
  } catch (err) {
    const listEl = document.getElementById('songListContainer');
    if (listEl) {
      listEl.innerHTML = `
        <div style="text-align:center;padding:40px 0">
          <p style="color:var(--danger);margin-bottom:8px">Failed to load songs</p>
          <p style="color:var(--text-3);font-size:.82rem">${escHTML(err.message)}</p>
          <button class="btn-outline" style="margin-top:16px" onclick="location.reload()">
            <i class="fa-solid fa-arrow-rotate-right"></i> Retry
          </button>
        </div>`;
    }
  }
}

/* ════════════════════════════════════════════
   SEARCH PAGE
   ════════════════════════════════════════════ */

function renderSearchPage(container) {
  container.innerHTML = `
    <div class="page-header"><h1 class="page-title">Search</h1></div>
    <div class="search-box">
      <i class="fa-solid fa-magnifying-glass"></i>
      <input type="text" class="search-input" id="searchInput" placeholder="Search by title or artist..." autofocus>
    </div>
    <div id="searchResults">
      ${emptyStateHTML('fa-magnifying-glass', 'Find your music', 'Type a song title or artist name above.', null)}
    </div>
  `;

  const input = document.getElementById('searchInput');
  setTimeout(() => input.focus(), 100);
  input.addEventListener('input', () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => doSearch(input.value.trim()), 300);
  });
}

async function doSearch(query) {
  const container = document.getElementById('searchResults');
  if (!container) return;

  if (!query) {
    container.innerHTML = emptyStateHTML('fa-magnifying-glass', 'Find your music', 'Type a song title or artist name above.', null);
    return;
  }

  container.innerHTML = skeletonHTML();

  try {
    const results = await API.searchSongs(query);
    if (results.length === 0) {
      container.innerHTML = emptyStateHTML('fa-face-meh', 'No results found', `Nothing matched "${escHTML(query)}".`, null);
    } else {
      container.innerHTML = `
        <p style="font-size:.82rem;color:var(--text-3);margin-bottom:16px">${results.length} result${results.length > 1 ? 's' : ''}</p>
        <div class="song-grid">${results.map(songCardHTML).join('')}</div>
      `;
      bindSongCards(container);
    }
  } catch (err) {
    container.innerHTML = `<p style="color:var(--danger)">${escHTML(err.message)}</p>`;
  }
}

/* ════════════════════════════════════════════
   UPLOAD PAGE
   ════════════════════════════════════════════ */

function renderUploadPage(container) {
  if (!currentUser) {
    container.innerHTML = `
      <div class="page-header"><h1 class="page-title">Upload</h1></div>
      ${emptyStateHTML('fa-lock', 'Authentication required', 'Log in to upload and manage your music library.', 'Log in')}
    `;
    container.querySelector('.empty-action')?.addEventListener('click', openAuthModal);
    return;
  }

  container.innerHTML = `
    <div class="page-header">
      <h1 class="page-title">Upload Music</h1>
      <p class="page-desc">Add new tracks to your library</p>
    </div>
    <div class="upload-zone" id="uploadZone">
      <div class="upload-zone-icon"><i class="fa-solid fa-cloud-arrow-up"></i></div>
      <div class="upload-zone-text">Drop your audio file here or click to browse</div>
      <div class="upload-zone-hint">MP3, WAV, OGG, FLAC, AAC, M4A — Max 50 MB</div>
      <input type="file" id="songFileInput" accept="audio/*" hidden>
    </div>
    <div class="upload-preview" id="uploadPreview">
      <div class="upload-thumb-preview" id="uploadThumbPreview"><i class="fa-solid fa-music"></i></div>
      <div class="upload-meta">
        <div class="upload-filename" id="uploadFilename">—</div>
        <div class="upload-filesize" id="uploadFilesize">—</div>
      </div>
    </div>
    <div class="upload-form" id="uploadForm">
      <div class="field">
        <label for="uploadTitle">Title</label>
        <input type="text" id="uploadTitle" placeholder="Song title (auto-detected if blank)">
      </div>
      <div class="field">
        <label for="uploadArtist">Artist</label>
        <input type="text" id="uploadArtist" placeholder="Artist name">
      </div>
      <div class="field full">
        <label>Cover Image (optional)</label>
        <div class="upload-thumb-zone" id="thumbZone">
          <div class="upload-thumb-zone-text"><i class="fa-solid fa-image" style="margin-right:6px"></i>Click to select cover image</div>
          <input type="file" id="thumbFileInput" accept="image/*" hidden>
        </div>
      </div>
    </div>
    <div class="upload-progress" id="uploadProgress">
      <div class="upload-progress-bar"><div class="upload-progress-fill" id="uploadProgressFill"></div></div>
      <div class="upload-progress-text" id="uploadProgressText">Uploading...</div>
    </div>
    <button class="btn-primary" id="uploadBtn" disabled><i class="fa-solid fa-arrow-up-from-bracket"></i> Upload Track</button>
  `;

  initUploadLogic();
}

function initUploadLogic() {
  let songFile = null;
  let thumbFile = null;

  const zone = document.getElementById('uploadZone');
  const songInput = document.getElementById('songFileInput');
  const preview = document.getElementById('uploadPreview');
  const thumbZone = document.getElementById('thumbZone');
  const thumbInput = document.getElementById('thumbFileInput');
  const uploadBtn = document.getElementById('uploadBtn');

  const preventDrag = (e) => e.preventDefault();
  document.body.addEventListener('dragover', preventDrag);
  document.body.addEventListener('drop', preventDrag);
  const cleanup = () => {
    document.body.removeEventListener('dragover', preventDrag);
    document.body.removeEventListener('drop', preventDrag);
    window.removeEventListener('hashchange', cleanup);
  };
  window.addEventListener('hashchange', cleanup);

  zone.addEventListener('click', () => songInput.click());
  zone.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); zone.classList.add('dragover'); });
  zone.addEventListener('dragleave', (e) => { e.preventDefault(); e.stopPropagation(); zone.classList.remove('dragover'); });
  zone.addEventListener('drop', (e) => {
    e.preventDefault(); e.stopPropagation(); zone.classList.remove('dragover');
    const f = e.dataTransfer.files[0];
    if (f && f.type.startsWith('audio/')) selectSongFile(f);
    else toast('Please drop an audio file', 'error');
  });
  songInput.addEventListener('change', () => { if (songInput.files[0]) selectSongFile(songInput.files[0]); });

  function selectSongFile(file) {
    if (file.size > 50 * 1024 * 1024) { toast('File too large — max 50 MB', 'error'); return; }
    songFile = file;
    document.getElementById('uploadFilename').textContent = file.name;
    document.getElementById('uploadFilesize').textContent = formatBytes(file.size);
    preview.classList.add('visible');
    uploadBtn.disabled = false;
    const titleInput = document.getElementById('uploadTitle');
    if (!titleInput.value.trim()) titleInput.value = file.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' ');
  }

  thumbZone.addEventListener('click', () => thumbInput.click());
  thumbInput.addEventListener('change', () => { if (thumbInput.files[0]) selectThumbFile(thumbInput.files[0]); });

  function selectThumbFile(file) {
    thumbFile = file;
    const reader = new FileReader();
    reader.onload = (e) => {
      document.getElementById('uploadThumbPreview').innerHTML = `<img src="${e.target.result}" alt="Cover">`;
    };
    reader.readAsDataURL(file);
    thumbZone.innerHTML = `
      <div class="upload-thumb-zone-text" style="color:var(--accent)">
        <i class="fa-solid fa-check" style="margin-right:6px"></i>${escHTML(file.name)} — click to change
      </div>
      <input type="file" id="thumbFileInput" accept="image/*" hidden>
    `;
    const newInput = document.getElementById('thumbFileInput');
    newInput.addEventListener('change', () => { if (newInput.files[0]) selectThumbFile(newInput.files[0]); });
    thumbZone.addEventListener('click', () => newInput.click());
  }

  uploadBtn.addEventListener('click', async () => {
    if (!songFile) return;
    const progressEl = document.getElementById('uploadProgress');
    const fillEl = document.getElementById('uploadProgressFill');
    const textEl = document.getElementById('uploadProgressText');

    progressEl.classList.add('visible');
    fillEl.style.width = '20%';
    fillEl.style.animation = 'progress-pulse 1.5s ease-in-out infinite';
    textEl.textContent = 'Preparing...';
    uploadBtn.disabled = true;

    const formData = new FormData();
    formData.append('song', songFile);
    formData.append('title', document.getElementById('uploadTitle').value.trim());
    formData.append('artist', document.getElementById('uploadArtist').value.trim());
    if (thumbFile) formData.append('thumbnail', thumbFile);

    try {
      fillEl.style.width = '50%';
      textEl.textContent = 'Uploading...';
      await API.uploadSong(formData);

      fillEl.style.width = '100%';
      fillEl.style.animation = 'none';
      textEl.textContent = 'Upload complete!';
      toast('Track uploaded successfully', 'success');

      try { allSongs = await API.getSongs(); } catch { /* ignore */ }
      setTimeout(() => { location.hash = '#/'; }, 900);
    } catch (err) {
      progressEl.classList.remove('visible');
      fillEl.style.width = '0%';
      fillEl.style.animation = 'none';
      uploadBtn.disabled = false;
      toast(err.message, 'error');
    }
  });
}

/* ════════════════════════════════════════════
   SONG CARDS
   ════════════════════════════════════════════ */

function songCardHTML(song) {
  const isCurrent = Player.currentSong?.id === song.id;
  const isPlaying = isCurrent && Player.isPlaying;
  const thumbSrc = song.thumbnail_url ? API.thumbUrl(song.thumbnail_url) : null;
  const fallback = generateThumbnailSVG(song.title);
  const dur = song.duration ? formatTime(song.duration) : '--:--';
  const idx = allSongs.indexOf(song);
  const isOwner = currentUser?.id === song.user_id;

  return `
    <div class="song-card${isCurrent ? ' playing' : ''}" data-song-id="${song.id}" data-index="${idx}">
      ${isOwner ? `<button class="song-card-delete" data-delete-id="${song.id}" title="Delete"><i class="fa-solid fa-trash"></i></button>` : ''}
      <div class="song-card-thumb">
        ${thumbSrc ? `<img src="${thumbSrc}" alt="" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'">` : ''}
        <div class="song-card-fallback" ${thumbSrc ? 'style="display:none"' : ''}>${fallback}</div>
        <button class="song-card-play" aria-label="${isPlaying ? 'Pause' : 'Play'}">
          ${isPlaying
            ? '<div class="eq-bars"><span></span><span></span><span></span><span></span></div>'
            : '<i class="fa-solid fa-play"></i>'}
        </button>
      </div>
      <div class="song-card-title" title="${escHTML(song.title)}">${escHTML(song.title)}</div>
      <div class="song-card-artist" title="${escHTML(song.artist)}">${escHTML(song.artist)}</div>
      <div class="song-card-dur">${dur}</div>
    </div>
  `;
}

function bindSongCards(container) {
  container.querySelectorAll('.song-card').forEach((card) => {
    const songId = card.dataset.songId;
    const idx = parseInt(card.dataset.index, 10);
    const song = allSongs.find((s) => s.id === songId) || allSongs[idx];
    if (!song) return;

    card.addEventListener('click', (e) => {
      if (e.target.closest('.song-card-delete')) return;
      if (Player.currentSong?.id === songId) Player.togglePlay();
      else Player.playSong(song, allSongs, idx);

      document.querySelectorAll('.song-card').forEach((c) => {
        const isThis = c.dataset.songId === songId;
        c.classList.toggle('playing', isThis);
        const btn = c.querySelector('.song-card-play');
        if (btn) btn.innerHTML = isThis
          ? '<div class="eq-bars"><span></span><span></span><span></span><span></span></div>'
          : '<i class="fa-solid fa-play"></i>';
      });
    });

    const delBtn = card.querySelector('.song-card-delete');
    if (delBtn) {
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!confirm(`Delete "${song.title}"?`)) return;
        delBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
        delBtn.style.pointerEvents = 'none';
        try {
          await API.deleteSong(songId);
          toast(`"${song.title}" deleted`, 'success');
          allSongs = allSongs.filter((s) => s.id !== songId);
          card.style.transition = 'opacity .3s, transform .3s';
          card.style.opacity = '0';
          card.style.transform = 'scale(0.9)';
          setTimeout(() => {
            card.remove();
            const grid = container.querySelector('.song-grid');
            if (grid && !grid.children.length) {
              grid.parentElement.innerHTML = emptyStateHTML('fa-music', 'No music yet', 'Upload your favorite tracks.', 'Upload a track');
              grid.parentElement.querySelector('.empty-action')?.addEventListener('click', () => { location.hash = '#/upload'; });
            }
            const descEl = document.querySelector('.page-desc');
            if (descEl) descEl.textContent = allSongs.length ? `${allSongs.length} track${allSongs.length > 1 ? 's' : ''} available` : 'Upload your first track to get started';
          }, 300);
        } catch (err) {
          toast(err.message, 'error');
          delBtn.innerHTML = '<i class="fa-solid fa-trash"></i>';
          delBtn.style.pointerEvents = '';
        }
      });
    }
  });
}

/* ════════════════════════════════════════════
   PLAYER CONTROLS
   ════════════════════════════════════════════ */

function bindPlayerControls() {
  document.getElementById('btnPlay').addEventListener('click', Player.togglePlay);
  document.getElementById('btnNext').addEventListener('click', Player.next);
  document.getElementById('btnPrev').addEventListener('click', Player.prev);
  document.getElementById('btnShuffle').addEventListener('click', Player.toggleShuffle);
  document.getElementById('btnRepeat').addEventListener('click', Player.cycleRepeat);
  document.getElementById('btnVolume').addEventListener('click', () => {
    const s = Player.getState();
    if (s.volume > 0) { Player._prevVol = s.volume; Player.setVolume(0); }
    else Player.setVolume(Player._prevVol || 0.7);
  });
}

function bindSeekBar() {
  const track = document.getElementById('seekTrack');
  let dragging = false;
  function frac(cx) { const r = track.getBoundingClientRect(); return Math.max(0, Math.min(1, (cx - r.left) / r.width)); }
  function go(cx) { Player.seek(frac(cx)); const p = (frac(cx)*100).toFixed(2)+'%'; document.getElementById('seekFill').style.width=p; document.getElementById('seekThumb').style.left=p; }
  track.addEventListener('mousedown', e => { dragging=true; go(e.clientX); });
  document.addEventListener('mousemove', e => { if(dragging) go(e.clientX); });
  document.addEventListener('mouseup', () => { dragging=false; });
  track.addEventListener('touchstart', e => { dragging=true; go(e.touches[0].clientX); }, {passive:true});
  document.addEventListener('touchmove', e => { if(dragging) go(e.touches[0].clientX); }, {passive:true});
  document.addEventListener('touchend', () => { dragging=false; });
}

function bindVolumeBar() {
  const track = document.getElementById('volTrack');
  let dragging = false;
  function frac(cx) { const r = track.getBoundingClientRect(); return Math.max(0, Math.min(1, (cx - r.left) / r.width)); }
  function go(cx) { Player.setVolume(frac(cx)); }
  track.addEventListener('mousedown', e => { dragging=true; go(e.clientX); });
  document.addEventListener('mousemove', e => { if(dragging) go(e.clientX); });
  document.addEventListener('mouseup', () => { dragging=false; });
  track.addEventListener('touchstart', e => { dragging=true; go(e.touches[0].clientX); }, {passive:true});
  document.addEventListener('touchmove', e => { if(dragging) go(e.touches[0].clientX); }, {passive:true});
  document.addEventListener('touchend', () => { dragging=false; });
}

/* ════════════════════════════════════════════
   PLAYER UI UPDATES
   ════════════════════════════════════════════ */

function updatePlayerUI(state) {
  state = state || Player.getState();
  const song = state.currentSong;

  document.getElementById('playerTitle').textContent = song ? song.title : 'No song playing';
  document.getElementById('playerArtist').textContent = song ? song.artist : '—';

  const imgEl = document.getElementById('playerThumbImg');
  const fbEl = document.getElementById('playerThumbFallback');
  if (song?.thumbnail_url) {
    imgEl.src = API.thumbUrl(song.thumbnail_url);
    imgEl.onload = () => imgEl.classList.add('loaded');
    imgEl.onerror = () => imgEl.classList.remove('loaded');
    fbEl.innerHTML = '♪';
  } else {
    imgEl.classList.remove('loaded');
    imgEl.src = '';
    fbEl.innerHTML = song ? generateThumbnailSVG(song.title) : '♪';
  }

  document.querySelector('#btnPlay i').className = state.isPlaying ? 'fa-solid fa-pause' : 'fa-solid fa-play';

  document.getElementById('btnShuffle').classList.toggle('active', state.isShuffled);

  const repBtn = document.getElementById('btnRepeat');
  repBtn.classList.toggle('active', state.repeatMode > 0);
  const badge = repBtn.querySelector('.repeat-badge');
  if (state.repeatMode === 2) {
    if (!badge) { const b = document.createElement('span'); b.className='repeat-badge'; b.textContent='1'; b.style.cssText='position:absolute;font-size:.5rem;font-weight:800;bottom:2px;right:2px;color:var(--accent)'; repBtn.style.position='relative'; repBtn.appendChild(b); }
    repBtn.title = 'Repeat one';
  } else {
    if (badge) badge.remove();
    repBtn.title = 'Repeat all';
  }

  document.getElementById('timeTotal').textContent = formatTime(state.duration);

  document.querySelectorAll('.song-card').forEach((c) => {
    const isThis = c.dataset.songId === song?.id;
    c.classList.toggle('playing', isThis);
    const btn = c.querySelector('.song-card-play');
    if (btn) btn.innerHTML = (isThis && state.isPlaying)
      ? '<div class="eq-bars"><span></span><span></span><span></span><span></span></div>'
      : '<i class="fa-solid fa-play"></i>';
  });
}

function updateProgressUI(state) {
  state = state || Player.getState();
  const p = (state.progress * 100).toFixed(2) + '%';
  document.getElementById('seekFill').style.width = p;
  document.getElementById('seekThumb').style.left = p;
  document.getElementById('timeCurrent').textContent = formatTime(state.currentTime);
}

function updateVolumeUI(state) {
  state = state || Player.getState();
  document.getElementById('volFill').style.width = (state.volume * 100) + '%';
  const icon = document.querySelector('#btnVolume i');
  if (state.volume === 0) icon.className = 'fa-solid fa-volume-xmark';
  else if (state.volume < 0.35) icon.className = 'fa-solid fa-volume-off';
  else if (state.volume < 0.65) icon.className = 'fa-solid fa-volume-low';
  else icon.className = 'fa-solid fa-volume-high';
}

/* ════════════════════════════════════════════
   AUTH MODAL
   ════════════════════════════════════════════ */

let authMode = 'login';

function bindAuthModal() {
  const modal = document.getElementById('authModal');
  const form = document.getElementById('authForm');

  document.getElementById('authClose').addEventListener('click', closeAuthModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeAuthModal(); });

  document.getElementById('authToggle').addEventListener('click', () => {
    authMode = authMode === 'login' ? 'signup' : 'login';
    updateAuthModalUI();
    setTimeout(() => {
      (authMode === 'signup' ? document.getElementById('authUsername') : document.getElementById('authEmail'))?.focus();
    }, 50);
  });

  document.getElementById('mobileAuthBtn').addEventListener('click', () => {
    if (currentUser) logout(); else openAuthModal();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('authEmail').value.trim();
    const password = document.getElementById('authPassword').value;
    const username = document.getElementById('authUsername').value.trim();
    const errorEl = document.getElementById('authError');
    const submitBtn = document.getElementById('authSubmit');

    errorEl.textContent = '';
    submitBtn.disabled = true;
    submitBtn.textContent = 'Please wait...';

    try {
      const result = authMode === 'login'
        ? await API.login(email, password)
        : await API.signup(email, password, username || undefined);

      /* Handle email confirmation required */
      if (!result.token) {
        errorEl.textContent = result.message || 'Check your email to confirm your account, then log in.';
        submitBtn.disabled = false;
        submitBtn.textContent = authMode === 'login' ? 'Log in' : 'Create account';
        return;
      }

      currentUser = result.user;
      closeAuthModal();
      renderSidebarUser();
      toast(`Welcome${currentUser.username ? ', ' + currentUser.username : ''}!`, 'success');

      if (location.hash.startsWith('#/upload')) route();
    } catch (err) {
      errorEl.textContent = err.message;
      submitBtn.focus();
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = authMode === 'login' ? 'Log in' : 'Create account';
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal.classList.contains('open')) closeAuthModal();
  });
}

function openAuthModal() {
  authMode = 'login';
  updateAuthModalUI();
  document.getElementById('authModal').classList.add('open');
  setTimeout(() => document.getElementById('authEmail').focus(), 150);
}

function closeAuthModal() {
  document.getElementById('authModal').classList.remove('open');
  document.getElementById('authForm').reset();
  document.getElementById('authError').textContent = '';
}

function updateAuthModalUI() {
  const isLogin = authMode === 'login';
  document.getElementById('authTitle').textContent = isLogin ? 'Log in' : 'Create account';
  document.getElementById('authSub').textContent = isLogin ? 'to upload and manage your music' : 'join Resonance and start uploading';
  document.getElementById('usernameField').style.display = isLogin ? 'none' : 'flex';
  document.getElementById('authSubmit').textContent = isLogin ? 'Log in' : 'Create account';
  document.getElementById('authToggleText').textContent = isLogin ? "Don't have an account?" : 'Already have an account?';
  document.getElementById('authToggle').textContent = isLogin ? 'Sign up' : 'Log in';
}

function logout() {
  API.logout();
  currentUser = null;
  renderSidebarUser();
  toast('Logged out', 'info');
  if (location.hash.startsWith('#/upload')) route();
}

/* ════════════════════════════════════════════
   SIDEBAR USER
   ════════════════════════════════════════════ */

function renderSidebarUser() {
  const footer = document.getElementById('sidebarFooter');
  if (currentUser) {
    const initial = (currentUser.username || currentUser.email || '?')[0].toUpperCase();
    footer.innerHTML = `
      <div class="sidebar-user">
        <div class="sidebar-avatar">${initial}</div>
        <div style="min-width:0;flex:1">
          <div class="sidebar-user-name">${escHTML(currentUser.username || currentUser.email)}</div>
          <div class="sidebar-user-email">${escHTML(currentUser.email)}</div>
        </div>
      </div>
      <button class="sidebar-logout" id="logoutBtn"><i class="fa-solid fa-right-from-bracket"></i><span>Log out</span></button>
    `;
    document.getElementById('logoutBtn').addEventListener('click', logout);
  } else {
    footer.innerHTML = `
      <button class="sidebar-login-btn" id="sidebarLoginBtn"><i class="fa-solid fa-right-to-bracket"></i><span>Log in</span></button>
    `;
    document.getElementById('sidebarLoginBtn').addEventListener('click', openAuthModal);
  }
}

/* ════════════════════════════════════════════
   KEYBOARD SHORTCUTS
   ════════════════════════════════════════════ */

function bindKeyboard() {
  document.addEventListener('keydown', (e) => {
    if (['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName)) return;
    if (document.getElementById('authModal').classList.contains('open')) return;

    switch (e.code) {
      case 'Space': e.preventDefault(); Player.togglePlay(); break;
      case 'ArrowRight': e.shiftKey ? Player.next() : Player.seek(Player.getState().progress + 0.02); break;
      case 'ArrowLeft': e.shiftKey ? Player.prev() : Player.seek(Player.getState().progress - 0.02); break;
      case 'ArrowUp': e.preventDefault(); Player.setVolume(Player.getState().volume + 0.05); break;
      case 'ArrowDown': e.preventDefault(); Player.setVolume(Player.getState().volume - 0.05); break;
      case 'KeyS': Player.toggleShuffle(); break;
      case 'KeyR': Player.cycleRepeat(); break;
      case 'Slash': e.preventDefault(); location.hash='#/search'; setTimeout(()=>document.getElementById('searchInput')?.focus(),100); break;
    }
  });
}

/* ════════════════════════════════════════════
   UTILITIES
   ════════════════════════════════════════════ */

function formatTime(sec) {
  if (!sec || !isFinite(sec) || sec < 0) return '0:00';
  return Math.floor(sec / 60) + ':' + String(Math.floor(sec % 60)).padStart(2, '0');
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const k = 1024;
  const s = ['B','KB','MB','GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + s[i];
}

function escHTML(str) {
  if (!str) return '';
  const d = document.createElement('div');
  d.textContent = str;
  return d.innerHTML;
}

function generateThumbnailSVG(title) {
  if (!title) return '<span style="font-size:2rem;opacity:.4">♪</span>';
  let h = 0;
  for (let i = 0; i < title.length; i++) { h = title.charCodeAt(i) + ((h << 5) - h); h = h & h; }
  const h1 = Math.abs(h % 360), h2 = (h1+40)%360, h3 = (h1+180)%360;
  return `<svg width="100%" height="100%" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="g${Math.abs(h)}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:hsl(${h1},55%,30%)"/>
      <stop offset="50%" style="stop-color:hsl(${h2},50%,25%)"/>
      <stop offset="100%" style="stop-color:hsl(${h3},45%,20%)"/>
    </linearGradient></defs>
    <rect width="100" height="100" rx="8" fill="url(#g${Math.abs(h)})"/>
    <text x="50" y="56" text-anchor="middle" font-family="'Space Grotesk',sans-serif" font-size="38" font-weight="700" fill="rgba(255,255,255,0.85)">${escHTML(title.trim()[0].toUpperCase())}</text>
  </svg>`;
}

function skeletonHTML() {
  return `<div class="skeleton-grid">${Array.from({length:8}, () => `
    <div class="skel-card"><div class="skel-thumb"></div><div class="skel-line" style="width:80%"></div><div class="skel-line" style="width:55%"></div></div>
  `).join('')}</div>`;
}

function emptyStateHTML(icon, title, desc, actionText) {
  return `<div class="empty-state">
    <div class="empty-icon"><i class="fa-solid ${icon}"></i></div>
    <div class="empty-title">${title}</div>
    <div class="empty-desc">${desc}</div>
    ${actionText ? `<div class="empty-action"><button class="btn-primary">${actionText}</button></div>` : ''}
  </div>`;
}

function toast(message, type = 'info') {
  const container = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const icons = { success:'fa-check-circle', error:'fa-circle-exclamation', info:'fa-circle-info' };
  el.innerHTML = `<i class="fa-solid ${icons[type]||icons.info}"></i><span>${escHTML(message)}</span>`;
  container.appendChild(el);
  setTimeout(() => { el.classList.add('removing'); el.addEventListener('animationend', () => el.remove()); }, 4000);
}
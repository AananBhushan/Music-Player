/* ── Audio Player Controller ── */
const Player = (() => {
  const audio = new Audio();
  audio.preload = 'metadata';

  let queue = [];
  let currentIndex = -1;
  let currentSong = null;
  let isPlaying = false;
  let isShuffled = false;
  let repeatMode = 0; // 0=off, 1=all, 2=one
  let volume = 0.7;

  audio.volume = volume;

  /* ── State getter ── */
  function getState() {
    const duration = audio.duration || 0;
    const currentTime = audio.currentTime || 0;
    return {
      currentSong,
      isPlaying,
      currentTime,
      duration,
      progress: duration ? currentTime / duration : 0,
      volume,
      isShuffled,
      repeatMode,
      queueIndex: currentIndex,
      queueLength: queue.length,
    };
  }

  /* ── Controls ── */
  function playSong(song, songQueue, index) {
    currentSong = song;
    queue = songQueue || [song];
    currentIndex = index ?? 0;

    audio.src = API.streamUrl(song.id);
    audio.load();

    audio.play().then(() => {
      isPlaying = true;
      emit('change');
    }).catch((err) => {
      console.warn('Autoplay blocked:', err);
      isPlaying = false;
      emit('change');
      toast('Click play to start', 'info');
    });

    emit('change');
    updateGlow(song.title);
  }

  function togglePlay() {
    if (!currentSong) return;
    if (isPlaying) {
      audio.pause();
      isPlaying = false;
    } else {
      audio.play();
      isPlaying = true;
    }
    emit('change');
  }

  function next() {
    if (repeatMode === 2) {
      audio.currentTime = 0;
      audio.play();
      return;
    }
    let idx = isShuffled
      ? Math.floor(Math.random() * queue.length)
      : currentIndex + 1;

    if (idx >= queue.length) {
      if (repeatMode === 1) idx = 0;
      else { isPlaying = false; emit('change'); return; }
    }
    playSong(queue[idx], queue, idx);
  }

  function prev() {
    if (audio.currentTime > 3) { audio.currentTime = 0; return; }
    let idx = currentIndex - 1;
    if (idx < 0) idx = repeatMode === 1 ? queue.length - 1 : 0;
    playSong(queue[idx], queue, idx);
  }

  function seek(fraction) {
    if (audio.duration && isFinite(fraction)) {
      audio.currentTime = Math.max(0, Math.min(fraction, 1)) * audio.duration;
      emit('progress');
    }
  }

  function setVolume(v) {
    volume = Math.max(0, Math.min(1, v));
    audio.volume = volume;
    emit('volume');
  }

  function toggleShuffle() {
    isShuffled = !isShuffled;
    emit('change');
  }

  function cycleRepeat() {
    repeatMode = (repeatMode + 1) % 3;
    emit('change');
  }

  /* ── Events ── */
  const listeners = {};

  function on(event, fn) {
    (listeners[event] = listeners[event] || []).push(fn);
  }

  function emit(event, detail) {
    (listeners[event] || []).forEach((fn) => fn(detail || getState()));
  }

  audio.addEventListener('timeupdate', () => emit('progress'));
  audio.addEventListener('ended', () => next());
  audio.addEventListener('loadedmetadata', () => emit('change'));
  audio.addEventListener('error', () => {
    const err = audio.error;
    let msg = 'Failed to load audio';
    if (err?.message?.includes('no supported source') || err?.code === 4) {
      msg = 'Audio file is missing, corrupted, or the link is broken.';
    } else if (err?.code === 3) {
      msg = 'Network error loading audio.';
    }
    toast(msg, 'error');
    isPlaying = false;
    emit('change');
  });

  /* ── Dynamic background glow ── */
  function updateGlow(title) {
    if (!title) return;
    let hash = 0;
    for (let i = 0; i < title.length; i++) hash = title.charCodeAt(i) + ((hash << 5) - hash);
    const hue = Math.abs(hash % 360);
    document.documentElement.style.setProperty('--song-glow', `hsla(${hue}, 50%, 40%, 0.07)`);
  }

  return {
    getState, playSong, togglePlay, next, prev,
    seek, setVolume, toggleShuffle, cycleRepeat,
    on,
    get currentSong() { return currentSong; },
    get isPlaying() { return isPlaying; },
  };
})();

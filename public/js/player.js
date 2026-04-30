// #public/js/player.js
const Player = (() => {
  const audio = new Audio();
  audio.preload = 'metadata';
  /* CRITICAL: Required to play audio from external domains like Supabase */
  audio.crossOrigin = 'anonymous'; 

  let queue = [];
  let currentIndex = -1;
  let currentSong = null;
  let isPlaying = false;
  let isShuffled = false;
  let repeatMode = 0;
  let volume = 0.7;
  let _prevVol = 0.7;

  audio.volume = volume;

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

  function playSong(song, songQueue, index) {
    currentSong = song;
    queue = songQueue || [song];
    currentIndex = index ?? 0;

    const url = song.file_url;
    
    /* Debug: Log the exact URL so you can see it in browser console */
    console.log('[Player] Attempting to play:', url);

    if (!url) {
      console.error('[Player] No file_url found on song object:', song);
      toast('Song has no audio file attached.', 'error');
      return;
    }

    audio.src = url;
    audio.load();

    audio.play().then(() => {
      isPlaying = true;
      emit('change');
    }).catch((err) => {
      console.warn('[Player] Autoplay blocked or failed:', err.message);
      isPlaying = false;
      emit('change');
      /* Only show toast if it's actually an error, not just browser autoplay policy */
      if (!err.message.includes('play()') && !err.message.includes('user gesture')) {
        toast('Failed to start playback', 'error');
      }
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
  
  /* Advanced Error Handler */
  audio.addEventListener('error', () => {
    const err = audio.error;
    let msg = 'Unknown audio error';
    
    if (!currentSong?.file_url) {
      msg = 'This song has no audio file linked.';
    } else if (err) {
      switch (err.code) {
        case MediaError.MEDIA_ERR_ABORTED:
          msg = 'Audio playback was aborted.';
          break;
        case MediaError.MEDIA_ERR_NETWORK:
          msg = 'Network error: Cannot reach Supabase storage.';
          break;
        case MediaError.MEDIA_ERR_DECODE:
          msg = 'Audio file is corrupted or format is unsupported.';
          break;
        case MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
          msg = 'File missing from storage, or link is broken (404/403).';
          break;
      }
    }

    console.error(`[Player Error] Code: ${err?.code}, Message: ${msg}, URL: ${currentSong?.file_url}`);
    toast(msg, 'error');
    isPlaying = false;
    emit('change');
  });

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
    _prevVol,
  };
})();

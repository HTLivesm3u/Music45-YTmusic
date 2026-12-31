import { YTMUSIC_API_BASE } from '../config/api.js';

/** True when a YouTube Music provider URL is configured for this build. */
export function isYtMusicEnabled() {
  return !!YTMUSIC_API_BASE;
}

export function isYtArtistId(id) {
  return /^UC[\w-]{10,}$/.test(String(id || ''));
}

export function isYtAlbumId(id) {
  return /^MPR[\w-]+$/.test(String(id || ''));
}

export function isYtPlaylistId(id) {
  return /^VL[\w-]{6,}$/.test(String(id || ''));
}

async function ytGet(path, { timeout = 25000, signal } = {}) {
  if (!YTMUSIC_API_BASE) throw new Error('YouTube Music provider is not configured.');
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeout);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const response = await fetch(`${YTMUSIC_API_BASE}/api/v1/ytmusic${path}`, { signal: controller.signal });
    let payload = null;
    try { payload = await response.json(); } catch (_) {}
    if (!response.ok || !payload?.success) {
      const error = new Error(payload?.message || `YouTube Music API ${response.status}`);
      error.status = response.status;
      error.code = payload?.code;
      throw error;
    }
    return payload.data;
  } catch (error) {
    if (error?.name === 'AbortError') {
      const aborted = new Error(timedOut ? 'YouTube Music request timed out.' : 'Request cancelled.');
      aborted.code = timedOut ? 'TIMEOUT' : 'ABORTED';
      throw aborted;
    }
    throw error;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

export const getYtHome = (filter = '') => ytGet(`/home${filter ? `?filter=${encodeURIComponent(filter)}` : ''}`);
export const getYtExplore = () => ytGet('/explore');
export const searchYtMusic = (query, type = '', options = {}) => ytGet(
  `/search?q=${encodeURIComponent(query)}${type ? `&type=${encodeURIComponent(type)}` : ''}`,
  { timeout: 30000, ...options }
);
export const getYtArtist = id => ytGet(`/artist/${encodeURIComponent(id)}`);
export const getYtAlbum = id => ytGet(`/album/${encodeURIComponent(id)}`);
export const getYtPlaylist = (id, continuation = '') => ytGet(`/playlist/${encodeURIComponent(id)}${continuation ? `?continuation=${encodeURIComponent(continuation)}` : ''}`);
export const getYtRelated = id => ytGet(`/related/${encodeURIComponent(id)}`);
export const getYtSuggestions = query => ytGet(`/suggestions?q=${encodeURIComponent(query)}`, { timeout: 12000 });

// YouTube Music streaming data (audio formats, direct URL, expiry).
export const getYtStream = (id, quality = 'auto') => ytGet(
  `/stream/${encodeURIComponent(id)}?quality=${encodeURIComponent(String(quality || 'auto').toLowerCase())}`,
  { timeout: 30000 }
);

// Range-capable audio proxy for the website player. Used as the second playback source.
export function ytStreamProxyUrl(id, quality = 'auto') {
  if (!YTMUSIC_API_BASE || !id) return null;
  const q = String(quality || 'auto').toLowerCase();
  return `${YTMUSIC_API_BASE}/api/v1/ytmusic/stream/${encodeURIComponent(id)}/audio?quality=${encodeURIComponent(q)}`;
}

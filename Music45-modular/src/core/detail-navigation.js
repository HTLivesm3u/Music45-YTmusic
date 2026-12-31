/**
 * Detail views (album, playlist, artist) share one history-driven surface.
 * Every detail is stored in history.state.detail so Back always restores the
 * exact parent view, and renderers can repaint cached content on popstate.
 */
const renderers = new Map();

export function detailKeyOf(detail) {
  if (!detail) return '';
  return `${detail.type}:${detail.id ?? detail.title ?? ''}`;
}

export function registerDetailRenderer(detail, render) {
  if (!detail || typeof render !== 'function') return;
  renderers.set(detailKeyOf(detail), render);
}

export function getDetailRenderer(detail) {
  return detail ? renderers.get(detailKeyOf(detail)) || null : null;
}

export function detailFromState(state) {
  if (!state) return null;
  if (state.detail) return state.detail;
  // Backward compatibility with older history entries.
  if (state.artistView) return { type: 'artist' };
  if (state.albumView) return { type: 'album' };
  return null;
}

/** Shows exactly one detail surface (or none) and syncs body/nav state. */
export function applyDetailView(detail) {
  const albumView = document.getElementById('album-view');
  const artistView = document.getElementById('artist-view');
  const type = detail?.type || null;
  const isAlbumSurface = type === 'album' || type === 'playlist';

  if (albumView) albumView.style.display = isAlbumSurface ? 'flex' : 'none';
  if (artistView) artistView.style.display = type === 'artist' ? 'flex' : 'none';
  document.body.classList.toggle('detail-view-active', !!(isAlbumSurface || type === 'artist'));

  if (!detail) return;
  const prefix = type === 'artist' ? 'artist-' : type === 'playlist' ? 'playlist-' : 'album-';
  const hash = `#${prefix}${encodeURIComponent(detail.id || detail.title || 'detail')}`;
  const stickyTitle = type === 'artist'
    ? document.getElementById('artist-sticky-title')
    : document.getElementById('album-sticky-title');
  if (stickyTitle && detail.title) stickyTitle.textContent = detail.title;
  // Keep the address in sync without adding a new history entry.
  if (location.hash !== hash) {
    history.replaceState(history.state, document.title, `${location.pathname}${location.search}${hash}`);
  }
}

export function showDetailView(type, title, id) {
  const detail = { type, title: title || type, id: id == null ? null : String(id) };
  const prev = history.state || {};
  const tab = prev.tab || document.querySelector('.nav-item.active')?.dataset.tab || 'home';
  const same = prev.detail && prev.detail.type === type && String(prev.detail.id ?? '') === String(detail.id ?? '');

  applyDetailView(detail);

  if (same) {
    history.replaceState({ ...prev, detail }, title || type, location.href);
    return;
  }

  const state = { tab, detail, bannerView: false, lyricsView: false, settingsView: false };
  const prefix = type === 'artist' ? 'artist-' : type === 'playlist' ? 'playlist-' : 'album-';
  history.pushState(
    state,
    title || type,
    `${location.pathname}${location.search}#${prefix}${encodeURIComponent(detail.id || title || 'detail')}`
  );
}

export function backFromDetailView() {
  const state = history.state || {};
  if (state.detail) history.back();
  else applyDetailView(null);
}

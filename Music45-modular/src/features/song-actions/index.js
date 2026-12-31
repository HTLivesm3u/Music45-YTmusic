/** Contextual actions for the currently selected song. */
export function initSongActionsMenu({ onShare, onAlbum, onArtist, onRadio, refreshIcons }) {
  const menu = document.getElementById('song-actions-menu');
  let selectedSong = null;

  function close() {
    if (menu) menu.hidden = true;
  }

  function open(song, anchor) {
    if (!menu || (!song?.id && !song?.ytId)) return;
    selectedSong = song;
    menu.hidden = false;
    const rect = anchor?.getBoundingClientRect?.();
    if (rect) {
      const top = Math.max(12, Math.min(window.innerHeight - 250, rect.top - 190));
      menu.style.top = `${top}px`;
      menu.style.bottom = 'auto';
    } else {
      menu.style.top = 'auto';
      menu.style.bottom = 'calc(110px + env(safe-area-inset-bottom))';
    }
    refreshIcons?.();
  }

  menu?.addEventListener('click', async event => {
    const action = event.target.closest('[data-song-action]')?.dataset.songAction;
    if (!action || !selectedSong) return;
    const song = selectedSong;
    close();
    if (action === 'share') await onShare?.(song);
    if (action === 'album') await onAlbum?.(song);
    if (action === 'artist') await onArtist?.(song);
    if (action === 'radio') await onRadio?.(song);
  });

  document.addEventListener('click', event => {
    if (!event.target.closest('#song-actions-menu,#banner-more-btn,.track-more,.artist-song-more')) close();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') close();
  });

  return { open, close };
}

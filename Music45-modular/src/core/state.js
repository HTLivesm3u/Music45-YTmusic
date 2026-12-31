/** Shared application state container for future feature-module extraction. */
export const appState = {
  queue: [], currentIndex: -1, isPlaying: false,
  quality: localStorage.getItem('qualitySetting') || 'auto',
  shuffle: false, repeat: false
};

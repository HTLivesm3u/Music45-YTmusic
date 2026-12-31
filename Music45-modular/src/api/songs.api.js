import { apiGet } from './http.js';
export const getSong = id => apiGet(`/api/songs?ids=${encodeURIComponent(id)}`);
export const getSongSuggestions = id => apiGet(`/api/songs/${encodeURIComponent(id)}/suggestions`);
export const searchSongs = query => apiGet(`/api/search/songs?query=${encodeURIComponent(query)}`);

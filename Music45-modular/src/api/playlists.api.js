import { apiGet } from './http.js';
export const getPlaylist = (id, page = 1, limit = 20) => apiGet(`/api/playlists?id=${encodeURIComponent(id)}&page=${page}&limit=${limit}`);
export const searchPlaylists = (query, limit = 20) => apiGet(`/api/search/playlists?query=${encodeURIComponent(query)}&limit=${limit}`);

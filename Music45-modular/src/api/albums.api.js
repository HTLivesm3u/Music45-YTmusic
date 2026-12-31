import { apiGet } from './http.js';
export const getAlbum = id => apiGet(`/api/albums?id=${encodeURIComponent(id)}`);
export const searchAlbums = (query, limit = 20) => apiGet(`/api/search/albums?query=${encodeURIComponent(query)}&limit=${limit}`);

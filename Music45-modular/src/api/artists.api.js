import { apiGet } from './http.js';
export const getArtist = id => apiGet(`/api/artists?id=${encodeURIComponent(id)}`);

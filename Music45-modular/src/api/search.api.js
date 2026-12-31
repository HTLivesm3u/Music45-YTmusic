import { apiGet } from './http.js';
export const searchAll = query => apiGet(`/api/search?query=${encodeURIComponent(query)}`);

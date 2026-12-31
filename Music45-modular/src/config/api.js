export const API_BASE = 'https://music45-api.vercel.app';
export const API_VERSION = '/api';

// Standalone YouTube Music discovery/metadata service (youtubei.js).
// Set VITE_YTMUSIC_API_BASE in the build environment. In local dev it defaults to the local service.
// When empty, Music45 keeps using the existing JioSaavn API only.
const ytMusicEnvBase = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_YTMUSIC_API_BASE : '';
export const YTMUSIC_API_BASE = String(
  ytMusicEnvBase || (typeof import.meta !== 'undefined' && import.meta.env?.DEV ? 'http://127.0.0.1:8787' : '')
).replace(/\/+$/, '');

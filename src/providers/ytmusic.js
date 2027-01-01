import { Innertube, Log, Platform, YTMusic } from 'youtubei.js';
import { authConfig } from '../auth.js';
import {
  PROVIDER,
  normalizeAlbumPage,
  normalizeArtistPage,
  normalizeExplore,
  normalizeHome,
  normalizePlaylistPage,
  normalizeRelated,
  normalizeSearchResults,
  normalizeSong,
  normalizeSuggestions
} from '../utils/ytmusic-normalizer.js';

// Parser warnings from youtubei.js are noise for this service. Keep real errors only.
Log.setLevel(Log.Level.ERROR);

// youtubei.js needs a JavaScript evaluator to decipher YouTube stream URLs in Node.js.
// This is the Node evaluator from the youtubei.js documentation.
Platform.shim.eval = async (data, env) => {
  const run = new Function(...Object.keys(env), data.output);
  return run(...Object.values(env));
};

const LANG = process.env.YTMUSIC_LANG || 'en';
const LOCATION = process.env.YTMUSIC_LOCATION || 'IN';
const REQUEST_TIMEOUT_MS = Number(process.env.YTMUSIC_TIMEOUT_MS) || 25000;
const STREAM_TIMEOUT_MS = Number(process.env.YTMUSIC_STREAM_TIMEOUT_MS) || 40000;
const STREAM_HEADERS_TIMEOUT_MS = Number(process.env.YTMUSIC_STREAM_HEADERS_TIMEOUT_MS) || 25000;
const MAX_ATTEMPTS = 2;

const TTL = {
  home: 15 * 60 * 1000,
  explore: 20 * 60 * 1000,
  search: 7 * 60 * 1000,
  artist: 45 * 60 * 1000,
  album: 45 * 60 * 1000,
  playlist: 20 * 60 * 1000,
  related: 30 * 60 * 1000,
  suggestions: 5 * 60 * 1000,
  stream: 15 * 60 * 1000
};

export class YTMusicError extends Error {
  constructor(message, status = 502, code = 'UPSTREAM_ERROR', detail = null) {
    super(message);
    this.name = 'YTMusicError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

const SESSION_ERROR_RE = /sign in|login required|session|expired|unauthorized|logged out|bot check|cookies|visitor data/i;
const RETRYABLE_ERROR_RE = /timed? ?out|timeout|econnreset|etimedout|enotfound|eai_again|socket|network|fetch failed|rate limit|too many requests|429|quota|service unavailable|bad gateway|internal server error|status 5\d\d|http 5\d\d|\b50[0234]\b|no valid url to decipher|player response|signature/i;

function looksLikeSessionError(error) {
  const message = String(error?.message || error || '');
  return SESSION_ERROR_RE.test(message);
}

function looksLikeRetryableError(error) {
  if (looksLikeSessionError(error)) return true;
  const message = String(error?.message || error || '');
  return RETRYABLE_ERROR_RE.test(message);
}

export function mapError(error) {
  if (error instanceof YTMusicError) return error;
  const message = String(error?.message || error || '');
  if (/invalid (artist|album|playlist) id|invalid id/i.test(message)) {
    return new YTMusicError('Invalid YouTube Music id.', 400, 'INVALID_ID');
  }
  if (/unknown filter|invalid filter/i.test(message)) {
    return new YTMusicError(message, 400, 'INVALID_FILTER');
  }
  if (/not found|does not exist|unavailable|no contents found|target tab did not have any content|did not contain any contents|cannot retrieve more items/i.test(message)) {
    return new YTMusicError('YouTube Music content is not available for this id.', 404, 'NOT_FOUND');
  }
  if (/unplayable|login required|streaming data not available|no matching formats|no valid url|not playable|video is unavailable|this video is unavailable/i.test(message)) {
    return new YTMusicError('This song cannot be streamed from YouTube Music.', 404, 'NOT_PLAYABLE');
  }
  if (/timed? ?out|timeout/i.test(message)) {
    return new YTMusicError('YouTube Music request timed out.', 504, 'TIMEOUT');
  }
  if (/rate|quota|429|too many requests/i.test(message)) {
    return new YTMusicError('YouTube Music rate limit reached. Try again later.', 429, 'RATE_LIMITED');
  }
  if (/player|decipher|evaluation|player script/i.test(message)) {
    return new YTMusicError('Could not decipher the YouTube Music stream URL.', 502, 'STREAM_FAILED', message || null);
  }
  return new YTMusicError('Unable to fetch data from YouTube Music.', 502, 'UPSTREAM_ERROR', message || null);
}

// Reusable discovery session. Created once and shared by every request.
// retrieve_player is off for discovery; audio streaming uses a second client below.
let client = null;
let clientPromise = null;

async function createClient() {
  return withTimeout(Innertube.create({
    lang: LANG,
    location: LOCATION,
    retrieve_player: false
  }));
}

async function getClient(forceNew = false) {
  if (forceNew) {
    client = null;
    clientPromise = null;
  }
  if (client) return client;
  if (!clientPromise) {
    clientPromise = createClient()
      .then((instance) => {
        client = instance;
        return instance;
      })
      .catch((error) => {
        clientPromise = null;
        client = null;
        throw error;
      });
  }
  return clientPromise;
}

function withTimeout(promise, ms = REQUEST_TIMEOUT_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('YouTube Music request timed out.')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Run a task with the shared client.
 * Transient failures and expired sessions are retried once with a fresh client.
 */
async function withClient(task) {
  let lastError;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    try {
      const yt = await getClient(attempt > 0);
      return await withTimeout(task(yt));
    } catch (error) {
      lastError = error;
      const canRetry = attempt + 1 < MAX_ATTEMPTS && looksLikeRetryableError(error);
      if (!canRetry) throw error;
      await delay(250 + Math.round(Math.random() * 250));
    }
  }
  throw lastError;
}

// Small in-memory cache with in-flight request sharing.
const cache = new Map();
const inFlight = new Map();
const MAX_CACHE_ENTRIES = 400;

function pruneCache() {
  if (cache.size <= MAX_CACHE_ENTRIES) return;
  const now = Date.now();
  for (const [key, entry] of cache) {
    if (entry.expires <= now) cache.delete(key);
  }
  while (cache.size > MAX_CACHE_ENTRIES) {
    const firstKey = cache.keys().next().value;
    cache.delete(firstKey);
  }
}

function cached(key, ttl, task) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expires > now) return Promise.resolve(hit.value);
  if (inFlight.has(key)) return inFlight.get(key);
  const promise = Promise.resolve()
    .then(task)
    .then((value) => {
      cache.set(key, { value, expires: Date.now() + ttl });
      pruneCache();
      return value;
    })
    .finally(() => {
      inFlight.delete(key);
    });
  inFlight.set(key, promise);
  return promise;
}

function requireQuery(value, name = 'q') {
  const query = String(value ?? '').trim();
  if (!query) throw new YTMusicError(`Missing required query parameter: ${name}.`, 400, 'INVALID_QUERY');
  if (query.length > 120) throw new YTMusicError('Query is too long.', 400, 'INVALID_QUERY');
  return query;
}

function validateVideoId(id) {
  const value = String(id || '').trim();
  if (!/^[\w-]{6,24}$/.test(value)) {
    throw new YTMusicError('Invalid YouTube Music song id.', 400, 'INVALID_ID');
  }
  return value;
}

function validateStreamVideoId(id) {
  const value = String(id || '').trim();
  if (!/^[\w-]{11}$/.test(value)) {
    throw new YTMusicError('Invalid YouTube Music song id.', 400, 'INVALID_ID');
  }
  return value;
}

function validateArtistId(id) {
  const value = String(id || '').trim();
  if (!/^(UC[\w-]{10,}|FEmusic_library_privately_owned_artist[\w-]*)$/.test(value)) {
    throw new YTMusicError('Invalid YouTube Music artist id.', 400, 'INVALID_ID');
  }
  return value;
}

function validateAlbumId(id) {
  const value = String(id || '').trim();
  if (!/^(MPR[\w-]+|FEmusic_library_privately_owned_release[\w-]*)$/.test(value)) {
    throw new YTMusicError('Invalid YouTube Music album id.', 400, 'INVALID_ID');
  }
  return value;
}

function normalizePlaylistId(id) {
  let value = String(id || '').trim();
  if (!value) throw new YTMusicError('Invalid YouTube Music playlist id.', 400, 'INVALID_ID');
  if (!value.startsWith('VL')) value = `VL${value}`;
  if (!/^VL[\w-]{6,}$/.test(value)) {
    throw new YTMusicError('Invalid YouTube Music playlist id.', 400, 'INVALID_ID');
  }
  return value;
}

/** Continuation token of the next playlist page, from the library's parsed items. */
function playlistContinuationToken(playlist) {
  const items = Array.isArray(playlist?.items) ? playlist.items : [];
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const node = items[index];
    if (node?.type !== 'ContinuationItem') continue;
    const token = node?.endpoint?.payload?.token || node?.endpoint?.payload?.continuation || null;
    if (token) return token;
  }
  return null;
}

// ----- Public provider functions -----

export function getHome(filter = '') {
  const wanted = String(filter || '').trim();
  const key = `home:${wanted.toLowerCase()}`;
  return cached(key, TTL.home, () => withClient(async (yt) => {
    const feed = await yt.music.getHomeFeed();
    if (wanted) {
      const filters = Array.isArray(feed.filters) ? feed.filters : [];
      const match = filters.find((name) => name.toLowerCase() === wanted.toLowerCase());
      if (!match) {
        throw new YTMusicError(
          `Unknown home filter. Available filters: ${filters.join(', ') || 'none'}.`,
          400,
          'INVALID_FILTER'
        );
      }
      const filtered = await feed.applyFilter(match);
      return normalizeHome(filtered, null);
    }
    let continuationFeed = null;
    if (feed.has_continuation) {
      try {
        continuationFeed = await feed.getContinuation();
      } catch (error) {
        // The first page is still valid if the next page fails.
        continuationFeed = null;
      }
    }
    return normalizeHome(feed, continuationFeed);
  }));
}

export function getExplore() {
  return cached('explore', TTL.explore, () => withClient(async (yt) => {
    const explore = await yt.music.getExplore();
    return normalizeExplore(explore);
  }));
}

const SEARCH_FIELDS = { song: 'songs', artist: 'artists', album: 'albums', playlist: 'playlists' };
const SEARCH_TYPES = ['song', 'artist', 'album', 'playlist'];

function emptySearchData(query) {
  return { provider: PROVIDER, query, songs: [], artists: [], albums: [], playlists: [] };
}

export function search(queryInput, type = '') {
  const query = requireQuery(queryInput);
  const wantedType = String(type || '').trim().toLowerCase();
  if (wantedType && !SEARCH_TYPES.includes(wantedType)) {
    throw new YTMusicError(`Unsupported search type. Use one of: ${SEARCH_TYPES.join(', ')}.`, 400, 'INVALID_TYPE');
  }
  const key = `search:${wantedType || 'all'}:${query.toLowerCase()}`;
  return cached(key, TTL.search, () => withClient(async (yt) => {
    const data = emptySearchData(query);

    if (wantedType) {
      const result = await yt.music.search(query, { type: wantedType });
      const categorized = normalizeSearchResults(result.contents);
      data[SEARCH_FIELDS[wantedType]] = categorized[SEARCH_FIELDS[wantedType]];
      return data;
    }

    // One unfiltered YTMusic search returns songs, artists, albums and playlists together.
    // The top result arrives as a MusicCardShelf; the rest arrive as item sections.
    const result = await yt.music.search(query);
    const categorized = normalizeSearchResults(result.contents);
    data.songs = categorized.songs;
    data.artists = categorized.artists;
    data.albums = categorized.albums;
    data.playlists = categorized.playlists;
    return data;
  }));
}

export function getArtist(idInput) {
  const id = validateArtistId(idInput);
  return cached(`artist:${id}`, TTL.artist, () => withClient(async (yt) => {
    const artist = await yt.music.getArtist(id);
    let topSongs = null;
    try {
      topSongs = await artist.getAllSongs();
    } catch (error) {
      topSongs = null;
    }
    return { id, ...normalizeArtistPage(artist, topSongs) };
  }));
}

export function getAlbum(idInput) {
  const id = validateAlbumId(idInput);
  return cached(`album:${id}`, TTL.album, () => withClient(async (yt) => {
    const album = await yt.music.getAlbum(id);
    return normalizeAlbumPage(album, id);
  }));
}

export function getPlaylist(idInput, continuationInput = '') {
  const id = normalizePlaylistId(idInput);
  const continuation = String(continuationInput || '').trim();
  const key = continuation ? `playlist:${id}:cont:${continuation.slice(-40)}` : `playlist:${id}`;
  return cached(key, TTL.playlist, () => withClient(async (yt) => {
    if (continuation) {
      const raw = await yt.actions.execute('/browse', { client: 'YTMUSIC', continuation });
      const playlist = new YTMusic.Playlist(raw, yt.actions);
      const next = playlistContinuationToken(playlist);
      return {
        provider: PROVIDER,
        id,
        tracks: (playlist.items || []).map((node) => normalizeSong(node)).filter(Boolean),
        hasMore: !!next,
        continuation: next
      };
    }
    const playlist = await yt.music.getPlaylist(id);
    const next = playlistContinuationToken(playlist);
    return normalizePlaylistPage(playlist, id, next);
  }));
}

export function getRelated(idInput) {
  const id = validateVideoId(idInput);
  return cached(`related:${id}`, TTL.related, () => withClient(async (yt) => {
    const related = await yt.music.getRelated(id);
    return normalizeRelated(related, id);
  }));
}

export function getSuggestions(queryInput) {
  const query = requireQuery(queryInput);
  return cached(`suggestions:${query.toLowerCase()}`, TTL.suggestions, () => withClient(async (yt) => {
    const sections = await yt.music.getSearchSuggestions(query);
    return { provider: PROVIDER, query, suggestions: normalizeSuggestions(sections) };
  }));
}

// ----- YouTube Music audio streaming (IStreamingData) -----
// The discovery client uses retrieve_player:false. Deciphering audio URLs needs the
// player, so streaming uses a second lazy client with the default player enabled.
let streamClient = null;
let streamClientPromise = null;
// No-player fallback client. The iOS client returns direct audio URLs, so it works
// on hosts where the YouTube player script cannot be loaded or evaluated.
let fallbackClient = null;
let fallbackClientPromise = null;

async function createStreamClient() {
  return withTimeout(Innertube.create({
    lang: LANG,
    location: LOCATION
  }), STREAM_TIMEOUT_MS);
}

async function createFallbackClient() {
  return withTimeout(Innertube.create({
    lang: LANG,
    location: LOCATION,
    retrieve_player: false
  }), STREAM_TIMEOUT_MS);
}

async function getFallbackClient(forceNew = false) {
  if (forceNew) {
    fallbackClient = null;
    fallbackClientPromise = null;
  }
  if (fallbackClient) return fallbackClient;
  if (!fallbackClientPromise) {
    fallbackClientPromise = createFallbackClient()
      .then((instance) => {
        fallbackClient = instance;
        return instance;
      })
      .catch((error) => {
        fallbackClientPromise = null;
        fallbackClient = null;
        throw error;
      });
  }
  return fallbackClientPromise;
}

async function withFallbackClient(task) {
  let lastError;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    try {
      const yt = await getFallbackClient(attempt > 0);
      return await withTimeout(task(yt), STREAM_TIMEOUT_MS);
    } catch (error) {
      lastError = error;
      const canRetry = attempt + 1 < MAX_ATTEMPTS && looksLikeRetryableError(error);
      if (!canRetry) throw error;
      await delay(250 + Math.round(Math.random() * 250));
    }
  }
  throw lastError;
}

async function getStreamClient(forceNew = false) {
  if (forceNew) {
    streamClient = null;
    streamClientPromise = null;
  }
  if (streamClient) return streamClient;
  if (!streamClientPromise) {
    streamClientPromise = createStreamClient()
      .then((instance) => {
        streamClient = instance;
        return instance;
      })
      .catch((error) => {
        streamClientPromise = null;
        streamClient = null;
        throw error;
      });
  }
  return streamClientPromise;
}

async function withStreamClient(task) {
  let lastError;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    try {
      const yt = await getStreamClient(attempt > 0);
      return await withTimeout(task(yt), STREAM_TIMEOUT_MS);
    } catch (error) {
      lastError = error;
      const canRetry = attempt + 1 < MAX_ATTEMPTS && looksLikeRetryableError(error);
      if (!canRetry) throw error;
      await delay(250 + Math.round(Math.random() * 250));
    }
  }
  throw lastError;
}

const STREAM_QUALITIES = ['auto', 'high', 'medium', 'low', 'less_low'];

function normalizeStreamQuality(value) {
  const wanted = String(value || 'auto').trim().toLowerCase().replace(/[\s-]+/g, '_');
  const quality = wanted === 'best' ? 'auto' : wanted;
  if (!STREAM_QUALITIES.includes(quality)) {
    throw new YTMusicError(`Unsupported stream quality. Use one of: ${STREAM_QUALITIES.join(', ')}.`, 400, 'INVALID_QUALITY');
  }
  return quality;
}

/**
 * Choose an audio-only format from IStreamingData. Prefer MP4/AAC for broad
 * browser support. Formats without a url or cipher cannot be played and are skipped.
 */
function pickAudioFormat(formats, quality) {
  const audio = formats.filter((format) => format.has_audio && !format.has_video && !format.has_text);
  if (!audio.length) {
    throw new YTMusicError('No audio stream is available for this song.', 404, 'NOT_PLAYABLE');
  }
  const playable = audio.filter((format) => format.url || format.signature_cipher || format.cipher);
  if (!playable.length) {
    throw new YTMusicError('YouTube Music returned streaming data without playable audio URLs.', 502, 'STREAM_FAILED');
  }
  const mp4 = playable.filter((format) => /audio\/mp4/i.test(format.mime_type || ''));
  const pool = (mp4.length ? mp4 : playable).slice().sort((a, b) => (a.bitrate || 0) - (b.bitrate || 0));
  if (quality === 'less_low') return pool[0];
  if (quality === 'low') {
    return pool.find((format) => format.bitrate >= 70000 && format.bitrate <= 110000) || pool[0];
  }
  if (quality === 'medium') {
    return pool.find((format) => format.bitrate >= 110000 && format.bitrate <= 170000) || pool[pool.length - 1];
  }
  return pool[pool.length - 1];
}

function assertPlayable(info) {
  const status = info?.playability_status?.status;
  if (!status || status === 'OK') return;
  const reason = String(info.playability_status?.reason || status);
  // Keep the YouTube reason as detail so a failed stream can be diagnosed.
  if (status === 'ERROR' && /not found|unavailable|removed/i.test(reason)) {
    throw new YTMusicError('This song is not playable on YouTube Music.', 404, 'NOT_PLAYABLE', `${status}: ${reason}`);
  }
  if (/age|sign in|login|member|private|premium|bot/i.test(reason)) {
    throw new YTMusicError('This song needs a YouTube sign-in and cannot be streamed.', 403, 'NOT_PLAYABLE', `${status}: ${reason}`);
  }
  throw new YTMusicError('This song is not playable on YouTube Music.', 404, 'NOT_PLAYABLE', `${status}: ${reason}`);
}

function collectAudioFormats(streaming) {
  return [
    ...(Array.isArray(streaming.adaptive_formats) ? streaming.adaptive_formats : []),
    ...(Array.isArray(streaming.formats) ? streaming.formats : [])
  ];
}

function buildStreamResult({ id, quality, chosen, formats, streaming, url, client }) {
  const expires = streaming.expires instanceof Date ? streaming.expires.toISOString() : null;
  return {
    provider: PROVIDER,
    source: 'youtube_music',
    client,
    id,
    quality,
    itag: chosen.itag,
    mimeType: chosen.mime_type || null,
    bitrate: chosen.bitrate || null,
    audioQuality: chosen.audio_quality || null,
    contentLength: chosen.content_length || null,
    durationMs: chosen.approx_duration_ms || null,
    expiresAt: expires,
    url,
    proxyPath: `/api/v1/ytmusic/stream/${encodeURIComponent(id)}/audio?quality=${encodeURIComponent(quality)}`,
    formats: formats
      .filter((format) => format.has_audio && !format.has_video && !format.has_text)
      .map((format) => ({
        itag: format.itag,
        mimeType: format.mime_type || null,
        bitrate: format.bitrate || null,
        audioQuality: format.audio_quality || null,
        contentLength: format.content_length || null
      }))
  };
}

/** Primary path: YouTube Music client (YTMUSIC / WEB_REMIX) with IStreamingData. */
async function getYtMusicStreamInfo(id, quality, authedClient = null) {
  const task = async (yt) => {
    // Music.getInfo() returns TrackInfo with IStreamingData for the YTMUSIC client.
    // getBasicInfo with the WEB client returns formats without url/cipher, which
    // is why decipher fails with "No valid URL to decipher".
    let info;
    try {
      info = await yt.music.getInfo(id);
      assertPlayable(info);
    } catch (error) {
      if (error instanceof YTMusicError) throw error;
      if (/unavailable|unplayable|not available/i.test(String(error?.message || ''))) {
        throw new YTMusicError('This song is not playable on YouTube Music.', 404, 'NOT_PLAYABLE');
      }
      throw error;
    }
    let streaming = info.streaming_data;
    // Some responses have no streaming data. The YTMusic basic info call uses the
    // same WEB_REMIX client and returns IStreamingData.
    if (!streaming) {
      info = await yt.getBasicInfo(id, { client: 'YTMUSIC' });
      assertPlayable(info);
      streaming = info.streaming_data;
    }
    if (!streaming) {
      throw new YTMusicError('YouTube Music did not return streaming data.', 404, 'NOT_PLAYABLE');
    }
    const formats = collectAudioFormats(streaming);
    const chosen = pickAudioFormat(formats, quality);
    const url = chosen.url || await chosen.decipher(yt.session.player);
    if (!url) {
      throw new YTMusicError('YouTube Music did not return a playable stream URL.', 502, 'STREAM_FAILED');
    }
    return buildStreamResult({ id, quality, chosen, formats, streaming, url, client: 'YTMUSIC' });
  };
  return authedClient ? withTimeout(task(authedClient), STREAM_TIMEOUT_MS) : withStreamClient(task);
}

/**
 * Fallback path: iOS InnerTube client. It returns direct audio URLs that need no
 * player script, so streaming still works where player loading or evaluation fails
 * (for example on serverless hosts).
 */
export async function getIosStreamInfo(id, quality, authedClient = null) {
  const task = async (yt) => {
    const info = await yt.getBasicInfo(id, { client: 'IOS' });
    assertPlayable(info);
    const streaming = info.streaming_data;
    if (!streaming) {
      throw new YTMusicError('YouTube Music did not return streaming data.', 404, 'NOT_PLAYABLE');
    }
    const formats = collectAudioFormats(streaming);
    const chosen = pickAudioFormat(formats, quality);
    const url = chosen.url;
    if (!url) {
      throw new YTMusicError('YouTube Music did not return a playable stream URL.', 502, 'STREAM_FAILED');
    }
    return buildStreamResult({ id, quality, chosen, formats, streaming, url, client: 'IOS' });
  };
  return authedClient ? withTimeout(task(authedClient), STREAM_TIMEOUT_MS) : withFallbackClient(task);
}

/**
 * visionOS InnerTube client. It returns direct audio URLs (no cipher, no player
 * script) and does not need a PoToken for audio formats. This is the first
 * streaming path because it works from datacenter IPs where the iOS client gets
 * "Sign in to confirm you're not a bot".
 */
export async function getVisionOsStreamInfo(id, quality, authedClient = null) {
  const task = async (yt) => {
    const info = await yt.getBasicInfo(id, { client: 'VISIONOS' });
    assertPlayable(info);
    const streaming = info.streaming_data;
    if (!streaming) {
      throw new YTMusicError('YouTube Music did not return streaming data.', 404, 'NOT_PLAYABLE');
    }
    const formats = collectAudioFormats(streaming);
    const chosen = pickAudioFormat(formats, quality);
    const url = chosen.url;
    if (!url) {
      throw new YTMusicError('YouTube Music did not return a playable stream URL.', 502, 'STREAM_FAILED');
    }
    return buildStreamResult({ id, quality, chosen, formats, streaming, url, client: 'VISIONOS' });
  };
  return authedClient ? withTimeout(task(authedClient), STREAM_TIMEOUT_MS) : withFallbackClient(task);
}

// Raw InnerTube player clients used when youtubei.js player requests get a bot
// check or HTTP 403 from the host IP. The ANDROID app version below is the one
// the VideoYouTube/Kodi plugin and Mornye sources use; it gives plain audio URLs
// without a PoToken. The host youtubei.googleapis.com is the one the mobile apps
// use and can answer when www.youtube.com refuses a flagged IP.
const RAW_PLAYER_CLIENTS = [
  {
    name: 'ANDROID_20.10.38',
    headerName: '3',
    params: '2AMB',
    ua: 'com.google.android.youtube/20.10.38 (Linux; U; Android 15) gzip',
    client: {
      clientName: 'ANDROID',
      clientVersion: '20.10.38',
      androidSdkVersion: 32,
      osName: 'Android',
      osVersion: '15'
    }
  },
  {
    name: 'IOS_20.20.7',
    headerName: '5',
    params: '2AMB',
    ua: 'com.google.ios.youtube/20.20.7 (iPhone16,2; U; CPU iOS 18_5_0 like Mac OS X;)',
    client: {
      clientName: 'IOS',
      clientVersion: '20.20.7',
      deviceMake: 'Apple',
      deviceModel: 'iPhone16,2',
      osName: 'iPhone',
      osVersion: '18.5.0.22F76'
    }
  }
];

const RAW_PLAYER_HOSTS = [
  'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
  'https://youtubei.googleapis.com/youtubei/v1/player?prettyPrint=false'
];

function rawFormatToPlayable(format) {
  const mime = String(format.mimeType || '');
  return {
    itag: Number(format.itag),
    mime_type: mime,
    bitrate: Number(format.averageBitrate || format.bitrate || 0),
    audio_quality: format.audioQuality || null,
    content_length: format.contentLength ? Number(format.contentLength) : null,
    approx_duration_ms: format.approxDurationMs ? Number(format.approxDurationMs) : null,
    url: format.url,
    has_audio: mime.startsWith('audio/'),
    has_video: mime.startsWith('video/'),
    has_text: false
  };
}

async function requestRawPlayer(videoId, client, host) {
  const body = {
    videoId,
    contentCheckOk: true,
    racyCheckOk: true,
    playbackContext: { contentPlaybackContext: { html5Preference: 'HTML5_PREF_WANTS' } },
    context: {
      client: { ...client.client, hl: LANG, gl: LOCATION, userAgent: client.ua },
      user: { lockedSafetyMode: false },
      request: { useSsl: true }
    }
  };
  if (client.params) body.params = client.params;
  const res = await fetch(host, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': client.ua,
      Origin: 'https://www.youtube.com',
      'X-YouTube-Client-Name': client.headerName,
      'X-YouTube-Client-Version': client.client.clientVersion
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(STREAM_TIMEOUT_MS)
  });
  if (!res.ok) {
    const error = new Error(`HTTP ${res.status}`);
    try { await res.body?.cancel(); } catch (_) {}
    throw error;
  }
  return res.json();
}

/**
 * Raw InnerTube player fallback: tries old app clients on both YouTube hosts.
 * Returns plain audio URLs, so it needs no player script or decipher step.
 */
export async function getRawStreamInfo(id, quality) {
  let lastError = null;
  for (const host of RAW_PLAYER_HOSTS) {
    for (const client of RAW_PLAYER_CLIENTS) {
      let data;
      try {
        data = await requestRawPlayer(id, client, host);
      } catch (error) {
        lastError = new YTMusicError(
          `YouTube Music request failed (${error?.message || 'unknown'}).`,
          502,
          'STREAM_FAILED',
          `${client.name}: ${error?.message || 'unknown'}`
        );
        continue;
      }
      const status = data?.playabilityStatus?.status;
      if (status && status !== 'OK') {
        const reason = String(data.playabilityStatus?.reason || status);
        lastError = new YTMusicError(
          'This song is not playable on YouTube Music.',
          404,
          'NOT_PLAYABLE',
          `${client.name}: ${status}: ${reason}`
        );
        continue;
      }
      const streaming = data?.streamingData;
      const formats = (Array.isArray(streaming?.adaptiveFormats) ? streaming.adaptiveFormats : [])
        .filter((format) => format?.url && String(format.mimeType || '').startsWith('audio/'))
        .map(rawFormatToPlayable);
      if (!formats.length) {
        lastError = new YTMusicError(
          'YouTube Music did not return streaming data.',
          404,
          'NOT_PLAYABLE',
          `${client.name}: no audio formats`
        );
        continue;
      }
      const chosen = pickAudioFormat(formats, quality);
      const expiresIn = Number(streaming?.expiresInSeconds);
      const streamingMeta = {
        expires: expiresIn > 0 ? new Date(Date.now() + expiresIn * 1000) : null
      };
      return buildStreamResult({ id, quality, chosen, formats, streaming: streamingMeta, url: chosen.url, client: client.name });
    }
  }
  throw lastError || new YTMusicError('YouTube Music did not return streaming data.', 404, 'NOT_PLAYABLE');
}

/**
 * YouTube TV (TVHTML5_SIMPLY) client. Per the youtubei.js docs, OAuth sign-in now
 * works only with the TV InnerTube client. This is the signed-in streaming path
 * for songs that need a YouTube account (for example on datacenter IPs where
 * YouTube asks anonymous clients to sign in). TV formats use a cipher, so the
 * URL is deciphered with the session player.
 */
export async function getTvStreamInfo(id, quality, authedClient = null) {
  const task = async (yt) => {
    const info = await yt.getBasicInfo(id, { client: 'TV_SIMPLY' });
    assertPlayable(info);
    const streaming = info.streaming_data;
    if (!streaming) {
      throw new YTMusicError('YouTube Music did not return streaming data.', 404, 'NOT_PLAYABLE');
    }
    const formats = collectAudioFormats(streaming);
    const chosen = pickAudioFormat(formats, quality);
    let url = chosen.url;
    if (!url && (chosen.signature_cipher || chosen.cipher)) {
      url = await chosen.decipher(yt.session.player);
    }
    if (!url) {
      throw new YTMusicError('YouTube Music did not return a playable stream URL.', 502, 'STREAM_FAILED');
    }
    return buildStreamResult({ id, quality, chosen, formats, streaming, url, client: 'TV_SIMPLY' });
  };
  return authedClient ? withTimeout(task(authedClient), STREAM_TIMEOUT_MS) : withStreamClient(task);
}

// Signed-in YouTube Music sessions, one per account. When the browser sends a
// Google account token, the service signs a YouTube Music session in with that
// account. YouTube then allows streams that need an account (sign-in-gated or
// age-restricted songs). Tokens are refreshed with the website's Google client
// credentials (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).
const authedClients = new Map();
const MAX_AUTHED_CLIENTS = 8;

function authedClientKey(auth) {
  const refresh = String(auth?.rt || '');
  return `${auth?.email || auth?.sub || 'user'}:${refresh ? refresh.slice(-12) : 'nort'}`;
}

async function getAuthedClient(auth) {
  if (!auth?.at || !auth?.rt) return null;
  const key = authedClientKey(auth);
  const hit = authedClients.get(key);
  if (hit) return hit;
  // retrieve_player stays on: TV formats use a cipher and need the player script.
  const yt = await withTimeout(Innertube.create({
    lang: LANG,
    location: LOCATION
  }), STREAM_TIMEOUT_MS);
  const tokens = {
    access_token: auth.at,
    refresh_token: auth.rt,
    expiry_date: new Date(Number(auth.atExp) || Date.now()).toISOString()
  };
  const cfg = authConfig();
  if (cfg.clientId && cfg.clientSecret) {
    tokens.client = { client_id: cfg.clientId, client_secret: cfg.clientSecret };
  }
  await yt.session.signIn(tokens);
  authedClients.set(key, yt);
  while (authedClients.size > MAX_AUTHED_CLIENTS) {
    authedClients.delete(authedClients.keys().next().value);
  }
  return yt;
}

function streamCacheKey(id, quality, auth) {
  const who = auth?.email || auth?.sub || '';
  return `stream:${id}:${quality}:${who ? `u:${who}` : 'anon'}`;
}

/** Get deciphered YouTube Music streaming data for one song. */
export async function getStreamInfo(idInput, qualityInput = 'auto', forceFresh = false, auth = null) {
  const id = validateStreamVideoId(idInput);
  const quality = normalizeStreamQuality(qualityInput);
  const key = streamCacheKey(id, quality, auth);
  if (forceFresh) cache.delete(key);
  return cached(key, TTL.stream, async () => {
    // visionOS first: it returns plain audio URLs and no PoToken, so it works
    // from datacenter IPs where the iOS client gets a bot check. It uses an
    // anonymous session, so an OAuth token cannot cause a 403 here.
    let primaryError = null;
    try {
      const result = await getVisionOsStreamInfo(id, quality);
      if (auth?.at || auth?.rt) result.signedIn = false;
      return result;
    } catch (error) {
      primaryError = error;
    }
    // Raw app client next: it gives plain audio URLs and often passes where the
    // youtubei.js clients get a bot check or HTTP 403 on a flagged server IP.
    let rawError = null;
    try {
      const result = await getRawStreamInfo(id, quality);
      if (auth?.at || auth?.rt) result.signedIn = false;
      return result;
    } catch (error) {
      rawError = error;
    }
    // Signed-in path when the browser sent a Google account token.
    let authedError = null;
    if (auth?.at && auth?.rt) {
      try {
        const authedClient = await getAuthedClient(auth);
        if (authedClient) {
          // OAuth is accepted by the TV client. Try TV first, then the other
          // clients in case YouTube accepts the token there too.
          const signedInAttempts = [
            () => getTvStreamInfo(id, quality, authedClient),
            () => getIosStreamInfo(id, quality, authedClient),
            () => getYtMusicStreamInfo(id, quality, authedClient)
          ];
          for (const attempt of signedInAttempts) {
            try {
              const result = await attempt();
              result.signedIn = true;
              return result;
            } catch (error) {
              authedError = error;
            }
          }
        }
      } catch (error) {
        // Token rejected or expired. Use the anonymous clients below.
        authedError = error;
      }
    }
    // iOS next: its URLs have no n parameter and serve the full song. YTMUSIC URLs
    // contain n and YouTube limits unverified requests to the first 1 MB, which
    // stops playback after a few seconds. Keep YTMUSIC as a fallback.
    try {
      const result = await getIosStreamInfo(id, quality);
      if (authedError) result.signedIn = false;
      return result;
    } catch (error) {
      primaryError = primaryError || error;
    }
    try {
      return await getYtMusicStreamInfo(id, quality);
    } catch (error) {
      const finalError = mapError(primaryError || error);
      const reasons = [];
      if (primaryError?.detail || primaryError?.message) {
        reasons.push(`visionos: ${primaryError.detail || primaryError.message}`);
      }
      if (rawError) {
        reasons.push(`raw: ${rawError.detail || rawError.message || 'unknown'}`);
      }
      if (authedError) {
        reasons.push(`signed-in: ${authedError.detail || authedError.message || 'unknown'}`);
      }
      if (reasons.length) {
        finalError.detail = finalError.detail
          ? `${finalError.detail} | ${reasons.join(' | ')}`
          : reasons.join(' | ');
      }
      throw finalError;
    }
  });
}

/**
 * Open the upstream audio response for proxying. Retries once with fresh streaming
 * data when YouTube rejects an expired or stale URL. Supports HTTP Range requests.
 */
export async function openAudioStream(idInput, { range = '', quality = 'auto', signal, auth = null } = {}) {
  const id = validateStreamVideoId(idInput);
  const wantedQuality = normalizeStreamQuality(quality);
  const cacheKey = streamCacheKey(id, wantedQuality, auth);
  let lastStatus = 0;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const info = await getStreamInfo(id, wantedQuality, attempt > 0, auth);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('YouTube stream request timed out.')), STREAM_HEADERS_TIMEOUT_MS);
    let onAbort = null;
    if (signal) {
      onAbort = () => controller.abort(signal.reason);
      if (signal.aborted) controller.abort(signal.reason);
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    let opened = false;
    try {
      const headers = {};
      if (range) headers.Range = range;
      const upstream = await fetch(info.url, { headers, signal: controller.signal, redirect: 'follow' });
      if (upstream.ok || upstream.status === 206) {
        opened = true;
        const cleanup = () => {
          if (onAbort && signal) signal.removeEventListener('abort', onAbort);
          try { controller.abort(); } catch (_) {}
        };
        return { upstream, info, cleanup };
      }
      lastStatus = upstream.status;
      try { await upstream.body?.cancel(); } catch (_) {}
      if (attempt === 0 && (upstream.status === 403 || upstream.status === 410)) {
        cache.delete(cacheKey);
        continue;
      }
      throw new YTMusicError(`YouTube stream request failed (${upstream.status}).`, 502, 'STREAM_FAILED');
    } catch (error) {
      if (error instanceof YTMusicError) throw error;
      if (signal?.aborted) {
        throw new YTMusicError('Stream request cancelled.', 499, 'ABORTED');
      }
      throw mapError(error);
    } finally {
      clearTimeout(timer);
      if (!opened && onAbort && signal) signal.removeEventListener('abort', onAbort);
    }
  }
  throw new YTMusicError(`YouTube stream request failed (${lastStatus || 'unknown'}).`, 502, 'STREAM_FAILED');
}

export async function healthCheck() {
  let started = false;
  const startedAt = Date.now();
  try {
    await getClient();
    started = true;
    return {
      provider: PROVIDER,
      initialized: started,
      region: LOCATION,
      language: LANG,
      initializedAt: new Date().toISOString(),
      startupMs: Date.now() - startedAt
    };
  } catch (error) {
    throw mapError(error);
  }
}

export function clearCache() {
  cache.clear();
  inFlight.clear();
}


export const cacheTtl = TTL;

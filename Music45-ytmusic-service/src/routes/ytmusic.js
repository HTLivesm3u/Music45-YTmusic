import { Router } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { authFromRequest } from '../auth.js';
import {
  YTMusicError,
  getAlbum,
  getArtist,
  getExplore,
  getHome,
  getPlaylist,
  getRelated,
  getStreamInfo,
  getSuggestions,
  healthCheck,
  mapError,
  openAudioStream,
  search
} from '../providers/ytmusic.js';

const router = Router();

function respond(res, data, status = 200) {
  return res.status(status).json({ success: true, provider: 'youtube_music', data });
}

function sendError(res, error) {
  if (!(error instanceof YTMusicError)) {
    console.error('[ytmusic] unexpected error:', error);
  } else if (error.status >= 500) {
    console.error('[ytmusic] upstream error:', error.code, error.message);
  }
  const mapped = mapError(error);
  const body = {
    success: false,
    provider: 'youtube_music',
    code: mapped.code,
    message: mapped.message
  };
  // Safe upstream detail (YouTube playability reason or error text). It helps
  // diagnose host-specific failures such as a sign-in or bot check.
  if (mapped.detail) body.detail = mapped.detail;
  return res.status(mapped.status).json(body);
}

const handle = (fn) => async (req, res) => {
  try {
    const data = await fn(req);
    return respond(res, data);
  } catch (error) {
    return sendError(res, error);
  }
};

router.get('/health', handle(() => healthCheck()));

router.get('/home', handle((req) => getHome(typeof req.query.filter === 'string' ? req.query.filter : '')));

router.get('/explore', handle(() => getExplore()));

router.get('/search', handle((req) => search(req.query.q, typeof req.query.type === 'string' ? req.query.type : '')));

router.get('/artist/:id', handle((req) => getArtist(req.params.id)));

router.get('/album/:id', handle((req) => getAlbum(req.params.id)));

router.get('/playlist/:id', handle((req) => getPlaylist(
  req.params.id,
  typeof req.query.continuation === 'string' ? req.query.continuation : ''
)));

router.get('/related/:id', handle((req) => getRelated(req.params.id)));

router.get('/suggestions', handle((req) => getSuggestions(req.query.q)));

// YouTube Music streaming data for one song: selected audio URL, format list and expiry.
// A signed-in account token (Authorization: Bearer or ?token=) is used first, so
// songs that need a YouTube sign-in can stream.
router.get('/stream/:id', handle((req) => getStreamInfo(
  req.params.id,
  typeof req.query.quality === 'string' ? req.query.quality : 'auto',
  false,
  authFromRequest(req)
)));

// Audio proxy with HTTP Range support. The browser never sees IP-bound googlevideo URLs.
// Chunks are capped so serverless hosts with a response size limit (Vercel: 4.5 MB)
// can still serve long songs: the browser asks for the next range as it plays.
// Google video rejects ranges larger than about 1 MB with 403, so keep 1 MB.
const MAX_CHUNK_BYTES = Number(process.env.YTMUSIC_PROXY_CHUNK_BYTES) || 1000000;

function limitRange(header) {
  const match = /^bytes=(\d+)-(\d*)$/i.exec(String(header || '').trim());
  const start = match ? Number(match[1]) : 0;
  const requestedEnd = match && match[2] ? Number(match[2]) : start + MAX_CHUNK_BYTES - 1;
  const end = Math.min(requestedEnd, start + MAX_CHUNK_BYTES - 1);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return `bytes=0-${MAX_CHUNK_BYTES - 1}`;
  return `bytes=${start}-${end}`;
}

router.get('/stream/:id/audio', async (req, res) => {
  const abort = new AbortController();
  let cleanup = null;
  const stop = () => { if (cleanup) cleanup(); };
  res.on('close', stop);
  try {
    const range = req.method === 'HEAD' ? '' : limitRange(typeof req.headers.range === 'string' ? req.headers.range : '');
    const result = await openAudioStream(req.params.id, {
      range,
      quality: typeof req.query.quality === 'string' ? req.query.quality : 'auto',
      signal: abort.signal,
      auth: authFromRequest(req)
    });
    cleanup = result.cleanup;
    const { upstream, info } = result;
    res.status(upstream.status === 206 ? 206 : 200);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || info.mimeType || 'audio/mp4');
    const keep = ['content-length', 'content-range', 'last-modified', 'etag'];
    for (const name of keep) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'HEAD' || !upstream.body) {
      res.end();
      cleanup();
      return;
    }
    await pipeline(Readable.fromWeb(upstream.body), res);
  } catch (error) {
    if (res.headersSent) {
      res.destroy(error);
    } else {
      sendError(res, error);
    }
  } finally {
    if (cleanup) cleanup();
    if (res.headersSent) res.off('close', stop);
  }
});

export default router;

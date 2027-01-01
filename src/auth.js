import crypto from 'node:crypto';

// Google OAuth sign-in for Music45.
// The browser starts the flow at GET /api/v1/ytmusic/auth/google.
// Google returns to /api/v1/ytmusic/auth/google/callback with a code.
// The service exchanges the code, builds a signed session token and sends the
// browser back to the website with #auth_token=<token>.
// The token holds the Google profile and the OAuth tokens. The website sends it
// back as "Authorization: Bearer <token>" so streaming can use the account.

const DEFAULT_FRONTEND = 'https://music45.vercel.app';
// Music45 Google OAuth Web client ID. A client ID is public, not a secret.
// The client secret must still be set with GOOGLE_CLIENT_SECRET.
const DEFAULT_CLIENT_ID = '938151252-tbpdtg8gc62qdgqv9sds4f0vu1sk2jve.apps.googleusercontent.com';
const DEFAULT_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/youtube.readonly'
].join(' ');
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const STATE_TTL_MS = 10 * 60 * 1000;

export function authConfig() {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || DEFAULT_CLIENT_ID).trim();
  const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const secret = String(process.env.AUTH_SECRET || clientSecret || 'music45-dev-auth-secret').trim();
  const scopes = String(process.env.GOOGLE_SCOPES || '').trim() || DEFAULT_SCOPES;
  return { clientId, clientSecret, secret, scopes, enabled: !!(clientId && clientSecret) };
}

export function frontendUrl() {
  return String(process.env.FRONTEND_URL || DEFAULT_FRONTEND).trim().replace(/\/+$/, '');
}

export function callbackUrl(req) {
  const explicit = String(process.env.GOOGLE_CALLBACK_URL || '').trim();
  if (explicit) return explicit;
  const base = String(process.env.PUBLIC_BASE_URL || '').trim() || `${req.protocol}://${req.get('host')}`;
  return `${base.replace(/\/+$/, '')}/api/v1/ytmusic/auth/google/callback`;
}

function allowedOrigins() {
  const set = new Set();
  const add = (value) => {
    try { set.add(new URL(value).origin); } catch (_) {}
  };
  add(frontendUrl());
  [
    'http://localhost:5199',
    'http://127.0.0.1:5199',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4173',
    'http://127.0.0.1:4173'
  ].forEach(add);
  String(process.env.CORS_ORIGIN || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
    .forEach(add);
  return set;
}

/** Only send users back to known website origins. */
export function resolveReturnTo(input) {
  const fallback = `${frontendUrl()}/`;
  let url;
  try { url = new URL(String(input || '').trim()); } catch (_) { return fallback; }
  if (allowedOrigins().has(url.origin)) return `${url.origin}${url.pathname}`;
  if (/^https:\/\/[\w-]+\.vercel\.app$/.test(url.origin) && process.env.CORS_ALLOW_VERCEL_PREVIEWS !== 'false') {
    return `${url.origin}${url.pathname}`;
  }
  return fallback;
}

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

function sign(data, secret) {
  return crypto.createHmac('sha256', secret).update(data).digest('base64url');
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function pack(payload, secret) {
  const data = b64url(JSON.stringify(payload));
  return `${data}.${sign(data, secret)}`;
}

function unpack(token, secret) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) throw new Error('Invalid token.');
  const [data, signature] = parts;
  if (!safeEqual(signature, sign(data, secret))) throw new Error('Invalid token signature.');
  const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
  if (payload?.exp && Date.now() > Number(payload.exp)) throw new Error('Token expired.');
  return payload;
}

export function signState(returnTo) {
  const { secret } = authConfig();
  return pack({
    r: returnTo,
    n: crypto.randomBytes(12).toString('hex'),
    exp: Date.now() + STATE_TTL_MS
  }, secret);
}

export function verifyState(state) {
  const { secret } = authConfig();
  return unpack(state, secret);
}

export function encodeSession(account) {
  const { secret } = authConfig();
  const now = Date.now();
  return pack({ ...account, iat: now, exp: now + SESSION_TTL_MS }, secret);
}

export function decodeSession(token) {
  const { secret } = authConfig();
  const session = unpack(token, secret);
  if (!session?.sub || !session?.email) throw new Error('Invalid session token.');
  return session;
}

export function tokenFromRequest(req) {
  const header = String(req.headers?.authorization || '');
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (match && match[1].trim()) return match[1].trim();
  if (typeof req.query?.token === 'string' && req.query.token.trim()) return req.query.token.trim();
  return '';
}

/** Session payload for the request, or null when there is no valid token. */
export function authFromRequest(req) {
  const token = tokenFromRequest(req);
  if (!token) return null;
  try {
    return decodeSession(token);
  } catch (_) {
    return null;
  }
}

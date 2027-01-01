import express from 'express';
import cors from 'cors';
import authRouter from './routes/auth.js';
import ytmusicRouter from './routes/ytmusic.js';

const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '127.0.0.1';

const DEFAULT_ORIGINS = [
  'https://music45.vercel.app',
  'http://127.0.0.1:5199',
  'http://localhost:5199',
  'http://localhost:5173',
  'http://127.0.0.1:5173'
];

const configuredOrigins = String(process.env.CORS_ORIGIN || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const allowedOrigins = new Set([...DEFAULT_ORIGINS, ...configuredOrigins]);
const allowAllOrigins = configuredOrigins.includes('*');

const app = express();
app.disable('x-powered-by');
// Cloud hosts (Vercel) terminate TLS on a proxy. Trust X-Forwarded-* so the OAuth
// callback URL uses the public https origin.
app.set('trust proxy', 1);

app.use(cors({
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    if (allowAllOrigins || allowedOrigins.has(origin)) return callback(null, true);
    if (/^https:\/\/[\w-]+\.vercel\.app$/.test(origin) && process.env.CORS_ALLOW_VERCEL_PREVIEWS !== 'false') {
      return callback(null, true);
    }
    return callback(null, false);
  },
  methods: ['GET', 'HEAD', 'OPTIONS'],
  exposedHeaders: ['Content-Length', 'Content-Range', 'Accept-Ranges', 'Content-Type'],
  maxAge: 86400
}));

app.get('/health', (req, res) => {
  res.json({ success: true, service: 'music45-ytmusic-service', provider: 'youtube_music' });
});

app.use('/api/v1/ytmusic/auth', authRouter);
app.use('/api/v1/ytmusic', ytmusicRouter);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    provider: 'youtube_music',
    code: 'NOT_FOUND',
    message: 'Endpoint not found.'
  });
});

app.use((error, req, res, next) => {
  console.error('[ytmusic] unhandled error:', error);
  if (res.headersSent) return next(error);
  res.status(500).json({
    success: false,
    provider: 'youtube_music',
    code: 'INTERNAL_ERROR',
    message: 'Unexpected server error.'
  });
});

const server = app.listen(PORT, HOST, () => {
  console.log(`Music45 YouTube Music provider listening on http://${HOST}:${PORT}`);
  console.log(`Region: ${process.env.YTMUSIC_LOCATION || 'IN'} | Language: ${process.env.YTMUSIC_LANG || 'en'}`);
});

function shutdown(signal) {
  console.log(`${signal} received, shutting down.`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (error) => {
  console.error('[ytmusic] unhandled rejection:', error?.message || error);
});

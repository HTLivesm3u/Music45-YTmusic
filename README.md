# Music45 YouTube Music Provider

Standalone Node.js service that uses [LuanRT/YouTube.js](https://github.com/LuanRT/YouTube.js) (`youtubei.js` 18.3.0, YTMusic client) for **music discovery, metadata, cover images, recommendations and second-source audio streaming**. Every endpoint uses the YTMusic InnerTube client. All artwork comes from YouTube Music thumbnails; the service never builds YouTube video thumbnail URLs (`i.ytimg.com`). The service does not scrape `music.youtube.com` pages.

Playback order in Music45:

1. JioSaavn (`https://music45-api.vercel.app`) for the audio stream when a safe match exists.
2. YouTube Music streaming data (`IStreamingData` from `yt.music.getInfo()`, the YTMusic `Music` client track API) when JioSaavn has no match or its stream fails. The browser plays it through `/stream/:id/audio`, a Range-capable proxy. The proxy keeps the IP-bound googlevideo URL on the server.

The existing JioSaavn API is not replaced or changed.

## Run locally

```bash
npm install
cp .env.example .env   # optional
npm start
```

Local URL: `http://127.0.0.1:8787`

The frontend dev server (`Music45-modular`, `npm run dev`) uses this URL by default through `VITE_YTMUSIC_API_BASE`.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | HTTP port |
| `HOST` | `127.0.0.1` | Bind address. Use `0.0.0.0` on cloud hosts |
| `YTMUSIC_LOCATION` | `IN` | Preferred YouTube Music region |
| `YTMUSIC_LANG` | `en` | Preferred language |
| `CORS_ORIGIN` | `https://music45.vercel.app` | Comma-separated browser origins, or `*` |
| `CORS_ALLOW_VERCEL_PREVIEWS` | `true` | Allow any `https://*.vercel.app` origin |
| `YTMUSIC_TIMEOUT_MS` | `25000` | Upstream discovery request timeout |
| `YTMUSIC_STREAM_TIMEOUT_MS` | `40000` | Stream client and decipher timeout |
| `YTMUSIC_STREAM_HEADERS_TIMEOUT_MS` | `25000` | Timeout for the upstream audio response headers |
| `GOOGLE_CLIENT_ID` | built-in Music45 Web client ID | Google OAuth Web client ID for account sign-in |
| `GOOGLE_CLIENT_SECRET` | (empty) | Google OAuth Web client secret |
| `AUTH_SECRET` | client secret | Secret for signed session/state tokens |
| `FRONTEND_URL` | `https://music45.vercel.app` | Website URL to return to after sign-in |
| `PUBLIC_BASE_URL` | request host | Public service URL for the OAuth callback |
| `GOOGLE_CALLBACK_URL` | `PUBLIC_BASE_URL` + `/api/v1/ytmusic/auth/google/callback` | Full callback URL override |
| `GOOGLE_SCOPES` | `openid email profile https://www.googleapis.com/auth/youtube.readonly` | Google OAuth scopes |

## API endpoints

Base: `/api/v1/ytmusic`

| Method | Path | Description |
| --- | --- | --- |
| GET | `/health` | Service and client status |
| GET | `/home` | YouTube Music home shelves. Optional `?filter=Romance` (available filters come in `data.filters`) |
| GET | `/explore` | YouTube Music Explore shelves and Moods & genres categories |
| GET | `/search?q=QUERY` | Categorized Songs, Artists, Albums and Playlists from one YTMusic search. Optional `&type=song\|artist\|album\|playlist` |
| GET | `/artist/:id` | Artist details, popular songs, albums, singles/EPs, playlists, videos, related artists |
| GET | `/album/:id` | Album metadata and tracklist |
| GET | `/playlist/:id` | Playlist metadata and tracklist. Returns `hasMore` and `continuation`; send `?continuation=TOKEN` for the next page. Accepts `PL...`, `VL...` and radio playlist ids (`VLRD...`) |
| GET | `/related/:id` | Related songs for song radio |
| GET | `/suggestions?q=QUERY` | Search suggestions |
| GET | `/stream/:id` | YouTube Music streaming data for a song (from `IStreamingData`). Optional `?quality=auto\|high\|medium\|low\|less_low`. Returns chosen audio URL, `mimeType`, `bitrate`, `itag`, `expiresAt`, `proxyPath` and all audio `formats`. Send `Authorization: Bearer <session token>` or `?token=` to stream with the signed-in account |
| GET | `/stream/:id/audio` | Range-capable audio proxy for the website player. Supports `Range`, `206`, `?quality=` and `?token=`. Retries once with fresh streaming data if YouTube rejects an expired URL |
| GET | `/auth/config` | Sign-in status, Google client ID and the callback URL to register |
| GET | `/auth/google` | Start Google sign-in. Optional `?redirect=<website URL>` |
| GET | `/auth/google/callback` | Google OAuth callback. Redirects to the website with `#auth_token=` or `#auth_error=` |
| GET | `/auth/me` | Current account for `Authorization: Bearer <session token>` |

IDs are original YouTube Music IDs: `UC...` (artist), `MPR...` (album), `VL...` (playlist), video IDs (songs).

### Success response

```json
{ "success": true, "provider": "youtube_music", "data": { } }
```

### Error response

```json
{ "success": false, "provider": "youtube_music", "code": "UPSTREAM_ERROR", "message": "Unable to fetch data from YouTube Music." }
```

Error codes: `INVALID_QUERY`, `INVALID_ID`, `INVALID_TYPE`, `INVALID_FILTER`, `INVALID_QUALITY`, `NOT_FOUND`, `NOT_PLAYABLE`, `STREAM_FAILED`, `RATE_LIMITED`, `TIMEOUT`, `UPSTREAM_ERROR`, `INTERNAL_ERROR`, `NOT_FOUND` (route). Error responses can include `detail` with the upstream reason (for example the YouTube playability reason or the signed-in failure).

## Google sign-in (account profile and streaming)

Music45 shows a profile avatar and a "Switch account" sheet. The account comes from Google OAuth through this service.

1. In Google Cloud Console, create or select a project.
2. Configure the OAuth consent screen (External, Testing is enough; add your Google accounts as test users).
3. Add the scope `https://www.googleapis.com/auth/youtube.readonly` (the default `GOOGLE_SCOPES`).
4. Create credentials: **OAuth client ID -> Web application**.
   - Authorized JavaScript origins: `https://music45.vercel.app`, `http://localhost:5199`, `http://127.0.0.1:5199`
   - Authorized redirect URIs:
     - `https://music45-ytmusic.onrender.com/api/v1/ytmusic/auth/google/callback`
     - `https://music45-y-tmusic.vercel.app/api/v1/ytmusic/auth/google/callback`
     - `http://127.0.0.1:8787/api/v1/ytmusic/auth/google/callback`
5. Set `GOOGLE_CLIENT_SECRET` on the service host (Vercel -> project -> Settings -> Environment Variables) and redeploy. `GOOGLE_CLIENT_ID` already defaults to the Music45 client `938151252-tbpdtg8gc62qdgqv9sds4f0vu1sk2jve.apps.googleusercontent.com` in `src/auth.js`; set it only to use a different client. `AUTH_SECRET` is optional.
6. Check `GET /api/v1/ytmusic/auth/config`; it returns the exact `callbackUrl` to register.

Flow: `/auth/google` redirects to Google. The callback exchanges the code, builds a signed session token (profile + OAuth tokens, 30 days) and redirects the browser to the website `#auth_token=<token>`. The website sends the token as `Authorization: Bearer <token>` on `/auth/me`, and as `?token=` on the audio proxy URL.

Streaming order: the service first tries the anonymous `VISIONOS` InnerTube client. It returns direct audio URLs (no cipher, no player script) and needs no PoToken. This matches the Mornye ytmusic-spotiflac source, which tries visionOS first. If visionOS fails (bot check or HTTP 403), the service makes raw InnerTube player requests as the old Android app client (`ANDROID` 20.10.38, then `IOS` 20.20.7). These also return plain audio URLs without a PoToken. The requests go to `www.youtube.com` first and then to `youtubei.googleapis.com`, the host the mobile apps use. If that fails and the request has a Google account token, the service signs a YouTube Music session in with that account. Per the youtubei.js documentation, OAuth sign-in works only with the TV InnerTube client, so the signed-in path tries `TVHTML5_SIMPLY` first (it deciphers the audio URL with the session player), then iOS and YTMUSIC. If the account is rejected or the song still fails, the service falls back to the anonymous iOS and YTMUSIC clients. Tokens are refreshed with the website's Google client ID and secret. Error responses include a `detail` field with the YouTube playability reason, the visionOS failure reason, the raw client failure reason and, when a token was sent, the signed-in failure reason. Note: a Google web OAuth token (the type the website sign-in uses) is rejected by the YouTube player with HTTP 403, so songs that need a real YouTube sign-in may still not play; the raw anonymous clients are the main streaming path.

Known limit: YouTube bot-checks cloud server IPs. On Render and Vercel, most songs fail with `LOGIN_REQUIRED: Sign in to confirm you're not a bot` for every anonymous client (visionOS, raw Android/iOS). A few well-known videos still play. On a home IP (local run) streaming works. A server on another cloud (Cloudflare Workers and Pages included) also uses datacenter IPs and gets the same bot check. To get YouTube Music streaming from a cloud service, route the service traffic through a residential proxy, or run the service on a home connection and expose it with a tunnel such as Cloudflare Tunnel.

## Caching

In-memory cache with in-flight request sharing:

- Home: 15 minutes
- Explore: 20 minutes
- Search: 7 minutes
- Artist: 45 minutes
- Album: 45 minutes
- Playlist: 20 minutes
- Related: 30 minutes
- Suggestions: 5 minutes
- Stream URL: 15 minutes (fresh URL is fetched on expiry/403)

## Architecture

- `src/providers/ytmusic.js`: reusable `Innertube` clients. The discovery client uses `retrieve_player: false` for home, search, artist, album, playlist, related and suggestions. It uses lazy init with timeout, retry with a fresh session on transient or session errors, caching and error mapping. Search makes one unfiltered YTMusic request that returns all result types; the top result (`MusicCardShelf`) is parsed too. Playlist pagination uses the parsed `ContinuationItem` token.
- Audio streaming tries the visionOS client first, then the raw Android/iOS InnerTube requests, then the signed-in TV client (when a token is sent), then anonymous iOS and YTMUSIC. The visionOS, raw and iOS formats have direct `url` values with no `n` parameter, so the full song can be fetched and no player script is needed. YTMUSIC URLs contain an `n` parameter, and YouTube limits those requests to the first 1 MB. `adaptive_formats` gives audio-only formats (itag 139/140/249/250/251); formats without a `url` or `cipher` are skipped. MP4/AAC is preferred for browser support. The stream URL is cached for 15 minutes. `openAudioStream` forwards HTTP Range headers and retries once with a fresh URL on 403/410.
- The audio proxy caps each response at 1 MB (`YTMUSIC_PROXY_CHUNK_BYTES`) and answers with `206 Partial Content` and `Content-Range`. The browser requests the next range while it plays. This keeps long songs under Vercel's 4.5 MB function response limit.
- `src/utils/ytmusic-normalizer.js`: converts parsed `youtubei.js` nodes into clean JSON, including search cards. Cover images use YouTube Music thumbnails only (for example `lh3.googleusercontent.com`); no `i.ytimg.com` video thumbnails are generated.
- `src/routes/ytmusic.js`: Express routes and response format.
- `src/auth.js` and `src/routes/auth.js`: Google OAuth routes, signed state/session tokens and request auth parsing.
- `src/server.js`: Express app, CORS, health route, graceful shutdown.

## Tests (real API data)

Start the service, then:

```bash
npm run test:api
```

The test checks health, home, home filter, explore, search (all and filtered), artist, album, playlist, playlist pagination, related songs, suggestions, cache, error responses, streaming data, audio proxy Range response and stream error responses.

`npm run test:match` tests YouTube Music → JioSaavn matching against the live JioSaavn API (keep the service running).

## Deploy

YouTube.js keeps a session in memory and can be rate-limited. A persistent Node service is more reliable than serverless for this provider.

A `render.yaml` blueprint is included. On Render (or any Node host):

1. Create a new Web Service from this folder, or use the blueprint.
2. Build command: `npm install`
3. Start command: `npm start`
4. Set `HOST=0.0.0.0`, `YTMUSIC_LOCATION=IN`, `YTMUSIC_LANG=en`, `CORS_ORIGIN=https://music45.vercel.app` (any `*.vercel.app` origin is allowed by default).
5. The Music45 frontend now uses `https://music45-ytmusic.onrender.com` by default. To use another service URL, set `VITE_YTMUSIC_API_BASE` (Vercel → Music45 project → Settings → Environment Variables) and redeploy the frontend.
6. On Render, sign-in uses the callback `https://music45-ytmusic.onrender.com/api/v1/ytmusic/auth/google/callback`. Add it to the Google OAuth client's authorized redirect URIs, and set `GOOGLE_CLIENT_SECRET` on the Render service.

If `VITE_YTMUSIC_API_BASE` is empty, Music45 shows a YouTube Music configuration error for discovery and search. It does not fall back to JioSaavn metadata. The JioSaavn API URL in `src/config/api.js` is not changed and is used for playback only.

The service has no user cookies or private credentials. Do not add YouTube account cookies to the frontend.

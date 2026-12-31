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
| GET | `/stream/:id` | YouTube Music streaming data for a song (from `IStreamingData`). Optional `?quality=auto\|high\|medium\|low\|less_low`. Returns chosen audio URL, `mimeType`, `bitrate`, `itag`, `expiresAt`, `proxyPath` and all audio `formats` |
| GET | `/stream/:id/audio` | Range-capable audio proxy for the website player. Supports `Range`, `206`, and `?quality=`. Retries once with fresh streaming data if YouTube rejects an expired URL |

IDs are original YouTube Music IDs: `UC...` (artist), `MPR...` (album), `VL...` (playlist), video IDs (songs).

### Success response

```json
{ "success": true, "provider": "youtube_music", "data": { } }
```

### Error response

```json
{ "success": false, "provider": "youtube_music", "code": "UPSTREAM_ERROR", "message": "Unable to fetch data from YouTube Music." }
```

Error codes: `INVALID_QUERY`, `INVALID_ID`, `INVALID_TYPE`, `INVALID_FILTER`, `INVALID_QUALITY`, `NOT_FOUND`, `NOT_PLAYABLE`, `STREAM_FAILED`, `RATE_LIMITED`, `TIMEOUT`, `UPSTREAM_ERROR`, `INTERNAL_ERROR`, `NOT_FOUND` (route).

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
- Audio streaming uses the iOS InnerTube client (`yt.getBasicInfo(videoId, { client: 'IOS' })`) first. Its formats have direct `url` values with no `n` parameter, so the full song can be fetched and no player script is needed (this also works on serverless hosts). YTMUSIC (`yt.music.getInfo(videoId)`) is the fallback. YTMUSIC URLs contain an `n` parameter, and YouTube limits those requests to the first 1 MB. `adaptive_formats` gives audio-only formats (itag 139/140/249/250/251); formats without a `url` or `cipher` are skipped. MP4/AAC is preferred for browser support. The stream URL is cached for 15 minutes. `openAudioStream` forwards HTTP Range headers and retries once with a fresh URL on 403/410.
- The audio proxy caps each response at 1 MB (`YTMUSIC_PROXY_CHUNK_BYTES`) and answers with `206 Partial Content` and `Content-Range`. The browser requests the next range while it plays. This keeps long songs under Vercel's 4.5 MB function response limit.
- `src/utils/ytmusic-normalizer.js`: converts parsed `youtubei.js` nodes into clean JSON, including search cards. Cover images use YouTube Music thumbnails only (for example `lh3.googleusercontent.com`); no `i.ytimg.com` video thumbnails are generated.
- `src/routes/ytmusic.js`: Express routes and response format.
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
4. Set `HOST=0.0.0.0`, `YTMUSIC_LOCATION=IN`, `YTMUSIC_LANG=en`, `CORS_ORIGIN=https://music45.vercel.app`.
5. Copy the public service URL and set it in the frontend build as `VITE_YTMUSIC_API_BASE` (Vercel → Music45 project → Settings → Environment Variables).
6. Redeploy the Music45 frontend.

If `VITE_YTMUSIC_API_BASE` is empty, Music45 shows a YouTube Music configuration error for discovery and search. It does not fall back to JioSaavn metadata. The JioSaavn API URL in `src/config/api.js` is not changed and is used for playback only.

The service has no user cookies or private credentials. Do not add YouTube account cookies to the frontend.

# Music45 — Vite modular project

## Requirements
- Node.js 20.19+ or 22.12+
- npm

## Run locally
```bash
npm install
npm run dev
```

## Production build
```bash
npm run build
npm run preview
```

## Project layout
- `src/main.js`: browser entry point
- `src/core/`: navigation, detail-view history, shared state and storage helpers
- `src/api/`: typed-by-convention API service modules
- `src/features/`: feature modules and boundaries (including the extracted song-actions menu, plus player, lyrics, artist, albums, playlists, search, home, library and settings)
- `src/styles/`: base, player and section stylesheets
- `src/legacy-app.js`: current full application logic, preserved intact during the first migration pass

## Migration note
The original app has tightly coupled functions declared inside one `DOMContentLoaded` closure. Moving every one of those functions into independent modules requires dependency injection and regression testing. This first Vite conversion extracts navigation, shared config, API helpers and styles while keeping the original app behavior intact in `legacy-app.js`. Feature folders are prepared for the next migration pass; they are not falsely presented as fully extracted implementations yet.

The original API host is configured in `src/config/api.js`.

## Current feature work
- The reusable song-actions menu is in `src/features/song-actions/`.
- Detail-page visibility and history state are handled by `src/core/detail-navigation.js`.
- The remaining tightly coupled playback and API orchestration is still in `src/legacy-app.js`; it has not yet been fully split into independent feature modules.


## Recent interaction updates
- Song rows open Share / Go to Album / Go to Artist / Start Song Radio on long press (or right-click on desktop).
- Removed per-row three-dot buttons and the separate share button from the full-screen player header.
- The full-screen player keeps song actions beside the like control.
- Bottom tab navigation is hidden while an album, playlist, or artist detail view is active and restored on browser Back.

## Latest update
- Search tab: liquid search bar with All / Songs / Artists filters, instant live results after typing, query suggestions, and saved recent searches (localStorage `music45SearchHistory`). The playing song is highlighted in pink.
- Album and playlist pages use the same hero layout as the artist page: full-bleed artwork, play / shuffle / save buttons, song rows with duration and a three-dot menu.
- Three-dot button on rows and the player's three-dot button open the same menu: Share, Go to Album, Go to Artist, Start Song Radio.
- Detail pages (album, playlist, artist) are restored from history state, so Back returns to the exact parent view. Cached data is re-rendered instead of showing blank or name-only pages.
- Artist page loads top songs, albums, playlists, photo and audience count from the artist API, then falls back to the search API when needed.
- Lyrics now reject versions whose duration does not match the current track.
- Mini player sits above the bottom navigation with safe-area spacing, and sits at the bottom edge on full-screen detail pages.

## Home update (YouTube Music style)
- Removed the first-visit language question and the language overlay.
- Removed the old home rows (Albums, Recently played, Recommended Playlists).
- New home feed with optional language chips (All, Hindi, English, Punjabi, Tamil, Telugu, Bhojpuri) and these shelves: Quick picks, Listen again, Trending songs, New releases, Popular artists, and Moods & genres.
- Mood cards open the Search tab with a matching query. Song rows keep the three-dot menu and long-press actions.
- Home data comes from the existing Music45 API (JioSaavn search endpoints).

## YouTube Music integration
- New provider service: `../Music45-ytmusic-service` (own Node project, uses `youtubei.js` 18.3.0, region IN, language en).
- Discovery and metadata come from YouTube Music only: home recommendations, filters, explore, search (songs, artists, albums, playlists), artist, album, playlist, related songs and suggestions. Cover images also come from YouTube Music thumbnails only; the app does not build YouTube video thumbnails (`i.ytimg.com`).
- Playback has two sources:
  1. JioSaavn (`src/utils/song-match.js`) searches for a safe match (title, version, artists, duration) and uses its stream when found.
  2. When JioSaavn has no match, its stream details fail, or the audio element reports an error, the player switches to the YouTube Music stream through the provider proxy `/stream/:id/audio`. The proxy supports HTTP Range and uses fresh YouTube streaming data if a URL expires. This is also used while JioSaavn audio is still loading.
- Frontend API client: `src/api/ytmusic.api.js`. Configuration: `VITE_YTMUSIC_API_BASE` (local dev default `http://127.0.0.1:8787`). See `.env.example`.
- Home uses real YouTube Music shelves and filter chips (Romance, Feel good, Party, etc.) plus Explore shelves and Moods & genres. Search uses YouTube Music results. Artist, album and playlist pages reuse the existing shared hero layout and add Albums, Singles & EPs, Playlists and Related artists for YouTube Music artists.
- If the YouTube Music service is unreachable or `VITE_YTMUSIC_API_BASE` is empty, the app shows a YouTube Music configuration error and does not use JioSaavn for discovery.
- Song radio uses YouTube Music related songs.
- Saved player state keeps YouTube Music items even when JioSaavn playback id is missing, so YT-stream-only songs restore after reload.

### Run with YouTube Music locally
1. Start the provider: in `../Music45-ytmusic-service`, run `npm install` then `npm start` (port 8787).
2. Start the frontend: in this folder, run `npm run dev`.
3. For production, deploy the provider as a persistent Node service and set `VITE_YTMUSIC_API_BASE` to its public URL before building the frontend.

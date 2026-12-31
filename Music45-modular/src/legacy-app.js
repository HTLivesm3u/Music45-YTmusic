import { API_BASE } from './config/api.js';
import {
  getYtAlbum, getYtArtist, getYtExplore, getYtHome, getYtPlaylist, getYtRelated, getYtSuggestions, ytStreamProxyUrl,
  isYtAlbumId, isYtArtistId, isYtMusicEnabled, isYtPlaylistId, searchYtMusic
} from './api/ytmusic.api.js';
import { findBestJiosaavnMatch } from './utils/song-match.js';
import { showDetailView, applyDetailView, registerDetailRenderer, getDetailRenderer, backFromDetailView, detailFromState } from './core/detail-navigation.js';
import { initSongActionsMenu } from './features/song-actions/index.js';

// ===== Music45 (JioSaavn integration + localStorage for Recently Played + Music Banner + LrcLib lyrics) =====

// Initialize Lucide icons
function refreshIcons() {
  try {
    lucide.createIcons();
    console.log('Lucide icons initialized');
  } catch (e) {
    console.error('Failed to initialize Lucide icons:', e);
  }
}

// Ensure DOM is loaded before attaching listeners
document.addEventListener('DOMContentLoaded', () => {
  console.log('DOM fully loaded');
  refreshIcons();

  // A reload while the player / lyrics overlay is open leaves stale overlay history
  // (#now-playing / #lyrics). Normalize it so Back and Close behave predictably.
  (function normalizeOverlayHistory() {
    try {
      const st = window.history.state || {};
      const staleHash = location.hash === '#lyrics' || location.hash === '#now-playing';
      if (st.bannerView || st.lyricsView || staleHash) {
        const activeTab = document.querySelector('.nav-item.active')?.getAttribute('data-tab') || 'home';
        history.replaceState({ tab: activeTab }, '', '#' + activeTab);
      }
    } catch (e) { /* ignore history errors */ }
  })();

  // Greeting
  (function setGreeting() {
    const hour = new Date().getHours();
    const greetingEl = document.getElementById('greeting');
    if (greetingEl) {
      greetingEl.textContent =
        hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    } else {
      console.error('Greeting element not found');
    }
  })();

  // DOM refs
  const audio = document.getElementById('audio');
  const imgEl = document.getElementById('current-track-image');
  const titleEl = document.getElementById('current-track-title');
  const artistEl = document.getElementById('current-track-artist');
  const playBtn = document.getElementById('btn-play');
  const playIcon = document.getElementById('play-icon');
  const prevBtn = document.getElementById('btn-prev');
  const nextBtn = document.getElementById('btn-next');
  const progressTrack = document.getElementById('progress-track');
  const progressFill = document.getElementById('progress-fill');
  const homeChipsWrap = document.getElementById('home-chips');
  const homeFeedWrap = document.getElementById('home-feed');
  const musicBanner = document.getElementById('music-banner');
  const playerContainer = document.querySelector('.player-container');
  const bannerCover = document.getElementById('banner-cover-image');
  const bannerTitle = document.getElementById('banner-song-title');
  const bannerArtist = document.getElementById('banner-artist-name');
  const bannerContextLabel = document.getElementById('banner-context-label');
  const explicitBadge = document.getElementById('explicit-badge');
  const bannerPlayPauseBtn = document.getElementById('banner-play-pause');
  const bannerPlayIcon = document.getElementById('banner-play-icon');
  const bannerPrev = document.getElementById('banner-prev');
  const bannerNext = document.getElementById('banner-next');
  const shuffleBtn = document.getElementById('shuffle-btn');
  const repeatBtn = document.getElementById('repeat-btn');
  const closeBannerBtn = document.getElementById('close-banner-btn');
  const bannerProgressTrack = document.getElementById('banner-progress-track');
  const bannerProgressFill = document.getElementById('banner-progress-fill');
  const bannerProgressHandle = document.getElementById('progress-handle-circle');
  const currentTimeEl = document.getElementById('current-time');
  const durationEl = document.getElementById('duration');
  const shufflePopup = document.getElementById('shuffle-popup');
  const shuffleStatus = document.getElementById('shuffle-status');
  const repeatPopup = document.getElementById('repeat-popup');
  const repeatStatus = document.getElementById('repeat-status');
  const openBanner = document.getElementById('open-banner');

  // Liquid Glass Player & Word-by-Word Lyrics refs
  const bannerLyricPreview = document.getElementById('banner-lyric-preview');
  const bannerLyricPreviewText = document.getElementById('banner-lyric-preview-text');
  const syncQualityBadge = document.getElementById('sync-quality-badge');
  const lyricsSyncBadge = document.getElementById('lyrics-sync-badge');
  const lyricsMiniCover = document.getElementById('lyrics-mini-cover');
  const lyricsMiniTitle = document.getElementById('lyrics-mini-title');
  const lyricsMiniArtist = document.getElementById('lyrics-mini-artist');
  const closeLyricsBtn = document.getElementById('close-lyrics-btn');
  const lyricsMiniBack = document.getElementById('lyrics-mini-back');
  const topLyricsPillBtn = document.getElementById('top-lyrics-pill-btn');
  const pillModePlayer = document.getElementById('pill-mode-player');
  const pillModeLyrics = document.getElementById('pill-mode-lyrics');
  const bannerMoreBtn = document.getElementById('banner-more-btn');
  const bannerLikeBtn = document.getElementById('banner-like-btn');
  const lyricsLikeBtn = document.getElementById('lyrics-like-btn');
  const bannerVolumeSlider = document.getElementById('banner-volume-slider');
  const toggleQueueBtn = document.getElementById('toggle-queue-btn');
  const closeQueueBtn = document.getElementById('close-queue-btn');
  const bannerQueueDrawer = document.getElementById('banner-queue-drawer');
  const bannerQueueList = document.getElementById('banner-queue-list');

  // Compact Footer refs
  const compactFooter = document.getElementById('compact-footer');
  const footerTrackImage = document.getElementById('footer-track-image');
  const footerTrackTitle = document.getElementById('footer-track-title');
  const footerTrackArtist = document.getElementById('footer-track-artist');
  const footerPlayBtn = document.getElementById('footer-btn-play');
  const footerPlayIcon = document.getElementById('footer-play-icon');
  const footerNextBtn = document.getElementById('footer-btn-next');
  const footerProgressFill = document.getElementById('footer-progress-fill');
  const footerOpenBanner = document.getElementById('footer-open-banner');

  // Lyrics DOM (these may not exist if you forgot to add HTML — code handles that)
  const lyricsContainer = document.getElementById('lyrics-container'); // for synced-lines
  const lyricsText = document.getElementById('lyrics-text'); // for plain lyrics or fallback


  // Log DOM elements for debugging
  console.log('closeBannerBtn:', closeBannerBtn);
  console.log('musicBanner:', musicBanner);
  console.log('lyricsContainer:', !!lyricsContainer, 'lyricsText:', !!lyricsText);

  // State
  let queue = [];
  let currentIndex = -1;
  let isPlaying = false;
  let recentlyPlayed = [];
  let shuffleMode = false;
  let repeatMode = false;
  let qualitySetting = localStorage.getItem('qualitySetting') || 'auto';
  let queueSource = 'generic';
  let songRadioEnabled = false;
  let menuSong = null;
  let artistRequestToken = 0;
  let streamRequestToken = 0;
  let lastSavedPosition = 0;
  const PLAYER_STATE_KEY = 'music45PlayerState';
  function currentSong() { return currentIndex >= 0 ? queue[currentIndex] : null; }
  function savePlayerState() {
    const item = currentSong();
    const ytId = item?.ytId || (item?.provider === 'youtube_music' ? item?.raw?.id : null) || null;
    if (!item || (!item.id && !ytId)) return;
    const songState = {id:item.id||null,title:item.title,artist:item.artist,cover:item.cover,duration:item.duration||0};
    if (item.provider === 'youtube_music') {
      songState.provider = 'youtube_music';
      songState.ytId = ytId;
      songState.resolvedJiosaavn = !!item.resolvedJiosaavn;
      songState.jiosaavnChecked = !!item.jiosaavnChecked;
      songState.raw = item.raw || null;
    }
    const state = { song:songState,
      time:Number.isFinite(audio.currentTime)?audio.currentTime:0,quality:qualitySetting,
      wasPlaying:!audio.paused&&!audio.ended,savedAt:Date.now() };
    try { localStorage.setItem(PLAYER_STATE_KEY,JSON.stringify(state)); } catch (_) {}
    lastSavedPosition=state.time;
  }
  function updateSongUrlInAddress(id) {
    if (!id) return;
    const url=new URL(window.location.href); url.searchParams.set('song',id);
    history.replaceState({...history.state,songId:id},'',url.pathname+url.search+url.hash);
  }


  // Pagination State
  let currentViewId = null;
  let currentViewType = null; // 'album' or 'playlist'
  let currentViewPage = 1;
  let currentViewTotal = 0;
  let currentLoadedCount = 0;
  let activeDetailSongs = [];
  let activeAlbumArtist = null;

  // Helpers
  const FALLBACK_COVER = 'logo.svg'; // Local fallback artwork

  // Replace broken remote artwork (e.g. dead CDN links) with the local fallback
  document.addEventListener('error', (e) => {
    const el = e.target;
    if (!el || el.tagName !== 'IMG' || el.dataset.fallbackApplied) return;
    el.dataset.fallbackApplied = '1';
    if (!el.getAttribute('src') || el.getAttribute('src') === FALLBACK_COVER) return;
    el.src = FALLBACK_COVER;
  }, true);
  const escapeHtml = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const getTitle = s => decodeHtmlEntities(s?.name || s?.song || s?.title || 'Unknown Title');
  const getArtist = s => {
    let a =
      s?.primaryArtists ||
      s?.primary_artists ||
      (s?.artists?.primary?.length ? s.artists.primary.map(a => a.name).join(', ') : null) ||
      (s?.artists?.featured?.length ? s.artists.featured.map(a => a.name).join(', ') : null) ||
      s?.singers ||
      s?.artist ||
      'Unknown Artist';
    return decodeHtmlEntities(a);
  };
  const getCover = s => {
    if (!s) return FALLBACK_COVER;
    if (Array.isArray(s.image) && s.image.length) {
      const best = s.image.find(i => i.quality && /500|b|large|high/i.test(i.quality)) || s.image[s.image.length - 1];
      return best.link || best.url || FALLBACK_COVER;
    }
    return s.image_url || s.image || FALLBACK_COVER;
  };

  function decodeHtmlEntities(str) {
    if (!str) return '';
    const txt = document.createElement('textarea');
    txt.innerHTML = str;
    return txt.value;
  }

  function formatTime(seconds) {
    if (!isFinite(seconds)) return '00:00';
    const min = Math.floor(seconds / 60);
    const sec = Math.floor(seconds % 60);
    return `${min.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  }

  function extractPlayableUrl(details, quality = qualitySetting) {
    if (!details) return null;
    const dl = details.downloadUrl || details.download_url;
    if (Array.isArray(dl) && dl.length) {
      if (quality === 'auto') {
        return dl[dl.length - 1].link || dl[dl.length - 1].url || null;
      }
      if (quality === 'Less_low') {
        const lessLow = dl.find(x => /48/i.test(x.quality));
        if (lessLow) return lessLow.link || lessLow.url;
      }
      if (quality === 'low') {
        const low = dl.find(x => /96/i.test(x.quality));
        if (low) return low.link || low.url;
      }
      if (quality === 'medium') {
        const med = dl.find(x => /160/i.test(x.quality));
        if (med) return med.link || med.url;
      }
      if (quality === 'high') {
        const high = dl.find(x => /320/i.test(x.quality));
        if (high) return high.link || high.url;
      }
      return dl[dl.length - 1].link || dl[dl.length - 1].url || null;
    }
    return details.media_url || details.url || details.audio || null;
  }


  // =========================================================
  // 🎤 LRC.RED Word-by-Word Lyrics Engine (Primary) + LRCLIB fallback
  // =========================================================
  const showLyricsBtn = document.getElementById('show-lyrics-btn');
  const lyricsClickArea = document.getElementById('lyrics-click-area');
  const lyricsViewEl = document.getElementById('banner-lyrics-view');
  const playerViewEl = document.getElementById('banner-player-view');

  // Lyrics state
  let parsedLyrics = [];
  let activeLyricIndex = -1;
  let lyricsMeta = { source: 'none', sync: 'none', isrc: null };
  let lyricsRequestId = 0;
  let karaokeRafId = null;
  let isLyricsViewOpen = false;

  // Favorites (localStorage)
  let likedSongKeys = new Set();
  try {
    likedSongKeys = new Set(JSON.parse(localStorage.getItem('likedSongs') || '[]'));
  } catch (e) {
    likedSongKeys = new Set();
  }
  let likedAlbumKeys = new Set();
  try {
    likedAlbumKeys = new Set(JSON.parse(localStorage.getItem('likedAlbums') || '[]'));
  } catch (e) {
    likedAlbumKeys = new Set();
  }

  const normalizeKey = (s) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '');

  const getTokenList = (s) =>
    String(decodeHtmlEntities(s || ''))
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(/[^a-z0-9]+/)
      .filter(Boolean);

  const primaryArtistOf = (artist) =>
    String(artist || '')
      .split(/,|&|\band\b|\bfeat\.?\b|\bft\.?\b|\/|\+/i)[0]
      .trim();

  function cleanSongTitle(title) {
    const original = decodeHtmlEntities(title || '').trim();
    const cleaned = original
      .replace(/\((?:from|feat\.?|ft\.?|with|official|lyrics?|audio|video|remix|version|slowed|reverb|lofi)[^)]*\)/gi, ' ')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\s+-\s+(?:from|official|lyrics?|audio|video|remix|version|slowed|reverb).*$/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned || original;
  }

  function formatClock(seconds) {
    if (!isFinite(seconds) || seconds < 0) return '0:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  // ---------- Timestamp helpers ----------
  function parseTtmlTime(value) {
    if (value == null) return null;
    const raw = String(value).trim();
    if (!raw) return null;

    const colonParts = raw.split(':');
    if (colonParts.length === 2 || colonParts.length === 3) {
      const parts = colonParts.map(Number);
      if (parts.some((n) => Number.isNaN(n))) return null;
      return colonParts.length === 3
        ? parts[0] * 3600 + parts[1] * 60 + parts[2]
        : parts[0] * 60 + parts[1];
    }

    const offsetMatch = raw.match(/^(\d+(?:\.\d+)?)(ms|m|s|h)$/i);
    if (offsetMatch) {
      const n = parseFloat(offsetMatch[1]);
      const unit = offsetMatch[2].toLowerCase();
      if (unit === 'ms') return n / 1000;
      if (unit === 'm') return n * 60;
      if (unit === 'h') return n * 3600;
      return n;
    }

    const num = parseFloat(raw);
    return Number.isNaN(num) ? null : num;
  }

  function parseLrcTime(min, sec) {
    return parseInt(min, 10) * 60 + parseFloat(sec);
  }

  function fetchJsonWithTimeout(url, options = {}, timeoutMs = 9000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return fetch(url, { ...options, signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)
      .finally(() => clearTimeout(timer));
  }

  function fetchTextWithTimeout(url, timeoutMs = 9000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return fetch(url, { signal: controller.signal })
      .then((res) => (res.ok ? res.text() : null))
      .catch(() => null)
      .finally(() => clearTimeout(timer));
  }

  // ---------- TTML (word-level / line-level) Parser ----------
  function extractTtmlWords(pNode, lineBegin, lineEnd) {
    const words = [];
    let pending = null;

    const flushPending = () => {
      if (!pending) return;
      const text = pending.textParts.join('').replace(/\s+/g, ' ').trim();
      if (text) {
        let start = pending.start != null ? pending.start : lineBegin;
        let end = pending.end != null ? pending.end : (lineEnd || start + 0.4);
        if (end <= start) end = start + 0.15;
        words.push({ text, start, end });
      }
      pending = null;
    };

    const pushChunk = (text) => {
      if (!pending) pending = { textParts: [], start: null, end: null };
      pending.textParts.push(text);
    };

    const walk = (node) => {
      node.childNodes.forEach((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
          const value = child.nodeValue || '';
          if (!value) return;
          if (!value.trim()) {
            flushPending();
            return;
          }
          const leadingWs = /^\s/.test(value);
          const trailingWs = /\s$/.test(value);
          if (leadingWs) flushPending();
          pushChunk(value);
          if (trailingWs) flushPending();
          return;
        }

        if (child.nodeType !== Node.ELEMENT_NODE) return;
        const tag = child.tagName ? child.tagName.toLowerCase() : '';
        if (tag !== 'span') return;

        const hasTimedChildren = [...child.children].some(
          (c) => parseTtmlTime(c.getAttribute('begin')) != null
        );
        if (parseTtmlTime(child.getAttribute('begin')) == null && hasTimedChildren) {
          walk(child);
          return;
        }

        const spanText = child.textContent || '';
        if (!spanText) return;
        if (!spanText.trim()) {
          flushPending();
          return;
        }

        const leadingWs = /^\s/.test(spanText);
        const trailingWs = /\s$/.test(spanText);
        const core = spanText.trim();
        const spanBegin = parseTtmlTime(child.getAttribute('begin'));
        const spanEnd = parseTtmlTime(child.getAttribute('end'));

        if (leadingWs) flushPending();
        pushChunk(core);
        if (pending.start == null && spanBegin != null) pending.start = spanBegin;
        if (spanEnd != null) pending.end = spanEnd;
        if (trailingWs) flushPending();
      });
    };

    walk(pNode);
    flushPending();

    // Normalize word timings
    words.forEach((w, idx) => {
      if (w.start == null) w.start = lineBegin;
      if (w.end == null || w.end <= w.start) {
        const next = words[idx + 1];
        w.end = next && next.start > w.start ? next.start : Math.max(lineBegin + 0.25, w.start + 0.25);
      }
      if (lineEnd && w.end > lineEnd + 0.05) w.end = lineEnd;
      if (w.end <= w.start) w.end = w.start + 0.2;
    });

    return words;
  }

  function parseTtmlToLines(ttmlText) {
    if (!ttmlText) return { lines: [], sync: 'none' };

    let doc;
    try {
      doc = new DOMParser().parseFromString(ttmlText, 'application/xml');
    } catch (e) {
      return { lines: [], sync: 'none' };
    }
    if (!doc || !doc.documentElement || doc.getElementsByTagName('parsererror').length) {
      return { lines: [], sync: 'none' };
    }

    const pNodes = [...doc.getElementsByTagName('p')];
    let lines = pNodes
      .map((p) => {
        const start = parseTtmlTime(p.getAttribute('begin'));
        const end = parseTtmlTime(p.getAttribute('end'));
        const text = (p.textContent || '').replace(/\s+/g, ' ').trim();
        if (start == null || !text) return null;
        return { start, end, text, words: [], node: p };
      })
      .filter(Boolean)
      .sort((a, b) => a.start - b.start);

    // Deduplicate lines sharing the same start time (keep the longer one)
    const seen = new Map();
    lines.forEach((line) => {
      const key = line.start.toFixed(2);
      if (!seen.has(key)) {
        seen.set(key, line);
      } else {
        const prev = seen.get(key);
        const prevSpan = (prev.end || prev.start) - prev.start;
        const curSpan = (line.end || line.start) - line.start;
        if (curSpan > prevSpan) seen.set(key, line);
      }
    });
    lines = [...seen.values()].sort((a, b) => a.start - b.start);

    // Fill/repair end times
    lines.forEach((line, i) => {
      const nextStart = lines[i + 1] ? lines[i + 1].start : null;
      if (line.end == null || line.end <= line.start) {
        line.end = nextStart || line.start + 4;
      }
      if (nextStart != null && line.end > nextStart + 0.05) {
        line.end = nextStart;
      }
      if (line.end <= line.start) line.end = line.start + 0.4;
    });

    const romanNodes = new Map();
    [...doc.getElementsByTagName('transliteration')].forEach((tr) => {
      [...tr.getElementsByTagName('text')].forEach((n) => romanNodes.set(n.getAttribute('for'), n));
    });

    // Extract word-level timings from each <p>
    let wordSynced = false;
    lines.forEach((line) => {
      const pNode = line.node;
      delete line.node;
      if (!pNode) return;
      const romanNode = needsRoman(line.text) && romanNodes.get(pNode.getAttribute('itunes:key'));
      if (romanNode) line.text = romanNode.textContent.replace(/\s+/g, ' ').trim();
      const words = extractTtmlWords(romanNode || pNode, line.start, line.end);
      const fine = words.length > 1 ||
        (words.length === 1 && (words[0].start > line.start + 0.03 || words[0].end < line.end - 0.03));
      if (fine) {
        line.words = words;
        wordSynced = true;
      } else {
        line.words = [];
      }
    });

    return { lines, sync: wordSynced ? 'word' : (lines.length ? 'line' : 'none') };
  }

  // ---------- LRC (line-level) Parser ----------
  function parseLrcToLines(lrcText) {
    if (!lrcText) return [];
    const parsed = [];

    lrcText.split(/\r?\n/).forEach((rawLine) => {
      const line = rawLine.trim();
      if (!line) return;

      const tsMatches = [...line.matchAll(/\[(\d{1,2}):(\d{2}(?:\.\d+)?)\]/g)];
      if (tsMatches.length > 0) {
        const text = line
          .replace(/\[(\d{1,2}):(\d{2}(?:\.\d+)?)\]/g, '')
          .replace(/<\d{1,2}:\d{2}(?:\.\d+)?>/g, '')
          .trim();
        if (!text) return;
        tsMatches.forEach((m) => {
          parsed.push({ start: parseLrcTime(m[1], m[2]), end: null, text, words: [] });
        });
        return;
      }

      const complexMatch = line.match(/^(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
      if (complexMatch) {
        const time =
          parseInt(complexMatch[1], 10) * 3600 +
          parseInt(complexMatch[2], 10) * 60 +
          parseFloat(complexMatch[3]);
        const text = line
          .replace(/^[\d:.]+(\s*~\s*[\d:.]+)?\s*/, '')
          .replace(/\/$/, '')
          .trim();
        if (text) parsed.push({ start: time, end: null, text, words: [] });
      }
    });

    parsed.sort((a, b) => a.start - b.start);
    parsed.forEach((l, i) => {
      const next = parsed[i + 1];
      l.end = next && next.start > l.start ? next.start : l.start + 5;
    });
    return parsed;
  }

  // ---------- LRC.RED (PRIMARY SOURCE) ----------
  function scoreLrcRedHit(hit, title, artist, duration) {
    if (!hit || !hit.isrc) return -1;
    const targetTitle = normalizeKey(cleanSongTitle(title));
    const hitTitle = normalizeKey(cleanSongTitle(hit.title));
    if (!targetTitle || !hitTitle) return -1;
    if (targetTitle.length < 2) return -1;

    let score = 0;

    // Title match
    if (targetTitle === hitTitle) {
      score += 100;
    } else if (hitTitle.includes(targetTitle) || targetTitle.includes(hitTitle)) {
      score += 68;
    } else {
      const tTokens = getTokenList(cleanSongTitle(title));
      const hTokens = getTokenList(cleanSongTitle(hit.title));
      if (!tTokens.length) return -1;
      const overlap = tTokens.filter((t) => hTokens.some((h) => h === t || h.includes(t) || t.includes(h))).length;
      const ratio = overlap / tTokens.length;
      if (ratio < 0.6) return -1;
      score += ratio * 55;
    }

    // Artist match (lrc.red often lists multiple artists, so token overlap is key)
    const targetArtist = normalizeKey(artist);
    const targetPrimary = normalizeKey(primaryArtistOf(artist));
    if (targetArtist) {
      const hitArtist = normalizeKey(hit.artist);
      if (targetArtist === hitArtist || (targetPrimary && hitArtist.includes(targetPrimary))) {
        score += 38;
      } else {
        const tTokens = getTokenList(artist).filter((t) => t.length > 1);
        const hTokens = getTokenList(hit.artist).filter((t) => t.length > 1);
        const hasArtistOverlap = tTokens.some((t) => hTokens.some((h) => h.includes(t) || t.includes(h)));
        if (hasArtistOverlap) score += 26;
        else score -= 12;
      }
    }

    // Duration match
    const targetDur = parseFloat(duration);
    const hitDur = parseFloat(hit.duration);
    if (isFinite(targetDur) && targetDur > 0 && isFinite(hitDur) && hitDur > 0) {
      const diff = Math.abs(hitDur - targetDur);
      if (diff <= 2) score += 25;
      else if (diff <= 5) score += 18;
      else if (diff <= 10) score += 9;
      else if (diff > 20) score -= Math.min(45, (diff - 20) * 1.2);
    }

    return score;
  }

  async function fetchFromLrcRed(title, artist, duration) {
    if (!title) return null;
    const trimmedTitle = decodeHtmlEntities(title).trim();
    const cleanTitle = cleanSongTitle(trimmedTitle);
    const primaryArtist = primaryArtistOf(artist);

    // Build search queries (most specific first)
    const queries = [];
    if (trimmedTitle && primaryArtist) queries.push(`${trimmedTitle} ${primaryArtist}`);
    if (trimmedTitle) queries.push(trimmedTitle);
    if (cleanTitle && cleanTitle.toLowerCase() !== trimmedTitle.toLowerCase()) {
      queries.push(primaryArtist ? `${cleanTitle} ${primaryArtist}` : cleanTitle);
    }
    const uniqueQueries = [...new Set(queries.filter(Boolean))];

    const hitMap = new Map();
    for (const q of uniqueQueries) {
      const data = await fetchJsonWithTimeout(`https://lrc.red/search.json?q=${encodeURIComponent(q)}`, {}, 8000);
      const hits = Array.isArray(data?.hits) ? data.hits : [];
      hits.forEach((h) => {
        if (h?.isrc && !hitMap.has(h.isrc)) hitMap.set(h.isrc, h);
      });
      if (hitMap.size >= 5) break;
    }
    if (!hitMap.size) return null;

    const scored = [...hitMap.values()]
      .map((hit) => ({ hit, score: scoreLrcRedHit(hit, trimmedTitle, artist, duration) }))
      .filter((x) => x.score >= 50)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);

    if (!scored.length) return null;

    // Inspect metadata (sync type + verified duration) and prefer word-synced versions
    const checked = await Promise.all(
      scored.map(async (entry) => {
        const meta = await fetchJsonWithTimeout(
          `https://lrc.red/s/${encodeURIComponent(entry.hit.isrc)}.json`,
          {},
          7000
        );
        const syncType = String(meta?.sync || '').toLowerCase();
        let score = entry.score;
        if (syncType === 'word') score += 30;
        else if (syncType === 'line') score += 6;

        const targetDur = parseFloat(duration);
        const metaDur = parseFloat(meta?.duration ?? entry.hit.duration);
        let durOk = true;
        if (isFinite(targetDur) && targetDur > 0 && isFinite(metaDur) && metaDur > 0) {
          const diff = Math.abs(metaDur - targetDur);
          // Reject lyric versions whose length clearly belongs to a different track cut.
          if (diff > 8) durOk = false;
          else if (diff > 4) score -= (diff - 4);
          else score += 8;
        }
        return { ...entry, meta, syncType, score, durOk };
      })
    );
    checked.sort((a, b) => b.score - a.score);
    const usable = checked.filter((c) => c.durOk);

    for (const candidate of usable.slice(0, 2)) {
      const { hit, meta, syncType } = candidate;
      if (syncType === 'plain') continue;

      const ttmlUrl = meta?.files?.ttml || `https://lrc.red/s/${hit.isrc}.ttml`;
      const lrcUrl = meta?.files?.lrc || `https://lrc.red/s/${hit.isrc}.lrc`;

      const ttml = await fetchTextWithTimeout(ttmlUrl, 9000);
      if (ttml) {
        const { lines, sync: parsedSync } = parseTtmlToLines(ttml);
        if (lines.length) {
          return {
            source: 'lrc.red',
            sync: parsedSync,
            lines,
            isrc: hit.isrc,
            cover: meta?.cover || hit.cover || null,
            matchedTitle: meta?.title || hit.title,
            matchedArtist: meta?.artist || hit.artist,
            duration: parseFloat(meta?.duration ?? hit.duration) || null
          };
        }
      }

      const lrc = await fetchTextWithTimeout(lrcUrl, 8000);
      if (lrc) {
        const lines = parseLrcToLines(lrc);
        if (lines.length) {
          return {
            source: 'lrc.red',
            sync: 'line',
            lines,
            isrc: hit.isrc,
            cover: meta?.cover || hit.cover || null,
            matchedTitle: meta?.title || hit.title,
            matchedArtist: meta?.artist || hit.artist,
            duration: parseFloat(meta?.duration ?? hit.duration) || null
          };
        }
      }
    }

    return null;
  }

  // ---------- LRCLIB (SECONDARY FALLBACK) ----------
  async function fetchFromLrcLib(title, artist, duration) {
    const cleanTitle = cleanSongTitle(title) || title || '';
    const primaryArtist = primaryArtistOf(artist) || artist || '';
    const targetTitle = normalizeKey(cleanTitle);
    const targetArtist = normalizeKey(artist);
    const candidates = [];

    const durNum = parseFloat(duration);
    const exactUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(cleanTitle)}&artist_name=${encodeURIComponent(primaryArtist)}${isFinite(durNum) && durNum > 0 ? `&duration=${encodeURIComponent(Math.round(durNum))}` : ''}`;
    const exact = await fetchJsonWithTimeout(exactUrl, {}, 7000);
    if (exact) candidates.push(exact);

    const searchUrl = `https://lrclib.net/api/search?track_name=${encodeURIComponent(cleanTitle)}&artist_name=${encodeURIComponent(primaryArtist)}`;
    const results = await fetchJsonWithTimeout(searchUrl, {}, 7000);
    if (Array.isArray(results)) candidates.push(...results);

    const seen = new Set();
    const valid = candidates.filter((item) => {
      if (!item) return false;
      const key = `${item.id || ''}|${item.trackName || ''}|${item.artistName || ''}`;
      if (seen.has(key)) return false;
      seen.add(key);

      const itemTitle = normalizeKey(cleanSongTitle(item.trackName));
      if (!itemTitle || !targetTitle) return false;
      const titleOk = itemTitle === targetTitle || itemTitle.includes(targetTitle) || targetTitle.includes(itemTitle);
      if (!titleOk) return false;
      if (isFinite(durNum) && durNum > 0) {
        const itemDur = parseFloat(item.duration);
        if (isFinite(itemDur) && itemDur > 0 && Math.abs(itemDur - durNum) > 8) return false;
      }

      if (!targetArtist) return true;
      const itemArtist = normalizeKey(item.artistName);
      if (itemArtist.includes(targetArtist) || targetArtist.includes(itemArtist)) return true;
      const tTokens = getTokenList(artist).filter((t) => t.length > 1);
      const iTokens = getTokenList(item.artistName);
      return tTokens.some((t) => iTokens.some((i) => i.includes(t) || t.includes(i)));
    });

    if (!valid.length) return null;

    valid.sort((a, b) => {
      const aSync = !!(a.syncedLyrics || a.lrc);
      const bSync = !!(b.syncedLyrics || b.lrc);
      if (aSync !== bSync) return aSync ? -1 : 1;

      if (isFinite(durNum) && durNum > 0) {
        const aDiff = Math.abs(parseFloat(a.duration) - durNum);
        const bDiff = Math.abs(parseFloat(b.duration) - durNum);
        const aVal = isFinite(aDiff) ? aDiff : 999;
        const bVal = isFinite(bDiff) ? bDiff : 999;
        if (Math.abs(aVal - bVal) > 1) return aVal - bVal;
      }

      const aLatin = !needsRoman(a.plainLyrics || a.syncedLyrics || '');
      const bLatin = !needsRoman(b.plainLyrics || b.syncedLyrics || '');
      if (aLatin !== bLatin) return aLatin ? -1 : 1;
      return 0;
    });

    for (const best of valid.slice(0, 3)) {
      const lrcText = best.syncedLyrics || best.lrc || null;
      if (lrcText) {
        const lines = parseLrcToLines(lrcText);
        if (lines.length) {
          return { source: 'lrclib', sync: 'line', lines, duration: parseFloat(best.duration) || null };
        }
      }
      if (best.plainLyrics) {
        return { source: 'lrclib', sync: 'plain', lines: [], plain: best.plainLyrics };
      }
    }
    return null;
  }

  // ---------- Romanization (Latin letters) ----------
  const needsRoman = (t) => /(?![\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}])\p{L}/u.test(t || '');
  const IND_C = 'k kh g gh n ch chh j jh n t th d dh n t th d dh n n p ph b bh m y r r l l zh v sh sh s h'.split(' ');
  const IND_V = 'a aa i ee u oo ri l e e e ai o o o au'.split(' ');
  const IND_M = 'aa i ee u oo ri ri e e e ai o o o au'.split(' ');
  const NUKTA = { k: 'q', g: 'gh', j: 'z', d: 'r', dh: 'rh', ph: 'f' };
  const HINGLISH = { 'में': 'mein', 'है': 'hai', 'हैं': 'hain', 'मैं': 'main', 'नहीं': 'nahi', 'यह': 'yeh', 'वह': 'woh', 'वो': 'woh', 'हूँ': 'hoon', 'हूं': 'hoon', 'क्यों': 'kyun', 'हाँ': 'haan', 'माँ': 'maa' };

  function indicWord(word) {
    if (HINGLISH[word]) return HINGLISH[word];
    const syl = [];
    let north = false, double = false;
    for (const ch of word) {
      const code = ch.codePointAt(0), block = code & ~0x7f, off = code - block, last = syl[syl.length - 1];
      north = north || block <= 0xa80;
      if (code >= 0x0d7a && code <= 0x0d7f) syl.push({ c: 'nnrllk'[code - 0x0d7a], v: '' });
      else if (code === 0x0a5c) syl.push({ c: 'r', v: 'a', inh: true });
      else if (code === 0x09ce) syl.push({ c: 't', v: '' });
      else if (code === 0x0a71) double = true;
      else if (off >= 0x15 && off <= 0x39) {
        let c = block === 0x980 && off === 0x2f ? 'j' : IND_C[off - 0x15];
        if (double) { c = c[0] + c; double = false; }
        syl.push({ c, v: 'a', inh: true });
      } else if (off >= 0x05 && off <= 0x14) syl.push({ c: '', v: IND_V[off - 0x05] });
      else if (off >= 0x66 && off <= 0x6f) syl.push({ c: String(off - 0x66), v: '' });
      else if (!last) continue;
      else if (off === 0x3c) last.c = block === 0x980 && last.c === 'j' ? 'y' : (NUKTA[last.c] || last.c);
      else if (off >= 0x3e && off <= 0x4c) Object.assign(last, { v: IND_M[off - 0x3e], inh: false });
      else if (off === 0x4d) Object.assign(last, { v: '', inh: false });
      else if (off === 0x01 || off === 0x02 || code === 0x0a70) last.n = true;
      else if (off === 0x03) last.h = true;
    }
    const n = syl.length;
    if (north && n > 1) {
      // Hindi drops the unwritten "a" at the end of a word and often in the middle
      if (syl[n - 1].inh && !syl[n - 1].n) syl[n - 1].v = '';
      for (let i = n - 2; i > 0; i--) {
        const s = syl[i];
        if (s.inh && !s.n && !syl[i - 1].n && syl[i - 1].v && syl[i + 1].c && syl[i + 1].v) s.v = '';
      }
    }
    return syl.map((s, i) => {
      let v = s.v;
      const closed = i === n - 2 && !syl[n - 1].v;
      if (v === 'aa' && !closed && !(i === 0 && (!s.c || (n === 1 && s.n)))) v = 'a';
      if (v === 'ee' && !closed) v = 'i';
      if (v === 'oo' && !closed && n > 1) v = 'u';
      const nasal = s.n ? (/^[pbm]/.test(syl[i + 1]?.c || '') ? 'm' : 'n') : '';
      return s.c + v + nasal + (s.h ? 'h' : '');
    }).join('');
  }

  const romanIndic = (t) => t.normalize('NFC').replace(/[\u0900-\u0D7F\u200C\u200D]+/g, indicWord);

  // Other scripts (Urdu, Japanese, Chinese, Korean...) use Google's unofficial romanization endpoint
  async function romanOnline(text) {
    const data = await fetchJsonWithTimeout(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=rm&q=${encodeURIComponent(text)}`, {}, 6000);
    return (data?.[0] || []).map((s) => s?.[3]).filter(Boolean).join(' ').trim();
  }

  function estimateWords(text, start, end) {
    const parts = String(text).split(/\s+/).filter(Boolean);
    const total = parts.join('').length || 1;
    const span = Math.max(0.3, end - start);
    let at = start;
    return parts.map((p) => {
      const w = { text: p, start: at, end: at + (span * p.length) / total };
      at = w.end;
      return w;
    });
  }

  async function romanizeResult(result) {
    const how = new Set();
    const roman = async (t) => {
      if (!needsRoman(t)) return t;
      const local = romanIndic(t);
      if (!needsRoman(local)) { how.add('romanized on this device'); return local; }
      const online = await romanOnline(t);
      how.add(online ? 'romanized with Google Translate' : 'some lines could not be romanized');
      return online || t;
    };
    const run = async (list, fn) => {
      for (let i = 0; i < list.length; i += 6) await Promise.all(list.slice(i, i + 6).map(fn));
    };
    if (result.sync === 'plain') {
      const rows = String(result.plain || '').split('\n');
      await run(rows.map((_, i) => i), async (i) => { rows[i] = await roman(rows[i]); });
      result.plain = rows.join('\n');
    } else {
      await run(result.lines, async (line) => {
        if (!needsRoman(line.text)) return;
        const words = line.words || [];
        line.text = await roman(line.text);
        if (!words.length) return;
        if (words.every((w) => !needsRoman(romanIndic(w.text)))) {
          words.forEach((w) => { w.text = romanIndic(w.text); });
        } else {
          line.words = estimateWords(line.text, words[0].start, words[words.length - 1].end);
          how.add('word timing estimated');
        }
      });
    }
    result.notes = [...how];
  }

  // ---------- Extra lyrics sources ----------
  async function fetchFromBetterLyrics(title, artist, duration, album) {
    const q = new URLSearchParams({ s: title, a: artist });
    if (album) q.set('al', album);
    if (duration) q.set('d', Math.round(duration));
    const data = await fetchJsonWithTimeout(`https://api.betterlyrics.org/getLyrics?${q}`, {}, 7000);
    if (!data?.ttml) return null;
    const parsed = parseTtmlToLines(data.ttml);
    return parsed.lines.length ? { source: 'betterlyrics', sync: parsed.sync, lines: parsed.lines } : null;
  }

  async function fetchFromLyricsPlus(title, artist, duration) {
    const q = new URLSearchParams({ title, artist });
    if (duration) q.set('duration', Math.round(duration));
    for (const base of ['https://lyricsplus.prjktla.workers.dev', 'https://lyricsplus.binimum.org', 'https://lyricsplus-seven.vercel.app']) {
      const data = await fetchJsonWithTimeout(`${base}/v2/lyrics/get?${q}`, {}, 4500);
      if (!data?.lyrics?.length) continue;
      const from = data.metadata?.source;
      const credit = `LyricsPlus (YouLy+)${from ? `, via ${from}` : ''}`;
      if (data.type === 'None') return { source: 'lyricsplus', credit, sync: 'plain', lines: [], plain: data.lyrics.map((l) => l.text).join('\n') };
      const lines = data.lyrics.map((l) => {
        const words = [];
        let joined = false;
        (data.type === 'Word' ? l.syllabus || [] : []).forEach((s) => {
          const text = String(s.text || '');
          const end = (s.time + s.duration) / 1000;
          if (joined && words.length) {
            words[words.length - 1].text += text.trim();
            words[words.length - 1].end = end;
          } else if (text.trim()) words.push({ text: text.trim(), start: s.time / 1000, end });
          joined = !/\s$/.test(text);
        });
        return { start: l.time / 1000, end: (l.time + l.duration) / 1000, text: String(l.text || '').trim(), words };
      }).filter((l) => l.text);
      return { source: 'lyricsplus', credit, sync: data.type === 'Word' ? 'word' : 'line', lines };
    }
    return null;
  }

  // Ask every source at once. Take the first word-synced answer, otherwise the best one.
  function pickLyrics(tasks) {
    return new Promise((resolve) => {
      let left = tasks.length, best = null, bestScore = 0;
      setTimeout(() => best && resolve(best), 6000);
      tasks.forEach((task, i) => task.catch(() => null).then((r) => {
        if (r && (r.lines?.length || r.plain)) {
          const text = r.plain || r.lines.map((l) => l.text).join(' ');
          const score = ({ word: 3, line: 2 }[r.sync] || 1) * 100 + (needsRoman(text) ? 0 : 10) + tasks.length - i;
          if (score > bestScore) { best = r; bestScore = score; }
          if (r.sync === 'word') resolve(r);
        }
        if (--left === 0) resolve(best);
      }));
    });
  }

  const SOURCE_NAMES = { 'lrc.red': 'lrc.red', lrclib: 'LRCLIB', betterlyrics: 'Better Lyrics (betterlyrics.org)' };
  const creditText = (r) => [`Lyrics from ${r.credit || SOURCE_NAMES[r.source] || r.source}`, ...(r.notes || [])].join('. ');

  // Word-by-word line above the seek bar
  let previewLine = null;
  function updatePreview(line, cur) {
    const box = bannerLyricPreviewText;
    if (!box || !line.words?.length) return;
    if (previewLine !== line || !box.firstElementChild) {
      previewLine = line;
      box.textContent = '';
      line.words.forEach((w, i) => {
        const span = document.createElement('span');
        span.className = 'lyric-word';
        span.textContent = w.text;
        box.append(span, i < line.words.length - 1 ? ' ' : '');
      });
      box.scrollLeft = 0;
    }
    updateWordsForLine({ words: line.words, wordEls: [...box.children] }, cur);
    const now = box.querySelector('.singing');
    if (now) box.scrollLeft = now.offsetLeft - box.clientWidth * 0.4;
  }

  // ---------- Lyrics UI Rendering ----------
  function setSyncBadges(meta, fallbackLabel) {
    const sourceLabel =
      meta.source === 'lrc.red' ? 'LRC.RED' :
      meta.source === 'lrclib' ? 'LRCLIB' :
      meta.source === 'none' ? '' : 'LYRICS';

    let playerBadge = sourceLabel || 'LYRICS';
    let lyricsBadge = sourceLabel || 'LYRICS';
    let wordSynced = false;

    if (meta.sync === 'word') {
      playerBadge = `${sourceLabel} • WORD`;
      lyricsBadge = 'WORD SYNC';
      wordSynced = true;
    } else if (meta.sync === 'line') {
      playerBadge = `${sourceLabel} • LINE`;
      lyricsBadge = 'LINE SYNC';
    } else if (meta.sync === 'plain') {
      playerBadge = `${sourceLabel} • PLAIN`;
      lyricsBadge = 'PLAIN LYRICS';
    } else {
      playerBadge = sourceLabel || fallbackLabel || 'LYRICS';
      lyricsBadge = fallbackLabel || sourceLabel || 'LYRICS';
    }

    if (fallbackLabel) {
      lyricsBadge = fallbackLabel;
    }

    if (syncQualityBadge) syncQualityBadge.textContent = playerBadge;
    if (lyricsSyncBadge) {
      lyricsSyncBadge.textContent = lyricsBadge;
      lyricsSyncBadge.classList.toggle('word-sync', wordSynced);
    }
  }

  function clearLyricsDisplay() {
    parsedLyrics = [];
    activeLyricIndex = -1;
    lyricsMeta = { source: 'none', sync: 'none', isrc: null };
    if (lyricsContainer) {
      lyricsContainer.innerHTML = '';
      lyricsContainer.style.display = 'flex';
      lyricsContainer.scrollTop = 0;
    }
    if (lyricsText) {
      lyricsText.textContent = '';
      lyricsText.style.display = 'none';
    }
    if (bannerLyricPreviewText) bannerLyricPreviewText.textContent = 'Tap to view lyrics';
    if (syncQualityBadge) syncQualityBadge.textContent = 'LRC.RED';
    if (lyricsSyncBadge) {
      lyricsSyncBadge.textContent = 'LRC.RED';
      lyricsSyncBadge.classList.remove('word-sync');
    }
  }

  function setLyricsLoading() {
    clearLyricsDisplay();
    if (syncQualityBadge) syncQualityBadge.textContent = 'LRC.RED';
    if (lyricsSyncBadge) lyricsSyncBadge.textContent = 'SEARCHING…';
    if (bannerLyricPreviewText) bannerLyricPreviewText.textContent = 'Finding lyrics…';
    if (lyricsContainer) {
      lyricsContainer.innerHTML = `
        <div class="lyrics-loading">
          <span class="lyrics-loading-spinner"></span>
          <span>Searching for word-by-word lyrics…</span>
        </div>`;
    }
  }

  function showLyricsMessage(message) {
    parsedLyrics = [];
    activeLyricIndex = -1;
    if (lyricsText) {
      lyricsText.style.display = 'none';
      lyricsText.textContent = '';
    }
    if (lyricsContainer) {
      lyricsContainer.style.display = 'flex';
      lyricsContainer.innerHTML = `<div class="lyrics-empty">${escapeHtml(message)}</div>`;
    }
    if (bannerLyricPreviewText) bannerLyricPreviewText.textContent = message;
  }

  function showNoLyrics(message) {
    lyricsMeta = { source: 'none', sync: 'none', isrc: null };
    setSyncBadges(lyricsMeta, 'NO LYRICS');
    if (syncQualityBadge) syncQualityBadge.textContent = 'LRC.RED';
    showLyricsMessage(message || 'No synced lyrics found for this track.');
  }

  function renderLyricsResult(result) {
    parsedLyrics = [];
    activeLyricIndex = -1;
    lyricsMeta = {
      source: result.source || 'none',
      sync: result.sync || 'none',
      isrc: result.isrc || null
    };

    // Plain lyrics (no timestamps) fallback
    if (result.sync === 'plain') {
      if (lyricsContainer) {
        lyricsContainer.innerHTML = '';
        lyricsContainer.style.display = 'none';
      }
      if (lyricsText) {
        lyricsText.style.display = 'block';
        lyricsText.textContent = `${result.plain || ''}\n\n${creditText(result)}`;
        lyricsText.scrollTop = 0;
      }
      setSyncBadges(lyricsMeta);
      const firstLine = String(result.plain || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find(Boolean);
      if (bannerLyricPreviewText) bannerLyricPreviewText.textContent = firstLine || 'Plain lyrics available';
      return;
    }

    if (lyricsText) {
      lyricsText.style.display = 'none';
      lyricsText.textContent = '';
    }
    if (!lyricsContainer) return;

    const lines = Array.isArray(result.lines) ? result.lines : [];
    if (!lines.length) {
      showNoLyrics();
      return;
    }

    lyricsContainer.style.display = 'flex';
    lyricsContainer.innerHTML = '';
    const fragment = document.createDocumentFragment();

    lines.forEach((line, index) => {
      const p = document.createElement('p');
      p.className = 'lyrics-line';
      p.dataset.index = String(index);
      p.dataset.start = String(line.start);
      p.dataset.end = String(line.end);

      if (!line.words?.length) {
        line.words = estimateWords(line.text, line.start, Math.min(line.end, line.start + line.text.length * 0.11 + 0.5));
        result.estimated = true;
      }
      const hasWords = line.words.length > 0;
      line.wordEls = [];

      if (hasWords) {
        line.words.forEach((word, wIdx) => {
          const span = document.createElement('span');
          span.className = 'lyric-word';
          span.textContent = word.text;
          span.dataset.start = String(word.start);
          span.dataset.end = String(word.end);
          span.addEventListener('click', (ev) => {
            ev.stopPropagation();
            seekToTime(word.start);
          });
          p.appendChild(span);
          line.wordEls.push(span);
          if (wIdx < line.words.length - 1) {
            p.appendChild(document.createTextNode(' '));
          }
        });
      } else {
        line.words = [];
        p.textContent = line.text;
      }

      p.addEventListener('click', () => seekToTime(line.start));
      line.el = p;
      fragment.appendChild(p);
      parsedLyrics.push(line);
    });

    lyricsContainer.appendChild(fragment);
    if (result.estimated) result.notes = [...new Set([...(result.notes || []), 'word timing estimated'])];
    const credit = document.createElement('div');
    credit.className = 'lyrics-credit';
    credit.textContent = creditText(result);
    lyricsContainer.appendChild(credit);
    lyricsContainer.scrollTop = 0;

    setSyncBadges(lyricsMeta);

    const firstLine = parsedLyrics[0]?.text || 'Lyrics ready';
    if (bannerLyricPreviewText) bannerLyricPreviewText.textContent = firstLine;

    syncLyricsToTime(audio.currentTime || 0, { forceScroll: true, instant: true });
    startKaraokeLoop();
  }

  // ---------- Word-by-Word Sync Engine ----------
  function findActiveLyricIndex(time) {
    if (!parsedLyrics.length) return -1;
    for (let i = parsedLyrics.length - 1; i >= 0; i--) {
      const line = parsedLyrics[i];
      const nextStart = parsedLyrics[i + 1] ? parsedLyrics[i + 1].start : Infinity;
      if (time >= line.start && time < nextStart) {
        if (i === parsedLyrics.length - 1 && isFinite(line.end) && time > line.end + 1.5) {
          return -1;
        }
        return i;
      }
    }
    return -1;
  }

  function updateWordsForLine(line, cur) {
    if (!line.wordEls || !line.wordEls.length) return;
    const words = line.words || [];
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const el = line.wordEls[i];
      if (!el) continue;

      let pct = 0;
      if (cur >= w.end) {
        pct = 100;
      } else if (cur > w.start) {
        pct = ((cur - w.start) / Math.max(0.01, w.end - w.start)) * 100;
      }
      pct = Math.max(0, Math.min(100, pct));

      el.style.setProperty('--word-p', `${pct.toFixed(1)}%`);
      el.classList.toggle('sung', pct >= 100);
      el.classList.toggle('singing', cur >= w.start && cur < w.end);
    }
  }

  function scrollLyricLineIntoCenter(el, instant = false) {
    if (!lyricsContainer || !el) return;
    const containerRect = lyricsContainer.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const targetTop =
      lyricsContainer.scrollTop +
      (elRect.top - containerRect.top) -
      lyricsContainer.clientHeight * 0.32;
    const maxScroll = Math.max(0, lyricsContainer.scrollHeight - lyricsContainer.clientHeight);
    const top = Math.max(0, Math.min(maxScroll, targetTop));

    if (instant || typeof lyricsContainer.scrollTo !== 'function') {
      lyricsContainer.scrollTop = top;
    } else {
      lyricsContainer.scrollTo({ top, behavior: 'smooth' });
    }
  }

  function syncLyricsToTime(cur, { forceScroll = false, instant = false } = {}) {
    if (!parsedLyrics.length) return;

    const idx = findActiveLyricIndex(cur);
    const lineChanged = idx !== activeLyricIndex;

    if (lineChanged) {
      parsedLyrics.forEach((line, i) => {
        if (!line.el) return;
        line.el.classList.toggle('active-line', i === idx);
        line.el.classList.toggle('past-line', idx >= 0 && i < idx);

        if (line.wordEls && i !== idx) {
          line.wordEls.forEach((el) => {
            el.classList.remove('singing');
            if (idx >= 0 && i < idx) el.classList.add('sung');
            else el.classList.remove('sung');
          });
        }
      });

      activeLyricIndex = idx;

      if (idx >= 0) {
        const activeLine = parsedLyrics[idx];
        if (activeLine.el && isLyricsViewOpen) {
          scrollLyricLineIntoCenter(activeLine.el, instant || forceScroll);
        }
        if (bannerLyricPreviewText) bannerLyricPreviewText.textContent = activeLine.text;
      } else {
        const lastLine = parsedLyrics[parsedLyrics.length - 1];
        const isOutro = cur > (lastLine.end || lastLine.start) + 1.5;
        const upcoming = parsedLyrics.find((l) => l.start > cur) || parsedLyrics[0];
        if (bannerLyricPreviewText) {
          bannerLyricPreviewText.textContent = isOutro ? '♪ Instrumental' : (upcoming?.text || 'Lyrics ready');
        }
      }
    }

    if (idx >= 0) {
      updateWordsForLine(parsedLyrics[idx], cur);
      updatePreview(parsedLyrics[idx], cur);
    }
  }

  function startKaraokeLoop() {
    if (karaokeRafId != null) return;
    const tick = () => {
      karaokeRafId = null;
      if (!parsedLyrics.length) return;
      syncLyricsToTime(audio.currentTime || 0);
      if (!audio.paused) {
        karaokeRafId = requestAnimationFrame(tick);
      }
    };
    karaokeRafId = requestAnimationFrame(tick);
  }

  function seekToTime(time) {
    if (!isFinite(time)) return;
    try {
      const maxTime = isFinite(audio.duration) && audio.duration > 0 ? Math.max(0, audio.duration - 0.05) : time;
      audio.currentTime = Math.max(0, Math.min(maxTime, time));
    } catch (e) {
      /* ignore seek errors */
    }
    syncLyricsToTime(audio.currentTime || time, { forceScroll: true });
    startKaraokeLoop();
  }

  // ---------- Lyrics Duration Check ----------
  // Rejects lyrics that belong to another version of the song (remix, extended, live).
  function lyricsDurationMatches(result, duration) {
    if (!result) return false;
    const target = parseFloat(duration);
    if (!isFinite(target) || target <= 0) return true;
    const reported = parseFloat(result.duration);
    if (isFinite(reported) && reported > 0 && Math.abs(reported - target) > 8) return false;
    const lines = result.lines || [];
    if (!lines.length) return true;
    let lastEnd = 0;
    for (let i = Math.max(0, lines.length - 5); i < lines.length; i++) {
      const l = lines[i];
      lastEnd = Math.max(lastEnd, l.end || l.start || 0);
    }
    if (isFinite(lastEnd) && lastEnd > target + 20) return false;
    return true;
  }

  // ---------- Lyrics Orchestrator ----------
  async function fetchLyrics(title, artist, duration) {
    if (!title) return;
    const requestId = ++lyricsRequestId;
    setLyricsLoading();
    const t = cleanSongTitle(title), a = primaryArtistOf(artist), d = parseFloat(duration) || 0;
    const result = await pickLyrics([
      fetchFromBetterLyrics(t, a, d, queue[currentIndex]?.raw?.album?.name),
      fetchFromLyricsPlus(t, a, d),
      fetchFromLrcRed(title, artist, duration),
      fetchFromLrcLib(title, artist, duration)
    ]);
    if (requestId !== lyricsRequestId) return;
    if (!result) return showNoLyrics();
    let finalResult = result;
    if (!lyricsDurationMatches(finalResult, d)) {
      // Lyrics length does not fit the track: try the strict duration-matched lookup once.
      const fallback = await fetchFromLrcLib(title, artist, duration);
      if (requestId !== lyricsRequestId) return;
      if (fallback && lyricsDurationMatches(fallback, d)) finalResult = fallback;
      else return showNoLyrics('No lyrics matched this track version.');
    }
    await romanizeResult(finalResult).catch((e) => console.error('Romanization failed', e));
    if (requestId === lyricsRequestId) renderLyricsResult(finalResult);
  }

  // ---------- Mini Lyrics Header, Likes, Queue, Volume ----------
  function getSongKey(item) {
    if (!item) return '';
    return item.id ? `id:${item.id}` : `t:${normalizeKey(item.title)}`;
  }

  function currentSongKey() {
    return getSongKey(queue[currentIndex]);
  }

  function updateLikeButtons(item = queue[currentIndex]) {
    const liked = likedSongKeys.has(getSongKey(item));
    [bannerLikeBtn, lyricsLikeBtn].forEach((btn) => {
      if (!btn) return;
      btn.classList.toggle('liked', liked);
      btn.setAttribute('aria-pressed', liked ? 'true' : 'false');
    });
  }

  function toggleLike() {
    const key = currentSongKey();
    if (!key) return;
    if (likedSongKeys.has(key)) likedSongKeys.delete(key);
    else likedSongKeys.add(key);
    try {
      localStorage.setItem('likedSongs', JSON.stringify([...likedSongKeys]));
    } catch (e) {
      /* ignore storage errors */
    }
    updateLikeButtons();
  }

  function refreshLyricsMiniHeader(item = queue[currentIndex]) {
    const cover = item?.cover || FALLBACK_COVER;
    const title = item?.title || 'No song';
    const artist = item?.artist || '—';
    if (lyricsMiniCover) lyricsMiniCover.src = cover;
    if (lyricsMiniTitle) lyricsMiniTitle.textContent = title;
    if (lyricsMiniArtist) lyricsMiniArtist.textContent = artist;
    updateLikeButtons(item);
  }

  function closeQueueDrawer() {
    if (bannerQueueDrawer) bannerQueueDrawer.classList.remove('open');
  }

  function renderQueueDrawer() {
    if (!bannerQueueList) return;
    if (!queue.length) {
      bannerQueueList.innerHTML = '<p class="queue-empty">Queue is empty</p>';
      return;
    }
    bannerQueueList.innerHTML = '';
    queue.forEach((item, index) => {
      const div = document.createElement('div');
      div.className = `queue-item${index === currentIndex ? ' current' : ''}`;
      div.innerHTML = `
        <img src="${escapeHtml(item.cover || FALLBACK_COVER)}" alt="${escapeHtml(item.title || 'Track')}">
        <div class="queue-item-meta">
          <h4>${escapeHtml(item.title || 'Unknown')}</h4>
          <p>${escapeHtml(item.artist || '—')}</p>
        </div>
      `;
      div.addEventListener('click', () => {
        playIndex(index);
        closeQueueDrawer();
      });
      bannerQueueList.appendChild(div);
    });
  }

  function updateVolumeSliderVisual() {
    if (!bannerVolumeSlider) return;
    const val = Math.max(0, Math.min(1, parseFloat(bannerVolumeSlider.value) || 0));
    bannerVolumeSlider.style.background =
      `linear-gradient(90deg, rgba(255,255,255,0.92) 0%, rgba(255,255,255,0.92) ${(val * 100).toFixed(1)}%, rgba(255,255,255,0.2) ${(val * 100).toFixed(1)}%, rgba(255,255,255,0.2) 100%)`;
  }

  // ---------- Player <-> Lyrics View Switching ----------
  function setLyricsView(open) {
    const next = !!open;
    isLyricsViewOpen = next;

    if (playerContainer) playerContainer.classList.toggle('lyrics-open', next);
    if (pillModePlayer) pillModePlayer.classList.toggle('active', !next);
    if (pillModeLyrics) pillModeLyrics.classList.toggle('active', next);

    // Keep hidden view out of keyboard / screen-reader navigation
    if (playerViewEl) {
      playerViewEl.inert = next;
      playerViewEl.setAttribute('aria-hidden', next ? 'true' : 'false');
    }
    if (lyricsViewEl) {
      lyricsViewEl.inert = !next;
      lyricsViewEl.setAttribute('aria-hidden', next ? 'false' : 'true');
    }

    if (next) {
      refreshLyricsMiniHeader();
      closeQueueDrawer();
      requestAnimationFrame(() => {
        syncLyricsToTime(audio.currentTime || 0, { forceScroll: true, instant: true });
        startKaraokeLoop();
      });
    }
  }

  function openLyricsView() {
    if (!musicBanner || musicBanner.style.display === 'none') return;
    if (isLyricsViewOpen) return;
    setLyricsView(true);
    if (window.history && history.pushState) {
      history.pushState(
        { ...(window.history.state || {}), bannerView: true, lyricsView: true },
        'Lyrics',
        '#lyrics'
      );
    }
  }

  function requestCloseLyricsView() {
    if (!isLyricsViewOpen) return;
    const hasLyricsHistory = !!(window.history && window.history.state && window.history.state.lyricsView);
    setLyricsView(false);
    if (hasLyricsHistory) {
      history.back();
    }
  }

  function setLyricsViewFromHistory(open) {
    setLyricsView(open);
  }

  // ---------- Event Listeners for Player & Lyrics UI ----------

  if (bannerLyricPreview) bannerLyricPreview.addEventListener('click', openLyricsView);
  if (showLyricsBtn) showLyricsBtn.addEventListener('click', openLyricsView);

  if (topLyricsPillBtn) {
    topLyricsPillBtn.addEventListener('click', () => {
      if (isLyricsViewOpen) requestCloseLyricsView();
      else openLyricsView();
    });
  }
  if (pillModeLyrics) pillModeLyrics.addEventListener('click', openLyricsView);
  if (pillModePlayer) pillModePlayer.addEventListener('click', requestCloseLyricsView);

  if (closeLyricsBtn) closeLyricsBtn.addEventListener('click', requestCloseLyricsView);
  if (lyricsMiniBack) lyricsMiniBack.addEventListener('click', requestCloseLyricsView);
  if (lyricsClickArea) lyricsClickArea.addEventListener('click', requestCloseLyricsView);

  if (bannerLikeBtn) bannerLikeBtn.addEventListener('click', toggleLike);
  if (lyricsLikeBtn) lyricsLikeBtn.addEventListener('click', toggleLike);

  if (bannerVolumeSlider) {
    const initialVol = audio.volume;
    bannerVolumeSlider.value = String(initialVol);
    updateVolumeSliderVisual();
    bannerVolumeSlider.addEventListener('input', () => {
      const vol = Math.max(0, Math.min(1, parseFloat(bannerVolumeSlider.value) || 0));
      audio.volume = vol;
      if (vol > 0) audio.muted = false;
      updateVolumeSliderVisual();
    });
  }

  if (toggleQueueBtn) {
    toggleQueueBtn.addEventListener('click', () => {
      if (!bannerQueueDrawer) return;
      const willOpen = !bannerQueueDrawer.classList.contains('open');
      if (willOpen) {
        renderQueueDrawer();
        bannerQueueDrawer.classList.add('open');
      } else {
        closeQueueDrawer();
      }
    });
  }
  if (closeQueueBtn) closeQueueBtn.addEventListener('click', closeQueueDrawer);

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (bannerQueueDrawer && bannerQueueDrawer.classList.contains('open')) {
      closeQueueDrawer();
    } else if (isLyricsViewOpen) {
      requestCloseLyricsView();
    }
  });

  // UI Updates
  function updateUI(item, playing) {
    const cover = item?.cover || FALLBACK_COVER;
    const title = item?.title || 'No song';
    const artist = item?.artist || '—';

    // Update floating player
    if (imgEl) imgEl.src = cover;
    if (titleEl) titleEl.textContent = title;
    if (artistEl) artistEl.textContent = artist;
    if (playBtn) playBtn.innerHTML = playing ? '<i data-lucide="pause"></i>' : '<i data-lucide="play"></i>';

    // Update compact footer
    if (footerTrackImage) footerTrackImage.src = cover;
    if (footerTrackTitle) footerTrackTitle.textContent = title;
    if (footerTrackArtist) footerTrackArtist.textContent = artist;
    if (footerPlayBtn) footerPlayBtn.innerHTML = playing ? '<i data-lucide="pause"></i>' : '<i data-lucide="play"></i>';

    // Show/hide compact footer based on whether we have a song
    if (compactFooter) {
      if (item && title !== 'No song') {
        compactFooter.style.display = 'flex';
        compactFooter.classList.add('active');
      } else {
        compactFooter.style.display = 'none';
        compactFooter.classList.remove('active');
      }
    }
    // Update music banner
    if (bannerCover) bannerCover.src = cover;
    if (bannerTitle) bannerTitle.textContent = title;
    if (bannerArtist) bannerArtist.textContent = artist;
    if (bannerContextLabel) {
      bannerContextLabel.textContent = item && title !== 'No song'
        ? `Playing from ${primaryArtistOf(artist) || artist}`
        : 'Playing Now';
    }
    if (explicitBadge) {
      const explicit =
        item?.raw?.explicitContent === true ||
        item?.raw?.explicitContent === 'true' ||
        item?.raw?.explicit === true;
      explicitBadge.style.display = explicit ? 'inline-flex' : 'none';
    }
    if (bannerPlayPauseBtn) bannerPlayPauseBtn.innerHTML = playing ? '<i data-lucide="pause"></i>' : '<i data-lucide="play"></i>';
    if (playerContainer) {
      playerContainer.style.setProperty('--banner-cover-url', `url("${cover}")`);
    }
    const qualityEl = document.getElementById('audio-quality-label');
    if (qualityEl) {
      const m = item?.url?.match(/_(\d+)\.(mp4|m4a|mp3)/i);
      qualityEl.textContent = m ? `${m[1]} kbps ${m[2].toLowerCase() === 'mp3' ? 'MP3' : 'AAC'}` : item && !item.url ? 'Loading quality' : '';
    }
    refreshLyricsMiniHeader(item);
    if (bannerQueueDrawer && bannerQueueDrawer.classList.contains('open')) renderQueueDrawer();
    markSearchPlaying();

    refreshIcons();
  }

  // Recently Played
  function saveRecentlyToStorage() {
    localStorage.setItem('recentSongs', JSON.stringify(recentlyPlayed));
  }

  function loadRecentlyFromStorage() {
    try {
      const data = JSON.parse(localStorage.getItem('recentSongs')) || [];
      recentlyPlayed = data;
    } catch (e) {
      recentlyPlayed = [];
    }
    renderRecently();
  }

  function addToRecently(item) {
    if (!item) return;
    const key = item.id ? 'id:' + item.id : 't:' + item.title;
    // Include the current quality setting in the item
    recentlyPlayed = recentlyPlayed.filter(x => x._k !== key);
    recentlyPlayed.unshift({ ...item, _k: key, quality: qualitySetting });
    recentlyPlayed = recentlyPlayed.slice(0, 12);
    saveRecentlyToStorage();
    renderRecently();
  }

  function renderRecently() {
    if (!homeLoaded || !homeFeedWrap) return;
    homeData.recent = recentlyPlayed.slice(0, 10);
    renderHomeSections();
  }

  // Search and Queue
  async function searchAndQueue(query, autoplay = true) {
    if (!query || !isYtMusicEnabled()) return;
    try {
      const data = await searchYtMusic(query, 'song');
      queue = (data?.songs || []).map(ytSongToQueueItem).filter(Boolean);
      currentIndex = queue.length ? 0 : -1;
      if (autoplay && currentIndex >= 0) await playIndex(currentIndex);
    } catch (e) {
      console.error('YouTube Music search failed', e);
    }
  }

  // ===== YouTube Music discovery helpers (audio still comes from JioSaavn) =====
  function ytArtistNames(song) {
    return (Array.isArray(song?.artists) ? song.artists : [])
      .map((artist) => (typeof artist === 'string' ? artist : artist?.name))
      .filter(Boolean)
      .join(', ');
  }

  function ytSongToQueueItem(song) {
    if (!song || !song.id || !song.title) return null;
    return {
      provider: 'youtube_music',
      ytId: String(song.id),
      id: null,
      title: song.title,
      artist: ytArtistNames(song) || 'Unknown Artist',
      cover: song.thumbnail || FALLBACK_COVER,
      duration: song.duration || null,
      url: null,
      raw: { ...song, provider: 'youtube_music' }
    };
  }

  function ytSearchRowItem(item) {
    if (!item || !item.id) return null;
    if (item.type === 'artist') {
      return { type: 'artist', provider: 'youtube_music', id: item.id, title: item.name || 'Artist', subtitle: item.subscribers ? `Artist • ${item.subscribers}` : 'Artist', cover: item.thumbnail || FALLBACK_COVER, raw: item };
    }
    if (item.type === 'album') {
      return { type: 'album', provider: 'youtube_music', id: item.id, title: item.title || 'Album', subtitle: `Album${item.year ? ` • ${item.year}` : ''}`, cover: item.thumbnail || FALLBACK_COVER, raw: item };
    }
    if (item.type === 'playlist') {
      return { type: 'playlist', provider: 'youtube_music', id: item.id, title: item.title || 'Playlist', subtitle: `Playlist${item.trackCount ? ` • ${item.trackCount} songs` : ''}`, cover: item.thumbnail || FALLBACK_COVER, raw: item };
    }
    return { type: 'song', provider: 'youtube_music', id: item.id, title: item.title || 'Unknown', subtitle: ytArtistNames(item) || 'Unknown Artist', cover: item.thumbnail || FALLBACK_COVER, raw: item };
  }

  function ytIdOf(item) {
    if (!item) return null;
    if (item.ytId) return item.ytId;
    if (item.provider === 'youtube_music') return item.raw?.id || null;
    return null;
  }

  // Second playback source: YouTube Music streaming data through the provider.
  function ytStreamUrlFor(item, quality = qualitySetting) {
    if (!isYtMusicEnabled()) return null;
    const ytId = ytIdOf(item);
    if (!ytId) return null;
    return ytStreamProxyUrl(ytId, quality || 'auto');
  }

  // Match a YouTube Music track to JioSaavn once for audio. JioSaavn gives only the playback id.
  // Title, artist and cover stay from YouTube Music. If there is no match, YouTube streaming
  // data is used as the second playback source.
  async function resolveYtQueueItem(item) {
    if (!item || item.provider !== 'youtube_music' || item.resolvedJiosaavn || item.jiosaavnChecked) return item;
    if (item._matchPromise) { await item._matchPromise; return item; }
    item._matchPromise = (async () => {
      const raw = item.raw || {};
      const ytId = item.ytId || raw.id || null;
      let match = null;
      try {
        match = await findBestJiosaavnMatch({
          title: raw.title || item.title,
          artists: Array.isArray(raw.artists) ? raw.artists : (item.artist && item.artist !== 'Unknown Artist' ? [{ name: item.artist }] : []),
          duration: raw.duration || item.duration || null
        });
      } catch (error) {
        console.warn('JioSaavn match failed', error);
      }
      item.jiosaavnChecked = true;
      if (!match?.song?.id) {
        item.resolvedJiosaavn = false;
        item.ytId = ytId || item.ytId || null;
        item.unavailable = false;
        item.streamDetails = null;
        return;
      }
      // Store the JioSaavn song only for playback. Do not replace YT metadata.
      item.id = match.song.id;
      item.playbackRaw = match.song;
      item.ytId = ytId || item.ytId || null;
      item.resolvedJiosaavn = true;
      item.unavailable = false;
      item.streamDetails = null;
    })().finally(() => { item._matchPromise = null; });
    await item._matchPromise;
    return item;
  }

  async function ensureUrlFor(index, quality = qualitySetting) {
    const item=queue[index]; if(!item) return null;
    if(item.url && item.urlQuality===quality) return item.url;
    if (item.provider === 'youtube_music') {
      await resolveYtQueueItem(item);
      if (item.resolvedJiosaavn && item.id) {
        try {
          if(!item.streamDetails) {
            const res=await fetch(`${API_BASE}/api/songs?ids=${encodeURIComponent(item.id)}`);
            const d=await res.json(); item.streamDetails=d?.data?.[0]||d?.data||null;
          }
          const full=item.streamDetails;
          if (full) {
            // JioSaavn is used only for audio. Keep YouTube Music title/artist/cover.
            item.playbackRaw = full;
            const url = extractPlayableUrl(full, quality);
            if (url) {
              item.url = url; item.urlQuality = quality;
              item.playbackSource = 'jiosaavn';
              return url;
            }
          }
        } catch(e) { console.warn('JioSaavn stream details failed, trying YouTube Music', e); }
      }
      // First source (JioSaavn) is missing or failed. Use YouTube Music streaming data.
      const ytUrl = ytStreamUrlFor(item, quality);
      if (ytUrl) {
        item.url = ytUrl; item.urlQuality = quality;
        item.playbackSource = 'youtube';
        item.unavailable = false;
        return ytUrl;
      }
      item.unavailable = true;
      return null;
    }
    try {
      if(!item.streamDetails) {
        const res=await fetch(`${API_BASE}/api/songs?ids=${encodeURIComponent(item.id)}`);
        const d=await res.json(); item.streamDetails=d?.data?.[0]||d?.data||null;
      }
      const full=item.streamDetails; if(!full) return null;
      // Refresh raw metadata so album/artist actions work for restored sessions too.
      item.raw = full;
      item.title=getTitle(full)||item.title; item.artist=getArtist(full)||item.artist;
      item.cover=getCover(full)||item.cover; item.duration=Number(full.duration)||item.duration;
      item.url=extractPlayableUrl(full,quality); item.urlQuality=quality;
      item.playbackSource = 'jiosaavn';
      return item.url||null;
    } catch(e) { console.error('Details failed',e); return null; }
  }

  function toQueueItem(song) {
    if (!song) return null;
    return { id:song.id, title:getTitle(song), artist:getArtist(song), cover:getCover(song), duration:song.duration, url:null, raw:song };
  }

  function songArtist(song) {
    const raw = song?.raw || song || {};
    if (raw.provider === 'youtube_music') {
      const first = Array.isArray(raw.artists) ? raw.artists.find((a) => a && (a.id || a.name)) : null;
      if (!first) return null;
      const name = typeof first === 'string' ? first : first.name;
      if (!name) return null;
      return {
        id: typeof first === 'string' ? null : first.id || null,
        name,
        image: song?.cover || raw.thumbnail || FALLBACK_COVER,
        provider: 'youtube_music'
      };
    }
    const asObj = (v) => (v && typeof v === 'object' ? v : null);
    const primary =
      asObj(raw.artists?.primary?.[0]) ||
      asObj(Array.isArray(raw.artists) ? raw.artists[0] : raw.artists) ||
      asObj(Array.isArray(raw.artist) ? raw.artist[0] : raw.artist) ||
      asObj(Array.isArray(raw.primaryArtists) ? raw.primaryArtists[0] : raw.primaryArtists) || null;
    const name =
      primary?.name ||
      (typeof raw.artist === 'string' ? raw.artist : '') ||
      (typeof raw.primaryArtists === 'string' ? raw.primaryArtists : '') ||
      song?.artist ||
      getArtist(raw);
    const id = primary?.id || raw.artistId || raw.artist_id || raw.primaryArtistId || null;
    if (!name) return null;
    const imgRaw = primary?.image;
    const img = Array.isArray(imgRaw) ? (imgRaw[0]?.url || imgRaw[0]?.link || imgRaw[0]) : imgRaw;
    return { id, name, image: (typeof img === 'string' && img) || song?.cover || getCover(raw) };
  }

  function songAlbum(song) {
    const raw = song?.raw || song || {};
    if (raw.provider === 'youtube_music') {
      const album = asAlbumObj(raw.album);
      if (!album || !album.id || !album.title) return null;
      return { id: album.id, name: album.title, provider: 'youtube_music' };
    }
    const album = asAlbumObj(raw.album) || asAlbumObj(Array.isArray(raw.albums) ? raw.albums[0] : raw.albums);
    const id = album?.id || raw.albumId || raw.album_id || null;
    const name = album?.name || album?.title || (typeof raw.album === 'string' ? raw.album : '') || song?.album || 'Album';
    return id ? { id, name } : null;
  }
  function asAlbumObj(v) { return v && typeof v === 'object' ? v : null; }

  // Song radio comes from YouTube Music related songs. JioSaavn is never used for discovery.
  async function fetchYtRadioItems(song) {
    const ytId = song?.ytId || (song?.provider === 'youtube_music' ? song?.raw?.id : null) || null;
    if (!ytId) return [];
    try {
      const related = await getYtRelated(ytId);
      return (related?.songs || []).map(ytSongToQueueItem).filter(Boolean).filter((item) => item.ytId !== ytId);
    } catch (error) {
      console.warn('YouTube Music related songs failed', error);
      return [];
    }
  }

  async function startSongRadio(song=currentSong()) {
    if(!song) return;
    songRadioEnabled=true;
    const items = await fetchYtRadioItems(song);
    if (!items.length) { closeSongActionsMenu(); return; }
    const current = currentSong();
    const same = !!current && ((song.ytId && current.ytId === song.ytId) || (song.id && current.id === song.id));
    const base = same ? current : song;
    queue = [base, ...items];
    currentIndex = 0;
    queueSource = 'song-radio';
    closeSongActionsMenu();
    if (!same) await playIndex(0);
  }

  let openSongActionsMenu = () => {};
  let closeSongActionsMenu = () => {};

  function startAudioPlayback(item, token, options = {}) {
    const url = item?.url;
    if (!url) return false;
    const resumeAt = Math.max(0, Number(options.resumeAt) || 0);
    audio.pause(); audio.src = url; audio.load();
    const onReady=async()=>{
      audio.removeEventListener('loadedmetadata',onReady);
      if(token!==streamRequestToken) return;
      if(options.resumeAt!=null&&Number.isFinite(audio.duration)) audio.currentTime=Math.min(resumeAt,Math.max(0,audio.duration-.25));
      if(options.autoplay!==false) {
        try{await audio.play();isPlaying=true;}
        catch(e){
          console.error('Play failed',e);isPlaying=false;
          if (e?.name === 'NotSupportedError') switchToYtStream(item, token, options);
        }
      }
      else isPlaying=false;
      updateUI(item,isPlaying); addToRecently(item); setMediaSession(item);
      if (item.id) updateSongUrlInAddress(item.id);
      savePlayerState();
      fetchLyrics(item.title||getTitle(item.raw),item.artist||getArtist(item.raw),item.duration||item.raw?.duration);
    };
    audio.addEventListener('loadedmetadata',onReady,{once:true});
    if(audio.readyState>=1) onReady();
    return true;
  }

  // Move the current song from JioSaavn to the YouTube Music stream on playback failure.
  function switchToYtStream(item, token, options = {}) {
    if (!item || token !== streamRequestToken) return false;
    if (item.playbackSource === 'youtube' || item._ytFallbackTried) return false;
    const ytUrl = ytStreamUrlFor(item, options.quality || qualitySetting);
    if (!ytUrl) return false;
    item._ytFallbackTried = true;
    item.playbackSource = 'youtube';
    item.url = ytUrl;
    item.urlQuality = options.quality || qualitySetting;
    item.unavailable = false;
    const currentAt = Number(audio.currentTime);
    const nextOptions = {
      ...options,
      resumeAt: Number.isFinite(currentAt) && currentAt > 1 ? currentAt : Math.max(0, Number(options.resumeAt) || 0)
    };
    console.warn('Using YouTube Music stream fallback for', item.title || item.ytId);
    return startAudioPlayback(item, token, nextOptions);
  }

  audio.addEventListener('error', () => {
    const item = currentSong();
    if (!item || !audio.src) return;
    if (item.playbackSource === 'jiosaavn') {
      switchToYtStream(item, streamRequestToken, item._playOptions || {});
    }
  });

  async function playIndex(index, options = {}) {
    if(index<0||index>=queue.length) return;
    const token=++streamRequestToken, item=queue[index];
    const quality=options.quality||qualitySetting;
    const playOptions = { ...options, quality, resumeAt: Math.max(0, Number(options.resumeAt) || 0) };
    currentIndex=index; updateUI(item,false); clearLyricsDisplay();
    item._ytFallbackTried = false;
    item._playOptions = playOptions;
    const url=await ensureUrlFor(index,quality);
    if(token!==streamRequestToken||!url) {
      if(!url&&token===streamRequestToken) alert('This song is not available for playback.');
      return;
    }
    startAudioPlayback(item, token, playOptions);
  }

  async function nextSong() {
    if (!queue.length) {
      const last = (recentlyPlayed && recentlyPlayed[0]) || null;
      const items = await fetchYtRadioItems(last);
      if (items.length) {
        queue = items;
        currentIndex = 0;
        await playIndex(0);
      }
      return;
    }
    const currentSong = queue[currentIndex];
    const atEnd = currentIndex >= queue.length - 1;
    if ((atEnd || queue.length === 1) && currentSong && (currentSong.id || currentSong.ytId)) {
      if (queueSource === 'search-single' || queueSource === 'song-radio') songRadioEnabled = true;
      const items = await fetchYtRadioItems(currentSong);
      if (items.length) {
        queue = items;
        currentIndex = 0;
        await playIndex(0);
        return;
      } else {
        isPlaying = false;
        updateUI(queue[currentIndex], false);
        return;
      }
    }
    let n;
    if (shuffleMode) {
      n = Math.floor(Math.random() * queue.length);
      if (queue.length > 1 && n === currentIndex) n = (n + 1) % queue.length;
    } else {
      n = (currentIndex + 1) % queue.length;
    }
    await playIndex(n);
  }

  async function prevSong() {
    if (!queue.length) return;
    let n;
    if (shuffleMode) {
      n = Math.floor(Math.random() * queue.length);
      if (queue.length > 1 && n === currentIndex) n = (n + 1) % queue.length;
    } else {
      n = (currentIndex - 1 + queue.length) % queue.length;
    }
    await playIndex(n);
  }

  async function togglePlay() {
    if (!audio.src) {
      await searchAndQueue('90s hindi', true);
      return;
    }
    if (audio.paused) {
      try {
        await audio.play();
        isPlaying = true;
      } catch (e) {
        console.error('Play failed', e);
      }
    } else {
      audio.pause();
      isPlaying = false;
    }
    updateUI(queue[currentIndex], isPlaying);
  }

  // Progress, remaining time and lyrics sync
  function updateProgressUI() {
    const cur = audio.currentTime || 0;
    const dur = isFinite(audio.duration) ? audio.duration : 0;
    const pct = dur > 0 ? (cur / dur) * 100 : 0;
    if (progressFill) progressFill.style.width = pct + '%';
    if (bannerProgressFill) bannerProgressFill.style.width = pct + '%';
    if (bannerProgressHandle) bannerProgressHandle.style.left = pct + '%';
    if (footerProgressFill) footerProgressFill.style.width = pct + '%';
    if (currentTimeEl) currentTimeEl.textContent = formatClock(cur);
    if (durationEl) durationEl.textContent = dur > 0 ? `-${formatClock(Math.max(0, dur - cur))}` : '0:00';
  }

  audio.addEventListener('timeupdate', () => {
    updateProgressUI();
    syncLyricsToTime(audio.currentTime || 0);
  });

  audio.addEventListener('loadedmetadata', updateProgressUI);
  audio.addEventListener('durationchange', updateProgressUI);
  audio.addEventListener('seeked', () => {
    updateProgressUI();
    syncLyricsToTime(audio.currentTime || 0, { forceScroll: true });
    startKaraokeLoop();
  });

  // Click-to-seek handler for the main (non-banner) player
  if (progressTrack) {
    progressTrack.addEventListener('click', e => {
      const rect = progressTrack.getBoundingClientRect();
      const pct = (e.clientX - rect.left) / rect.width;
      if (isFinite(audio.duration)) audio.currentTime = Math.max(0, Math.min(1, pct)) * audio.duration;
    });
  }

  // Enhanced seeking logic (drag and click) for the music banner progress bar
  let isSeeking = false;

  function handleSeek(e) {
    if (!isFinite(audio.duration)) return;

    e.preventDefault();

    const trackRect = bannerProgressTrack.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;

    let percent = (clientX - trackRect.left) / trackRect.width;
    percent = Math.max(0, Math.min(1, percent));

    const newTime = percent * audio.duration;
    audio.currentTime = newTime;

    // Immediate UI update for responsiveness
    updateProgressUI();
    syncLyricsToTime(newTime, { forceScroll: true });
  }

  function startSeeking(e) {
    isSeeking = true;
    handleSeek(e);

    document.addEventListener('mousemove', handleSeek);
    document.addEventListener('touchmove', handleSeek, { passive: false });

    document.addEventListener('mouseup', stopSeeking);
    document.addEventListener('touchend', stopSeeking);
  }

  function stopSeeking() {
    isSeeking = false;
    document.removeEventListener('mousemove', handleSeek);
    document.removeEventListener('touchmove', handleSeek);
    document.removeEventListener('mouseup', stopSeeking);
    document.removeEventListener('touchend', stopSeeking);
  }

  if (bannerProgressTrack) {
    bannerProgressTrack.addEventListener('mousedown', startSeeking);
    bannerProgressTrack.addEventListener('touchstart', startSeeking, { passive: false });
  }

  audio.addEventListener('play', () => {
    isPlaying = true;
    updateUI(queue[currentIndex], true);
    startKaraokeLoop();
  });

  audio.addEventListener('pause', () => {
    isPlaying = false;
    updateUI(queue[currentIndex], false);
  });

  audio.addEventListener('loadedmetadata', () => {
    // Refresh lyrics visibility if user is already inside the lyrics view
    if (isLyricsViewOpen) {
      requestAnimationFrame(() => syncLyricsToTime(audio.currentTime || 0, { forceScroll: true, instant: true }));
    }
  });

  // MODIFIED: Ended event listener with suggestions
  audio.addEventListener('ended', async () => {
    if (repeatMode) {
      playIndex(currentIndex);
    } else {
      // Check if we're at the end of the current queue
      if (currentIndex >= queue.length - 1) {
        // Continue with YouTube Music related songs for the current track.
        const currentSong = queue[currentIndex];
        if (currentSong && (currentSong.id || currentSong.ytId)) {
          // Standalone tracks automatically continue into song radio.
          if (queueSource === 'search-single') songRadioEnabled = true;
          const items = await fetchYtRadioItems(currentSong);
          if (items.length > 0) {
            queue = items;
            currentIndex = 0;
            await playIndex(0);
            return;
          } else if (queueSource === 'search-single') {
            isPlaying = false;
            updateUI(queue[currentIndex], false);
            return;
          }
        } else if (queueSource === 'search-single') {
          isPlaying = false;
          updateUI(queue[currentIndex], false);
          return;
        }
      }

      // If no suggestions or not at end of queue, proceed normally
      nextSong();
    }
  });

  // Media Session
  function setMediaSession(item) {
    if (!('mediaSession' in navigator) || !item) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: item.title,
        artist: item.artist,
        artwork: [{ src: item.cover || FALLBACK_COVER, sizes: '512x512', type: 'image/png' }]
      });
      navigator.mediaSession.setActionHandler('play', () => audio.play());
      navigator.mediaSession.setActionHandler('pause', () => audio.pause());
      navigator.mediaSession.setActionHandler('previoustrack', prevSong);
      navigator.mediaSession.setActionHandler('nexttrack', nextSong);
      navigator.mediaSession.setActionHandler('seekto', e => {
        if (e.seekTime != null) audio.currentTime = e.seekTime;
      });
    } catch (e) {
      console.warn('Media session setup failed', e);
    }
  }

  // Music Banner Controls
  const settingsSheet = document.getElementById('settings-sheet');
  const closeSettings = document.getElementById('close-settings');

  function refreshQualityButtons() {
    document.querySelectorAll('.quality-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.quality === qualitySetting);
    });
  }

  document.querySelectorAll('.quality-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const nextQuality=btn.dataset.quality;
      if(!nextQuality||nextQuality===qualitySetting) return;
      const wasPlaying=!audio.paused&&!audio.ended, resumeAt=Number(audio.currentTime)||0;
      qualitySetting=nextQuality; localStorage.setItem('qualitySetting',qualitySetting); refreshQualityButtons();
      if(currentSong()?.id) {
        const label=document.getElementById('audio-quality-label'); if(label) label.textContent='Changing…';
        await playIndex(currentIndex,{quality:nextQuality,resumeAt,autoplay:wasPlaying});
      }
    });
  });

  if (document.querySelector('.header-icons button:last-child')) {
    document.querySelector('.header-icons button:last-child').addEventListener('click', () => {
      if (settingsSheet) {
        settingsSheet.classList.add('active');
        refreshQualityButtons();
        history.pushState({ settingsView: true }, 'Settings', '#settings');
      }
    });
  }

  if (closeSettings) {
    closeSettings.addEventListener('click', () => {
      if (settingsSheet) settingsSheet.classList.remove('active');
      if (window.history.state && window.history.state.settingsView) {
        history.back();
      }
    });
  }

  window.addEventListener('popstate', () => {
    const state = window.history.state || {};

    if (settingsSheet) settingsSheet.classList.toggle('active', !!state.settingsView);

    // Lyrics View State Logic
    setLyricsViewFromHistory(!!state.lyricsView);

    // Banner visibility (works on both mobile and desktop)
    if (state.bannerView) {
      if (musicBanner) {
        musicBanner.style.display = 'flex';
        musicBanner.classList.add('active');
        refreshLyricsMiniHeader();
        updateProgressUI();
        if (state.lyricsView) {
          requestAnimationFrame(() => syncLyricsToTime(audio.currentTime || 0, { forceScroll: true, instant: true }));
        }
        startKaraokeLoop();
      }
    } else {
      if (musicBanner) {
        musicBanner.style.display = 'none';
        musicBanner.classList.remove('active');
      }
      setLyricsView(false);
      closeQueueDrawer();
    }

    // Detail pages (album, playlist, artist): restore the exact view from history state.
    const detail = detailFromState(state);
    applyDetailView(detail);
    if (!detail && /^#(album|playlist|artist)-/.test(location.hash)) {
      history.replaceState(state, '', `${location.pathname}${location.search}#${state.tab || 'home'}`);
    }
    if (detail) {
      const restore = getDetailRenderer(detail);
      if (restore) {
        try { restore(detail); } catch (e) { console.warn('Detail restore failed', e); }
      }
    }
    closeSongActionsMenu();
  });

  // Music banner open/close
  // Compact footer controls
  if (footerPlayBtn) footerPlayBtn.addEventListener('click', togglePlay);
  if (footerNextBtn) footerNextBtn.addEventListener('click', nextSong);
  if (footerOpenBanner) {
    footerOpenBanner.addEventListener('click', () => {
      if (!musicBanner) return;
      musicBanner.style.display = 'flex';
      musicBanner.classList.add('active');
      setLyricsView(false);
      closeQueueDrawer();
      refreshLyricsMiniHeader();
      updateProgressUI();
      syncLyricsToTime(audio.currentTime || 0, { forceScroll: true, instant: true });
      startKaraokeLoop();
      if (window.history && history.pushState) {
        history.pushState({ bannerView: true }, 'Now Playing', '#now-playing');
      }
    });
  }

  if (closeBannerBtn) {
    const closeAction = (e) => {
      // Prevent ghost clicks if using touch
      if (e.type === 'touchstart') {
        e.preventDefault();
      }

      if (musicBanner) {
        closeQueueDrawer();
        musicBanner.style.display = 'none';
        musicBanner.classList.remove('active');
        setLyricsView(false);

        // Smart back navigation to ensure banner closes completely
        if (window.history.state && window.history.state.lyricsView) {
          history.go(-2);
        } else if (window.history.state && window.history.state.bannerView) {
          history.back();
        }
      }
    };

    closeBannerBtn.addEventListener('click', closeAction);
    closeBannerBtn.addEventListener('touchstart', closeAction, { passive: false });
  }

  if (bannerPlayPauseBtn) bannerPlayPauseBtn.addEventListener('click', togglePlay);
  if (bannerPrev) bannerPrev.addEventListener('click', prevSong);
  if (bannerNext) bannerNext.addEventListener('click', nextSong);

  if (shuffleBtn) {
    shuffleBtn.addEventListener('click', () => {
      shuffleMode = !shuffleMode;
      shuffleBtn.classList.toggle('active-mode', shuffleMode);
      if (shuffleStatus) shuffleStatus.textContent = shuffleMode ? 'On' : 'Off';
      if (shufflePopup) {
        shufflePopup.classList.add('active');
        setTimeout(() => shufflePopup.classList.remove('active'), 2000);
      }
    });
  }

  if (repeatBtn) {
    repeatBtn.addEventListener('click', () => {
      repeatMode = !repeatMode;
      repeatBtn.classList.toggle('active-mode', repeatMode);
      if (repeatStatus) repeatStatus.textContent = repeatMode ? 'On' : 'Off';
      if (repeatPopup) {
        repeatPopup.classList.add('active');
        setTimeout(() => repeatPopup.classList.remove('active'), 2000);
      }
    });
  }

  // Song context actions are intentionally hidden until a deliberate long press.
  function attachSongLongPress(element, song) {
    if (!element || !song) return;
    let timer = null, fired = false, startX = 0, startY = 0;
    const cancel = () => { if (timer) clearTimeout(timer); timer = null; };
    element.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      fired = false; startX = event.clientX; startY = event.clientY;
      cancel();
      timer = setTimeout(() => {
        fired = true; element.dataset.longPressed = '1';
        openSongActionsMenu(song, element);
        if (navigator.vibrate) navigator.vibrate(18);
      }, 560);
    });
    element.addEventListener('pointermove', event => {
      if (Math.abs(event.clientX-startX)>12 || Math.abs(event.clientY-startY)>12) cancel();
    });
    ['pointerup','pointercancel','pointerleave'].forEach(type => element.addEventListener(type, cancel));
    element.addEventListener('contextmenu', event => {
      event.preventDefault(); cancel(); fired = true; element.dataset.longPressed = '1';
      openSongActionsMenu(song, element);
    });
    element.addEventListener('click', event => {
      if (element.dataset.longPressed === '1') {
        element.dataset.longPressed = '0';
        event.preventDefault(); event.stopImmediatePropagation();
      }
    }, true);
  }

  // Player extras

  document.getElementById('pill-audio')?.addEventListener('click', () => document.querySelector('.header-icons button:last-child')?.click());
  function openCurrentArtist() {
    const artist = songArtist(currentSong());
    if (artist && artist.id) openArtist(artist);
  }
  document.getElementById('pill-artist')?.addEventListener('click', openCurrentArtist);
  bannerArtist?.addEventListener('click', openCurrentArtist);
  bannerArtist?.classList.add('artist-name-link');
  async function shareSong(item=currentSong()) {
    if (item?.provider === 'youtube_music' && !item.id) await resolveYtQueueItem(item);
    if(!item?.id) return;
    const shareUrl=new URL(window.location.href); shareUrl.searchParams.set('song',item.id);
    const payload={title:item.title||'Music45 song',text:`${item.title} — ${item.artist}`,url:shareUrl.toString()};
    if(navigator.share) { try{await navigator.share(payload);}catch(_){} }
    else if(navigator.clipboard?.writeText) { await navigator.clipboard.writeText(shareUrl.toString()); alert('Song link copied.'); }
  }
  async function shareCurrentSong(){ return shareSong(currentSong()); }
  const songActionsMenu = initSongActionsMenu({
    refreshIcons,
    onShare: shareSong,
    onAlbum: song => { const album=songAlbum(song); if(album?.id) return playAlbum(album.id); alert('Album information is not available for this song.'); },
    onArtist: song => { const artist=songArtist(song); if(artist?.id) return openArtist(artist); alert('Artist information is not available for this song.'); },
    onRadio: startSongRadio
  });
  openSongActionsMenu=songActionsMenu.open;
  closeSongActionsMenu=songActionsMenu.close;
  bannerMoreBtn?.addEventListener('click',event=>{event.stopPropagation();openSongActionsMenu(currentSong(),bannerMoreBtn);});

  // Footer controls
  if (playBtn) playBtn.addEventListener('click', togglePlay);
  if (prevBtn) prevBtn.addEventListener('click', prevSong);
  if (nextBtn) nextBtn.addEventListener('click', nextSong);

  // ===== Shared detail-page helpers (album, playlist, artist) =====
  function fetchJsonSafe(url, timeout = 10000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    return fetch(url, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)
      .finally(() => clearTimeout(timer));
  }

  function formatAudience(n) {
    n = Number(n);
    if (!isFinite(n) || n <= 0) return '';
    if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
    return String(n);
  }

  const artistSubtitle = (raw) => {
    const aud = formatAudience(raw?.followerCount ?? raw?.follower_count ?? raw?.followers ?? raw?.monthlyListeners);
    return `Artist${aud ? ` • ${aud} monthly audience` : ''}`;
  };

  function formatTotalTime(totalSeconds) {
    totalSeconds = Number(totalSeconds) || 0;
    if (!totalSeconds) return '';
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.round((totalSeconds % 3600) / 60);
    return h > 0 ? `${h} hr ${m} min` : `${Math.max(1, m)} min`;
  }

  function skeletonRows(count = 6) {
    return Array.from({ length: count }, () => '<div class="skeleton-row"><span class="sk-cover"></span><span class="sk-lines"><span></span><span></span></span></div>').join('');
  }

  function isDetailActive(type, id) {
    const d = window.history.state?.detail;
    return !!d && d.type === type && String(d.id) === String(id);
  }

  function closeBannerForDetail() {
    if (!musicBanner || musicBanner.style.display === 'none') return;
    musicBanner.style.display = 'none';
    musicBanner.classList.remove('active');
    setLyricsView(false);
    closeQueueDrawer();
    const state = window.history.state || {};
    if (state.bannerView || state.lyricsView) {
      const tab = state.tab || document.querySelector('.nav-item.active')?.dataset.tab || 'home';
      history.replaceState({ tab, detail: null, bannerView: false, lyricsView: false }, '', `${location.pathname}${location.search}#${tab}`);
    }
  }

  async function shareDetail(title, text) {
    const url = window.location.href.split('?')[0].split('#')[0];
    if (navigator.share) {
      try { await navigator.share({ title: title || 'Music45', text: text || title || '', url }); return; } catch (_) {}
    }
    if (navigator.clipboard?.writeText) {
      try { await navigator.clipboard.writeText(url); alert('Link copied.'); } catch (_) {}
    }
  }

  function detailSongRow(song, index, options = {}) {
    const row = document.createElement('div');
    row.className = 'artist-song-row detail-track';
    const raw = song.raw || {};
    const explicit = raw.explicitContent === true || raw.explicitContent === 'true' || raw.explicit === true;
    row.innerHTML = `
      <img src="${escapeHtml(song.cover || FALLBACK_COVER)}" alt="">
      <div class="artist-song-meta">
        <strong>${explicit ? '<span class="explicit-mini">E</span>' : ''}${escapeHtml(song.title || 'Unknown')}</strong>
        <small>${escapeHtml(song.artist || '—')}</small>
      </div>
      ${song.duration ? `<span class="track-duration">${formatTime(Number(song.duration) || 0)}</span>` : ''}
      <button type="button" class="row-more-btn track-more" aria-label="More options"><i data-lucide="more-vertical"></i></button>
    `;
    row.querySelector('.track-more')?.addEventListener('click', (event) => {
      event.stopPropagation();
      openSongActionsMenu(song, event.currentTarget);
    });
    attachSongLongPress(row, song);
    row.addEventListener('click', (event) => {
      if (row.dataset.longPressed === '1') { row.dataset.longPressed = '0'; event.preventDefault(); return; }
      options.onPlay?.(index);
    });
    return row;
  }

  // ===== Album / playlist detail pages =====
  const albumCache = new Map();
  let activeAlbumDetail = null;

  function albumDetailKey(id) { return `album:${String(id)}`; }

  function renderAlbumBundle(bundle) {
    if (!bundle) return;
    activeAlbumDetail = bundle;
    activeAlbumArtist = bundle.artist || null;
    activeDetailSongs = bundle.songs.map((s) => s.raw || s);
    currentViewId = bundle.id; currentViewType = bundle.type;

    const setText = (id, value) => { const el = document.getElementById(id); if (el) el.textContent = value; };
    const albumCoverEl = document.getElementById('album-cover');
    const albumArtistImgEl = document.getElementById('album-artist-img');
    const albumPlayBtn = document.getElementById('album-play');
    const albumShuffleBtn = document.getElementById('album-shuffle');
    const albumLikeBtn = document.getElementById('album-like');
    const tracksWrap = document.getElementById('album-tracks');
    const loadMoreContainer = document.getElementById('album-load-more-container');

    if (albumCoverEl) albumCoverEl.src = bundle.cover || FALLBACK_COVER;
    setText('album-title', bundle.title);
    setText('album-sticky-title', bundle.title);
    setText('album-artist', bundle.subtitle || (bundle.type === 'playlist' ? 'Playlist' : ''));
    if (albumArtistImgEl) albumArtistImgEl.src = bundle.artist?.image || bundle.cover || FALLBACK_COVER;
    setText('album-year', bundle.year || (bundle.type === 'playlist' ? 'Playlist' : 'Album'));
    setText('album-kicker', bundle.type === 'playlist' ? 'PLAYLIST' : 'ALBUM');
    setText('album-songs-heading', bundle.type === 'playlist' ? 'Songs' : 'Top songs');

    const totalSecs = bundle.songs.reduce((sum, s) => sum + (Number(s.duration) || 0), 0);
    const countLabel = bundle.total || bundle.songs.length;
    setText('album-meta-line', `${countLabel} song${countLabel === 1 ? '' : 's'}${totalSecs ? ` • ${formatTotalTime(totalSecs)}` : ''}`);

    if (albumLikeBtn) {
      const liked = likedAlbumKeys.has(albumDetailKey(bundle.id));
      albumLikeBtn.classList.toggle('active', liked);
      albumLikeBtn.innerHTML = `<i data-lucide="${liked ? 'check' : 'star'}"></i>`;
    }

    if (tracksWrap) {
      tracksWrap.innerHTML = '';
      if (!bundle.songs.length) {
        tracksWrap.innerHTML = `<div class="detail-view-message">${escapeHtml(bundle.emptyMessage || 'No songs found.')}</div>`;
      }
      bundle.songs.forEach((song, i) => {
        tracksWrap.appendChild(detailSongRow(song, i, {
          onPlay: (index) => {
            queue = bundle.songs;
            currentIndex = index;
            queueSource = bundle.type === 'playlist' ? 'playlist' : 'album';
            playIndex(index);
          }
        }));
      });
    }

    if (loadMoreContainer) {
      loadMoreContainer.style.display = bundle.type === 'playlist' && bundle.hasMore ? 'block' : 'none';
      const btn = document.getElementById('album-load-more-btn');
      if (btn) btn.textContent = 'Load more songs';
    }

    if (albumPlayBtn) {
      albumPlayBtn.onclick = () => {
        if (!bundle.songs.length) return;
        queue = bundle.songs;
        currentIndex = 0;
        queueSource = bundle.type === 'playlist' ? 'playlist' : 'album';
        playIndex(0);
      };
    }
    if (albumShuffleBtn) {
      albumShuffleBtn.onclick = () => {
        if (!bundle.songs.length) return;
        shuffleMode = true;
        shuffleBtn?.classList.add('active-mode');
        queue = bundle.songs;
        currentIndex = Math.floor(Math.random() * bundle.songs.length);
        queueSource = bundle.type === 'playlist' ? 'playlist' : 'album';
        playIndex(currentIndex);
      };
    }
    if (albumLikeBtn) {
      albumLikeBtn.onclick = () => {
        const key = albumDetailKey(bundle.id);
        if (likedAlbumKeys.has(key)) likedAlbumKeys.delete(key); else likedAlbumKeys.add(key);
        try { localStorage.setItem('likedAlbums', JSON.stringify([...likedAlbumKeys])); } catch (_) {}
        renderAlbumBundle(bundle);
      };
    }
    refreshIcons();
  }

  function paintAlbumShell(type, title) {
    const scroll = document.querySelector('.album-content-scroll');
    const cover = document.getElementById('album-cover');
    const setText = (id, value) => { const el = document.getElementById(id); if (el) el.textContent = value; };
    const fallbackTitle = title || (type === 'playlist' ? 'Playlist' : 'Album');
    if (cover) cover.src = FALLBACK_COVER;
    setText('album-title', fallbackTitle);
    setText('album-sticky-title', fallbackTitle);
    setText('album-artist', '');
    setText('album-year', type === 'playlist' ? 'Playlist' : 'Album');
    setText('album-kicker', type === 'playlist' ? 'PLAYLIST' : 'ALBUM');
    setText('album-meta-line', 'Loading…');
    setText('album-songs-heading', type === 'playlist' ? 'Songs' : 'Top songs');
    const artistImg = document.getElementById('album-artist-img');
    if (artistImg) artistImg.src = FALLBACK_COVER;
    const tracksWrap = document.getElementById('album-tracks');
    if (tracksWrap) tracksWrap.innerHTML = skeletonRows(6);
    const loadMoreContainer = document.getElementById('album-load-more-container');
    if (loadMoreContainer) loadMoreContainer.style.display = 'none';
    const shareBtn = document.getElementById('album-share-btn');
    if (shareBtn) shareBtn.dataset.shareTitle = fallbackTitle;
    if (scroll) scroll.scrollTop = 0;
    refreshIcons();
  }

  async function playYtAlbum(albumId) {
    const key = albumDetailKey(albumId);
    const detail = { type: 'album', title: albumCache.get(key)?.title || 'Album', id: albumId };
    closeBannerForDetail();
    paintAlbumShell('album', detail.title);
    registerDetailRenderer(detail, () => {
      const cached = albumCache.get(key);
      if (cached) renderAlbumBundle(cached);
    });
    showDetailView('album', detail.title, albumId);
    const cached = albumCache.get(key);
    if (cached) { renderAlbumBundle(cached); return; }
    try {
      const album = await getYtAlbum(albumId);
      if (!isDetailActive('album', albumId)) return;
      const songs = (album.tracks || []).map(ytSongToQueueItem).filter(Boolean);
      const artistList = album.artists || [];
      const bundle = {
        type: 'album', provider: 'youtube_music', id: albumId,
        title: album.title || 'Album',
        cover: album.thumbnail || FALLBACK_COVER,
        year: album.year || '',
        subtitle: artistList.map((a) => a.name).filter(Boolean).join(', ') || 'Album',
        artist: artistList[0] ? { id: artistList[0].id, name: artistList[0].name, image: album.thumbnail || FALLBACK_COVER } : null,
        songs,
        total: album.trackCount || songs.length,
        emptyMessage: 'No songs found in this album.'
      };
      albumCache.set(key, bundle);
      if (!isDetailActive('album', albumId)) return;
      history.replaceState({ ...history.state, detail: { type: 'album', title: bundle.title, id: albumId } }, bundle.title, location.href);
      renderAlbumBundle(bundle);
    } catch (error) {
      console.error('YouTube Music album failed', error);
      if (isDetailActive('album', albumId)) {
        const tracksWrap = document.getElementById('album-tracks');
        if (tracksWrap) tracksWrap.innerHTML = '<div class="detail-view-message">Could not load this album. Go back and try again.</div>';
        const meta = document.getElementById('album-meta-line'); if (meta) meta.textContent = '';
      }
    }
  }

  async function playAlbum(albumId) {
    if (!albumId) return;
    if (!isYtAlbumId(albumId)) {
      console.warn('Ignoring non-YouTube-Music album id:', albumId);
      alert('This album is not available on YouTube Music. Search again to open it.');
      return;
    }
    return playYtAlbum(String(albumId));
    const idStr = String(albumId);
    const key = albumDetailKey(idStr);
    const detail = { type: 'album', title: albumCache.get(key)?.title || 'Album', id: idStr };
    closeBannerForDetail();
    paintAlbumShell('album', detail.title);
    registerDetailRenderer(detail, () => {
      const cached = albumCache.get(key);
      if (cached) renderAlbumBundle(cached);
    });
    showDetailView('album', detail.title, idStr);

    const cached = albumCache.get(key);
    if (cached) { renderAlbumBundle(cached); return; }

    const data = await fetchJsonSafe(`${API_BASE}/api/albums?id=${encodeURIComponent(idStr)}`);
    const album = Array.isArray(data?.data) ? data.data[0] : data?.data;
    if (!album) {
      if (isDetailActive('album', idStr)) {
        const tracksWrap = document.getElementById('album-tracks');
        if (tracksWrap) tracksWrap.innerHTML = '<div class="detail-view-message">Could not load this album. Go back and try again.</div>';
        const meta = document.getElementById('album-meta-line'); if (meta) meta.textContent = '';
      }
      return;
    }
    const title = getTitle(album) || 'Album';
    const songs = (album.songs || []).map((s) => toQueueItem(s)).filter(Boolean);
    const bundle = {
      type: 'album', id: idStr, title,
      cover: getCover(album),
      year: album.year || '',
      subtitle: getArtist(album) || 'Album',
      artist: songArtist({ raw: album, artist: getArtist(album), cover: getCover(album) }),
      songs,
      total: songs.length,
      emptyMessage: 'No songs found in this album.'
    };
    albumCache.set(key, bundle);
    if (!isDetailActive('album', idStr)) return;
    history.replaceState({ ...history.state, detail: { type: 'album', title, id: idStr } }, title, location.href);
    renderAlbumBundle(bundle);
  }

  async function playYtPlaylist(playlistId) {
    const key = `playlist:${playlistId}`;
    const detail = { type: 'playlist', title: albumCache.get(key)?.title || 'Playlist', id: playlistId };
    closeBannerForDetail();
    paintAlbumShell('playlist', detail.title);
    registerDetailRenderer(detail, () => {
      const cached = albumCache.get(key);
      if (cached) renderAlbumBundle(cached);
    });
    showDetailView('playlist', detail.title, playlistId);
    const cached = albumCache.get(key);
    if (cached) { renderAlbumBundle(cached); return; }
    try {
      const playlist = await getYtPlaylist(playlistId);
      if (!isDetailActive('playlist', playlistId)) return;
      const songs = (playlist.tracks || []).map(ytSongToQueueItem).filter(Boolean);
      const bundle = {
        type: 'playlist', provider: 'youtube_music', id: playlistId,
        title: playlist.title || 'Playlist',
        cover: playlist.thumbnail || FALLBACK_COVER,
        year: '',
        subtitle: playlist.creator || 'Playlist',
        artist: null,
        description: playlist.description || '',
        songs,
        total: playlist.trackCount || songs.length,
        page: 1, limit: 100,
        hasMore: !!(playlist.hasMore && playlist.continuation),
        continuation: playlist.continuation || null,
        emptyMessage: 'No songs found in this playlist.'
      };
      albumCache.set(key, bundle);
      if (!isDetailActive('playlist', playlistId)) return;
      history.replaceState({ ...history.state, detail: { type: 'playlist', title: bundle.title, id: playlistId } }, bundle.title, location.href);
      renderAlbumBundle(bundle);
    } catch (error) {
      console.error('YouTube Music playlist failed', error);
      if (isDetailActive('playlist', playlistId)) {
        const tracksWrap = document.getElementById('album-tracks');
        if (tracksWrap) tracksWrap.innerHTML = '<div class="detail-view-message">Could not load this playlist. Go back and try again.</div>';
        const meta = document.getElementById('album-meta-line'); if (meta) meta.textContent = '';
      }
    }
  }

  async function loadMoreYtPlaylist() {
    const bundle = activeAlbumDetail;
    if (!bundle || bundle.provider !== 'youtube_music' || bundle.type !== 'playlist' || !bundle.continuation) return;
    const btn = document.getElementById('album-load-more-btn');
    if (btn) btn.textContent = 'Loading...';
    try {
      const page = await getYtPlaylist(bundle.id, bundle.continuation);
      const existing = new Set(bundle.songs.map((song) => song.ytId || song.id));
      (page.tracks || []).map(ytSongToQueueItem).filter(Boolean).forEach((song) => {
        if (song.ytId && !existing.has(song.ytId)) { existing.add(song.ytId); bundle.songs.push(song); }
      });
      bundle.continuation = page.continuation || null;
      bundle.hasMore = !!page.continuation;
      bundle.total = Math.max(Number(bundle.total) || 0, bundle.songs.length);
      if (isDetailActive('playlist', bundle.id)) renderAlbumBundle(bundle);
    } catch (error) {
      console.error('YouTube Music playlist page failed', error);
    } finally {
      if (btn) btn.textContent = 'Load more songs';
    }
  }

  async function playPlaylist(playlistId, page = 1) {
    if (!playlistId) return;
    if (!isYtPlaylistId(playlistId)) {
      console.warn('Ignoring non-YouTube-Music playlist id:', playlistId);
      alert('This playlist is not available on YouTube Music. Search again to open it.');
      return;
    }
    return playYtPlaylist(String(playlistId));
    const idStr = String(playlistId);
    const key = `playlist:${idStr}`;
    const detail = { type: 'playlist', title: albumCache.get(key)?.title || 'Playlist', id: idStr };
    if (page === 1) {
      closeBannerForDetail();
      paintAlbumShell('playlist', detail.title);
      registerDetailRenderer(detail, () => {
        const cached = albumCache.get(key);
        if (cached) renderAlbumBundle(cached);
      });
      showDetailView('playlist', detail.title, idStr);
      const cached = albumCache.get(key);
      if (cached) { renderAlbumBundle(cached); return; }
    }

    const limit = 20;
    const data = await fetchJsonSafe(`${API_BASE}/api/playlists?id=${encodeURIComponent(idStr)}&page=${page}&limit=${limit}`);
    const playlist = data?.data;
    const songs = (playlist?.songs || []).map((s) => toQueueItem(s)).filter(Boolean);

    if (!playlist || (!songs.length && page === 1)) {
      if (page === 1 && isDetailActive('playlist', idStr)) {
        const tracksWrap = document.getElementById('album-tracks');
        if (tracksWrap) tracksWrap.innerHTML = '<div class="detail-view-message">Could not load this playlist. Go back and try again.</div>';
        const meta = document.getElementById('album-meta-line'); if (meta) meta.textContent = '';
      }
      return;
    }

    let bundle = albumCache.get(key);
    if (page === 1) {
      const total = parseInt(playlist.songCount || playlist.songsCount || 0, 10) || songs.length;
      bundle = {
        type: 'playlist', id: idStr,
        title: decodeHtmlEntities(playlist.name || playlist.title || 'Playlist'),
        cover: getCover(playlist),
        year: '',
        subtitle: 'Playlist',
        artist: null,
        songs,
        total,
        page: 1, limit,
        hasMore: songs.length === limit && (total ? songs.length < total : true),
        emptyMessage: 'No songs found in this playlist.'
      };
      albumCache.set(key, bundle);
      if (!isDetailActive('playlist', idStr)) return;
      history.replaceState({ ...history.state, detail: { type: 'playlist', title: bundle.title, id: idStr } }, bundle.title, location.href);
    } else if (bundle) {
      const existing = new Set(bundle.songs.map((s) => s.id));
      songs.forEach((s) => { if (!existing.has(s.id)) bundle.songs.push(s); });
      bundle.page = page;
      bundle.hasMore = songs.length === limit;
    } else {
      return;
    }
    if (isDetailActive('playlist', idStr)) renderAlbumBundle(bundle);
  }

  // ===== Artist detail page =====
  const artistViewEl = document.getElementById('artist-view');
  let activeArtistSongs = [];
  const artistBundleCache = new Map();

  function artistCacheKey(id, name) {
    return String(id || name || '').trim().toLowerCase();
  }

  function pickList(obj, keys) {
    for (const k of keys) {
      const v = obj?.[k];
      if (Array.isArray(v) && v.length) return v;
      if (Array.isArray(v?.results) && v.results.length) return v.results;
    }
    return [];
  }

  function normalizeName(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  }

  async function loadArtistBundle(artist) {
    const artistName = artist.name || artist.title || artist.artist || 'Artist';
    const artistId = artist.id || artist.artistId || artist.artist_id || null;
    const key = artistCacheKey(artistId, artistName);
    if (artistBundleCache.has(key)) return artistBundleCache.get(key);

    let details = { ...artist };
    if (artistId) {
      const data = await fetchJsonSafe(`${API_BASE}/api/artists?id=${encodeURIComponent(artistId)}`);
      const d = Array.isArray(data?.data) ? data.data[0] : data?.data;
      if (d && typeof d === 'object') details = { ...artist, ...d };
    }
    let songs = pickList(details, ['topSongs', 'top_songs', 'songs']);
    let albums = pickList(details, ['topAlbums', 'top_albums', 'albums']);
    let playlists = pickList(details, ['playlists', 'topPlaylists', 'top_playlists']);
    let match = null;
    const needsImage = !details.image && !details.image_url;
    const needsAudience = details.followerCount == null && details.followers == null && details.follower_count == null;

    if (!songs.length || !albums.length || !playlists.length || needsImage || needsAudience) {
      const searchData = await fetchJsonSafe(`${API_BASE}/api/search?query=${encodeURIComponent(artistName)}`);
      const groups = searchData?.data || searchData || {};
      const artistHits = groups.artists?.results || [];
      const wanted = normalizeName(artistName);
      match = artistHits.find((a) => normalizeName(a.name || a.title) === wanted)
        || artistHits.find((a) => {
          const n = normalizeName(a.name || a.title);
          return n && (n.includes(wanted) || wanted.includes(n));
        })
        || null;
      if (!songs.length) songs = groups.songs?.results || [];
      if (!albums.length) albums = groups.albums?.results || [];
      if (!playlists.length) playlists = groups.playlists?.results || [];
    }
    if (!songs.length) {
      const songData = await fetchJsonSafe(`${API_BASE}/api/search/songs?query=${encodeURIComponent(artistName)}&limit=20`);
      songs = songData?.data?.results || songData?.results || [];
    }

    let cover = FALLBACK_COVER;
    for (const c of [details, match, artist]) {
      if (!c) continue;
      const img = getCover(c);
      if (typeof img === 'string' && img && img !== FALLBACK_COVER) { cover = img; break; }
    }
    const followers = details.followerCount ?? details.follower_count ?? details.followers
      ?? match?.followerCount ?? match?.followers ?? artist.followerCount ?? artist.followers ?? null;

    const bundle = {
      id: artistId || details.id || match?.id || null,
      name: artistName,
      cover,
      followers,
      songs: songs.map((s) => toQueueItem(s)).filter(Boolean),
      albums: albums.filter((a) => a?.id),
      playlists: playlists.filter((p) => p?.id),
      empty: !songs.length && !albums.length && !playlists.length
    };
    artistBundleCache.set(key, bundle);
    return bundle;
  }

  function paintArtistHero(bundle) {
    const titleNode = document.getElementById('artist-title');
    const stickyNode = document.getElementById('artist-sticky-title');
    const coverNode = document.getElementById('artist-cover');
    const descNode = document.getElementById('artist-description');
    if (titleNode) titleNode.textContent = bundle.name || 'Artist';
    if (stickyNode) stickyNode.textContent = bundle.name || 'Artist';
    if (coverNode) coverNode.src = bundle.cover || FALLBACK_COVER;
    if (descNode) {
      const aud = formatAudience(bundle.followers);
      const ytLabel = bundle.audienceLabel ? (/artist/i.test(bundle.audienceLabel) ? bundle.audienceLabel : `Artist • ${bundle.audienceLabel}`) : '';
      descNode.textContent = ytLabel || (aud ? `Artist • ${aud} monthly audience` : 'Artist');
    }
  }

  function renderArtistBundle(bundle) {
    if (!bundle) return;
    paintArtistHero(bundle);
    const songsNode = document.getElementById('artist-songs');
    const albumsNode = document.getElementById('artist-albums');
    const playlistsNode = document.getElementById('artist-playlists');
    const singlesNode = document.getElementById('artist-singles');
    const relatedNode = document.getElementById('artist-related');
    activeArtistSongs = bundle.songs;

    if (songsNode) {
      songsNode.innerHTML = '';
      if (!bundle.songs.length) {
        songsNode.innerHTML = '<div class="detail-view-message">No top songs were found for this artist.</div>';
      }
      bundle.songs.slice(0, 20).forEach((song, i) => {
        songsNode.appendChild(detailSongRow(song, i, {
          onPlay: (index) => {
            queue = activeArtistSongs;
            currentIndex = index;
            queueSource = 'artist';
            playIndex(index);
          }
        }));
      });
    }

    function renderCards(target, items, kind, showEmptyMessage = true) {
      if (!target) return;
      target.innerHTML = '';
      if (!items.length) {
        if (showEmptyMessage) target.innerHTML = `<div class="detail-view-message">No ${kind === 'album' ? 'albums' : kind === 'artist' ? 'artists' : 'playlists'} found.</div>`;
        return;
      }
      items.forEach((item) => {
        const card = document.createElement('div');
        card.className = 'music-card';
        const title = decodeHtmlEntities(item.name || item.title || 'Untitled');
        card.innerHTML = `<img src="${escapeHtml(getCover(item))}" alt=""><span>${escapeHtml(title)}</span>`;
        card.addEventListener('click', () => {
          if (kind === 'album') playAlbum(item.id);
          else if (kind === 'artist') openArtist({ id: item.id, name: title, image: getCover(item), provider: item.provider });
          else playPlaylist(item.id);
        });
        target.appendChild(card);
      });
    }
    renderCards(albumsNode, bundle.albums, 'album');
    renderCards(playlistsNode, bundle.playlists, 'playlist');
    renderCards(singlesNode, bundle.singles || [], 'album', false);
    renderCards(relatedNode, bundle.relatedArtists || [], 'artist', false);
    const singlesSection = document.getElementById('artist-singles-section');
    if (singlesSection) singlesSection.style.display = (bundle.singles || []).length ? '' : 'none';
    const relatedSection = document.getElementById('artist-related-section');
    if (relatedSection) relatedSection.style.display = (bundle.relatedArtists || []).length ? '' : 'none';

    const playBtn = document.getElementById('artist-play');
    if (playBtn) playBtn.onclick = () => {
      if (!activeArtistSongs.length) return;
      queue = activeArtistSongs;
      currentIndex = 0;
      queueSource = 'artist';
      playIndex(0);
    };
    const shuffleBtnEl = document.getElementById('artist-shuffle');
    if (shuffleBtnEl) shuffleBtnEl.onclick = () => {
      if (!activeArtistSongs.length) return;
      shuffleMode = true;
      shuffleBtn?.classList.add('active-mode');
      queue = activeArtistSongs;
      currentIndex = Math.floor(Math.random() * activeArtistSongs.length);
      queueSource = 'artist';
      playIndex(currentIndex);
    };
    refreshIcons();
  }

  async function openArtist(artist) {
    if (!artist) return;
    if (!isYtArtistId(artist.id || artist.artistId || artist.artist_id)) {
      console.warn('Ignoring non-YouTube-Music artist:', artist.id || artist.name);
      alert('This artist is not available on YouTube Music. Search again to open it.');
      return;
    }
    return openYtArtist(artist);
    const artistName = artist.name || artist.title || artist.artist || 'Artist';
    const artistId = artist.id || artist.artistId || artist.artist_id || null;
    const idForHistory = String(artistId || artistName);
    const key = artistCacheKey(artistId, artistName);
    const token = ++artistRequestToken;
    const detail = { type: 'artist', title: artistName, id: idForHistory };

    closeBannerForDetail();

    // Paint the header and loading rows immediately so the page never opens with only a name.
    const enteredCover = getCover(artist);
    paintArtistHero({
      name: artistName,
      cover: enteredCover !== FALLBACK_COVER ? enteredCover : FALLBACK_COVER,
      followers: artist.followerCount ?? artist.followers ?? artist.follower_count ?? null
    });
    const songsNode = document.getElementById('artist-songs');
    if (songsNode) songsNode.innerHTML = skeletonRows(6);
    for (const id of ['artist-albums', 'artist-playlists', 'artist-singles', 'artist-related']) {
      const node = document.getElementById(id);
      if (node) node.innerHTML = '';
    }
    for (const id of ['artist-singles-section', 'artist-related-section']) {
      const section = document.getElementById(id);
      if (section) section.style.display = 'none';
    }
    const scroll = artistViewEl?.querySelector('.artist-content-scroll');
    if (scroll) scroll.scrollTop = 0;

    registerDetailRenderer({ type: 'artist', id: idForHistory }, () => {
      const cached = artistBundleCache.get(key);
      if (cached) renderArtistBundle(cached);
    });
    showDetailView('artist', artistName, idForHistory);

    const cached = artistBundleCache.get(key);
    if (cached) { renderArtistBundle(cached); return; }

    const bundle = await loadArtistBundle(artist);
    if (token !== artistRequestToken) return;
    if (!isDetailActive('artist', idForHistory)) return;
    renderArtistBundle(bundle);
  }

  async function openYtArtist(artist) {
    const artistName = artist.name || artist.title || 'Artist';
    const artistId = String(artist.id || artist.artistId || '');
    const idForHistory = artistId || artistName;
    const key = artistCacheKey(artistId, artistName);
    const token = ++artistRequestToken;
    const detail = { type: 'artist', title: artistName, id: idForHistory };
    closeBannerForDetail();

    const enteredCover = getCover(artist);
    paintArtistHero({
      name: artistName,
      cover: enteredCover !== FALLBACK_COVER ? enteredCover : FALLBACK_COVER,
      followers: null,
      audienceLabel: ''
    });
    const songsNode = document.getElementById('artist-songs');
    if (songsNode) songsNode.innerHTML = skeletonRows(6);
    for (const id of ['artist-albums', 'artist-playlists', 'artist-singles', 'artist-related']) {
      const node = document.getElementById(id);
      if (node) node.innerHTML = '';
    }
    for (const id of ['artist-singles-section', 'artist-related-section']) {
      const section = document.getElementById(id);
      if (section) section.style.display = 'none';
    }
    const scroll = artistViewEl?.querySelector('.artist-content-scroll');
    if (scroll) scroll.scrollTop = 0;

    registerDetailRenderer({ type: 'artist', id: idForHistory }, () => {
      const cached = artistBundleCache.get(key);
      if (cached) renderArtistBundle(cached);
    });
    showDetailView('artist', artistName, idForHistory);
    const cached = artistBundleCache.get(key);
    if (cached) { renderArtistBundle(cached); return; }

    try {
      const data = await getYtArtist(artistId);
      if (token !== artistRequestToken) return;
      if (!isDetailActive('artist', idForHistory)) return;
      const bundle = {
        provider: 'youtube_music',
        id: artistId,
        name: data.name || artistName,
        cover: data.thumbnail || (enteredCover !== FALLBACK_COVER ? enteredCover : FALLBACK_COVER),
        followers: null,
        audienceLabel: data.subscribers || '',
        description: data.description || '',
        songs: (data.popularSongs || []).map(ytSongToQueueItem).filter(Boolean),
        albums: (data.albums || []).map((item) => ({ id: item.id, name: item.title || 'Album', image: item.thumbnail || FALLBACK_COVER, provider: 'youtube_music' })),
        singles: (data.singles || []).map((item) => ({ id: item.id, name: item.title || 'Single', image: item.thumbnail || FALLBACK_COVER, provider: 'youtube_music' })),
        playlists: (data.playlists || []).map((item) => ({ id: item.id, name: item.title || 'Playlist', image: item.thumbnail || FALLBACK_COVER, provider: 'youtube_music' })),
        relatedArtists: (data.relatedArtists || []).map((item) => ({ id: item.id, name: item.name || 'Artist', image: item.thumbnail || FALLBACK_COVER, provider: 'youtube_music' })),
        empty: !(data.popularSongs || []).length && !(data.albums || []).length && !(data.playlists || []).length
      };
      artistBundleCache.set(key, bundle);
      renderArtistBundle(bundle);
    } catch (error) {
      console.error('YouTube Music artist failed', error);
      if (isDetailActive('artist', idForHistory) && songsNode) {
        songsNode.innerHTML = '<div class="detail-view-message">Could not load this artist. Go back and try again.</div>';
      }
    }
  }

  document.getElementById('album-artist-row')?.addEventListener('click', () => {
    const detail = activeAlbumDetail;
    const artist = detail?.artist || songArtist(currentSong()) || (detail?.subtitle ? { name: detail.subtitle } : null);
    if (artist) openArtist(artist);
  });
  document.getElementById('artist-back')?.addEventListener('click', backFromDetailView);
  document.getElementById('album-back')?.addEventListener('click', backFromDetailView);
  document.getElementById('album-share-btn')?.addEventListener('click', () => {
    if (activeAlbumDetail) shareDetail(activeAlbumDetail.title, `${activeAlbumDetail.title} — ${activeAlbumDetail.subtitle || 'Music45'}`);
  });
  document.querySelector('.album-content-scroll')?.addEventListener('scroll', (e) => {
    const view = document.getElementById('album-view');
    view?.querySelector('.album-sticky-header')?.classList.toggle('scrolled', e.target.scrollTop > 130);
  });
  artistViewEl?.querySelector('.artist-content-scroll')?.addEventListener('scroll', (e) => {
    artistViewEl.querySelector('.artist-sticky-header')?.classList.toggle('scrolled', e.target.scrollTop > 130);
  });

  // ===== Search (live results, suggestions, saved history) =====
  const searchInput = document.getElementById('search-input');
  const searchBtn = document.getElementById('search-btn');
  const searchClearBtn = document.getElementById('search-clear-btn');
  const searchResultsWrap = document.getElementById('search-results');
  const SEARCH_HISTORY_KEY = 'music45SearchHistory';
  const SEARCH_QUERY_KEY = 'music45SearchQueries';
  let searchHistory = [];
  let searchQueries = [];
  try { searchHistory = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '[]') || []; } catch (e) { searchHistory = []; }
  try { searchQueries = JSON.parse(localStorage.getItem(SEARCH_QUERY_KEY) || '[]') || []; } catch (e) { searchQueries = []; }
  if (!Array.isArray(searchHistory)) searchHistory = [];
  if (!Array.isArray(searchQueries)) searchQueries = [];
  let searchFilter = 'all';
  let searchToken = 0;
  let searchTimer = null;
  let searchLastResults = null;
  let searchLastQuery = '';
  let searchAbortController = null;
  let ytSuggestions = [];
  let suggestionToken = 0;
  let suggestionTimer = null;

  async function loadYtSuggestions(query) {
    const current = String(query || '').trim();
    if (!isYtMusicEnabled() || current.length < 2) { ytSuggestions = []; return; }
    const token = ++suggestionToken;
    try {
      const data = await getYtSuggestions(current);
      if (token !== suggestionToken) return;
      ytSuggestions = Array.isArray(data?.suggestions) ? data.suggestions : [];
    } catch (_) {
      if (token !== suggestionToken) return;
      ytSuggestions = [];
    }
    if ((searchInput?.value || '').trim() !== current) return;
    if (searchLastQuery === current && searchLastResults) {
      renderSearchLive({ query: current, results: searchLastResults });
    } else if (!searchLastResults) {
      renderSearchLive({ query: current, loading: true });
    }
  }

  function saveSearchHistory() {
    try { localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(searchHistory.slice(0, 12))); } catch (e) {}
  }
  function saveSearchQueries() {
    try { localStorage.setItem(SEARCH_QUERY_KEY, JSON.stringify(searchQueries.slice(0, 10))); } catch (e) {}
  }
  function rememberQuery(q) {
    q = String(q || '').trim();
    if (q.length < 2) return;
    searchQueries = [q, ...searchQueries.filter((x) => String(x).toLowerCase() !== q.toLowerCase())].slice(0, 10);
    saveSearchQueries();
  }
  function addSearchHistoryItem(item) {
    if (!item || !item.id || !item.type) return;
    const key = `${item.type}:${item.id}`;
    searchHistory = [item, ...searchHistory.filter((x) => `${x.type}:${x.id}` !== key)].slice(0, 12);
    saveSearchHistory();
    if (!searchInput?.value.trim()) renderSearchIdle();
  }
  function removeSearchHistoryItem(type, id) {
    searchHistory = searchHistory.filter((x) => !(x.type === type && String(x.id) === String(id)));
    saveSearchHistory();
    const q = searchInput?.value.trim();
    if (q) renderSearchLive(searchLastQuery === q && searchLastResults ? { query: q, results: searchLastResults } : { query: q, loading: true });
    else renderSearchIdle();
  }

  function buildSearchItem(type, raw) {
    if (!raw || !raw.id) return null;
    if (type === 'song') {
      return { type: 'song', id: raw.id, title: getTitle(raw), subtitle: getArtist(raw), cover: getCover(raw), raw };
    }
    if (type === 'artist') {
      return { type: 'artist', id: raw.id, title: decodeHtmlEntities(raw.name || raw.title || 'Artist'), subtitle: artistSubtitle(raw), cover: getCover(raw), raw };
    }
    if (type === 'album') {
      return { type: 'album', id: raw.id, title: decodeHtmlEntities(raw.name || raw.title || 'Album'), subtitle: `Album${raw.year ? ` • ${raw.year}` : ''}`, cover: getCover(raw), raw };
    }
    return { type: 'playlist', id: raw.id, title: decodeHtmlEntities(raw.name || raw.title || 'Playlist'), subtitle: `Playlist${raw.songCount ? ` • ${raw.songCount} songs` : ''}`, cover: getCover(raw), raw };
  }

  function searchItemToQueueItem(item) {
    if (item.provider === 'youtube_music' || item.raw?.provider === 'youtube_music') {
      const raw = item.raw || {
        id: item.id,
        title: item.title,
        artists: item.subtitle ? [{ name: item.subtitle }] : [],
        thumbnail: item.cover
      };
      const yt = ytSongToQueueItem(raw);
      if (yt) return yt;
    }
    if (item.raw) return toQueueItem(item.raw) || { id: item.id, title: item.title, artist: item.subtitle || 'Unknown Artist', cover: item.cover, url: null, raw: item.raw };
    return { id: item.id, title: item.title, artist: item.subtitle || 'Unknown Artist', cover: item.cover, url: null, raw: { id: item.id, name: item.title, artists: { primary: [{ name: item.subtitle }] }, image: item.cover } };
  }

  function selectSearchItem(item) {
    if (!item) return;
    if (searchLastQuery) rememberQuery(searchLastQuery);
    if (item.type === 'song') {
      const queueItem = searchItemToQueueItem(item);
      if (!queueItem) return;
      queueSource = 'search-single';
      songRadioEnabled = true;
      queue = [queueItem];
      currentIndex = 0;
      playIndex(0);
      addSearchHistoryItem({ type: 'song', provider: item.provider, id: item.id, title: item.title, subtitle: item.subtitle, cover: item.cover, raw: item.raw });
    } else if (item.type === 'artist') {
      openArtist(item.raw || { id: item.id, name: item.title, image: item.cover, provider: item.provider });
      addSearchHistoryItem({ type: 'artist', provider: item.provider, id: item.id, title: item.title, subtitle: item.subtitle, cover: item.cover, raw: item.raw });
    } else if (item.type === 'album') {
      playAlbum(item.id);
      addSearchHistoryItem({ type: 'album', provider: item.provider, id: item.id, title: item.title, subtitle: item.subtitle, cover: item.cover, raw: item.raw });
    } else if (item.type === 'playlist') {
      playPlaylist(item.id);
      addSearchHistoryItem({ type: 'playlist', provider: item.provider, id: item.id, title: item.title, subtitle: item.subtitle, cover: item.cover, raw: item.raw });
    }
  }

  function makeSearchRow(item, { removable = false } = {}) {
    const row = document.createElement('div');
    row.className = 'search-row';
    row.dataset.type = item.type;
    row.dataset.itemId = item.id;
    if (item.type === 'song') {
      row.dataset.songId = item.id;
      if (currentSong()?.id === item.id || currentSong()?.ytId === item.id) row.classList.add('playing');
    }
    row.innerHTML = `
      <img class="search-row-cover" src="${escapeHtml(item.cover || FALLBACK_COVER)}" alt="">
      <div class="search-row-meta">
        <strong class="search-row-title">${escapeHtml(item.title || '')}</strong>
        <small class="search-row-sub">${escapeHtml(item.subtitle || '')}</small>
      </div>
      ${removable
        ? '<button type="button" class="search-row-remove" aria-label="Remove from recent searches"><i data-lucide="x"></i></button>'
        : item.type === 'song'
          ? '<button type="button" class="row-more-btn track-more" aria-label="More options"><i data-lucide="more-vertical"></i></button>'
          : '<i data-lucide="chevron-right" class="search-row-chevron"></i>'}
    `;
    row.querySelector('.search-row-remove')?.addEventListener('click', (event) => {
      event.stopPropagation();
      removeSearchHistoryItem(item.type, item.id);
    });
    const moreBtn = row.querySelector('.track-more');
    if (moreBtn) {
      moreBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        openSongActionsMenu(searchItemToQueueItem(item), event.currentTarget);
      });
    }
    if (item.type === 'song') {
      attachSongLongPress(row, searchItemToQueueItem(item));
    }
    row.addEventListener('click', (event) => {
      if (row.dataset.longPressed === '1') { row.dataset.longPressed = '0'; event.preventDefault(); return; }
      selectSearchItem(item);
    });
    return row;
  }

  function buildSuggestions(query) {
    const base = String(query || '').trim();
    if (!base) return [];
    const lower = base.toLowerCase();
    const out = [];
    const push = (s) => {
      const v = String(s || '').trim();
      if (!v) return;
      if (out.some((x) => x.toLowerCase() === v.toLowerCase())) return;
      out.push(v);
    };
    ytSuggestions.filter((x) => String(x).toLowerCase().includes(lower) && String(x).toLowerCase() !== lower).slice(0, 4).forEach(push);
    searchQueries.filter((x) => String(x).toLowerCase().includes(lower) && String(x).toLowerCase() !== lower).slice(0, 2).forEach(push);
    push(`${base} song`);
    push(`${base} hindi song`);
    return out.slice(0, 5);
  }

  function makeSuggestionRow(text) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'search-suggestion';
    btn.innerHTML = `<i data-lucide="search"></i><span class="suggestion-text">${escapeHtml(text)}</span><i data-lucide="arrow-up-left" class="suggestion-arrow"></i>`;
    btn.addEventListener('click', () => {
      searchInput.value = text;
      if (searchClearBtn) searchClearBtn.hidden = false;
      rememberQuery(text);
      clearTimeout(searchTimer);
      runSearch(text, { saveQuery: true });
      searchInput.blur();
    });
    return btn;
  }

  function appendSuggestionBlock(wrap, query) {
    const suggestions = buildSuggestions(query);
    if (!suggestions.length) return;
    const box = document.createElement('div');
    box.className = 'search-suggestions';
    suggestions.forEach((s) => box.appendChild(makeSuggestionRow(s)));
    wrap.appendChild(box);
  }

  function renderSearchIdle() {
    const wrap = searchResultsWrap;
    if (!wrap) return;
    wrap.innerHTML = '';
    if (!searchHistory.length) {
      wrap.innerHTML = '<div class="search-empty">Search any song, artist, album or playlist.<br>Results appear as you type.</div>';
      refreshIcons();
      return;
    }
    const head = document.createElement('div');
    head.className = 'search-idle-head';
    head.innerHTML = '<h3>Recent searches</h3><button type="button" class="search-clear-all">Clear</button>';
    head.querySelector('.search-clear-all')?.addEventListener('click', () => {
      searchHistory = [];
      saveSearchHistory();
      renderSearchIdle();
    });
    wrap.appendChild(head);
    searchHistory.forEach((item) => wrap.appendChild(makeSearchRow(item, { removable: true })));
    markSearchPlaying();
    refreshIcons();
  }

  function renderSearchLive({ query = '', results = null, loading = false, error = false } = {}) {
    const wrap = searchResultsWrap;
    if (!wrap) return;
    wrap.innerHTML = '';
    appendSuggestionBlock(wrap, query);

    if (loading) {
      wrap.insertAdjacentHTML('beforeend', '<div class="search-loading"><span class="spinner"></span><span>Searching…</span></div>');
      refreshIcons();
      return;
    }
    if (error) {
      const detail = typeof error === 'string' ? error : '';
      const ytLink = `https://music.youtube.com/search?q=${encodeURIComponent(query || '')}`;
      wrap.insertAdjacentHTML('beforeend', `<div class="search-empty">Could not load results from YouTube Music.${detail ? `<br><small>${escapeHtml(detail)}</small>` : ''}<br><a href="${ytLink}" target="_blank" rel="noopener">Search on YouTube Music</a></div>`);
      refreshIcons();
      return;
    }
    if (!results) { refreshIcons(); return; }

    const songs = results.songs || [];
    const artists = results.artists || [];
    const albums = results.albums || [];
    const playlists = results.playlists || [];

    const addSection = (label, items) => {
      if (!items.length) return;
      if (label) {
        const l = document.createElement('div');
        l.className = 'search-section-label';
        l.textContent = label;
        wrap.appendChild(l);
      }
      items.forEach((item) => wrap.appendChild(makeSearchRow(item)));
    };

    if (searchFilter === 'songs') {
      addSection('', songs);
    } else if (searchFilter === 'artists') {
      addSection('', artists);
    } else {
      addSection('', songs.slice(0, 8));
      addSection('Artists', artists.slice(0, 4));
      addSection('Albums', albums.slice(0, 4));
      addSection('Playlists', playlists.slice(0, 4));
    }

    if (!wrap.querySelector('.search-row')) {
      wrap.insertAdjacentHTML('beforeend', `<div class="search-empty">No ${searchFilter === 'songs' ? 'songs' : searchFilter === 'artists' ? 'artists' : 'results'} found for “${escapeHtml(query)}”.</div>`);
    }
    markSearchPlaying();
    refreshIcons();
  }

  function markSearchPlaying() {
    if (!searchResultsWrap) return;
    const curId = currentSong()?.id;
    const curYtId = currentSong()?.ytId;
    searchResultsWrap.querySelectorAll('.search-row').forEach((row) => {
      row.classList.toggle('playing', row.dataset.type === 'song' && ((!!curId && row.dataset.songId === curId) || (!!curYtId && row.dataset.songId === curYtId)));
    });
  }

  async function runSearch(query, { saveQuery = false } = {}) {
    const q = String(query || '').trim();
    if (!q) return;
    const token = ++searchToken;
    searchLastQuery = q;
    searchLastResults = null;
    if (saveQuery) rememberQuery(q);
    renderSearchLive({ query: q, loading: true });
    if (!isYtMusicEnabled()) {
      renderSearchLive({ query: q, error: 'YouTube Music service URL is not configured.' });
      return;
    }
    if (searchAbortController) searchAbortController.abort();
    const controller = new AbortController();
    searchAbortController = controller;
    let results = null;
    try {
      // All search data comes from YouTube Music. JioSaavn is not used here.
      const ytData = await searchYtMusic(q, '', { signal: controller.signal });
      if (token !== searchToken) return;
      const mapRows = (list) => (Array.isArray(list) ? list : []).map(ytSearchRowItem).filter(Boolean);
      results = {
        songs: mapRows(ytData?.songs).slice(0, 20),
        artists: mapRows(ytData?.artists).slice(0, 10),
        albums: mapRows(ytData?.albums).slice(0, 12),
        playlists: mapRows(ytData?.playlists).slice(0, 12)
      };
    } catch (error) {
      if (error?.code === 'ABORTED' || token !== searchToken) return;
      console.warn('YouTube Music search failed', error);
      renderSearchLive({ query: q, error: error?.message || 'Could not load results.' });
      return;
    }
    if (token !== searchToken) return;
    searchLastResults = results;
    renderSearchLive({ query: q, results });
  }

  function handleSearchInput() {
    const raw = searchInput?.value || '';
    const q = raw.trim();
    if (searchClearBtn) searchClearBtn.hidden = !raw;
    clearTimeout(searchTimer);
    clearTimeout(suggestionTimer);
    if (!q) {
      searchToken++;
      suggestionToken++;
      ytSuggestions = [];
      searchLastResults = null;
      searchLastQuery = '';
      renderSearchIdle();
      return;
    }
    if (q.length < 2) {
      searchToken++;
      suggestionToken++;
      ytSuggestions = [];
      searchLastResults = null;
      renderSearchLive({ query: q, loading: false, results: null });
      return;
    }
    ytSuggestions = [];
    // Paint suggestions instantly, then fetch live results after a short debounce.
    renderSearchLive({ query: q, loading: true });
    suggestionTimer = setTimeout(() => loadYtSuggestions(q), 150);
    searchTimer = setTimeout(() => runSearch(q), 180);
  }

  if (searchInput) {
    searchInput.addEventListener('input', handleSearchInput);
    searchInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      clearTimeout(searchTimer);
      const q = searchInput.value.trim();
      if (q.length < 2) return;
      rememberQuery(q);
      runSearch(q, { saveQuery: true });
      searchInput.blur();
    });
  }
  if (searchClearBtn) searchClearBtn.addEventListener('click', () => {
    searchInput.value = '';
    searchClearBtn.hidden = true;
    clearTimeout(searchTimer);
    searchToken++;
    searchLastResults = null;
    searchLastQuery = '';
    renderSearchIdle();
    searchInput.focus();
  });
  if (searchBtn) searchBtn.addEventListener('click', () => {
    clearTimeout(searchTimer);
    const q = searchInput?.value.trim() || '';
    if (q.length >= 2) runSearch(q, { saveQuery: true });
    else searchInput?.focus();
  });
  document.querySelectorAll('.search-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      searchFilter = tab.dataset.searchFilter || 'all';
      document.querySelectorAll('.search-tab').forEach((t) => t.classList.toggle('active', t === tab));
      const q = searchInput?.value.trim() || searchLastQuery;
      if (!q) return;
      if (searchLastResults && searchLastQuery === q) renderSearchLive({ query: q, results: searchLastResults });
      else if (q.length >= 2) runSearch(q);
    });
  });
  renderSearchIdle();

  // Load More Button Helper
  const albumLoadMoreBtn = document.getElementById('album-load-more-btn');
  if (albumLoadMoreBtn) {
    albumLoadMoreBtn.addEventListener('click', () => {
      // Logic for loading more
      if (currentViewId && currentViewType === 'playlist') {
        if (activeAlbumDetail?.provider === 'youtube_music') { loadMoreYtPlaylist(); return; }
        currentViewPage++;
        albumLoadMoreBtn.textContent = 'Loading...';
        playPlaylist(currentViewId, currentViewPage).then(() => {
          albumLoadMoreBtn.textContent = 'Load More Songs';
        });
      }
    });
  }


  audio.addEventListener('timeupdate',()=>{if(Math.abs((audio.currentTime||0)-lastSavedPosition)>=4)savePlayerState();});
  audio.addEventListener('pause',savePlayerState);
  audio.addEventListener('play',savePlayerState);
  window.addEventListener('pagehide',savePlayerState);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)savePlayerState();});
  async function restorePlayerSession(){
    let saved=null;try{saved=JSON.parse(localStorage.getItem(PLAYER_STATE_KEY)||'null');}catch(_){}
    const sharedId=new URLSearchParams(location.search).get('song');
    const savedSong=saved?.song||null;
    const id=sharedId||savedSong?.id||savedSong?.ytId;
    if(!id)return;
    let item=null;
    if(savedSong && (savedSong.id===id || savedSong.ytId===id)){
      item={...savedSong};
      if(item.provider==='youtube_music'){
        item.ytId=item.ytId||item.raw?.id||null;
        item.url=null;
        item.streamDetails=null;
        item.playbackRaw=null;
        item.jiosaavnChecked=!!item.jiosaavnChecked;
      }
    }
    if(!item)try{
      // Shared/legacy link: JioSaavn gives only the audio stream.
      const res=await fetch(`${API_BASE}/api/songs?ids=${encodeURIComponent(id)}`);
      const data=await res.json(),full=data?.data?.[0]||data?.data||null;
      if(full)item={id:full.id||id,title:getTitle(full),artist:getArtist(full),cover:getCover(full),duration:full.duration,raw:full};
    }catch(e){console.error('Shared song restore failed',e);}
    if(!item)return;
    queue=[item];currentIndex=0;queueSource='search-single';songRadioEnabled=true;
    await playIndex(0,{quality:saved?.quality||qualitySetting,resumeAt:sharedId?0:(saved?.time||0),autoplay:sharedId?true:!!saved?.wasPlaying});
  }
  // ===== Home feed (YouTube Music style recommendations) =====
  const HOME_CHIPS = [
    { id: 'all', label: 'All' },
    { id: 'hindi', label: 'Hindi' },
    { id: 'english', label: 'English' },
    { id: 'punjabi', label: 'Punjabi' },
    { id: 'tamil', label: 'Tamil' },
    { id: 'telugu', label: 'Telugu' },
    { id: 'bhojpuri', label: 'Bhojpuri' }
  ];
  const HOME_MOODS = [
    { name: 'Chill', query: 'chill songs', c1: '#3a4a63', c2: '#1f2a3a' },
    { name: 'Commute', query: 'travel songs', c1: '#5a5124', c2: '#2e2a12' },
    { name: 'Energize', query: 'energetic songs', c1: '#4a5626', c2: '#232b10' },
    { name: 'Feel good', query: 'happy songs', c1: '#2f5a45', c2: '#163023' },
    { name: 'Focus', query: 'focus instrumental music', c1: '#3c3c44', c2: '#1e1e24' },
    { name: 'Party', query: 'party songs', c1: '#5a2f63', c2: '#2d1733' },
    { name: 'Romance', query: 'romantic songs', c1: '#5e2b35', c2: '#2f151b' },
    { name: 'Sad', query: 'sad songs', c1: '#3a3d57', c2: '#1c1e2e' }
  ];
  let homeChip = 'all';
  let homeLoaded = false;
  let homeRequestToken = 0;
  let homeData = { songs: [], quick: [], albums: [], artists: [], recent: [] };
  let homeChips = [{ id: 'all', label: 'All' }];
  let homeYtSections = null;

  function playHomeList(list, index, source = 'home') {
    if (!list || !list.length) return;
    queue = list.slice();
    currentIndex = index;
    queueSource = source;
    songRadioEnabled = false;
    playIndex(index);
  }

  function makeHomeShelf(title, subtitle) {
    const section = document.createElement('section');
    section.className = 'home-shelf';
    const head = document.createElement('div');
    head.className = 'home-shelf-head';
    head.innerHTML = `<h2>${escapeHtml(title)}</h2>${subtitle ? `<span>${escapeHtml(subtitle)}</span>` : ''}`;
    section.appendChild(head);
    return section;
  }

  function makeHomeCard(item, opts) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'home-cover-card' + (opts.round ? ' home-artist-card' : '');
    card.innerHTML = `
      <span class="${opts.round ? 'home-artist-art' : 'home-cover-art'}"><img src="${escapeHtml(item.cover || FALLBACK_COVER)}" alt="" loading="lazy"></span>
      <strong>${escapeHtml(item.title)}</strong>
      ${item.subtitle ? `<small>${escapeHtml(item.subtitle)}</small>` : ''}
    `;
    card.addEventListener('click', opts.onClick);
    return card;
  }

  function renderHomeQuick(list) {
    const section = makeHomeShelf('Quick picks', 'Mixed for you');
    const grid = document.createElement('div');
    grid.className = 'home-quick-grid';
    list.forEach((song, i) => {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'home-quick-tile';
      tile.innerHTML = `
        <span class="home-quick-art"><img src="${escapeHtml(song.cover || FALLBACK_COVER)}" alt="" loading="lazy"><span class="home-quick-play"><i data-lucide="play"></i></span></span>
        <span class="home-quick-meta"><strong>${escapeHtml(song.title)}</strong><small>${escapeHtml(song.artist)}</small></span>
      `;
      tile.addEventListener('click', () => playHomeList(list, i, 'home-quick'));
      grid.appendChild(tile);
    });
    section.appendChild(grid);
    return section;
  }

  function renderHomeRecent(list) {
    const section = makeHomeShelf('Listen again', 'Recently played');
    const row = document.createElement('div');
    row.className = 'home-card-row';
    list.forEach((song, i) => {
      row.appendChild(makeHomeCard({ cover: song.cover, title: song.title, subtitle: song.artist }, {
        onClick: () => playHomeList(list, i, 'home-recent')
      }));
    });
    section.appendChild(row);
    return section;
  }

  function renderHomeSongs(list) {
    const songs = list.slice(0, 8);
    const section = makeHomeShelf('Trending songs', 'Top tunes right now');
    const box = document.createElement('div');
    box.className = 'home-track-list';
    songs.forEach((song, i) => {
      const row = detailSongRow(song, i, {
        onPlay: (index) => playHomeList(songs, index, 'home-trending')
      });
      row.classList.add('home-track-row');
      box.appendChild(row);
    });
    section.appendChild(box);
    return section;
  }

  function renderHomeAlbums(list) {
    const section = makeHomeShelf('New releases', 'Fresh albums');
    const row = document.createElement('div');
    row.className = 'home-card-row';
    list.forEach((album) => {
      const year = album.year ? String(album.year) : '';
      const artist = getArtist(album);
      row.appendChild(makeHomeCard({
        cover: getCover(album),
        title: getTitle(album),
        subtitle: [artist, year].filter(Boolean).join(' • ')
      }, { onClick: () => playAlbum(album.id) }));
    });
    section.appendChild(row);
    return section;
  }

  function renderHomeArtists(list) {
    const section = makeHomeShelf('Popular artists', '');
    const row = document.createElement('div');
    row.className = 'home-card-row';
    list.forEach((artist) => {
      row.appendChild(makeHomeCard({ cover: getCover(artist), title: getTitle(artist) }, {
        round: true,
        onClick: () => openArtist({ id: artist.id, name: getTitle(artist), image: getCover(artist) })
      }));
    });
    section.appendChild(row);
    return section;
  }

  function renderHomeMoods(albums) {
    const section = makeHomeShelf('Moods & genres', '');
    const grid = document.createElement('div');
    grid.className = 'home-mood-grid';
    HOME_MOODS.forEach((mood, i) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'home-mood-card';
      card.style.background = `linear-gradient(135deg, ${mood.c1}, ${mood.c2})`;
      let art = '';
      if (albums.length) {
        const first = albums[i % albums.length];
        const second = albums[(i + 3) % albums.length];
        art = `<span class="home-mood-art"><img src="${escapeHtml(getCover(first))}" alt="" loading="lazy"><img src="${escapeHtml(getCover(second))}" alt="" loading="lazy"></span>`;
      }
      card.innerHTML = `${art}<span class="home-mood-name">${escapeHtml(mood.name)}</span>`;
      card.addEventListener('click', () => openHomeSearch(mood.query));
      grid.appendChild(card);
    });
    section.appendChild(grid);
    return section;
  }

  function renderHomeSkeleton() {
    if (!homeFeedWrap) return;
    const tiles = Array.from({ length: 6 }, () => '<div class="home-skel home-skel-tile"></div>').join('');
    const rows = Array.from({ length: 5 }, () => '<div class="home-skel home-skel-row"></div>').join('');
    homeFeedWrap.innerHTML = `
      <section class="home-shelf"><div class="home-shelf-head"><h2>Quick picks</h2><span>Loading…</span></div><div class="home-quick-grid">${tiles}</div></section>
      <section class="home-shelf"><div class="home-shelf-head"><h2>Trending songs</h2></div><div class="home-skel-list">${rows}</div></section>
    `;
  }

  function renderHomeChips() {
    if (!homeChipsWrap) return;
    homeChipsWrap.innerHTML = '';
    homeChips.forEach((chip) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'home-chip' + (chip.id === homeChip ? ' active' : '');
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', chip.id === homeChip ? 'true' : 'false');
      btn.textContent = chip.label;
      btn.addEventListener('click', () => {
        if (homeChip === chip.id) return;
        homeChip = chip.id;
        renderHomeChips();
        loadHomeFeed();
      });
      homeChipsWrap.appendChild(btn);
    });
  }

  function uniqueById(list) {
    const seen = new Set();
    return list.filter((item) => {
      if (!item || !item.id || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }

  function mergeYtHomeSections(ytHome, ytExplore) {
    const result = [];
    const seen = new Set();
    const addSections = (sections) => {
      (sections || []).forEach((section) => {
        const items = (section.items || []).filter((item) => item && item.type && item.type !== 'category');
        if (!items.length) return;
        const title = section.title || '';
        const key = `${title}|${items[0]?.id || items[0]?.name || ''}`;
        if (seen.has(key)) return;
        seen.add(key);
        result.push({ title, type: section.type, items });
      });
    };
    addSections(ytHome?.sections);
    addSections(ytExplore?.sections);
    const categories = [];
    (ytExplore?.sections || []).forEach((section) => {
      if (section.type !== 'category') return;
      (section.items || []).forEach((item) => { if (item?.name) categories.push(item); });
    });
    if (categories.length) result.push({ title: 'Moods & genres', type: 'category', items: categories });
    return result;
  }

  function ytShelfCard(item) {
    if (item.type === 'artist') {
      return makeHomeCard({ cover: item.thumbnail, title: item.name || 'Artist', subtitle: item.subscribers || 'Artist' }, {
        round: true,
        onClick: () => openArtist({ id: item.id, name: item.name, image: item.thumbnail, provider: 'youtube_music' })
      });
    }
    if (item.type === 'album') {
      return makeHomeCard({
        cover: item.thumbnail,
        title: item.title || 'Album',
        subtitle: [ytArtistNames(item), item.year].filter(Boolean).join(' • ') || 'Album'
      }, { onClick: () => playAlbum(item.id) });
    }
    if (item.type === 'playlist') {
      return makeHomeCard({
        cover: item.thumbnail,
        title: item.title || 'Playlist',
        subtitle: [item.creator, item.trackCount ? `${item.trackCount} songs` : ''].filter(Boolean).join(' • ') || 'Playlist'
      }, { onClick: () => playPlaylist(item.id) });
    }
    return null;
  }

  function renderYtMoodGrid(section) {
    const wrapper = makeHomeShelf(section.title || 'Moods & genres', '');
    const grid = document.createElement('div');
    grid.className = 'home-mood-grid';
    (section.items || []).slice(0, 12).forEach((category, i) => {
      const mood = HOME_MOODS[i % HOME_MOODS.length];
      const name = category.name || category.title || 'Mood';
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'home-mood-card';
      card.style.background = `linear-gradient(135deg, ${mood.c1}, ${mood.c2})`;
      card.innerHTML = `<span class="home-mood-name">${escapeHtml(name)}</span>`;
      card.addEventListener('click', () => openHomeSearch(name));
      grid.appendChild(card);
    });
    wrapper.appendChild(grid);
    return wrapper;
  }

  function renderYtSections(sections) {
    if (!homeFeedWrap) return;
    const nodes = [];
    const songPool = [];
    const seenSongs = new Set();
    (sections || []).forEach((section) => {
      (section.items || []).forEach((item) => {
        if (item.type !== 'song' || !item.id || seenSongs.has(item.id)) return;
        seenSongs.add(item.id);
        const queueItem = ytSongToQueueItem(item);
        if (queueItem) songPool.push(queueItem);
      });
    });
    const quick = songPool.slice(0, 8);
    homeData = { songs: songPool.slice(0, 20), quick, albums: [], artists: [], recent: recentlyPlayed.slice(0, 10) };
    if (quick.length) nodes.push(renderHomeQuick(quick));
    if (homeData.recent.length) nodes.push(renderHomeRecent(homeData.recent));

    (sections || []).forEach((section) => {
      if (section.type === 'category') {
        if ((section.items || []).length) nodes.push(renderYtMoodGrid(section));
        return;
      }
      const songItems = (section.items || []).filter((item) => item.type === 'song');
      const cardItems = (section.items || []).filter((item) => item.type !== 'song');
      if (!songItems.length && !cardItems.length) return;
      if (songItems.length >= cardItems.length) {
        const queueItems = songItems.map(ytSongToQueueItem).filter(Boolean).slice(0, 10);
        if (!queueItems.length) return;
        const wrapper = makeHomeShelf(section.title || 'Songs', '');
        const box = document.createElement('div');
        box.className = 'home-track-list';
        queueItems.forEach((song, i) => {
          const row = detailSongRow(song, i, { onPlay: (index) => playHomeList(queueItems, index, 'home-yt') });
          row.classList.add('home-track-row');
          box.appendChild(row);
        });
        wrapper.appendChild(box);
        nodes.push(wrapper);
      } else {
        const wrapper = makeHomeShelf(section.title || 'More for you', '');
        const row = document.createElement('div');
        row.className = 'home-card-row';
        cardItems.slice(0, 12).forEach((item) => {
          const card = ytShelfCard(item);
          if (card) row.appendChild(card);
        });
        if (row.children.length) {
          wrapper.appendChild(row);
          nodes.push(wrapper);
        }
      }
    });

    if (!nodes.length) {
      homeFeedWrap.innerHTML = '<div class="home-empty">Could not load recommendations. Check your connection and try again.</div>';
      return;
    }
    homeFeedWrap.innerHTML = '';
    nodes.forEach((node) => homeFeedWrap.appendChild(node));
    refreshIcons();
  }

  async function loadHomeFeed() {
    if (!homeFeedWrap) return;
    const token = ++homeRequestToken;
    renderHomeSkeleton();
    const showError = (message) => {
      if (token !== homeRequestToken) return;
      homeYtSections = null;
      homeFeedWrap.innerHTML = `<div class="home-empty">Could not load recommendations from YouTube Music.${message ? `<br><small>${escapeHtml(message)}</small>` : ''}<br><button type="button" id="home-retry-btn">Retry</button></div>`;
      homeFeedWrap.querySelector('#home-retry-btn')?.addEventListener('click', () => loadHomeFeed());
      refreshIcons();
    };
    if (!isYtMusicEnabled()) {
      showError('YouTube Music service URL is not configured.');
      return;
    }
    try {
      const chip = homeChips.find((c) => c.id === homeChip) || homeChips[0];
      const ytFilter = homeChip === 'all' ? '' : (chip?.label || '');
      const [ytHome, ytExplore] = await Promise.all([
        getYtHome(ytFilter),
        getYtExplore().catch(() => null)
      ]);
      if (token !== homeRequestToken) return;
      if (Array.isArray(ytHome?.filters) && ytHome.filters.length) {
        const nextChips = [
          { id: 'all', label: 'All' },
          ...ytHome.filters
            .filter((name) => !/^podcasts$/i.test(String(name)))
            .map((name) => ({ id: String(name).toLowerCase(), label: String(name) }))
        ];
        const changed = nextChips.length !== homeChips.length || nextChips.some((c, i) => c.id !== homeChips[i]?.id || c.label !== homeChips[i]?.label);
        if (changed) homeChips = nextChips;
        if (homeChip !== 'all' && !homeChips.some((c) => c.id === homeChip)) {
          homeChip = 'all';
          renderHomeChips();
          loadHomeFeed();
          return;
        }
      }
      const sections = mergeYtHomeSections(ytHome, ytExplore);
      if (sections.length) {
        homeYtSections = sections;
        homeLoaded = true;
        renderHomeChips();
        renderYtSections(sections);
        return;
      }
      showError('');
    } catch (error) {
      console.warn('YouTube Music home failed', error);
      showError(error?.message || '');
    }
  }

  function renderHomeSections() {
    if (!homeFeedWrap) return;
    if (homeYtSections) renderYtSections(homeYtSections);
  }

  function openHomeSearch(query) {
    document.querySelector('.nav-item[data-tab="search"]')?.click();
    if (!searchInput) return;
    searchInput.value = query;
    if (searchClearBtn) searchClearBtn.hidden = false;
    rememberQuery(query);
    clearTimeout(searchTimer);
    runSearch(query, { saveQuery: true });
    searchInput.blur();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  document.getElementById('home-search-btn')?.addEventListener('click', () => {
    document.querySelector('.nav-item[data-tab="search"]')?.click();
    setTimeout(() => searchInput?.focus(), 60);
  });

  // Initial Load
  loadRecentlyFromStorage();
  refreshQualityButtons();
  restorePlayerSession();
  renderHomeChips();
  loadHomeFeed();


});
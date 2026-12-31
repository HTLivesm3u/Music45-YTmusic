/**
 * Match a YouTube Music track to the best JioSaavn result from the existing Music45 API.
 * JioSaavn stays the only playback provider.
 */
import { API_BASE } from '../config/api.js';

const VERSION_RE = /\b(remix|remixed|lofi|lo-fi|slowed|reverb|reverb|sped|speed|spedup|cover|live|acoustic|instrumental|karaoke|mashup|unplugged|extended|reprise|dj|flute|female|male|sad|edit|mix|version)\b/gi;

const STOP_WORDS = new Set(['the', 'and', 'a', 'an', 'of', 'to', 'in', 'on', 'for', 'song', 'songs', 'official', 'video', 'lyrics', 'lyric', 'audio', 'full', 'from', 'feat', 'ft', 'with', 'music']);

const decodeEntities = (value) => String(value ?? '')
  .replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'")
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>');

function foldText(value) {
  let text = decodeEntities(value).toLowerCase();
  try { text = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); } catch (_) {}
  return text;
}

export function normalizeSongTitle(title) {
  let text = foldText(title);
  // Remove bracket notes like (From "Bhediya") or [Official Video].
  text = text.replace(/[\(\[\{]([^)\]\}]*)[\)\]\}]/g, ' ');
  // Remove common credit words that are not part of the song name.
  text = text.replace(/\b(from|feat\.?|ft\.?|official|video|lyrics?|audio|full song|music video)\b/gi, ' ');
  text = text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return text;
}

export function tokenize(value) {
  return normalizeSongTitle(value)
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token && !STOP_WORDS.has(token));
}

export function versionTags(value) {
  const tags = new Set();
  const text = foldText(value).replace(/lo\s*-?\s*fi/g, 'lofi');
  let match;
  VERSION_RE.lastIndex = 0;
  while ((match = VERSION_RE.exec(text)) !== null) {
    const tag = match[1].toLowerCase();
    if (tag === 'remixed') tags.add('remix');
    else if (tag === 'spedup') tags.add('sped');
    else tags.add(tag);
  }
  // "slowed + reverb" is one common version type.
  if (tags.has('slowed') && tags.has('reverb')) {
    tags.delete('slowed');
    tags.delete('reverb');
    tags.add('slowedreverb');
  }
  // "version" alone is usually filler ("Rain Version"), not a different mix.
  tags.delete('version');
  return tags;
}

function titleSimilarity(wantedTokens, candidateTokens) {
  const wanted = new Set(wantedTokens);
  const candidate = new Set(candidateTokens);
  if (!wanted.size || !candidate.size) return 0;
  let common = 0;
  for (const token of wanted) if (candidate.has(token)) common += 1;
  if (!common) return 0;
  const coverageWanted = common / wanted.size;
  const coverageCandidate = common / candidate.size;
  const dice = (2 * common) / (wanted.size + candidate.size);
  return 0.55 * coverageWanted + 0.25 * coverageCandidate + 0.2 * dice;
}

function collectJiosaavnArtistNames(song) {
  const names = [];
  const push = (value) => {
    if (!value) return;
    if (Array.isArray(value)) {
      value.forEach(push);
      return;
    }
    if (typeof value === 'object') {
      if (value.name) push(value.name);
      return;
    }
    String(value).split(/\s*,\s*/).forEach((name) => { if (name.trim()) names.push(name.trim()); });
  };
  // Primary artists identify the actual performers. Featured artists, composers and
  // lyricists are excluded so a shared surname cannot create a false match.
  push(song?.artists?.primary);
  push(song?.primaryArtists || song?.primary_artists);
  if (!names.length) {
    push(song?.singers);
    push(song?.artist);
  }
  return names;
}

function artistScore(ytArtists, jsSong) {
  const wanted = (ytArtists || [])
    .map((artist) => (typeof artist === 'string' ? artist : artist?.name))
    .filter(Boolean);
  if (!wanted.length) return 0.5;
  const jsNames = collectJiosaavnArtistNames(jsSong);
  if (!jsNames.length) return 0;
  const jsFull = foldText(jsNames.join(' ')).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const jsTokens = new Set(jsFull.split(/\s+/).filter(Boolean));
  const jsFoldedNames = jsNames.map((name) => foldText(name).replace(/[^\p{L}\p{N}]+/gu, ' ').trim());
  const scores = wanted.map((name) => {
    const folded = foldText(name).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!folded) return 0;
    if (jsFoldedNames.some((candidate) => candidate === folded)) return 1;
    if (jsFoldedNames.some((candidate) => candidate.includes(` ${folded} `) || ` ${candidate} `.includes(` ${folded} `))) return 0.9;
    const tokens = folded.split(/\s+/).filter(Boolean);
    if (tokens.length < 2) return jsTokens.has(tokens[0]) ? 0.6 : 0;
    const matched = tokens.filter((token) => jsTokens.has(token)).length;
    // Partial name matches (for example only a shared surname) get little credit.
    return Math.pow(matched / tokens.length, 2) * 0.6;
  });
  const best = Math.max(...scores);
  if (best < 0.5) return 0;
  const average = scores.reduce((sum, value) => sum + value, 0) / scores.length;
  return 0.5 * best + 0.5 * average;
}

function durationScore(ytDuration, jsDuration) {
  const a = Number(ytDuration);
  const b = Number(jsDuration);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return 0.55;
  const diff = Math.abs(a - b);
  if (diff <= 3) return 1;
  if (diff <= 8) return 0.85;
  if (diff <= 15) return 0.62;
  if (diff <= 25) return 0.35;
  if (diff <= 40) return 0.15;
  return 0;
}

/** Score one JioSaavn candidate against a YouTube Music song. Returns 0..1. */
export function scoreCandidate(ytSong, jsSong) {
  if (!ytSong || !jsSong) return { score: 0 };
  const ytTitle = ytSong.title || ytSong.name || '';
  const jsTitle = jsSong.name || jsSong.title || '';
  const wantedTokens = tokenize(ytTitle);
  const candidateTokens = tokenize(jsTitle);
  if (!wantedTokens.length || !candidateTokens.length) return { score: 0 };

  const title = titleSimilarity(wantedTokens, candidateTokens);
  if (title < 0.45) return { score: 0, title };

  const ytVersions = versionTags(ytTitle);
  const jsVersions = versionTags(jsTitle);
  let versionPenalty = 0;
  for (const tag of ytVersions) if (!jsVersions.has(tag)) versionPenalty += 0.18;
  for (const tag of jsVersions) if (!ytVersions.has(tag)) versionPenalty += 0.1;

  const artist = artistScore(ytSong.artists, jsSong);
  if (artist < 0.34 && (ytSong.artists || []).length) return { score: 0, title, artist };
  const duration = durationScore(ytSong.duration, jsSong.duration);

  let score = title * 0.56 + artist * 0.28 + duration * 0.16 - versionPenalty;
  const ytNormalized = normalizeSongTitle(ytTitle);
  const jsNormalized = normalizeSongTitle(jsTitle);
  if (ytNormalized && ytNormalized === jsNormalized) score += 0.04;

  return {
    score: Math.max(0, Math.min(1, score)),
    title,
    artist,
    duration
  };
}

export function pickBestCandidate(ytSong, candidates) {
  let best = null;
  for (const candidate of candidates || []) {
    if (!candidate?.id) continue;
    const scored = scoreCandidate(ytSong, candidate);
    if (!best || scored.score > best.score) best = { song: candidate, ...scored };
  }
  return best;
}

function titleForQuery(title) {
  let text = decodeEntities(title);
  text = text.replace(/\s*[\(\[\{][^)\]\}]*(from|feat\.?|ft\.?|with|film|movie)[^)\]\}]*[\)\]\}]/gi, ' ');
  text = text.replace(/\b(official\s+video|lyric\s+video|full\s+video|audio\s+song)\b/gi, ' ');
  return text.replace(/\s+/g, ' ').trim();
}

async function searchJiosaavn(query, timeout = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(`${API_BASE}/api/search/songs?query=${encodeURIComponent(query)}&limit=15`, { signal: controller.signal });
    if (!response.ok) return [];
    const data = await response.json();
    const results = data?.data?.results || data?.results || [];
    return Array.isArray(results) ? results : [];
  } catch (error) {
    console.warn('JioSaavn match search failed', error);
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Find the best JioSaavn song for a YouTube Music song.
 * Returns { song, score } or null when no safe match exists.
 */
export async function findBestJiosaavnMatch(ytSong, { threshold = 0.6 } = {}) {
  if (!ytSong?.title) return null;
  const title = decodeEntities(ytSong.title);
  const baseTitle = titleForQuery(title);
  const primaryArtist = (ytSong.artists || [])
    .map((artist) => (typeof artist === 'string' ? artist : artist?.name))
    .filter(Boolean)[0] || '';
  const queries = [];
  if (baseTitle) queries.push(primaryArtist ? `${baseTitle} ${primaryArtist}` : baseTitle);
  if (baseTitle && title !== baseTitle) queries.push(title);
  if (baseTitle && primaryArtist) queries.push(baseTitle);

  const seen = new Set();
  const candidates = [];
  let best = null;

  for (const query of [...new Set(queries)].slice(0, 3)) {
    const results = await searchJiosaavn(query);
    for (const result of results) {
      if (!result?.id || seen.has(result.id)) continue;
      seen.add(result.id);
      candidates.push(result);
    }
    best = pickBestCandidate(ytSong, candidates);
    if (best && best.score >= 0.82) break;
  }

  if (!best || best.score < threshold) return null;
  return { song: best.song, score: best.score };
}

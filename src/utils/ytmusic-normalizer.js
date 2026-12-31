/**
 * Convert parsed youtubei.js YTMusic nodes into clean JSON for the Music45 frontend.
 * Every returned item keeps the original YouTube Music id and the provider name.
 */
export const PROVIDER = 'youtube_music';

const decodeEntities = (value) => String(value ?? '')
  .replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'")
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>');

/** Read text from strings, Text nodes and similar parsed objects. */
export function text(value) {
  if (value == null) return '';
  if (typeof value === 'string') return decodeEntities(value);
  if (typeof value.text === 'string') return decodeEntities(value.text);
  if (typeof value.toString === 'function' && value.constructor?.name !== 'Object') {
    const rendered = value.toString();
    return rendered === '[object Object]' ? '' : decodeEntities(rendered);
  }
  return '';
}

function thumbnailList(node) {
  if (!node) return [];
  let list = node.thumbnails || node.thumbnail?.contents || node.thumbnail || [];
  if (list && !Array.isArray(list) && Array.isArray(list.contents)) list = list.contents;
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => (typeof item === 'string' ? item : item?.url))
    .filter((url) => typeof url === 'string' && url);
}

/** Pick the largest thumbnail and request a standard size when a size suffix exists. */
const VIDEO_ID_RE = /^[\w-]{11}$/;

// All artwork comes from YouTube Music thumbnails only. Never build YouTube video
// thumbnail URLs (i.ytimg.com); those are not YTMusic cover art.

export function bestThumbnail(node, { upgrade = true } = {}) {
  const list = thumbnailList(node);
  if (!list.length) return null;
  let url = list[list.length - 1];
  if (upgrade && /(?:=w\d+-h\d+|<%=|s\d+$)/.test(url)) {
    url = url.replace(/=w\d+-h\d+[-a-z0-9]*/i, '=w544-h544-l90-rj');
  }
  return url;
}

function parseDurationText(value) {
  const raw = text(value);
  if (!raw) return null;
  const parts = raw.split(':').map((part) => Number(part));
  if (!parts.length || parts.some((part) => !Number.isFinite(part))) return null;
  return parts.reduce((seconds, part) => seconds * 60 + part, 0);
}

export function parseDuration(node) {
  if (!node) return null;
  if (typeof node.duration === 'number') return node.duration;
  if (typeof node.duration?.seconds === 'number') return node.duration.seconds;
  return parseDurationText(node.duration?.text ?? node.duration);
}

export function parseArtistNames(value) {
  return String(value || '')
    .split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bwith\b)\s*/i)
    .map((name) => name.trim())
    .filter(Boolean);
}

function normalizeArtists(node) {
  const source = Array.isArray(node?.artists) && node.artists.length
    ? node.artists
    : Array.isArray(node?.authors) && node.authors.length
      ? node.authors
      : [];
  const list = source
    .map((artist) => {
      const name = text(artist?.name || artist);
      if (!name) return null;
      return { provider: PROVIDER, id: artist?.channel_id || artist?.id || null, name };
    })
    .filter(Boolean);
  if (list.length) return list;
  if (node?.author?.name) {
    return [{ provider: PROVIDER, id: node.author.channel_id || null, name: text(node.author.name) }];
  }
  return [];
}

function namesToArtists(names) {
  return (names || []).map((name) => ({ provider: PROVIDER, id: null, name }));
}

export function normalizeSong(node, fallback = {}) {
  if (!node) return null;
  const id = node.id || node.endpoint?.payload?.videoId || node.endpoint?.payload?.browseId || null;
  const title = text(node.title) || text(node.name);
  if (!id || !title) return null;

  let artists = normalizeArtists(node);
  if (!artists.length && Array.isArray(fallback.artists)) artists = fallback.artists;

  let album = null;
  if (node.album && (node.album.id || node.album.name || node.album.title)) {
    album = {
      provider: PROVIDER,
      id: node.album.id || fallback.album?.id || null,
      title: text(node.album.title || node.album.name) || fallback.album?.title || ''
    };
  } else if (fallback.album) {
    album = fallback.album;
  }

  const idStr = String(id);
  const thumbnail = bestThumbnail(node) || fallback.thumbnail || null;

  return {
    provider: PROVIDER,
    id: idStr,
    title,
    artists,
    album,
    duration: parseDuration(node) ?? fallback.duration ?? null,
    thumbnail
  };
}

export function normalizeArtist(node) {
  if (!node) return null;
  const id = node.id || node.endpoint?.payload?.browseId || node.channel_id || null;
  const name = text(node.name) || text(node.title);
  if (!id || !name) return null;
  const subtitle = text(node.subtitle);
  const subscribers = text(node.subscribers) || (subtitle.match(/^[\d.,]+[MK]?\s+(?:monthly audience|subscribers?)/i)?.[0] || '');
  return {
    provider: PROVIDER,
    id: String(id),
    name,
    thumbnail: bestThumbnail(node),
    subscribers: subscribers || null,
    description: text(node.description) || null
  };
}

export function normalizeAlbum(node) {
  if (!node) return null;
  const id = node.id || node.endpoint?.payload?.browseId || null;
  const title = text(node.title) || text(node.name);
  if (!id || !title) return null;
  let artists = normalizeArtists(node);
  if (!artists.length && Array.isArray(node.artists)) {
    artists = node.artists.map((name) => ({ provider: PROVIDER, id: null, name: text(name) })).filter((a) => a.name);
  }
  return {
    provider: PROVIDER,
    id: String(id),
    title,
    artists,
    year: node.year ? String(node.year) : null,
    thumbnail: bestThumbnail(node)
  };
}

export function normalizePlaylist(node) {
  if (!node) return null;
  const id = node.id || node.endpoint?.payload?.browseId || null;
  const title = text(node.title) || text(node.name);
  if (!id || !title) return null;
  const itemCount = text(node.item_count);
  const countMatch = itemCount.match(/(\d[\d,]*)\s+songs?/i) || text(node.subtitle).match(/(\d[\d,]*)\s+songs?/i);
  return {
    provider: PROVIDER,
    id: String(id),
    title,
    thumbnail: bestThumbnail(node),
    trackCount: countMatch ? Number(countMatch[1].replace(/,/g, '')) : null,
    creator: node.author?.name ? text(node.author.name) : null
  };
}

function normalizeGenericItem(node, fallback = {}) {
  if (!node) return null;
  if (node.type === 'MusicNavigationButton') {
    return {
      provider: PROVIDER,
      type: 'category',
      name: text(node.button_text),
      browseId: node.endpoint?.payload?.browseId || null,
      params: node.endpoint?.payload?.params || null
    };
  }
  // Podcast episodes and other multi-row items are not music tracks.
  if (node.type === 'MusicMultiRowListItem') return null;

  if (node.type === 'MusicResponsiveListItem') {
    if (node.item_type === 'artist') {
      const artist = normalizeArtist(node);
      return artist ? { type: 'artist', ...artist } : null;
    }
    if (node.item_type === 'album') {
      const album = normalizeAlbum(node);
      return album ? { type: 'album', ...album } : null;
    }
    if (node.item_type === 'playlist') {
      const playlist = normalizePlaylist(node);
      return playlist ? { type: 'playlist', ...playlist } : null;
    }
    if (node.item_type === 'song' || node.item_type === 'video' || node.item_type === 'non_music_track') {
      const song = normalizeSong(node, fallback);
      return song ? { type: 'song', ...song } : null;
    }
    return null;
  }

  if (node.type === 'MusicTwoRowItem') {
    if (node.item_type === 'artist') {
      const artist = normalizeArtist(node);
      return artist ? { type: 'artist', ...artist } : null;
    }
    if (node.item_type === 'album') {
      const album = normalizeAlbum(node);
      return album ? { type: 'album', ...album } : null;
    }
    if (node.item_type === 'playlist') {
      const playlist = normalizePlaylist(node);
      return playlist ? { type: 'playlist', ...playlist } : null;
    }
    const song = normalizeSong(node, fallback);
    return song ? { type: 'song', ...song } : null;
  }

  return null;
}

/** Convert one MusicShelf / MusicCarouselShelf into a frontend-friendly section. */
export function normalizeShelf(shelf, fallback = {}) {
  if (!shelf) return null;
  const title = text(shelf.title) || text(shelf.header?.title) || '';
  const nodes = Array.isArray(shelf.contents) ? shelf.contents : [];
  const items = nodes.map((node) => normalizeGenericItem(node, fallback)).filter(Boolean);
  if (!items.length) return null;
  const kinds = new Set(items.map((item) => item.type));
  return {
    title,
    type: kinds.size === 1 ? [...kinds][0] : 'mixed',
    items
  };
}

export function normalizeSections(shelves, fallback = {}) {
  return (shelves || []).map((shelf) => normalizeShelf(shelf, fallback)).filter(Boolean);
}

export function normalizeHome(feed, continuationFeed = null) {
  const filters = Array.isArray(feed?.filters) ? feed.filters.filter(Boolean) : [];
  const sections = [...normalizeSections(feed?.sections)];
  if (continuationFeed) sections.push(...normalizeSections(continuationFeed.sections));
  const seen = new Set();
  const uniqueSections = sections.filter((section) => {
    const key = `${section.title}|${section.items.map((item) => item.id || item.name).join(',')}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { filters, sections: uniqueSections };
}

export function normalizeSearchShelves(shelves) {
  const items = (shelves || [])
    .flatMap((shelf) => (Array.isArray(shelf?.contents) ? shelf.contents : []))
    .map((node) => normalizeGenericItem(node))
    .filter(Boolean);
  return items;
}

function splitSubtitle(value) {
  return text(value)
    .split(/\s*[•·]\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function browsePageType(payload) {
  return payload?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || null;
}

/** Convert the top search result (MusicCardShelf) into a clean item. */
export function normalizeSearchCard(card) {
  if (!card || card.type !== 'MusicCardShelf') return null;
  const title = text(card.title);
  if (!title) return null;

  const parts = splitSubtitle(card.subtitle);
  const payload = card.on_tap?.payload || {};
  const pageType = browsePageType(payload);
  const kind = String(parts[0] || '').toLowerCase();
  const videoId = payload.videoId || null;
  const browseId = payload.browseId || null;
  const thumbnail = bestThumbnail(card);

  const isSong = !!videoId && VIDEO_ID_RE.test(String(videoId));
  const isArtist = !isSong && (pageType === 'MUSIC_PAGE_TYPE_ARTIST' || kind === 'artist' || kind === 'profile') && /^UC/.test(browseId || '');
  const isAlbum = !isSong && !isArtist && (pageType === 'MUSIC_PAGE_TYPE_ALBUM' || ['album', 'single', 'ep'].includes(kind)) && /^MPR/.test(browseId || '');
  const isPlaylist = !isSong && !isArtist && !isAlbum && (
    pageType === 'MUSIC_PAGE_TYPE_PLAYLIST' || kind === 'playlist' || /^(VL|PL|RD|OLAK)/.test(browseId || '')
  );

  if (isSong) {
    const artistText = parts[1] && !/^\d+(?::\d+)+$/.test(parts[1]) ? parts[1] : '';
    const durationText = parts.find((part) => /^(\d{1,2}:)?\d{1,2}:\d{2}$/.test(part)) || '';
    return {
      type: 'song',
      provider: PROVIDER,
      id: String(videoId),
      title,
      artists: namesToArtists(parseArtistNames(artistText)),
      album: null,
      duration: parseDurationText(durationText),
      thumbnail
    };
  }

  if (isArtist) {
    return {
      type: 'artist',
      provider: PROVIDER,
      id: browseId,
      name: title,
      thumbnail,
      subscribers: parts[1] || null,
      description: null
    };
  }

  if (isAlbum) {
    const artistPart = parts[1] && !/^(19|20)\d{2}$/.test(parts[1]) ? parts[1] : '';
    const yearPart = parts.find((part) => /^(19|20)\d{2}$/.test(part)) || null;
    return {
      type: 'album',
      provider: PROVIDER,
      id: browseId,
      title,
      artists: namesToArtists(parseArtistNames(artistPart)),
      year: yearPart,
      thumbnail
    };
  }

  if (isPlaylist) {
    let id = browseId || null;
    if (id && !id.startsWith('VL')) id = `VL${id}`;
    if (!id || !/^VL[\w-]{6,}$/.test(id)) return null;
    const kindLabel = /^(playlist|community playlist|radio|mix|playlist radio)$/i.test(parts[0] || '');
    const creator = kindLabel ? (parts[1] || null) : (parts[0] || null);
    const countMatch = text(card.subtitle).match(/(\d[\d,]*)\s+(?:songs?|tracks?)/i);
    return {
      type: 'playlist',
      provider: PROVIDER,
      id,
      title,
      thumbnail,
      trackCount: countMatch ? Number(countMatch[1].replace(/,/g, '')) : null,
      creator
    };
  }

  return null;
}

/** Convert an unfiltered or filtered YTMusic search result into categorized lists. */
export function normalizeSearchResults(contents) {
  const result = { songs: [], artists: [], albums: [], playlists: [] };
  const seen = new Set();

  const push = (item) => {
    if (!item || !item.id) return;
    const field = item.type === 'song' ? 'songs'
      : item.type === 'artist' ? 'artists'
        : item.type === 'album' ? 'albums'
          : item.type === 'playlist' ? 'playlists'
            : null;
    if (!field) return;
    const key = `${item.type}:${item.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    const { type, ...rest } = item;
    result[field].push(rest);
  };

  const nodes = Array.isArray(contents) ? contents : [];
  const topCard = nodes.find((node) => node?.type === 'MusicCardShelf');
  if (topCard) push(normalizeSearchCard(topCard));

  for (const node of nodes) {
    if (node?.type === 'MusicCardShelf') {
      for (const child of node.contents || []) push(normalizeGenericItem(child));
      continue;
    }
    const children = Array.isArray(node?.contents) ? node.contents : [node];
    for (const child of children) push(normalizeGenericItem(child));
  }

  result.songs = result.songs.slice(0, 20);
  result.artists = result.artists.slice(0, 10);
  result.albums = result.albums.slice(0, 12);
  result.playlists = result.playlists.slice(0, 12);
  return result;
}

/** Extract readable search suggestions from getSearchSuggestions() sections. */
export function normalizeSuggestions(sections) {
  const out = [];
  const seen = new Set();
  const push = (value) => {
    const clean = text(value).trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };
  for (const section of sections || []) {
    for (const item of section?.contents || []) {
      if (item?.suggestion?.text) push(item.suggestion.text);
      else if (item?.title) push(item.title);
      else push(item?.toString?.());
    }
  }
  return out.slice(0, 12);
}

function parseArtistNamesFromHeader(header) {
  const strap = text(header?.strapline_text_one) || text(header?.author?.name);
  return parseArtistNames(strap);
}

export function normalizeArtistPage(artist, topSongs = null) {
  const header = artist?.header || {};
  const name = text(header.title) || 'Artist';
  const description = text(header.description);
  const thumbnail = bestThumbnail(header, { upgrade: false }) || bestThumbnail(header);
  const subscriberText = text(header.subscription_button?.subscriber_count)
    || text(header.subscribers)
    || text(artist?.sections?.find((s) => s.title?.toString?.() === 'Fans might also like')?.contents?.[0]?.subtitle)
    || '';

  const result = {
    provider: PROVIDER,
    name,
    thumbnail,
    description: description || null,
    subscribers: subscriberText || null,
    popularSongs: [],
    albums: [],
    singles: [],
    playlists: [],
    relatedArtists: [],
    videos: []
  };

  const pushUnique = (list, item) => {
    if (!item) return;
    const key = item.id || item.name;
    if (!key || list.some((existing) => (existing.id || existing.name) === key)) return;
    list.push(item);
  };

  const sectionTitle = (section) => text(section?.title) || text(section?.header?.title);

  // Prefer the full Top songs shelf when available.
  if (topSongs?.contents?.length) {
    for (const node of topSongs.contents) {
      const item = normalizeSong(node);
      if (item) pushUnique(result.popularSongs, item);
    }
  }

  for (const section of artist?.sections || []) {
    const title = sectionTitle(section);
    const nodes = Array.isArray(section?.contents) ? section.contents : [];
    const normalized = nodes.map((node) => normalizeGenericItem(node)).filter(Boolean);

    if (section.type === 'MusicShelf' && /top songs|popular/i.test(title)) {
      normalized.filter((item) => item.type === 'song').forEach((item) => pushUnique(result.popularSongs, stripType(item)));
      continue;
    }

    const items = normalized.filter((item) => item.type !== 'category');
    if (!items.length) continue;

    if (/^albums$/i.test(title)) {
      items.filter((item) => item.type === 'album').forEach((item) => pushUnique(result.albums, stripType(item)));
    } else if (/singles|eps/i.test(title)) {
      items.filter((item) => item.type === 'album').forEach((item) => pushUnique(result.singles, stripType(item)));
    } else if (/fans might also like|similar artists|related artists/i.test(title)) {
      items.filter((item) => item.type === 'artist').forEach((item) => pushUnique(result.relatedArtists, stripType(item)));
    } else if (/videos|live performances/i.test(title)) {
      items.filter((item) => item.type === 'song').forEach((item) => pushUnique(result.videos, stripType(item)));
    } else if (/playlist|featured on/i.test(title)) {
      items.filter((item) => item.type === 'playlist').forEach((item) => pushUnique(result.playlists, stripType(item)));
    } else if (items.every((item) => item.type === 'album')) {
      items.forEach((item) => pushUnique(result.albums, stripType(item)));
    } else if (items.every((item) => item.type === 'playlist')) {
      items.forEach((item) => pushUnique(result.playlists, stripType(item)));
    }
  }

  result.popularSongs = result.popularSongs.slice(0, 20);
  result.albums = result.albums.slice(0, 16);
  result.singles = result.singles.slice(0, 16);
  result.playlists = result.playlists.slice(0, 16);
  result.relatedArtists = result.relatedArtists.slice(0, 12);
  result.videos = result.videos.slice(0, 12);
  return result;
}

function stripType(item) {
  const { type, ...rest } = item;
  return rest;
}

export function normalizeAlbumPage(album, albumId) {
  const header = album?.header || {};
  const title = text(header.title) || 'Album';
  const subtitle = text(header.subtitle);
  const secondSubtitle = text(header.second_subtitle);
  const artistNames = parseArtistNamesFromHeader(header);
  const year = text(header.year) || subtitle.match(/\b(?:19|20)\d{2}\b/)?.[0] || null;
  const releaseType = /single/i.test(subtitle) ? 'Single' : /\bep\b/i.test(subtitle) ? 'EP' : 'Album';
  const thumbnail = bestThumbnail(header) || null;
  const trackCount = Number(secondSubtitle.match(/(\d[\d,]*)\s+songs?/i)?.[1]?.replace(/,/g, '')) || null;
  const fallbackArtists = namesToArtists(artistNames);

  const tracks = (album?.contents || [])
    .map((node) => normalizeSong(node, {
      artists: fallbackArtists,
      album: { provider: PROVIDER, id: albumId || null, title },
      thumbnail
    }))
    .filter(Boolean);

  return {
    provider: PROVIDER,
    id: albumId || null,
    title,
    artists: fallbackArtists,
    releaseType,
    year,
    thumbnail,
    trackCount: trackCount || tracks.length,
    duration: secondSubtitle.match(/\d+\s+hours?[^•]*|\d+\s+minutes?[^•]*/i)?.[0]?.trim() || null,
    url: typeof album?.url === 'string' ? album.url : null,
    tracks
  };
}

export function normalizePlaylistPage(playlist, playlistId, continuation = null) {
  const header = playlist?.header || {};
  const title = text(header.title) || 'Playlist';
  const subtitle = text(header.subtitle);
  const secondSubtitle = text(header.second_subtitle);
  const trackCount = Number(secondSubtitle.match(/(\d[\d,]*)\s+tracks?/i)?.[1]?.replace(/,/g, ''))
    || Number(text(header.song_count).match(/(\d[\d,]*)/)?.[1]?.replace(/,/g, ''))
    || null;

  const tracks = (playlist?.items || [])
    .map((node) => normalizeSong(node))
    .filter(Boolean);

  return {
    provider: PROVIDER,
    id: playlistId || null,
    title,
    creator: header.author?.name ? text(header.author.name) : null,
    description: text(header.description) || null,
    subtitle: subtitle || null,
    thumbnail: bestThumbnail(header) || null,
    trackCount: trackCount || tracks.length,
    tracks,
    hasMore: !!continuation,
    continuation: continuation || null
  };
}

export function normalizeExplore(explore) {
  const topButtons = (explore?.top_buttons || []).map((button) => ({
    title: text(button?.button_text) || text(button?.title),
    browseId: button?.endpoint?.payload?.browseId || null,
    params: button?.endpoint?.payload?.params || null
  })).filter((button) => button.title);

  const sections = normalizeSections(explore?.sections);
  return { topButtons, sections };
}

export function normalizeRelated(sectionList, videoId) {
  const shelves = Array.isArray(sectionList?.contents) ? sectionList.contents : [];
  const songs = [];
  const seen = new Set();
  for (const shelf of shelves) {
    for (const node of shelf?.contents || []) {
      if (node?.type !== 'MusicResponsiveListItem' && node?.type !== 'MusicTwoRowItem') continue;
      if (node.item_type !== 'song' && node.item_type !== 'video') continue;
      const song = normalizeSong(node);
      if (song && !seen.has(song.id)) {
        seen.add(song.id);
        songs.push(song);
      }
    }
  }
  return { provider: PROVIDER, id: videoId, songs: songs.slice(0, 25) };
}

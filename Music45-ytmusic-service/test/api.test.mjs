const BASE = process.env.YTMUSIC_TEST_BASE || 'http://127.0.0.1:8787/api/v1/ytmusic';
let failures = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' - ' + extra : ''}`);
  if (!cond) failures += 1;
}
async function get(path) {
  const started = Date.now();
  const res = await fetch(BASE + path);
  let body = null;
  try { body = await res.json(); } catch {}
  return { status: res.status, body, ms: Date.now() - started };
}

const health = await get('/health');
check('health', health.status === 200 && health.body?.data?.initialized === true, `${health.ms}ms`);

const home = await get('/home');
const homeData = home.body?.data;
check('home', home.status === 200 && homeData?.sections?.length >= 3, `${homeData?.sections?.length} sections, filters: ${(homeData?.filters || []).join(', ')}, ${home.ms}ms`);
console.log('  home shelves:', homeData?.sections?.map((s) => `${s.title} [${s.type}:${s.items.length}]`).join(' | '));

const homeRomance = await get('/home?filter=Romance');
check('home filter', homeRomance.status === 200 && homeRomance.body?.data?.sections?.length >= 1, `${homeRomance.body?.data?.sections?.length} sections, ${homeRomance.ms}ms`);
const homeItems = (homeData?.sections || []).flatMap((s) => s.items || []);
check('home covers from YTMusic not ytimg', homeItems.length > 0 && homeItems.every((i) => !i.thumbnail || !/ytimg\.com/i.test(i.thumbnail)), `${homeItems.filter((i) => i.thumbnail).length}/${homeItems.length} have covers`);

const homeCache = await get('/home');
check('home cache is fast', homeCache.ms < 300, `${homeCache.ms}ms`);

const explore = await get('/explore');
check('explore', explore.status === 200 && explore.body?.data?.sections?.length >= 2, explore.body?.data?.sections?.map((s) => `${s.title}[${s.type}:${s.items.length}]`).join(' | ') + `, ${explore.ms}ms`);

const search = await get('/search?q=' + encodeURIComponent('arijit singh'));
const s = search.body?.data;
check('search all', search.status === 200 && s?.songs?.length > 0 && s?.artists?.length > 0 && s?.albums?.length > 0 && s?.playlists?.length > 0, `songs=${s?.songs?.length} artists=${s?.artists?.length} albums=${s?.albums?.length} playlists=${s?.playlists?.length}, ${search.ms}ms`);

const searchSong = await get('/search?q=' + encodeURIComponent('apna bana le') + '&type=song');
const topSong = searchSong.body?.data?.songs?.[0];
check('search song filter', searchSong.status === 200 && topSong?.id && topSong?.title, JSON.stringify({ id: topSong?.id, title: topSong?.title, artists: topSong?.artists?.map((a) => a.name), duration: topSong?.duration }));
check('song cover from YTMusic not ytimg', !!topSong?.thumbnail && !/ytimg\.com/i.test(topSong.thumbnail), topSong?.thumbnail);

const searchArtist = await get('/search?q=' + encodeURIComponent('arijit singh') + '&type=artist');
const topArtist = searchArtist.body?.data?.artists?.[0];
check('search artist filter', searchArtist.status === 200 && topArtist?.id?.startsWith('UC'), `${topArtist?.name} (${topArtist?.id})`);

const searchEmpty = await get('/search');
check('search missing q gives error json', searchEmpty.status === 400 && searchEmpty.body?.success === false && searchEmpty.body?.provider === 'youtube_music', searchEmpty.body?.message);

const artist = await get('/artist/' + encodeURIComponent(topArtist?.id || 'UCDxKh1gFWeYsqePvgVzmPoQ'));
const a = artist.body?.data;
check('artist', artist.status === 200 && a?.name && a?.popularSongs?.length > 0 && a?.albums?.length > 0, `${a?.name}: songs=${a?.popularSongs?.length} albums=${a?.albums?.length} singles=${a?.singles?.length} playlists=${a?.playlists?.length} related=${a?.relatedArtists?.length}, ${artist.ms}ms`);

const badArtist = await get('/artist/not-an-artist');
check('artist invalid id handled', badArtist.status === 400 && badArtist.body?.success === false, badArtist.body?.message);

const albumSearch = await get('/search?q=' + encodeURIComponent('apna bana le') + '&type=album');
const albumId = albumSearch.body?.data?.albums?.[0]?.id;
const album = await get('/album/' + encodeURIComponent(albumId || 'MPREb_wUAroHNgfyv'));
const al = album.body?.data;
check('album', album.status === 200 && al?.title && al?.tracks?.length > 0, `${al?.title} by ${al?.artists?.map((x) => x.name).join(', ')} tracks=${al?.tracks?.length} year=${al?.year}, ${album.ms}ms`);
check('album cover from YTMusic not ytimg', !!al?.thumbnail && !/ytimg\.com/i.test(al.thumbnail), al?.thumbnail);
check('album track covers from YTMusic not ytimg', al?.tracks?.every((t) => !t.thumbnail || !/ytimg\.com/i.test(t.thumbnail)), '');

const plSearch = await get('/search?q=' + encodeURIComponent('romantic hindi') + '&type=playlist');
const plId = plSearch.body?.data?.playlists?.[0]?.id;
const playlist = await get('/playlist/' + encodeURIComponent(plId));
const pl = playlist.body?.data;
check('playlist', playlist.status === 200 && pl?.title && pl?.tracks?.length > 0, `${pl?.title} tracks=${pl?.tracks?.length} hasMore=${pl?.hasMore}, ${playlist.ms}ms`);

const bigPlaylist = await get('/playlist/VLPLO7-VO1D0_6NmK47v6tpOcxurcxdW-hZa');
const bp = bigPlaylist.body?.data;
check('playlist page 1 pagination', bigPlaylist.status === 200 && bp?.tracks?.length > 0 && bp?.hasMore === true && !!bp?.continuation, `${bp?.tracks?.length} tracks, hasMore=${bp?.hasMore}`);
if (bp?.continuation) {
  const page2 = await get(`/playlist/VLPLO7-VO1D0_6NmK47v6tpOcxurcxdW-hZa?continuation=${encodeURIComponent(bp.continuation)}`);
  const p2 = page2.body?.data;
  check('playlist page 2', page2.status === 200 && p2?.tracks?.length > 0, `${p2?.tracks?.length} tracks, hasMore=${p2?.hasMore}, ${page2.ms}ms`);
}

const related = await get('/related/' + encodeURIComponent(topSong?.id || 'YALvuUpY_b0'));
const rel = related.body?.data;
check('related', related.status === 200 && rel?.songs?.length > 0, `${rel?.songs?.length} songs, first=${rel?.songs?.[0]?.title}, ${related.ms}ms`);

const suggestions = await get('/suggestions?q=' + encodeURIComponent('arijit'));
const sugg = suggestions.body?.data?.suggestions;
check('suggestions', suggestions.status === 200 && sugg?.length > 0, `${sugg?.length}: ${(sugg || []).slice(0, 5).join(' | ')}, ${suggestions.ms}ms`);

const cachedHome = await get('/home');
check('cached repeat request', cachedHome.ms < 300, `${cachedHome.ms}ms`);

// Streaming data (YouTube IStreamingData) and range-capable audio proxy.
const streamId = topSong?.id || 'YALvuUpY_b0';
const stream = await get(`/stream/${encodeURIComponent(streamId)}`);
const st = stream.body?.data;
check('stream data', stream.status === 200 && !!st?.url && !!st?.mimeType && Array.isArray(st?.formats) && st.formats.length > 0, `${st?.itag} ${st?.mimeType} ${st?.bitrate}bps formats=${st?.formats?.length}, ${stream.ms}ms`);
const audioRes = await fetch(`${BASE}/stream/${encodeURIComponent(streamId)}/audio?quality=auto`, { headers: { Range: 'bytes=0-2047' } });
const audioBuf = await audioRes.arrayBuffer();
check('stream audio proxy range', audioRes.status === 206 && /^audio\//i.test(audioRes.headers.get('content-type') || '') && audioBuf.byteLength > 0, `${audioRes.status} ${audioRes.headers.get('content-type')} ${audioRes.headers.get('content-range')} bytes=${audioBuf.byteLength}`);
const streamBad = await get('/stream/not-an-id');
check('stream invalid id handled', streamBad.status === 400 && streamBad.body?.success === false, streamBad.body?.message);
const streamQuality = await get(`/stream/${encodeURIComponent(streamId)}?quality=ultra`);
check('stream invalid quality handled', streamQuality.status === 400 && streamQuality.body?.code === 'INVALID_QUALITY', streamQuality.body?.message);

console.log(failures ? `\n${failures} TEST(S) FAILED` : '\nALL TESTS PASSED');
process.exit(failures ? 1 : 0);

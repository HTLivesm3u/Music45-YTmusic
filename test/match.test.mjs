const YT = 'http://127.0.0.1:8787/api/v1/ytmusic';
const { findBestJiosaavnMatch, scoreCandidate } = await import('../../Music45-modular/src/utils/song-match.js');

async function searchYt(query, type = 'song') {
  const res = await fetch(`${YT}/search?q=${encodeURIComponent(query)}&type=${type}`);
  const body = await res.json();
  return body.data?.songs || [];
}

const tests = [];
const apna = await searchYt('apna bana le');
tests.push({ label: 'Apna Bana Le (Arijit)', song: apna.find((s) => s.title.includes('Bhediya')) || apna[0] });
const tuMil = await searchYt('tu mil jaaye');
tests.push({ label: 'Tu Mil Jaaye', song: tuMil[0] });
const tumSe = await searchYt('tum se teri baaton');
tests.push({ label: 'Tum Se', song: tumSe.find((s) => /^Tum Se/i.test(s.title)) || tumSe[0] });
const kesariya = await searchYt('kesariya brahmastra');
tests.push({ label: 'Kesariya', song: kesariya[0] });
// Negative: same title, different artist "Apna Bana Le" by Mudit Sharma
const mudit = apna.find((s) => s.title === 'Apna Bana Le' && s.artists?.some((a) => /Mudit/i.test(a.name)));
if (mudit) tests.push({ label: 'Apna Bana Le (Mudit Sharma, diff artist)', song: mudit });

for (const t of tests) {
  if (!t.song) { console.log('SKIP', t.label); continue; }
  const match = await findBestJiosaavnMatch(t.song);
  console.log('\n', t.label, '=> YT:', t.song.title, '|', (t.song.artists || []).map((a) => a.name).join(', '), '|', t.song.duration + 's');
  if (!match) console.log('   NO MATCH (graceful)');
  else console.log('   MATCH:', match.song.name, '|', match.song.primaryArtists || match.song.artists?.primary?.map((a) => a.name).join(', '), '|', match.song.duration + 's', '| score', match.score.toFixed(3), '| id', match.song.id);
}

// Playlist lofi track: should not match original song with a different version.
const plRes = await fetch(`${YT}/playlist/VLPLi-epCWqWTgKjhTGZVkmN3OLBRQG2mt2W`);
const pl = (await plRes.json()).data;
const lofi = pl.tracks?.[0];
if (lofi) {
  const match = await findBestJiosaavnMatch(lofi);
  console.log('\n Playlist track =>', lofi.title, '|', lofi.duration + 's');
  console.log(match ? `   MATCH: ${match.song.name} | ${match.song.duration}s | score ${match.score.toFixed(3)}` : '   NO MATCH (graceful)');
}

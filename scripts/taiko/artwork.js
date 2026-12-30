// Use catalogue metadata only. Never send a score, player ID or credentials
// to a cover provider. Ignore preview audio and any unrelated search hits.
import { catalogueSong } from './results.js';

const normalize = text => (text ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const clean = text => text.normalize('NFKC').replace(/\s*[(（](?:feat\.|from |TV |movie |タイアップ|映画|アニメ|「).*$/i, '');
const imageUrl = /^https:\/\/is\d+-ssl\.mzstatic\.com\/image\/thumb\/[\w.%~+@=-]+(?:\/[\w.%~+@=-]+)*\/100x100bb\.jpg$/;

export function matchArtwork(song, hits) {
  const names = [song.title, song.titleEn].filter(Boolean).map(normalize);
  if (song.titleEn) names.push(normalize(song.title + song.titleEn));
  const artists = (song.artists ?? []).map(normalize).filter(a => a.length >= 2);
  for (const hit of hits) {
    if (!imageUrl.test(hit.artworkUrl100) || !hit.trackName || !hit.artistName) continue;
    const soundtrack = hit.artistName.includes('太鼓の達人') || hit.collectionName?.includes('太鼓の達人');
    const featured = hit.trackName.match(/[(（]feat\.\s*([^）)]+)/i)?.[1];
    const credits = [hit.artistName, ...hit.artistName.split(/, | & |、/), featured]
      .map(name => normalize(name?.split(/[（(]/)[0]));
    if (!soundtrack && !artists.some(a => credits.includes(a))) continue;
    const title = normalize(clean(hit.trackName));
    if (!names.includes(title) && !(soundtrack && names.includes(normalize(hit.trackName.split(/[～~]/)[0])))) continue;
    return hit.artworkUrl100.replace('/100x100bb.jpg', '/200x200bb.jpg');
  }
}

function query(song, attempt) {
  const title = song.title.split(/[（(]/)[0].replace(/[♪♡☆・]/g, ' ').trim();
  const namco = song.genre.includes('namco');
  if (attempt % 3 === 0) return namco ? '太鼓の達人 ' + title : title;
  if (attempt % 3 === 1) return title + ' ' + (song.artists?.at(-1) ?? '');
  return namco ? title : '太鼓の達人 ' + title;
}

const day = 86400000;
export async function lookupArtwork(rows, catalogue, cache, limit = 8) {
  const queue = new Map();
  for (const row of rows) {
    const song = catalogueSong(row, catalogue);
    if (song && !queue.has(song.songNo)) queue.set(song.songNo, song);
  }
  let count = 0;
  for (const song of queue.values()) {
    const prior = cache[song.songNo];
    if (prior?.retry > Date.now()) continue;
    if (count >= limit) break;
    // Apple's public search API allows approximately 20 queries per minute.
    if (count++) await new Promise(resolve => setTimeout(resolve, 3200));
    try {
      const attempt = prior?.attempt ?? 0;
      const params = new URLSearchParams({ term: query(song, attempt), country: 'JP', entity: 'song', limit: '50' });
      const response = await fetch('https://itunes.apple.com/search?' + params, {
        redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw Error();
      const image = matchArtwork(song, (await response.json()).results);
      cache[song.songNo] = image ? { image, retry: Date.now() + 90 * day }
        : { image: prior?.image, attempt: attempt + 1, retry: Date.now() + (attempt < 2 ? day / 24 : 14 * day) };
    } catch {
      cache[song.songNo] = { ...prior, retry: Date.now() + day / 24 };
      break;
    }
  }
}

// Run only after the score batch is acknowledged. A catalogue outage cannot
// roll back plays or hold a score batch in the retry queue.
export async function syncArtwork(local, token, request, origin) {
  const { data } = await (await request(origin + '/api/taiko.json')).json();
  const rows = [
    ...data.entries.map(({ title, image, extra }) => ({ title, image, ...extra })),
    ...data.extra.charts,
  ];
  const { artwork = {}, songIds = {} } = await local.get();
  const key = row => JSON.stringify([row.title, row.difficulty]);
  // Dated entries need not carry the upstream genre. If two archive
  // charts share their public identity, neither can be safely illustrated.
  const seen = new Set();
  const ambiguous = new Set();
  for (const row of data.extra.charts) {
    if (seen.has(key(row))) ambiguous.add(key(row));
    seen.add(key(row));
  }
  const unique = rows.filter(row => !ambiguous.has(key(row)));
  const due = unique.some(row => !(artwork[songIds[key(row)]]?.retry > Date.now()));
  if (due) {
    const catalogue = await (await request('https://taiko.wiki/api/v1/song/all')).json();
    for (const row of unique) {
      const song = catalogueSong(row, catalogue);
      songIds[key(row)] = song?.songNo ?? 'unknown';
    }
    artwork.unknown = { retry: Date.now() + day };
    await lookupArtwork(unique, catalogue, artwork);
    await local.set({ artwork, songIds });
  }
  const changes = new Map();
  for (const row of unique) {
    const image = artwork[songIds[key(row)]]?.image;
    if (image && row.image !== image) changes.set(key(row), { title: row.title, difficulty: row.difficulty, image });
  }
  if (!changes.size) return;
  const response = await request(origin + '/api/ingest/taiko', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ results: [], artwork: [...changes.values()].slice(0, 1000) }),
  });
  if (!response.ok || !(await response.json()).ok) throw Error();
}

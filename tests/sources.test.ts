import assert from 'node:assert/strict';
import test from 'node:test';
import { parseBackloggdLogFixture, parseBackloggdRecentFixture } from '../src/sources/backloggd.js';
import { parseHardcoverBooks, webImage, type HardcoverUserBook } from '../src/sources/hardcover.js';
import { starString } from '../src/output/hardcover.js';
import { fetchKitsu } from '../src/sources/kitsu.js';
import { parseSimklEntries } from '../src/sources/simkl.js';
import { normalizeStatsfm } from '../src/sources/statsfm.js';
import { fetchYoutube, normalizeYoutube } from '../src/sources/youtube.js';
import { config } from '../src/config.js';
import { enrichPublicEvent, normalizeEvent, parseEventMetadata } from '../src/sources/events.js';


// A trimmed urtube /u/<handle>/summary.json payload; unknown keys (hourly,
// progressCoverage) must be tolerated and dropped.
function urtubeSummary(range: '28d' | 'all') {
  const lifetime = range === 'all';
  return {
    range,
    generatedAt: '2026-09-03T00:00:00.000Z',
    stats: {
      watchEvents: lifetime ? 40652 : 403, uniqueVideos: 391, uniqueChannels: 275,
      estimatedWatchSeconds: lifetime ? 17244996 : 172621, contentCoveredSeconds: 203075,
      actualWatchedSeconds: null, metadataCoverage: 1, topicCoverage: 0.99, progressCoverage: 0.98,
    },
    daily: [{ day: '2026-08-06', watches: 6, estimatedWatchSeconds: 1140 }],
    hourly: [{ hour: 0, watches: 1, estimatedWatchSeconds: 1 }],
    topChannels: [{ channelId: 'UC1', name: 'Theo - t3.gg', thumbnailUrl: 'avatar.jpg', watches: 15, estimatedWatchSeconds: 18288 }],
    topVideos: [{ videoId: 'A0x', title: 'Mirrored Top Video', url: 'https://www.youtube.com/watch?v=A0x', channelTitle: 'Channel', thumbnailUrl: 'thumb.jpg', durationSeconds: 5760, watches: 1, estimatedWatchSeconds: 5760 }],
    topics: [{ slug: 'music-performance', name: 'Music Performance', watches: 79, estimatedWatchSeconds: 25200 }],
    keywords: [{ term: 'music', videos: 87, score: 0.21 }],
  };
}

test('urtube summary fixture mirrors 28-day aggregates and the lifetime daily series', () => {
  const options = { baseUrl: 'https://urtube.test', handle: 'sky', ownerName: 'Sky' };
  const snapshot = normalizeYoutube(urtubeSummary('28d'), urtubeSummary('all'), options);
  assert.equal(snapshot.profile.url, 'https://urtube.test/sky');
  assert.deepEqual(snapshot.stats, {
    watchEvents: 403, uniqueVideos: 391, uniqueChannels: 275, estimatedHours: 48,
    lifetimeWatches: 40652, lifetimeHours: 4790,
  });
  // Mirrored videos are aggregates without a watch time: summary-only, undated.
  assert.deepEqual(snapshot.entries[0], {
    sourceItemId: 'A0x', visibility: 'summary', source: 'youtube', kind: 'video', title: 'Mirrored Top Video',
    image: 'thumb.jpg', status: 'watched', activityAt: '', rating: null,
    extra: { channel: 'Channel', url: 'https://www.youtube.com/watch?v=A0x', plays: 1, playtime: '1.6h' },
  });
  assert.equal(snapshot.extra.recent.range, '28d');
  assert.equal(snapshot.extra.lifetime.watchEvents, 40652);
  assert.equal(snapshot.extra.topChannels[0].name, 'Theo - t3.gg');
  assert.deepEqual(snapshot.extra.topics, urtubeSummary('28d').topics);
  assert.deepEqual(snapshot.extra.keywords, urtubeSummary('28d').keywords);
  assert.deepEqual(snapshot.extra.daily, [{ day: '2026-08-06', watches: 6, estimatedWatchSeconds: 1140 }]);
  assert.equal('hourly' in snapshot.extra, false);
  assert.equal('progressCoverage' in snapshot.extra.recent, false);
  assert.throws(() => normalizeYoutube({ error: 'not found' }, urtubeSummary('all'), options));
});

test('urtube fetch uses the summary projection without losing topics, keywords or lifetime days', async (t) => {
  const ranges: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const url = new URL(String(input));
    assert.equal(url.searchParams.get('detail'), 'summary');
    const range = url.searchParams.get('range');
    assert.ok(range === '28d' || range === 'all');
    ranges.push(range);
    // Summary mode omits only the expensive deep dashboard projections.
    return Response.json({ ...urtubeSummary(range), channelRace: [], topicTrend: [] });
  });
  const snapshot = await fetchYoutube();
  assert.deepEqual(ranges.sort(), ['28d', 'all']);
  assert.equal(snapshot.extra.recent.watchEvents, 403);
  assert.equal(snapshot.extra.lifetime.watchEvents, 40652);
  assert.deepEqual(snapshot.extra.topics, urtubeSummary('28d').topics);
  assert.deepEqual(snapshot.extra.keywords, urtubeSummary('28d').keywords);
  assert.deepEqual(snapshot.extra.topChannels, urtubeSummary('28d').topChannels);
  assert.deepEqual(snapshot.extra.topVideos, urtubeSummary('28d').topVideos);
  assert.deepEqual(snapshot.extra.daily, urtubeSummary('all').daily);
});

test('urtube fetch still fails the source when one summary window is unavailable', async (t) => {
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const range = new URL(String(input)).searchParams.get('range');
    return range === 'all' ? new Response('Unavailable', { status: 503 }) : Response.json(urtubeSummary('28d'));
  });
  await assert.rejects(fetchYoutube(), /youtube: HTTP 503/);
});

test('urtube recent watches use the latest event per video across interval pages', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-09-04T00:00:00Z'));
  const previous = { ...config.urtube };
  Object.assign(config.urtube, { publicRecent: true, dashboardToken: 'synthetic-dashboard-token' });
  t.after(() => { Object.assign(config.urtube, previous); });
  const cursor = '2026-09-02T04:00:00.000Z';
  const repeat = { eventId: 'rewatch', videoId: 'repeatvideo', title: 'Repeat', watchedAt: '2026-09-04T02:00:00+08:00', precision: 'exact' };
  const tied = { ...repeat, eventId: 'tied', videoId: 'othervideo1', title: 'Tied', watchedAt: '2026-09-03T18:00:00.000Z' };
  let rejectIntervals = false;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const range = url.searchParams.get('range');
    if (range === '28d' || range === 'all') {
      assert.equal(new Headers(init?.headers).has('Authorization'), false);
      return Response.json(urtubeSummary(range));
    }
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer synthetic-dashboard-token');
    assert.equal(init?.redirect, 'error');
    if (rejectIntervals) return new Response(null, { status: 404 });
    const boundary = { eventId: 'at-boundary', videoId: 'dateonlyvid', title: 'Day only', watchedAt: cursor, precision: 'day' };
    return url.searchParams.get('since') === cursor
      ? Response.json({ nextSince: null, intervals: [repeat, boundary, tied] })
      : Response.json({ nextSince: cursor, intervals: [{ ...repeat, eventId: 'first-watch', watchedAt: '2026-09-01T00:00:00Z' }, boundary] });
  });

  const snapshot = await fetchYoutube();
  assert.deepEqual(snapshot.extra.recentVideos?.map(({ title, watchedAt, precision }) => [title, watchedAt, precision]), [
    ['Tied', '2026-09-03T18:00:00.000Z', 'exact'],
    ['Repeat', '2026-09-03T18:00:00.000Z', 'exact'],
    ['Day only', cursor, 'day'],
  ]);
  assert.equal(snapshot.entries.length, 1);
  rejectIntervals = true;
  assert.equal((await fetchYoutube()).extra.recentVideos, undefined);
});

test('urtube fetch failures name the range, phase and cause without the URL', async (t) => {
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const range = new URL(String(input)).searchParams.get('range');
    if (range === 'all') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    if (range === '28d') return new Response('{"range":', { headers: { 'Content-Type': 'application/json' } });
    throw new Error(`unexpected range ${range}`);
  });
  const err = await fetchYoutube().then(() => null, (e: unknown) => e);
  assert.ok(err instanceof Error);
  assert.match(err.message, /youtube: summary range=28d failed waiting for body after \d+ms \(SyntaxError\)/);
  assert.match(err.message, /youtube: summary range=all timed out waiting for headers after \d+ms \(TimeoutError\)/);
  assert.doesNotMatch(err.message, /https?:|summary\.json/);

  t.mock.restoreAll();
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('fetch failed', { cause: Object.assign(new Error('reset'), { code: 'ECONNRESET' }) });
  });
  await assert.rejects(fetchYoutube(), /range=28d failed waiting for headers after \d+ms \(TypeError\/ECONNRESET\)/);
});

test('Backloggd profile fixture normalizes a recent game', () => {
  const entries = parseBackloggdRecentFixture(`
    <div id="profile-journal"><div><a href="/games/chrono-trigger/"><img class="card-img" alt="Chrono Trigger" src="cover.jpg"></a><span class="played-date">July 7, 2026</span></div></div>
  `);
  assert.deepEqual(entries[0], {
    sourceItemId: 'chrono-trigger', source: 'backloggd', kind: 'game', title: 'Chrono Trigger', image: 'cover.jpg',
    activityAt: '2026-07-07', rating: null, extra: { displayDate: 'Jul 7' },
  });
});

test('Backloggd log fixture pairs per-day playtimes with their month headers', () => {
  const sessions = parseBackloggdLogFixture(`
    <div class="col-12 my-auto"><p class="time-played"><i class="fa-solid fa-tv"></i> Borrowed</p></div>
    <div class="col playthrough-dates">
      <div class="row playdate-month"><div class="col"><h3>August 2026</h3></div></div>
      <div class="row playdate-view">
        <div class="col-auto my-auto number-date"><h4></h4><h4 class="date-through-line">|</h4><h4>01</h4></div>
        <div class="col time-played"><p><i class="fa-solid fa-stopwatch"></i> 0h 5m</p></div>
      </div>
      <div class="row playdate-month"><div class="col"><h3>July 2026</h3></div></div>
      <div class="row playdate-view">
        <div class="col-auto my-auto number-date"><h4>17</h4><h4 class="date-through-line">|</h4><h4>22</h4></div>
        <div class="col time-played"><p><i></i> 1h 30m</p></div>
      </div>
      <div class="row playdate-view">
        <div class="col-auto my-auto number-date"><h4></h4><h4>10</h4></div>
        <div class="col-12 note-view"></div>
      </div>
    </div>
  `);
  // The sidebar "Borrowed" label is not a session; a date range attributes
  // to its end day; a status-only row without a stopwatch time is skipped.
  assert.deepEqual(sessions, [
    { day: '2026-08-01', minutes: 5 },
    { day: '2026-07-22', minutes: 90 },
  ]);
});

test('Hardcover fixture maps statuses, dates, edition data and half-star ratings', () => {
  const book = (id: number, extra: Partial<HardcoverUserBook>): HardcoverUserBook => ({
    id, status_id: 3, rating: null, date_added: '2023-07-18', last_read_date: null,
    book: { id, slug: `book-${id}`, title: `Book ${id}`, pages: 200, image: { url: `book-${id}.jpg` }, contributions: [{ author: { name: '倪匡' } }, { author: { name: 'Translator' } }] },
    edition: null, user_book_reads: [], ...extra,
  });
  const entries = parseHardcoverBooks([
    book(1, { rating: 3.5, user_book_reads: [{ started_at: null, finished_at: '2025-09-13' }], edition: { title: '大廈', pages: 247, image: { url: 'edition.jpg' } } }),
    book(2, { status_id: 2, user_book_reads: [{ started_at: '2026-10-01', finished_at: null }] }),
    book(3, { status_id: 1, date_added: '2024-01-02' }),
    book(4, { status_id: 6 }),
  ]);
  assert.deepEqual(entries.map((e) => [e.sourceItemId, e.status, e.activityAt]), [
    ['2', 'reading', '2026-10-01'],
    ['1', 'read', '2025-09-13'],
    ['3', 'to-read', '2024-01-02'],
  ]);
  const read = entries[1];
  assert.equal(read.source, 'hardcover');
  assert.equal(read.title, '大廈');
  assert.equal(read.image, 'edition.jpg');
  assert.equal(read.extra.author, '倪匡');
  assert.equal(read.extra.pages, 247);
  assert.deepEqual(read.rating, { value: 3.5, scale: 5 });
  assert.equal(entries[2].rating, null);
  assert.equal(starString(3.5), '★★★★☆');
  assert.equal(starString(2), '★★☆☆☆');
});

test('a finished book without a read date falls back to when it was shelved', () => {
  const [entry] = parseHardcoverBooks([{
    id: 9, status_id: 3, rating: 2, date_added: '2025-09-13', last_read_date: null,
    book: { id: 9, slug: 'x', title: 'X', pages: null, image: null, contributions: [] },
    edition: null, user_book_reads: [],
  }]);
  assert.equal(entry.activityAt, '2025-09-13');
  assert.equal(entry.extra.pages, undefined);
  assert.equal(entry.image, '');
});

test('a cover browsers cannot display (a TIFF edition scan) falls back to the book cover, or to none', () => {
  const book = (editionImage: string | null, bookImage: string | null) => parseHardcoverBooks([{
    id: 10, status_id: 2, rating: null, date_added: '2026-09-01', last_read_date: null,
    book: { id: 10, slug: 'y', title: 'Y', pages: 100, image: bookImage ? { url: bookImage } : null, contributions: [] },
    edition: { title: 'Y', pages: 100, image: editionImage ? { url: editionImage } : null }, user_book_reads: [],
  }])[0]!.image;
  assert.equal(book('https://assets.hardcover.app/edition/1/scan.tiff', 'https://assets.hardcover.app/book/1/cover.jpeg'), 'https://assets.hardcover.app/book/1/cover.jpeg');
  assert.equal(book('https://assets.hardcover.app/edition/1/scan.TIF', null), '');
  assert.equal(book('https://assets.hardcover.app/edition/1/cover.jpeg', 'https://assets.hardcover.app/book/1/cover.png'), 'https://assets.hardcover.app/edition/1/cover.jpeg');
  assert.equal(webImage('https://example.test/a.tiff?w=200'), '');
  assert.equal(webImage('https://example.test/tiff/cover.webp'), 'https://example.test/tiff/cover.webp');
  assert.equal(webImage(null), '');
});

test('Kitsu pages the public library and keeps archival entries out of the recent snapshot', async (t) => {
  let changedDuringSync = false;
  const offsets: number[] = [];
  const anime = Array.from({ length: 102 }, (_, index) => ({
    id: `library-${index}`,
    attributes: {
      status: index === 101 ? 'planned' : 'current',
      progressedAt: index === 101 ? null : new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
      createdAt: '2026-07-11T00:00:00Z',
      ratingTwenty: 18,
      progress: 4,
      private: index === 100,
      notes: 'a private note',
    },
    relationships: { anime: { data: { id: 'media-1' } } },
  }));
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input);
    if (url.pathname.endsWith('/stats')) return Response.json({ data: [] });
    if (!url.pathname.endsWith('/library-entries')) return Response.json({ data: { attributes: { name: 'Sky' } } });
    if (url.searchParams.get('filter[kind]') === 'manga') return Response.json({ data: [], meta: { count: 0 } });
    const offset = Number(url.searchParams.get('page[offset]'));
    const size = Number(url.searchParams.get('page[limit]'));
    offsets.push(offset);
    return Response.json({
      data: anime.slice(offset, offset + size),
      meta: { count: changedDuringSync && offset ? anime.length - 1 : anime.length },
      included: [{ id: 'media-1', attributes: {
        titles: { en: 'English title' }, canonicalTitle: 'Canonical', slug: 'english-title',
        posterImage: { small: 'cover.jpg' }, episodeCount: 12,
      } }],
    });
  });
  const snapshot = await fetchKitsu();
  const library = snapshot.extra.library;
  assert.deepEqual(offsets, [0, 100]);
  assert.equal(library.anime.length, 101);
  assert.equal(library.manga.length, 0);
  assert.equal(library.anime[0].id, 'library-0');
  assert.equal(library.anime[0].total, 12);
  assert.equal(library.anime[0].url, 'https://kitsu.app/anime/english-title');
  assert.doesNotMatch(JSON.stringify(snapshot), /library-100|a private note/);
  assert.equal(snapshot.entries.length, 11);
  assert.equal(snapshot.entries[0].sourceItemId, 'library-99');
  assert.equal(snapshot.entries[0].title, 'English title');
  assert.deepEqual(snapshot.entries[0].rating, { value: 9, scale: 10 });
  assert.equal(snapshot.entries[10].sourceItemId, 'library-101');
  changedDuringSync = true;
  await assert.rejects(fetchKitsu(), /anime library changed during pagination/);
});

test('Simkl fixture normalizes movie, TV, and anime ids', () => {
  const entries = parseSimklEntries(
    { movies: [{ last_watched_at: '2026-07-10T00:00:00Z', user_rating: 7, movie: { title: 'Movie', year: 2026, poster: 'hash', ids: { simkl: 77 } } }] },
    { shows: [{ last_watched_at: '2026-07-09T00:00:00Z', watched_episodes_count: 2, total_episodes_count: 8, show: { title: 'Show', ids: { simkl: 88 } } }] },
    { anime: [{ last_watched_at: '2026-07-11T00:00:00Z', watched_episodes_count: 1, total_episodes_count: 1, show: { title: 'Milky Subway', ids: { simkl: 99 } } }] },
  );
  assert.deepEqual(entries.map((entry) => entry.sourceItemId), ['77', '99', '88']);
  assert.equal(entries[1].kind, 'show');
  assert.equal(entries[1].title, 'Milky Subway');
  assert.equal(entries[2].extra.totalEpisodes, 8);
});

test('stats.fm fixture keeps leaderboard data outside dated activities', () => {
  const snapshot = normalizeStatsfm(
    'sky', { item: { displayName: 'Sky', image: 'avatar.jpg' } },
    { items: { count: 12, durationMs: 120000, cardinality: { tracks: 5, artists: 3 } } },
    { items: [{ album: { name: 'Album', artists: [{ name: 'Artist' }], image: 'album.jpg' }, streams: 4 }] },
    { items: [{ artist: { name: 'Artist', image: 'artist.jpg' }, streams: 6 }] },
    { items: [{ platform: 'SPOTIFY', endTime: '2026-07-11T12:00:00Z', durationMs: 180000, track: { id: 42, name: 'Song', albums: [{ name: 'Album', image: 'album.jpg' }], artists: [{ name: 'Artist' }] } }] },
  );
  assert.equal(snapshot.entries.length, 1);
  assert.equal(snapshot.entries[0].sourceItemId, '42');
  assert.equal(snapshot.entries[0].kind, 'music');
  assert.equal(snapshot.stats.weeklyMinutes, 2);
  assert.equal(snapshot.extra.topAlbums[0].name, 'Album');
});

test('event normalization keeps only public-safe metadata and rejects arbitrary enrichment hosts', async () => {
  const event = normalizeEvent({
    title: 'Concert', startAt: '2099-01-01', image: 'https://example.test/concert.webp',
    tags: ['音樂會', '音樂會'], venue: 'Hall', organizer: 'Orchestra', platform: 'KKTIX',
  });
  assert.equal(event.kind, 'event');
  assert.equal(event.status, 'upcoming');
  assert.equal(event.activityAt, '2099-01-01');
  assert.equal(event.image, 'https://example.test/concert.webp');
  assert.deepEqual(event.extra, { venue: 'Hall', organizer: 'Orchestra', platform: 'KKTIX', tags: ['音樂會'] });
  assert.throws(() => normalizeEvent({ title: 'No poster', startAt: '2099-01-01' }), /image is required/);
  await assert.rejects(() => enrichPublicEvent('https://127.0.0.1/private'), /supported public/);
});

test('event scheduled times become a duration estimate only when plausible', () => {
  const base = { title: 'Concert', image: 'https://example.test/concert.webp' };
  const timed = normalizeEvent({ ...base, startAt: '2026-08-02T19:30:00+08:00', endAt: '2026-08-02T21:45:00+08:00' });
  assert.equal(timed.extra.durationMinutes, 135);
  // Date-only starts have no meaningful span; multi-day listings are dropped.
  assert.equal(normalizeEvent({ ...base, startAt: '2026-08-02', endAt: '2026-08-03T21:00:00+08:00' }).extra.durationMinutes, undefined);
  assert.equal(normalizeEvent({ ...base, startAt: '2026-08-02T19:30:00+08:00', endAt: '2026-08-05T19:30:00+08:00' }).extra.durationMinutes, undefined);
  assert.equal(normalizeEvent({ ...base, startAt: '2026-08-02T19:30:00+08:00', endAt: '2026-08-02T19:00:00+08:00' }).extra.durationMinutes, undefined);
  assert.throws(() => normalizeEvent({ ...base, startAt: '2026-08-02T19:30:00+08:00', endAt: 'not-a-date' }), /endAt/);
});

test('public event-page fixture enriches safe schema.org metadata', () => {
  const metadata = parseEventMetadata(`<html><head><meta property="og:title" content="Festival"><meta property="og:image" content="cover.jpg"><script type="application/ld+json">{"@type":"Event","startDate":"2099-03-02T19:30:00+08:00","location":{"name":"Arts Center"},"organizer":{"name":"Orchestra"}}</script></head></html>`, 'https://kktix.com/events/festival');
  assert.equal(metadata.title, 'Festival');
  assert.equal(metadata.startAt, '2099-03-02T19:30:00+08:00');
  assert.equal(metadata.venue, 'Arts Center');
  assert.equal(metadata.platform, 'kktix.com');
});

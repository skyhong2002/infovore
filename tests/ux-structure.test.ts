import assert from 'node:assert/strict';
import test from 'node:test';
import { load } from 'cheerio';
import { setCacheError } from '../src/data/cache.js';
import { app, repository } from '../src/index.js';
import { homePage, type HomepageData } from '../src/output/home.js';
import { dayflowDetails } from '../src/output/dayflow.js';
import { activityLog, activityRow } from '../src/output/log.js';
import { platformPage } from '../src/output/platforms.js';
import { statusPage } from '../src/output/status.js';
import { syncProblems, syncState } from '../src/output/sync-state.js';
import { PocketlogHttpError } from '../src/pocketlog/sync.js';
import type { Activity, SourceSnapshot } from '../src/data/types.js';

const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
const base: HomepageData = { ownerName: 'Sample Owner', avatar: '', lastUpdated: null, allActivities: [], recentActivities: [], platformOverviews: [], timeSpent: null, publicActivityCount: 0, connectedSources: 4 };
const activity = (id: string, over: Partial<Activity>): Activity => ({ id, dedupeKey: id, source: 'statsfm', sourceItemId: id, type: '', mediaKind: 'music', title: `Song ${id}`, image: '', status: 'listened',
  occurredAt: new Date().toISOString(), occurredAtPrecision: 'exact', rating: null, visibility: 'public', extra: {}, firstSeenAt: new Date().toISOString(), lastSeenAt: new Date().toISOString(), ...over });

test('a refused key is its own state: waiting will not fix it', () => {
  assert.equal(syncState({ source: 'pocketlog', at: ago(1), delayed: false, error: new PocketlogHttpError(401).message }), 'auth');
  // A public page that blocks us has no key to replace.
  assert.equal(syncState({ source: 'backloggd', at: ago(1), delayed: false, error: 'backloggd: HTTP 403 for /u/x' }), 'retrying');
  assert.equal(syncState({ source: 'pocketlog', at: ago(1), delayed: false, error: 'HTTP 502' }), 'retrying');
  assert.equal(syncState({ source: 'pocketlog', at: ago(80), delayed: true, error: 'HTTP 502' }), 'delayed');
  assert.equal(syncState({ source: 'pocketlog', at: null, delayed: true, error: 'HTTP 401' }), 'auth');
  assert.equal(syncState({ source: 'pocketlog', at: ago(1), delayed: false, error: null }), 'fresh');
});

test('Home dates only stale platforms while /status explains failures', () => {
  const facts = [
    { source: 'kitsu', at: ago(1), delayed: false, error: null }, { source: 'simkl', at: ago(80), delayed: true, error: null },
    { source: 'statsfm', at: null, delayed: true, error: null }, { source: 'pocketlog', at: ago(1), delayed: false, error: 'HTTP 401' }];
  const home = load(homePage({ ...base, allActivities: [activity('a', {})], platformOverviews: facts.map((fact) => ({ source: fact.source, image: '', title: 'T', detail: 'D',
    sync: { state: fact.at ? fact.delayed ? 'stale' as const : 'fresh' as const : 'never' as const, at: fact.at, error: fact.error } })) }));
  const status = load(statusPage({ ownerName: 'S', maxSourceAgeHours: 36, intervalMinutes: 60, nextScheduledAt: null, running: [],
    sources: facts.map((fact) => ({ source: fact.source, lastFetched: fact.at, error: fact.error, json: '/x.json' })) }));
  const sentence = syncProblems(facts).join(' ');
  assert.match(sentence, /PocketLog refused the saved key.*1 platform is showing older data: Simkl\..*stats\.fm has never synced\./);
  // Visitors read which numbers are old; keys and failures stay on /status.
  assert.match(home('.home-status-sub').text(), /^Simkl data as of /);
  assert.doesNotMatch(home('.home-status-sub').text(), /PocketLog|stats\.fm|Kitsu/);
  assert.doesNotMatch(home('main').text(), /key|refused|HTTP|cannot refresh|failed|Retrying/);
  assert.equal(home('.home-status-sub a').attr('href'), '/status');
  assert.equal(status('.status-summary').text(), sentence);
  assert.match(status('tbody tr').first().text(), /PocketLog[\s\S]*Needs a new key[\s\S]*Waiting will not fix it/);
  assert.match(status('tbody tr').first().find('a[href*="phone-activity"]').text(), /How to fix/);
  assert.deepEqual(status('.status-chip').map((_, chip) => status(chip).attr('class')).get(), ['status-chip bad', 'status-chip warn', 'status-chip idle', 'status-chip ok']);
  // Nothing ever arrived: no claim about "last good data".
  assert.deepEqual(syncProblems(facts.map((fact) => ({ ...fact, at: null, error: null }))), ['No platform has synced yet.']);
});

test('a healthy site says so on Home, with the way to check', () => {
  const sync = (at: string) => ({ state: 'fresh' as const, at });
  const page = (state: 'fresh' | 'stale') => load(homePage({ ...base, lastUpdated: 'Dec 20, 20:20 GMT+8', allActivities: [activity('a', {})], platformOverviews: [
    { source: 'kitsu', image: '', title: 'T', detail: 'D', sync: sync(ago(1)) }, { source: 'simkl', image: '', title: 'T', detail: 'D', sync: { state, at: ago(80) } }] }));
  assert.equal(page('fresh')('.home-fresh a').text(), 'All 2 sources up to date');
  assert.equal(page('fresh')('.home-fresh a').attr('href'), '/status');
  assert.equal(page('stale')('.home-fresh a').length, 0);
  assert.equal(page('stale')('.home-status-sub').length, 1);
});

test('a platform page says how old its data is and what to do about it', () => {
  const snapshot: SourceSnapshot = { source: 'health', profile: { id: 'x', name: 'Sample', avatar: '', url: '' }, stats: {}, entries: [], extra: {} };
  const definition = { source: 'health', title: 'Health Connect', description: '', accent: '#000' };
  const page = (hours: number, delayed: boolean) => load(platformPage('Sample', definition, snapshot, ago(hours), {}, null, '', '', { source: 'health', at: ago(hours), delayed, error: null }));
  assert.match(page(40, true)('.notice').text(), /This data is from .*40 h ago\. Nothing newer has arrived from the Infovore app on the phone/);
  assert.equal(page(40, true)('.notice a').last().attr('href'), '/status');
  assert.match(page(40, true)('.notice a').first().attr('href')!, /tree\/main\/android$/);
  assert.equal(page(1, false)('.notice').length, 0);
});

test('Home opens with today, and only with what was recorded', () => {
  const day = new Date(Date.now() + 8 * HOUR).toISOString().slice(0, 10);
  const items = [activity('a', { title: 'Newest song', extra: { artist: 'Somebody' } }), activity('b', {}),
    activity('s', { source: 'health', mediaKind: 'fitness', status: 'steps', title: '4,321 steps', extra: { steps: 4321 }, occurredAt: `${day}T00:00:00+08:00`, occurredAtPrecision: 'day' })];
  const $ = load(homePage({ ...base, allActivities: items, recentActivities: items }));
  assert.match($('.today').text(), /4,321\s*steps/);
  assert.match($('.today').text(), /2\s*songs/);
  assert.match($('.today-latest').text(), /Newest song by Somebody/);
  assert.doesNotMatch($('.today-facts').text(), /asleep|computer|phone/, 'absent sources are left out, not shown as zero');
  assert.ok($('main').text().indexOf('Today') < $('main').text().indexOf('In progress'));
  const slept = (extra: Activity['extra']) => { const night = [activity('n', { source: 'health', mediaKind: 'fitness', status: 'sleep', title: 'Sleep', extra })]; return load(homePage({ ...base, allActivities: night, recentActivities: night }))('.today-facts').text(); };
  assert.match(slept({ sessionSeconds: 25_200, asleepSeconds: 23_400 }), /asleep/);
  assert.match(slept({ sessionSeconds: 25_200 }), /sleep recorded/, 'without stages the recording is not called time asleep');
  // A source that stopped syncing keeps its place, marked as late instead of missing.
  const late = load(homePage({ ...base, allActivities: items, recentActivities: items, platformOverviews: [{ source: 'dayflow', image: '', title: 'T', detail: 'D', sync: { state: 'stale', at: ago(50) } }] }));
  assert.match(late('.today-facts .late').text(), /—at the computerlast data [A-Z]/);
  assert.match(load(homePage({ ...base, allActivities: [activity('old', { occurredAt: ago(72) })] }))('.today').text(), /Nothing recorded yet today/);
});

test('a brand-new site shows one page of first steps', () => {
  const $ = load(homePage({ ...base, platformOverviews: [
    { source: 'kitsu', image: '', title: 'Waiting for sync', detail: '', sync: { state: 'never', at: null } },
    { source: 'simkl', image: '', title: 'Waiting for sync', detail: '', sync: { state: 'never', at: null, error: 'HTTP 401' } },
  ] }));
  assert.match($('.waiting li').first().text(), /Kitsu.*Not synced yet/);
  assert.match($('.waiting li').last().text(), /Simkl.*Not synced yet/);
  assert.equal($('.home-status-sub, .home-fresh a, .waiting time').length, 0);
  assert.doesNotMatch($('.waiting').text(), /failed|key|HTTP|Retrying/);
  assert.equal($('.start').length, 1);
  assert.equal($('.today, .home-coverage-day, .home-metric').length, 0);
  assert.ok($('.start a[href="/status"]').length);
});

test('search finds things once, with counts; every entry stays one step away', async () => {
  const play = (n: number, title: string, artist: string) => ({ source: 'statsfm', sourceItemId: `${title}-${n}`, kind: 'music' as const, title, image: '', status: 'listened',
    activityAt: new Date(Date.UTC(2026, 9, 1, n)).toISOString(), rating: null, extra: { artist, album: 'Quillfeather Sessions' } });
  repository.ingestEntries([play(1, 'Harbour', 'Quillfeather Trio'), play(2, 'Harbour', 'Quillfeather Trio'), play(3, 'Harbour', 'Quillfeather Trio'), play(4, 'Quillfeather Waltz', 'Another Band')]);
  const page = async (path: string) => load(await (await app.request(path)).text());
  const titles = await page('/search?q=quillfeather');
  assert.deepEqual(titles('.log-copy h3').map((_, el) => titles(el).text()).get(), ['Quillfeather Waltz', 'Harbour'], 'a title match leads, whatever its count');
  assert.match(titles('.log-row').last().text(), /3 plays/);
  assert.match(titles('.search-people').text(), /Quillfeather Trio\s*Artist · 3 entries/);
  assert.match(titles('.search-summary').text(), /^4 matching entries/);
  const every = await page(titles('.search-views a').last().attr('href')!);
  assert.equal(every('.log-row').length, 4);
  assert.equal(every('.search-views a[aria-current]').text(), 'Every entry · 4');
  // Filters keep the chosen view, and a grouped row opens exactly its own entries.
  assert.match(every('.search-filters a[href*="source=statsfm"]').attr('href')!, /view=entries/);
  const own = await page(titles('.log-row').last().find('a').attr('href')!);
  assert.equal(own('.log-row').length, 3);
  // A link to a later page keeps listing entries.
  assert.equal((await page('/search?q=quillfeather&offset=2'))('.log-row').length, 2);
  repository.ingestEntries([play(5, 'Island', 'Ólafur Quill')]);
  assert.match((await page(`/search?q=${encodeURIComponent('Ólafur')}`))('.search-people').text(), /Ólafur Quill/);
  // LIKE wildcards and quotes in the text are data, not SQL.
  assert.equal((await app.request(`/search?q=${encodeURIComponent("%' OR 1=1 --")}`)).status, 200);
});

test('marking the search text leaves escaped characters whole', () => {
  const row = (query: string) => activityRow(activity('m', { extra: { artist: 'Simon & Garfunkel' } }), { query });
  assert.match(row('am'), /Simon &amp; Garfunkel/);
  assert.match(row('n & g'), /Simo<mark>n &amp; G<\/mark>arfunkel/);
});

test('a year in review gives each medium its own favourites and shows how the year moved', async () => {
  const film = (id: string, title: string, at: string, rating: number | null, status?: string) => ({ source: 'simkl', sourceItemId: id, kind: 'movie' as const, title, image: '', status, activityAt: at,
    rating: rating === null ? null : { value: rating, scale: 10 }, extra: {} });
  repository.ingestEntries([film('w1', 'Fine film', '2009-03-01T12:00:00Z', 6), film('w2', 'Best film', '2009-03-02T12:00:00Z', 10), film('w3', 'Queued film', '2009-05-01T12:00:00Z', null, 'plantowatch'),
    // Seen again later with a lower and with no rating: still one title, shown with its best.
    film('w2', 'Best film', '2009-04-02T12:00:00Z', 4), film('w2', 'Best film', '2009-05-02T12:00:00Z', null),
    // 20:00 UTC on New Year's Eve is already the next year in Taipei.
    film('w4', 'Next year film', '2009-12-31T20:00:00Z', 9)]);
  const { kinds, months } = repository.wrappedHighlights(2009);
  assert.deepEqual(kinds.map((group) => [group.kind, group.titles.map((item) => item.activity.title)]), [['movie', ['Best film', 'Fine film']]]);
  assert.deepEqual([kinds[0]!.titles[0]!.activity.rating?.value, kinds[0]!.titles[0]!.count], [10, 3]);
  assert.equal(months[2], 2);
  assert.equal(months[11], 0);
  const $ = load(await (await app.request('/wrapped/2009')).text());
  assert.match($('main').text(), /Films[\s\S]*Best film[\s\S]*Fine film/);
  assert.doesNotMatch($('main').text(), /Queued film|\b1 platforms/);
  // The opening names what stood out before any list.
  assert.match($('.moments').text(), /Best ratedBest filmFilm, 10 out of 10/);
  assert.ok($('main').text().indexOf('Best rated') < $('main').text().indexOf('Activities'));
});

test('sleep means time asleep everywhere on the Health page, on the day of waking', () => {
  const stage = { awake: 1800, asleep: 0, light: 14_400, deep: 5400, rem: 3600, unknown: 0 };
  const session = { startTime: '2026-09-04T15:00:00Z', endTime: '2026-09-04T22:00:00Z', sessionSeconds: 25_200, segments: [], stageSeconds: stage, asleepSeconds: 23_400, efficiency: 93 };
  const daily = { day: '2026-09-05', steps: 100, distanceMeters: 0, kilocalories: 0, exerciseSeconds: 0, sleepSeconds: 60_000, heartRateAverage: null, heartRateMinimum: null, heartRateMaximum: null };
  const snapshot = { source: 'health', profile: { id: 'x', name: 'Sample', avatar: '', url: '' }, stats: {}, entries: [],
    extra: { daily: [daily], sleep: { days: [{ day: '2026-09-05', sessionSeconds: 25_200, sessions: 1, intervals: [session] }], totalSessions: 1 }, latest: {}, coverage: {} } } as never;
  const $ = load(platformPage('Sample', { source: 'health', title: 'Health Connect', description: '', accent: '#000' }, snapshot, ago(1)));
  assert.match($('.health-day').first().text(), /6\.5h asleep/);
  assert.doesNotMatch($('main').text(), /16\.7|\d h sleep/, 'the recording length by start day is not called sleep');
});

test('a failed first fetch is not a successful sync', async () => {
  setCacheError('data:statsfm', 'HTTP 502');
  const status = await (await app.request('/status.json')).json() as { sources: Array<{ source: string; lastFetched: string | null; error: string }> };
  const stats = status.sources.find((s) => s.source === 'statsfm')!;
  assert.equal(stats.lastFetched, null);
  assert.equal(stats.error, 'HTTP 502');
  const health = await (await app.request('/healthz')).json() as { sources: Array<{ source: string; fresh: boolean }> };
  assert.equal(health.sources.find((s) => s.source === 'statsfm')!.fresh, false);
  const home = load(await (await app.request('/')).text());
  assert.equal(home('.home-fresh a').length, 0);
});

test('retry wording leaves room for longer collector and PocketLog schedules', () => {
  const page = load(statusPage({ ownerName: 'S', maxSourceAgeHours: 36, intervalMinutes: 180, nextScheduledAt: null, running: [],
    sources: [{ source: 'pocketlog', lastFetched: ago(1), error: 'HTTP 502', json: '/api/pocketlog.json' }] }));
  assert.match(page('tbody').text(), /next run/);
  assert.match(page('.page-intro').text(), /PocketLog follows its own schedule/);
});

test('a refused first sync gives key guidance without inventing a data age', async () => {
  setCacheError('data:simkl', 'HTTP 401');
  const headers = { accept: 'text/html' };
  const page = await app.request('/platforms/simkl', { headers });
  assert.equal(page.status, 503);
  const platform = load(await page.text());
  assert.match(platform('.notice').text(), /refused the saved key/);
  assert.doesNotMatch(platform('main').text(), /This data is from|Waiting for the first sync/);
  const status = load(await (await app.request('/status', { headers })).text());
  assert.match(status('tbody tr').first().text(), /Simkl[\s\S]*Needs a new key/);
  assert.match(status('.status-summary').text(), /Simkl refused/);
});

test('phone and computer days keep every published topic and roll over at 4am Taipei', () => {
  for (const source of ['dayflow', 'pocketlog'] as const) {
    const day = '2026-10-03';
    const keywords = Array.from({ length: 10 }, (_, i) => ({ name: 'Topic ' + (i + 1), mentions: 1 }));
    const details = dayflowDetails({ timeZone: 'Asia/Taipei', dayBoundaryHour: 4, firstDay: day, lastDay: day,
      lastSyncedAt: null, categories: [], daily: [{ day, trackedMinutes: 60, activeMinutes: 60, idleMinutes: 0, errorMinutes: 0, categories: [], keywords }] }, source);
    assert.match(load(details)('.health-day').text(), /Topic 10/);
    const item = activity('d', { source, occurredAt: day, occurredAtPrecision: 'day', extra: { activeMinutes: 60, idleMinutes: 0 } });
    const row = (hour: string) => load(activityRow(item, { now: new Date('2026-10-04T' + hour + ':00+08:00') }))('.log-when').text();
    assert.equal(row('03:59'), 'So far');
    assert.equal(row('04:00'), 'All day');
    const days = [item, { ...item, id: 'b', occurredAt: '2026-10-02' }, { ...item, id: 'c', occurredAt: '2026-10-01' }];
    const flat = (hour: string) => load(activityLog(days, { now: new Date('2026-10-04T' + hour + ':00+08:00') }))('.log-when').first().text();
    assert.match(flat('03:59'), /Yesterday.*So far/);
    assert.match(flat('04:00'), /Yesterday.*All day/);
  }
});

test.after(() => repository.close());

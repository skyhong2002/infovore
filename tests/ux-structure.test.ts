import assert from 'node:assert/strict';
import test from 'node:test';
import { load } from 'cheerio';
import { app, repository } from '../src/index.js';
import { homePage, type HomepageData } from '../src/output/home.js';
import { platformPage } from '../src/output/platforms.js';
import { statusPage } from '../src/output/status.js';
import { syncProblems, syncState } from '../src/output/sync-state.js';
import type { Activity, SourceSnapshot } from '../src/data/types.js';

const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
const base: HomepageData = { ownerName: 'Sample Owner', avatar: '', lastUpdated: null, allActivities: [], recentActivities: [], platformOverviews: [], timeSpent: null, publicActivityCount: 0, connectedSources: 4 };
const activity = (id: string, over: Partial<Activity>): Activity => ({ id, dedupeKey: id, source: 'statsfm', sourceItemId: id, type: '', mediaKind: 'music', title: `Song ${id}`, image: '', status: 'listened',
  occurredAt: new Date().toISOString(), occurredAtPrecision: 'exact', rating: null, visibility: 'public', extra: {}, firstSeenAt: new Date().toISOString(), lastSeenAt: new Date().toISOString(), ...over });

test('a refused key is its own state: waiting will not fix it', () => {
  assert.equal(syncState({ at: ago(1), delayed: false, error: 'pocketlog: HTTP 401' }), 'auth');
  assert.equal(syncState({ at: ago(1), delayed: false, error: 'HTTP 502' }), 'retrying');
  assert.equal(syncState({ at: ago(80), delayed: true, error: 'HTTP 502' }), 'delayed');
  assert.equal(syncState({ at: null, delayed: true, error: 'HTTP 401' }), 'never');
  assert.equal(syncState({ at: ago(1), delayed: false, error: null }), 'fresh');
});

test('Home and /status say the same thing about the same platforms', () => {
  const facts = [
    { source: 'kitsu', at: ago(1), delayed: false, error: null }, { source: 'simkl', at: ago(80), delayed: true, error: null },
    { source: 'statsfm', at: null, delayed: true, error: null }, { source: 'pocketlog', at: ago(1), delayed: false, error: 'HTTP 401' }];
  const home = load(homePage({ ...base, allActivities: [activity('a', {})], platformOverviews: facts.map((fact) => ({ source: fact.source, image: '', title: 'T', detail: 'D',
    sync: { state: fact.at ? fact.delayed ? 'stale' as const : 'fresh' as const : 'never' as const, at: fact.at, error: fact.error } })) }));
  const status = load(statusPage({ ownerName: 'S', maxSourceAgeHours: 36, intervalMinutes: 60, nextScheduledAt: null, running: [],
    sources: facts.map((fact) => ({ source: fact.source, lastFetched: fact.at, error: fact.error, json: '/x.json' })) }));
  const sentence = syncProblems(facts).join(' ');
  assert.match(sentence, /PocketLog refused the saved key.*1 platform is showing older data: Simkl\..*stats\.fm has never synced\./);
  assert.ok(home('.notice').text().includes(sentence));
  assert.equal(status('.status-summary').text(), sentence);
  assert.match(status('tbody tr').first().text(), /PocketLog[\s\S]*Needs a new key[\s\S]*Waiting will not fix it/);
  // Nothing ever arrived: no claim about "last good data".
  assert.deepEqual(syncProblems(facts.map((fact) => ({ ...fact, at: null }))), ['No platform has synced yet.']);
});

test('a platform page says how old its data is and what to do about it', () => {
  const snapshot: SourceSnapshot = { source: 'health', profile: { id: 'x', name: 'Sample', avatar: '', url: '' }, stats: {}, entries: [], extra: {} };
  const definition = { source: 'health', title: 'Health Connect', description: '', accent: '#000' };
  const page = (hours: number, delayed: boolean) => load(platformPage('Sample', definition, snapshot, ago(hours), {}, null, '', '', { source: 'health', at: ago(hours), delayed, error: null }));
  assert.match(page(40, true)('.notice').text(), /This data is from .*40 h ago\. Nothing newer has arrived from the Infovore app on the phone/);
  assert.equal(page(40, true)('.notice a').attr('href'), '/status');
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
  assert.match(load(homePage({ ...base, allActivities: [activity('old', { occurredAt: ago(72) })] }))('.today').text(), /Nothing recorded yet today/);
});

test('a brand-new site shows one page of first steps', () => {
  const $ = load(homePage({ ...base, platformOverviews: [{ source: 'kitsu', image: '', title: 'Waiting for sync', detail: '', sync: { state: 'never', at: null } }] }));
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
  // LIKE wildcards and quotes in the text are data, not SQL.
  assert.equal((await app.request(`/search?q=${encodeURIComponent("%' OR 1=1 --")}`)).status, 200);
});

test('a year of one-offs is listed, not ranked, and counts read naturally', async () => {
  repository.ingestEntries([{ source: 'simkl', sourceItemId: 'only-2009', kind: 'movie', title: 'Only film of 2009', image: '', status: undefined, activityAt: '2009-03-01T12:00:00Z', rating: null, extra: {} }]);
  const $ = load(await (await app.request('/wrapped/2009')).text());
  assert.equal($('.wrapped-rank').length, 0);
  assert.match($('main').text(), /Titles from the year/);
  assert.doesNotMatch($('main').text(), /\b1 platforms/);
});

test.after(() => repository.close());

import assert from 'node:assert/strict';
import test from 'node:test';
import { load } from 'cheerio';
import { app, repository } from '../src/index.js';
import { Repository } from '../src/data/database.js';
import type { MediaEntry } from '../src/data/types.js';

// Every title, name and id below is made up.
let minute = 0;
const entry = (over: Partial<MediaEntry> & { title: string }, times = 1): MediaEntry[] => Array.from({ length: times }, () => ({
  source: 'statsfm', kind: 'music', image: '', status: 'listened', rating: null, extra: {},
  activityAt: new Date(Date.UTC(2011, 4, 1, 0, minute++ * 5, 7)).toISOString(), ...over }));
const inRepo = (entries: MediaEntry[], check: (repo: Repository) => void) => {
  const repo = new Repository(':memory:');
  try { repo.ingestEntries(entries); check(repo); } finally { repo.close(); }
};
const top = (repo: Repository, kind = 'music') => repo.wrappedHighlights(2011).kinds.find((group) => group.kind === kind)!.titles
  .map(({ activity, count }) => [activity.title, activity.extra.artist ?? activity.extra.author ?? '', count]);

test('songs that share a title stay apart, so the most played one wins the year', () => {
  inRepo([...entry({ title: 'Twin Demo', sourceItemId: '101', extra: { artist: 'Band A' } }, 2),
    ...entry({ title: 'Twin Demo', sourceItemId: '102', extra: { artist: 'Band B' } }, 2),
    ...entry({ title: 'Solo Demo', sourceItemId: '103', extra: { artist: 'Band C' } }, 3)], (repo) => {
    assert.deepEqual(top(repo)[0], ['Solo Demo', 'Band C', 3]);
    assert.deepEqual(top(repo).slice(1).map((row) => row.join()).sort(), ['Twin Demo,Band A,2', 'Twin Demo,Band B,2']);
    assert.deepEqual(repo.wrapped(2011).topTitles[0], { title: 'Solo Demo', kind: 'music', count: 3 });
    assert.deepEqual(repo.wrapped(2011).topTitles.map((row) => row.count), [3, 2, 2]);
  });
});

test('a result and the entries behind it are counted by the same rule', () => {
  inRepo([...entry({ title: 'Twin Demo', sourceItemId: '101', extra: { artist: 'Band A', album: 'With Band B' } }, 1),
    ...entry({ title: 'Twin Demo', sourceItemId: '102', extra: { artist: 'Band B' } }, 2),
    ...entry({ title: 'Twin Demo Two', sourceItemId: '104', extra: { artist: 'Band B' } }, 4)], (repo) => {
    for (const query of ['twin demo', 'Band B', 'band']) {
      const found = repo.searchTitles({ query });
      assert.equal(found.total, 3);
      for (const { activity, count, work } of found.data) {
        const behind = repo.queryActivities({ query, source: activity.source, kind: activity.mediaKind, work });
        assert.equal(behind.total, count, `${query}: ${activity.title} by ${activity.extra.artist}`);
        assert.ok(behind.data.every((item) => item.extra.artist === activity.extra.artist && item.title === activity.title));
      }
    }
  });
});

test('one song under several stats.fm ids is one song; an id-less play goes by title and artist', () => {
  inRepo([...entry({ title: 'Harbour', sourceItemId: '7', extra: { artist: 'Trio' } }, 2), ...entry({ title: 'harbour ', sourceItemId: '8', extra: { artist: 'trio' } }, 2),
    ...entry({ title: 'Harbour', extra: { artist: 'Trio' } }), ...entry({ title: 'Harbour', extra: { artist: 'Quartet' } }),
    // Without an artist only a real id tells songs apart; a title in the id field is no id.
    ...entry({ title: 'Intro', sourceItemId: '21' }, 2), ...entry({ title: 'Intro', sourceItemId: '22' }), ...entry({ title: 'Intro', sourceItemId: 'Intro' })], (repo) => {
    const counts = repo.searchTitles({ query: 'harbour' }).data.map((item) => [String(item.activity.extra.artist).toLowerCase(), item.count]);
    assert.deepEqual(counts, [['trio', 5], ['quartet', 1]]);
    assert.deepEqual(repo.searchTitles({ query: 'intro' }).data.map((item) => item.count).sort(), [1, 1, 2]);
  });
});

test('elsewhere the id decides, and an entry without one joins only a single match', () => {
  const book = (title: string, author: string, id?: string, times = 1) => entry({ source: 'hardcover', kind: 'book', status: 'read', title, sourceItemId: id, extra: { author } }, times);
  inRepo([...book('Tides', 'Ellison', '1'), ...book('Tides: Revised', 'Ellison', '1'), ...book('Tides', 'Ellison', undefined),
    ...book('Maps', 'Okafor', '2'), ...book('Maps', 'Quill', '3'), ...book('Maps', 'Okafor', undefined),
    ...book('Notes', 'Halvorsen', '4'), ...book('Notes', 'Halvorsen', '5'), ...book('Notes', 'Halvorsen', undefined), ...book('Notes', 'Halvorsen', '')], (repo) => {
    const of = (query: string) => repo.searchTitles({ query, source: 'hardcover' }).data.map((item) => [item.activity.extra.author, item.count, item.work]).sort((a, b) => String(a[2]).localeCompare(String(b[2])));
    assert.deepEqual(of('tides'), [['Ellison', 3, 'id:1']], 'a renamed book is still one book');
    assert.deepEqual(of('maps'), [['Okafor', 2, 'id:2'], ['Quill', 1, 'id:3']]);
    assert.deepEqual(of('notes').map((row) => row[1]), [1, 1, 2], 'two candidates: the entries without an id stay on their own');
    assert.equal(repo.queryActivities({ source: 'hardcover', limit: 50 }).data.filter((item) => !item.sourceItemId).length, 4, 'stored rows are untouched');
  });
});

test('private entries neither show up nor steer how public ones are grouped', () => {
  inRepo([...entry({ source: 'events', kind: 'event', title: 'Open Night', visibility: 'private', sourceItemId: 'secret-id', extra: { venue: 'Hall' } }),
    ...entry({ source: 'events', kind: 'event', title: 'Open Night', extra: { venue: 'Hall' } })], (repo) => {
    const [only, ...rest] = repo.searchTitles({ query: 'open night' }).data;
    assert.equal(rest.length, 0);
    assert.doesNotMatch(only!.work, /secret-id/);
    assert.equal(repo.queryActivities({ query: 'open night', source: 'events', kind: 'event', work: 'id:secret-id' }).total, 0);
  });
});

test('the search page opens one work, says so, and keeps what is chosen in words', async () => {
  repository.ingestEntries([...entry({ title: 'Gullwing', sourceItemId: '301', extra: { artist: 'Ostrava Nine' } }, 2), ...entry({ title: 'Gullwing', sourceItemId: '302', extra: { artist: 'Ostrava Ten' } }, 3)]);
  const page = async (path: string) => load(await (await app.request(path)).text());
  const found = await page('/search?q=gullwing');
  assert.equal(found('.log-row').length, 2);
  const row = found('.log-row').filter((_, el) => found(el).text().includes('Ostrava Nine'));
  assert.match(row.text(), /2 plays/);
  const own = await page(row.find('a').attr('href')!);
  assert.equal(own('.log-row').length, 2);
  assert.match(own('.search-work').text(), /Only Gullwing by Ostrava Nine\./);
  assert.doesNotMatch(own('.log').text(), /Ostrava Ten/);
  assert.equal((await page(own('.search-work a').attr('href')!))('.log-row').length, 2, 'and leads back to the grouped results');
  for (const link of own('.search-filters a, .chosen-filters a').toArray()) assert.doesNotMatch(own(link).attr('href')!, /work=/);
  // A work means nothing without its source and kind, and is data, not SQL or markup.
  assert.equal((await page('/search?q=gullwing&work=id%3A301&view=entries'))('.log-row').length, 5);
  const odd = await app.request(`/search?q=gullwing&source=statsfm&kind=music&work=${encodeURIComponent(`' OR 1=1 --"><script>x</script>`)}`);
  assert.equal(odd.status, 200);
  assert.doesNotMatch(await odd.text(), /<script>x/);
  const both = await page('/search?q=gullwing&source=statsfm&kind=music');
  assert.deepEqual(both('.chosen-filters a').map((_, el) => both(el).attr('aria-label')).get(), ['Remove filter stats.fm', 'Remove filter Music']);
  assert.match(both('.chosen-filters a').first().attr('href')!, /^\/search\?q=gullwing&kind=music$/);
  assert.equal(found('.chosen-filters').length, 0);
  // The year in review counts and links by the same rule, also for a work that was renamed.
  const year = await page('/wrapped/2011');
  assert.match(year('.moments').text(), /Most playedGullwingOstrava Ten, 3 plays/);
  const played = await page(year('.moments a').filter((_, el) => year(el).text().includes('Most played')).attr('href')!);
  assert.equal(played('.log-row').length, 3);
  assert.match(played('.search-work').text(), /Only Gullwing by Ostrava Ten in 2011\. Everything in stats\.fm, Music/);
});

test('Wrapped totals, ranking and navigation agree across Taipei New Year', () => {
  const play = (activityAt: string) => entry({ title: 'New Year Song', activityAt, sourceItemId: '401' });
  inRepo([...play('2010-12-31T16:00:00Z'), ...play('2011-12-31T15:59:59Z')], (repo) => {
    assert.deepEqual(repo.activityYears(), [2011]);
    assert.equal(repo.wrapped(2010).totalActivities, 0);
    assert.equal(repo.wrapped(2011).totalActivities, 2);
    assert.equal(repo.wrapped(2011).topTitles[0]?.count, 2);
    assert.deepEqual(repo.wrappedHighlights(2011).months.filter(Boolean), [1, 1]);
  });
});

test('a year’s highlights open just the entries counted, including the second page', async () => {
  const track = { title: 'Winter Run', sourceItemId: '402', extra: { artist: 'Four' } };
  repository.ingestEntries([...Array.from({ length: 49 }, (_, i) => entry({ ...track,
    activityAt: new Date(Date.UTC(2014, 0, 1, 0, i * 5)).toISOString() })[0]!),
    ...entry({ ...track, activityAt: '2014-12-31T16:00:00Z' })]);
  const page = async (path: string) => load(await (await app.request(path)).text());
  const year = await page('/wrapped/2014');
  const detail = await page(year('.moments a').first().attr('href')!);
  assert.match(detail('.search-summary').text(), /49 matching entries/);
  assert.match(detail('.search-work').text(), /2014/);
  const more = await page(detail('.pager a').last().attr('href')!);
  assert.equal(more('.log-row').length, 1);
  assert.match(more('.search-work').text(), /2014/);
});

test('title pages keep filters and never drop works tied for last place', async () => {
  repository.ingestEntries(Array.from({ length: 55 }, (_, i) => entry({ title: 'Demo reel ' + i,
    sourceItemId: String(1000 + i), activityAt: '2016-03-02T00:00:00Z' })[0]!));
  const page = async (path: string) => load(await (await app.request(path)).text());
  const first = await page('/search?q=reel&source=statsfm&kind=music');
  const next = first('.pager a').last().attr('href')!;
  assert.ok(next && next.includes('source=statsfm&kind=music'));
  const last = await page(next);
  assert.match(last('.search-views [aria-current]').text(), /Titles/);
  const names = [first, last].flatMap(($) => $('.log-row h3').map((_, el) => $(el).text()).get());
  assert.equal(new Set(names).size, 55);
  assert.equal(names.length, 55);
  assert.equal(last('.pager a').first().attr('href'), '/search?q=reel&source=statsfm&kind=music');
});

test.after(() => repository.close());

import assert from 'node:assert/strict';
import test from 'node:test';
import { load } from 'cheerio';
import type { SyncRun } from '../src/data/database.js';
import type { SourceSnapshot } from '../src/data/types.js';
import type { HealthBody } from '../src/gateway.js';
import type { StatusSource } from '../src/output/status.js';

function snapshot(source: 'simkl' | 'hardcover', revision: number): SourceSnapshot {
  const movie = source === 'simkl';
  const title = (movie ? 'Film' : 'Book') + revision;
  return {
    source, profile: { id: 'fixture', name: 'Fixture', avatar: '', url: '' },
    stats: movie ? { moviesCompleted: revision, showsCompleted: 0, showsWatching: 0, totalMinutes: 15 * revision }
      : { readCount: revision, currentlyReadingCount: 0, toReadCount: 0 },
    entries: [{ source, sourceItemId: title, title, kind: movie ? 'movie' : 'book', image: '',
      activityAt: new Date().toISOString(), rating: null, extra: {} }],
    extra: {},
  };
}

test('a retry publishes the committed snapshot even if its time ledger fails', async (t) => {
  process.env.DATABASE_PATH = ':memory:';
  process.env.SOURCES = 'simkl,hardcover';
  process.env.HEALTH_CONNECT_TOKEN = '';
  const { app, repository, fetchers, refreshSource } = await import('../src/index.js');
  t.after(() => repository.close());
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 2, 1) });
  const film = t.mock.method(fetchers, 'simkl', async () => snapshot('simkl', 1));
  const book = t.mock.method(fetchers, 'hardcover', async () => snapshot('hardcover', 1));

  async function observe(movies: number, books: number, error: string | null) {
    const read = async (path: string) => {
      const response = await app.request(path);
      assert.equal(response.status, 200, path);
      return response.text();
    };
    const savedSnapshots = repository.loadSnapshots();
    const home = load(await read('/'));
    const archive = load(await read('/profile'));
    const activities = JSON.parse(await read('/api/activities.json')) as { data: { title: string }[] };
    const health = JSON.parse(await read('/healthz')) as HealthBody;
    const status = JSON.parse(await read('/status')) as { sources: StatusSource[]; database: { latestRuns: SyncRun[] } };
    assert.equal(activities.data.length, movies + books);
    for (const [name, title, problem] of [['simkl', 'Film' + movies, error], ['hardcover', 'Book' + books, null]] as const) {
      const api = JSON.parse(await read(`/api/${name}.json`)) as { data: SourceSnapshot; fetchedAt: string };
      const tile = home(`.home-platform-tile[href="/platforms/${name}"]`);
      const saved = savedSnapshots.find(s => s.snapshot.source === name)!;
      const sync = status.sources.find(s => s.source === name)!;
      assert.equal(status.database.latestRuns.find(s => s.source === name)?.status, problem ? 'error' : 'success');
      assert.ok(activities.data.some(a => a.title === title));
      assert.ok(archive('main').text().includes(title));
      assert.equal(tile.find('.home-recent-title').text(), title);
      if (name === 'simkl') {
        assert.equal(tile.find('.home-platform-meta').text(), movies + ' movies · 0 shows completed');
      }
      assert.equal(api.data.entries[0].title, title);
      assert.deepEqual(api.data, saved.snapshot);
      assert.equal(api.fetchedAt, saved.fetchedAt);
      assert.equal(tile.find('.home-platform-sync time').attr('datetime'), api.fetchedAt);
      assert.equal(sync.lastFetched, api.fetchedAt);
      assert.equal(sync.error, problem);
      assert.equal(health.sources.find(s => s.source === name)?.error, problem);
    }
    assert.equal(health.status, error ? 'degraded' : 'healthy');
    assert.equal(home('.home-fresh a').length, error ? 0 : 1);
  }

  const refreshBoth = () => Promise.all(['simkl', 'hardcover'].map(name => refreshSource(name, true)));
  await refreshBoth();
  await observe(1, 1, null);

  t.mock.timers.tick(3_600_000);
  film.mock.mockImplementation(async () => { throw new Error('request timed out'); });
  book.mock.mockImplementation(async () => snapshot('hardcover', 2));
  await refreshBoth();
  await observe(1, 2, 'Sync timed out');

  t.mock.timers.tick(120_000);
  film.mock.mockImplementation(async () => snapshot('simkl', 2));
  // Make the end of the SQLite write distinct from the timestamp it stored.
  const finish = repository.finishSync.bind(repository);
  t.mock.method(repository, 'finishSync', (...args: Parameters<typeof finish>) => {
    const result = finish(...args);
    t.mock.timers.tick(7);
    return result;
  });
  const log = t.mock.method(console, 'error', () => {});
  const ledger = t.mock.method(repository, 'recordTimeLedger', () => {
    throw new Error('ledger unavailable: ?query=private-fixture');
  });
  await refreshSource('simkl', true);
  assert.equal(ledger.mock.callCount(), 1);
  assert.deepEqual(log.mock.calls.map(call => call.arguments), [['[refresh] simkl time ledger failed']]);
  await observe(2, 2, null);
});

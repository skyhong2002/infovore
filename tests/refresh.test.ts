import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { app, fetchers, refreshSource, repository } from '../src/index.js';
import { config } from '../src/config.js';
import { getCache } from '../src/data/cache.js';
import type { SourceSnapshot } from '../src/data/types.js';

const snapshot = (source: string): SourceSnapshot<unknown> => ({
  source, profileUrl: `https://example.test/${source}`, fetchedAt: new Date().toISOString(), entries: [], extra: {},
} as unknown as SourceSnapshot<unknown>);

const latestRun = (source: string) => repository.latestRuns().find((run) => run.source === source);

test('a refresh that never settles is failed at its deadline and does not block the next run', async () => {
  let release!: (value: SourceSnapshot<unknown>) => void;
  let calls = 0;
  fetchers['synthetic-hang'] = () => {
    calls++;
    return calls === 1 ? new Promise((resolve) => { release = resolve; }) : Promise.resolve(snapshot('synthetic-hang'));
  };
  await refreshSource('synthetic-hang', true, 20);
  const failed = latestRun('synthetic-hang');
  assert.equal(failed?.status, 'error');
  assert.match(failed?.error ?? '', /synthetic-hang refresh timed out/);
  assert.match(getCache('data:synthetic-hang')?.error ?? '', /timed out/);

  await refreshSource('synthetic-hang', true, 1000);
  const recovered = latestRun('synthetic-hang');
  assert.equal(recovered?.status, 'success');

  // The abandoned first fetch finally answers: it must not touch any run.
  release(snapshot('synthetic-hang'));
  await setImmediate();
  const runs = repository.latestRuns().filter((run) => run.source === 'synthetic-hang');
  assert.equal(runs.length, 1);
  assert.equal(runs[0].id, recovered?.id);
  assert.equal(runs[0].status, 'success');
});

test('a source runs at most once at a time and /status shows the active run', async () => {
  let release!: (value: SourceSnapshot<unknown>) => void;
  let calls = 0;
  fetchers['synthetic-slow'] = () => { calls++; return new Promise((resolve) => { release = resolve; }); };
  const first = refreshSource('synthetic-slow', true, 1000);
  await setImmediate();
  const status = await (await app.request('/status')).json() as { refresh: { running: Array<{ source: string }> } };
  assert.deepEqual(status.refresh.running.map((run) => run.source), ['synthetic-slow']);
  await refreshSource('synthetic-slow', true, 1000);
  assert.equal(calls, 1);
  release(snapshot('synthetic-slow'));
  await first;
  assert.equal(latestRun('synthetic-slow')?.status, 'success');
});

test('a failure while recording a failure keeps the original error and still retries', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const failSync = t.mock.method(repository, 'failSync', () => { throw new Error('database is locked'); });
  const errors = t.mock.method(console, 'error', () => {});
  let calls = 0;
  fetchers['synthetic-fail'] = async () => { calls++; throw new Error('upstream exploded'); };
  await refreshSource('synthetic-fail');
  assert.equal(failSync.mock.callCount(), 1);
  assert.equal(getCache('data:synthetic-fail')?.error, 'upstream exploded');
  const logged = errors.mock.calls.map((call) => String(call.arguments[0]));
  assert.ok(logged.some((line) => line.includes('upstream exploded')));
  assert.ok(logged.some((line) => line.includes('database is locked')));

  t.mock.timers.tick(2 * 60_000);
  for (let i = 0; i < 5; i++) await setImmediate();
  assert.equal(calls, 2);
});

test('a second-page YouTube interval failure keeps the last snapshot and a retry deduplicates', async (t) => {
  const previous = { ...config.urtube };
  Object.assign(config.urtube, { baseUrl: 'https://urtube.test', dashboardToken: 'synthetic-token', publicRecent: false });
  t.after(() => { Object.assign(config.urtube, previous); });
  const watchedAt = '2026-09-06T04:00:00.000Z';
  const boundary = { eventId: 'synthetic-1', watchedAt, precision: 'exact', actualWatchedSeconds: 60 };
  let phase: 'baseline' | 'failure' | 'retry' = 'baseline';
  const cursors: Array<string | null> = [];
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://urtube.test');
    const range = url.searchParams.get('range');
    if (range) return Response.json({ range, stats: {} });
    const since = url.searchParams.get('since');
    cursors.push(since);
    if (phase === 'baseline') return Response.json({ nextSince: null, intervals: [] });
    if (since !== watchedAt) return Response.json({ nextSince: watchedAt, intervals: [boundary] });
    if (phase === 'failure') return new Response(null, { status: 503 });
    return Response.json({ nextSince: null, intervals: [
      { ...boundary, actualWatchedSeconds: 120 },
      { ...boundary, eventId: 'synthetic-2', watchedAt: '2026-09-06T05:00:00.000Z' },
    ] });
  });

  await refreshSource('youtube', true);
  assert.equal(latestRun('youtube')?.status, 'success');
  const lastGood = getCache('data:youtube');
  assert.ok(lastGood?.data);

  phase = 'failure';
  cursors.length = 0;
  await refreshSource('youtube', true);
  assert.equal(cursors.length, 2);
  const failed = latestRun('youtube');
  assert.equal(failed?.status, 'error');
  assert.match(failed?.error ?? '', /HTTP 503/);
  assert.equal(getCache('data:youtube')?.data, lastGood.data);
  assert.equal(getCache('data:youtube')?.fetchedAt, lastGood.fetchedAt);

  phase = 'retry';
  cursors.length = 0;
  await refreshSource('youtube', true);
  assert.equal(latestRun('youtube')?.status, 'success');
  assert.equal(getCache('data:youtube')?.error, undefined);
  assert.deepEqual(cursors, ['2026-09-05T04:00:00.000Z', watchedAt]);
  const totals = repository['db'].prepare('SELECT COUNT(*) AS count, SUM(seconds) AS seconds FROM youtube_watch_intervals').get();
  assert.equal(totals?.count, 2);
  assert.equal(totals?.seconds, 180);
});

test('runs left running by a previous process are marked abandoned', () => {
  // Earlier tests mocked failSync, so their runs are still open as well.
  const id = repository.startSync('synthetic-orphan');
  assert.ok(repository.abandonRunningSyncs() >= 1);
  const run = latestRun('synthetic-orphan');
  assert.equal(run?.id, id);
  assert.equal(run?.status, 'error');
  assert.match(run?.error ?? '', /abandoned/);
  assert.notEqual(run?.completedAt, null);
  assert.equal(repository.abandonRunningSyncs(), 0);
});

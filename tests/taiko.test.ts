import test from 'node:test';
import assert from 'node:assert/strict';
import { taipeiDay } from '../src/data/time.js';

process.env.TAIKO_TOKEN = 'test-taiko-token-with-at-least-32-characters';
const { app, repository } = await import('../src/index.js');
const { createIngestApp } = await import('../src/ingest.js');
const { config } = await import('../src/config.js');
const ingest = createIngestApp(repository);
const day = taipeiDay(new Date(Date.now() - 86_400_000));
const row = {
  day, dateBasis: 'observed', title: '練習 <I>', difficulty: 'oni', stars: 6,
  score: 764800, good: 150, ok: 50, bad: 10, stageCount: 123, genre: 5, plays: 1,
};
const post = (results: unknown[], token = config.taiko.token) => ingest.request('/api/ingest/taiko', {
  method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
  body: JSON.stringify({ results }),
});

test('Taiko requires its own token and rejects raw identity, location or timestamp fields atomically', async () => {
  assert.equal((await post([row], config.ingestToken)).status, 401);
  for (const invalid of [{ player: 'x' }, { card: 'x' }, { shop: 'x' }, { day: day + 'T13:45:00' },
    { day: '2024-02-31' }, { good: -1 }, { difficulty: 'unknown' }, { plays: 124 }]) {
    assert.equal((await post([row, { ...row, ...invalid }])).status, 400);
  }
  assert.equal(repository.taikoSyncedAt(), null);
  assert.equal(repository.queryActivities({ source: 'taiko' }).total, 0);
});

test('Taiko keeps chart changes, survives a retry across midnight, and exposes only day precision', async () => {
  const response = await post([row, row]);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, inserted: 1, updated: 0 });
  assert.equal((await post([{ ...row, day: taipeiDay(new Date()) }])).status, 200);
  assert.equal((await post([{ ...row, stageCount: 125, plays: 2 }])).status, 200);
  assert.equal((await post([])).status, 200);
  assert.ok(repository.taikoSyncedAt());
  const activities = repository.queryActivities({ source: 'taiko' });
  assert.equal(activities.total, 2);
  for (const activity of activities.data) {
    assert.equal(activity.occurredAtPrecision, 'day');
    assert.equal(activity.occurredAt, day);
    assert.equal(activity.firstSeenAt.length, 10);
    assert.equal(activity.lastSeenAt.length, 10);
  }
  const snapshot = await (await app.request('/api/taiko.json')).json() as any;
  assert.deepEqual(snapshot.data.stats, { results: 2, plays: 3, songs: 1 });
  assert.equal(snapshot.data.entries[0].activityAt, day);
  for (const path of ['/platforms/taiko', '/api/activities.json?source=taiko', '/feed.json', '/api/taiko.json']) {
    const res = await app.request(path);
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.doesNotMatch(body, /stageCount|test-taiko-token/);
    if (path === '/platforms/taiko') {
      assert.match(body, /練習 &lt;I&gt;/);
      assert.match(body, /鬼 ★6 · 764,800 pts · 良 150 · 可 50 · 不可 10/);
      assert.match(body, /2 plays · observed/);
    }
  }
  for (const path of ['/', '/platforms', '/sitemap.xml']) {
    assert.match(await (await app.request(path)).text(), /platforms\/taiko/);
  }
});

test('a dated scorecard and the same result confirmed by Hiroba count once', async () => {
  const { stageCount, genre, ...fields } = row;
  const card = { ...fields, title: 'Confirmed', dateBasis: 'confirmed' };
  assert.equal((await post([card])).status, 200);
  assert.deepEqual(await (await post([{ ...card, stageCount, genre }])).json(), { ok: true, inserted: 0, updated: 0 });
});

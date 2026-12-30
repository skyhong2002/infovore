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

test('the chart archive survives partial and quiet reads without manufacturing dated activities', async () => {
  assert.equal((await post([{ ...row, title: 'Confirmed', dateBasis: 'confirmed' }])).status, 200);
  const before = repository.queryActivities({ source: 'taiko' }).total;
  const { day: _date, dateBasis: _basis, plays: _plays, stageCount: _count, ...chart } = row;
  const confirmed = { ...chart, title: 'Confirmed' };
  const postCharts = (charts: unknown[]) => ingest.request('/api/ingest/taiko', {
    method: 'POST', headers: { authorization: 'Bearer ' + config.taiko.token, 'content-type': 'application/json' },
    body: JSON.stringify({ results: [], charts }),
  });
  assert.equal((await postCharts([{ ...chart, shop: 'private' }])).status, 400);
  assert.equal((await postCharts([chart, confirmed, { ...chart, difficulty: 'hard' }])).status, 200);
  assert.equal((await postCharts([{ ...chart, score: 1, stars: undefined }])).status, 200);
  assert.equal((await post([])).status, 200);
  assert.equal(repository.queryActivities({ source: 'taiko' }).total, before);
  assert.equal(repository.loadSnapshots().some(row => row.snapshot.source === 'taiko'), false);
  const snapshot = repository.taikoSnapshot('Sky');
  const { platformOverview } = await import('../src/output/overview.js');
  const overview = platformOverview('taiko', '', { ...snapshot, stats: { charts: 3, plays: 0 }, entries: [] });
  assert.match(overview.title, /3 archived charts/);
  const { extra: { charts } } = snapshot;
  assert.equal(charts.length, 3);
  assert.equal(charts.filter(row => row.day === null).length, 2);
  assert.equal(charts.find(row => row.title === 'Confirmed')?.day, day);
  assert.equal(charts.find(row => row.score === 1)?.stars, 6);
  assert.ok(charts.every(row => !('genre' in row) && !('stageCount' in row)));
  const body = await (await app.request('/platforms/taiko')).text();
  assert.match(body, /Date unknown <small>2/);
  assert.match(body, /Confirmed dates <small>1/);
  assert.match(body, /練習 &lt;I&gt;/);
  assert.doesNotMatch(body, /練習 <I>/);
});

test('a Dan song keeps its own judgements and labels the course total separately', async () => {
  const before = repository.queryActivities({ source: 'taiko' }).total;
  const song = { day, dateBasis: 'confirmed', title: 'Exam song', difficulty: 'hard', stars: 6,
    good: 209, ok: 87, bad: 9, plays: 1, dan: 5, courseScore: 2442500 };
  for (const invalid of [{ dan: 0 }, { dan: 16 }, { courseScore: null }, { score: 2442500 },
    { updatedAt: day + 'T18:00' }, { player: 'private' }]) {
    assert.equal((await post([{ ...song, ...invalid }])).status, 400);
  }
  assert.equal((await post([song, song])).status, 200);
  assert.equal((await post([song])).status, 200);
  assert.equal(repository.queryActivities({ source: 'taiko' }).total, before + 1);
  const body = await (await app.request('/platforms/taiko')).text();
  assert.match(body, /一級 · 困難 ★6 · 良 209 · 可 87 · 不可 9 · 段位總分 2,442,500/);
  assert.doesNotMatch(body, /NaN pts|· 0 pts/);
});

test('Taiko ranks cumulative chart plays across difficulties and backfills art without changing history', async () => {
  const image = 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/cover.png/200x200bb.jpg';
  const { day: _day, plays: _plays, stageCount: _count, dateBasis: _basis, ...base } = row;
  const chart = { ...base, title: 'Rank <one>', plays: 10 };
  const song = { ...row, title: chart.title, dateBasis: 'confirmed' };
  const sync = (fields: object) => ingest.request('/api/ingest/taiko', {
    method: 'POST', headers: { authorization: 'Bearer ' + config.taiko.token, 'content-type': 'application/json' },
    body: JSON.stringify({ results: [], ...fields }),
  });
  const art = { title: chart.title, difficulty: 'oni', image };
  for (const url of ['https://other.example/200x200bb.jpg', image + '?secret=abc', 'javascript:alert(1)']) {
    assert.equal((await sync({ artwork: [{ ...art, image: url }] })).status, 400);
  }
  assert.equal((await sync({ results: [song], charts: [chart, { ...chart, difficulty: 'hard', plays: 5 },
    { ...chart, title: 'Tie B' }, { ...chart, title: 'Tie A' }] })).status, 200);
  const before = repository.queryActivities({ source: 'taiko' }).total;
  assert.equal((await sync({ artwork: [art] })).status, 200);
  assert.equal((await sync({ charts: [chart] })).status, 200);
  const snapshot = repository.taikoSnapshot('Sky');
  const ranking = snapshot.extra.ranking;
  assert.deepEqual(ranking.map(r => [r.title, r.plays, r.rank]), [['Rank <one>', 15, 1], ['Tie A', 10, 2], ['Tie B', 10, 2]]);
  assert.equal(ranking[0]?.image, image);
  assert.equal(snapshot.entries.find(e => e.title === chart.title)?.image, image);
  assert.equal(repository.queryActivities({ source: 'taiko' }).total, before);
  const page = await (await app.request('/platforms/taiko')).text();
  assert.match(page, /data-song="Rank &lt;one&gt;"/);
  assert.match(page, /class="taiko-cover print-/);
  assert.ok(page.includes(image));
  assert.doesNotMatch(page, /class="log-blank"/);
});

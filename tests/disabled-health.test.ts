import assert from 'node:assert/strict';
import test from 'node:test';
import { load } from 'cheerio';

test('an ingest token does not publish Health when SOURCES excludes it', async (t) => {
  process.env.SOURCES = 'kitsu';
  process.env.DATABASE_PATH = ':memory:';
  process.env.INGEST_TOKEN = 'synthetic-ingest-token-at-least-32-characters';
  delete process.env.HEALTH_CONNECT_TOKEN;
  const { app, repository } = await import('../src/index.js');
  t.after(() => repository.close());
  t.mock.method(repository, 'healthConnectStatus', () => ({
    lastSyncedAt: '2026-10-18T04:00:00.000Z', totalStored: 1, lastDeviceId: 'fixture', recordsByType: {},
  }));

  for (const path of ['/healthz', '/status.json']) {
    await t.test(path, async () => {
      const body = await (await app.request(path)).json() as { sources: Array<{ source: string }> };
      assert.deepEqual(body.sources.map((s) => s.source), ['kitsu']);
    });
  }
  await t.test('homepage ignores a disabled source’s last sync', async () => {
    const page = load(await (await app.request('/')).text());
    assert.match(page('.home-fresh').text(), /Waiting for the first sync/);
  });
  await t.test('API directory lists only enabled sources', async () => {
    const api = await (await app.request('/api')).text();
    assert.ok(api.includes('/api/kitsu.json'));
    assert.ok(!api.includes('/api/health.json'));
  });
  for (const path of ['/api/health.json', '/card/health.svg', '/card/health-steps.svg']) {
    await t.test(path, async () => {
      assert.equal((await app.request(path)).status, 404);
    });
  }
});

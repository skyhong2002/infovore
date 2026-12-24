import assert from 'node:assert/strict';
import test from 'node:test';
import { load } from 'cheerio';
import { app, repository } from '../src/index.js';
import { createIngestApp } from '../src/ingest.js';
import { setCache } from '../src/data/cache.js';
import { normalizeYoutube } from '../src/sources/youtube.js';
import { config } from '../src/config.js';
import type { SourceSnapshot } from '../src/data/types.js';
import type { KitsuLibraryEntry } from '../src/sources/kitsu.js';

const ingestApp = createIngestApp(repository);

test('Health Connect ingestion is authenticated, bounded, private, and idempotent', async () => {
  // Dashboard views window on the real clock, so the fixture lives on the two
  // days before today (UTC) rather than fixed dates that would age out.
  const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
  const yesterday = day(1);
  const dayBefore = day(2);
  const beforeSleepCard = await (await app.request('/card/health.svg')).text();
  const beforeVariants = await Promise.all(['health-sleep', 'health-sleep-stages', 'health-exercise', 'health-steps']
    .map(async (name) => [name, await (await app.request(`/card/${name}.svg`)).text()] as const));
  const payload = {
    syncId: 'app-health-sync-0001',
    deviceId: 'app-health-device-01',
    observedAt: `${yesterday}T01:00:00.000Z`,
    records: [
      {
        id: 'app-health-record-1', dataType: 'heart_rate',
        dataOrigin: 'com.garmin.android.apps.connectmobile',
        startTime: `${yesterday}T00:00:00.000Z`, endTime: `${yesterday}T00:05:00.000Z`,
        lastModifiedTime: `${yesterday}T00:06:00.000Z`,
        payload: { samples: [{ time: `${yesterday}T00:01:00.000Z`, beatsPerMinute: 72 }] },
      },
      {
        id: 'app-health-steps-1', dataType: 'steps',
        dataOrigin: 'com.garmin.android.apps.connectmobile',
        startTime: `${yesterday}T00:00:00.000Z`, endTime: `${yesterday}T01:00:00.000Z`,
        lastModifiedTime: `${yesterday}T01:01:00.000Z`, payload: { count: 4321 },
      },
      {
        id: 'app-health-workout-1', dataType: 'exercise_session',
        dataOrigin: 'com.garmin.android.apps.connectmobile',
        startTime: `${yesterday}T00:10:00.000Z`, endTime: `${yesterday}T00:40:00.000Z`,
        lastModifiedTime: `${yesterday}T00:41:00.000Z`,
        payload: { exerciseType: 79, title: null, notes: null, segments: [] },
      },
      {
        id: 'app-health-sleep-1', dataType: 'sleep_session',
        dataOrigin: 'com.garmin.android.apps.connectmobile',
        startTime: `${dayBefore}T16:00:00.000Z`, endTime: `${yesterday}T00:00:00.000Z`,
        lastModifiedTime: `${yesterday}T00:01:00.000Z`, payload: { title: null, notes: null, stages: [] },
      },
      {
        id: 'app-health-weight-1', dataType: 'weight',
        dataOrigin: 'com.garmin.android.apps.connectmobile',
        startTime: `${yesterday}T00:00:00.000Z`, endTime: `${yesterday}T00:00:00.000Z`,
        lastModifiedTime: `${yesterday}T00:01:00.000Z`, payload: { kilograms: 70.2 },
      },
    ],
    deletedRecordIds: [],
  };
  const unauthorized = await ingestApp.request('/api/ingest/health-connect', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
  });
  assert.equal(unauthorized.status, 401);
  const headers = {
    'content-type': 'application/json',
    authorization: 'Bearer test-token-with-at-least-32-characters',
  };
  const accepted = await ingestApp.request('/api/ingest/health-connect', {
    method: 'POST', headers, body: JSON.stringify(payload),
  });
  assert.equal(accepted.status, 201);
  assert.equal((await accepted.json() as { inserted: number }).inserted, 5);
  const repeated = await ingestApp.request('/api/ingest/health-connect', {
    method: 'POST', headers, body: JSON.stringify(payload),
  });
  assert.equal(repeated.status, 200);
  assert.equal((await repeated.json() as { inserted: number }).inserted, 0);
  const status = await ingestApp.request('/api/ingest/health-connect/status', { headers });
  assert.equal(status.status, 200);
  assert.equal((await status.json() as { recordsByType: Record<string, number> }).recordsByType.heart_rate, 1);

  // A directly embedded variant must refresh all cards, without a gallery visit.
  for (const [name, before] of beforeVariants) {
    const variant = await app.request(`/card/${name}.svg`);
    assert.equal(variant.status, 200);
    assert.notEqual(await variant.text(), before, `${name} refreshes after sync`);
  }
  const gallery = load(await (await app.request('/cards')).text());
  assert.equal(gallery('.content-section').filter((_, section) => gallery(section).find('h2').text() === 'Health Connect').find('img').length, 5);
  for (const [name] of beforeVariants) {
    assert.equal(gallery(`img[src^="/card/${name}.webp?v="]`).length, 1);
    const raster = await app.request(`/card/${name}.webp?scale=1`);
    assert.equal(raster.status, 200);
    assert.equal(raster.headers.get('content-type'), 'image/webp');
  }

  const platformIndex = await (await app.request('/platforms')).text();
  assert.match(platformIndex, /href="\/platforms\/health"/);
  assert.match(platformIndex, /Health Connect/);
  const healthPage = await app.request('/platforms/health');
  assert.equal(healthPage.status, 200);
  const healthHtml = await healthPage.text();
  assert.match(healthHtml, /4,321 steps/);
  assert.match(healthHtml, /Walking/);
  assert.match(healthHtml, /30 min/);
  assert.match(healthHtml, /70\.2 kg/);
  assert.match(healthHtml, /72 bpm \(72–72\)/);
  assert.match(healthHtml, /<h2>Exercise time<\/h2>/);
  assert.match(healthHtml, /Raw heart-rate samples/);
  assert.doesNotMatch(healthHtml, /app-health-record-1|com\.garmin/);
  const healthJson = await (await app.request('/api/health.json')).json() as {
    data: { stats: { totalSteps: number }; extra: { daily: Array<{ heartRateAverage: number }> } };
  };
  assert.equal(healthJson.data.stats.totalSteps, 4321);
  assert.equal(healthJson.data.extra.daily[0].heartRateAverage, 72);
  assert.doesNotMatch(JSON.stringify(healthJson), /app-health-record-1|app-health-workout-1|com\.garmin|beatsPerMinute/);
  const healthCard = await app.request('/card/health.svg');
  assert.equal(healthCard.status, 200);
  assert.notEqual(await healthCard.text(), beforeSleepCard, 'card refreshes after ingestion without waiting for the hourly job');
  assert.match(healthHtml, /id="sleep"/);
  assert.match(healthHtml, /class="health-platform"/);
  // The mark is decoration beside the name, which is the heading.
  assert.equal(load(healthHtml)(".platform-hero img[src=\"/logos/healthconnect.png\"]").attr("alt"), "");
  assert.equal(load(healthHtml)("h1").text(), "Health Connect");
  const healthLogo = await app.request('/logos/healthconnect.png');
  assert.equal(healthLogo.status, 200);
  assert.equal(healthLogo.headers.get('content-type'), 'image/png');
  assert.deepEqual([...new Uint8Array(await healthLogo.arrayBuffer()).slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(load(healthHtml)('.platform-main > section').first().attr('id'), 'sleep', 'sleep leads the content');
  assert.match(load(healthHtml)('.time-strip').text(), /Exercise time/);
  const healthCardWebp = await app.request('/card/health.webp?scale=1');
  assert.equal(healthCardWebp.status, 200);
  assert.equal(healthCardWebp.headers.get('content-type'), 'image/webp');
  const homeHtml = await (await app.request('/')).text();
  assert.match(homeHtml, /Health/);
  const homePage = load(homeHtml);
  const recentRows = homePage('#recent .home-platform-tile');
  const sources = recentRows.map((_, el) => homePage(el).attr('href')).get();
  assert.equal(sources.length, new Set(sources).size, 'homepage shows each source only once');
  const healthRow = recentRows.filter((_, el) => homePage(el).attr('href') === '/platforms/health');
  assert.equal(healthRow.length, 1);
  assert.match(healthRow.find('.home-recent-item').text(), /30 min/);
  assert.doesNotMatch(healthRow.text(), /4,321 steps/);
  assert.doesNotMatch(homeHtml, /id="health"|home-health-head/);
  assert.match(homeHtml, /href="\/platforms\/health"/);
  assert.equal(homePage('.home-coverage-day').length, 7);
  assert.ok(homePage('.home-coverage-lane[data-source="health-sleep"] span').length);
  assert.match(homeHtml, /Health · sleep/);
  assert.match(homeHtml, /Health · exercise/);
  assert.match(homeHtml, /average sleep/);
  assert.doesNotMatch(homeHtml, /app-health-sleep-1|com\.garmin|beatsPerMinute/);
  const nowResponse = await app.request('/now');
  assert.equal(nowResponse.status, 200);
  assert.equal(nowResponse.headers.get('cache-control'), 'no-cache');
  const nowHtml = await nowResponse.text();
  const nowPage = load(nowHtml);
  const recentHealth = nowPage('.content-section').filter((_, section) => nowPage(section).find('h2').text() === 'Just happened');
  assert.equal(recentHealth.find('.health-activity').length, 3);
  assert.match(recentHealth.text(), /Sleep/);
  assert.match(recentHealth.text(), /00:00–08:00/);
  assert.match(recentHealth.text(), /30 min/);
  assert.match(recentHealth.text(), /4,321 steps/);
  assert.equal(nowPage('.content-section').first().find('.health-activity').length, 0);
  assert.equal(recentHealth.find('a[href="/platforms/health#sleep"]').length, 1);
  assert.doesNotMatch(nowHtml, /app-health-sleep-1|app-health-record-1|com\.garmin|beatsPerMinute/);
  const publicStatus = await (await app.request('/status')).text();
  assert.match(publicStatus, /"source":"health"/);

  const publicBodies = [
    await (await app.request('/api/activities.json')).text(),
    await (await app.request('/feed.json')).text(),
    await (await app.request('/feed.xml')).text(),
  ].join('\n');
  assert.doesNotMatch(publicBodies, /app-health-record-1|beatsPerMinute/);
});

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

test('event ingestion requires auth and never exposes private events', async () => {
  const unauthorized = await ingestApp.request('/api/ingest/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(unauthorized.status, 401);

  const ingest = async (body: Record<string, unknown>) => ingestApp.request('/api/ingest/events', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer test-token-with-at-least-32-characters' }, body: JSON.stringify(body),
  });
  const publicResponse = await ingest({
    id: 'public-event', title: 'Future Concert', startAt: '2099-08-01T12:00:00Z',
    image: 'https://example.test/concert.webp', tags: ['音樂會'],
    venue: 'Public Hall', url: 'https://example.test/events/concert', status: 'upcoming',
  });
  assert.equal(publicResponse.status, 201);
  const privateResponse = await ingest({
    id: 'private-event', title: 'Private Ticket', startAt: '2099-09-01T12:00:00Z',
    image: 'https://example.test/private.webp', visibility: 'private',
  });
  assert.equal(privateResponse.status, 201);

  const timeline = await (await app.request('/api/activities.json?kind=event&limit=1&offset=0')).json() as { total: number; data: Array<{ title: string }> };
  assert.equal(timeline.total, 1);
  assert.equal(timeline.data[0].title, 'Future Concert');
  assert.deepEqual((timeline as any).data[0].extra.tags, ['音樂會']);
  for (const path of [
    '/api/activities.json?limit=not-a-number',
    '/feed.json?limit=not-a-number',
    '/api/activities.json?offset=NaN',
    '/api/activities.json?offset=Infinity',
  ]) {
    const response = await app.request(path);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get('content-type') ?? '', /application\/json/, path);
    const page = await response.json() as { limit: number; offset: number; data: Array<{ title: string }> };
    assert.equal(page.limit, 100, path);
    assert.equal(page.offset, 0, path);
    assert.ok(page.data.some((activity) => activity.title === 'Future Concert'), path);
    assert.ok(page.data.every((activity) => activity.title !== 'Private Ticket'), path);
  }
  const search = await app.request('/search?q=Concert&offset=Infinity');
  assert.equal(search.status, 200);
  const searchHtml = await search.text();
  assert.match(load(searchHtml)('.log-row').text(), /Future Concert/);
  assert.equal(load(searchHtml)('.log-row mark').first().text(), 'Concert', 'the match is marked in the title');
  assert.doesNotMatch(searchHtml, /Private Ticket/);
  const feed = await (await app.request('/feed.xml')).text();
  assert.match(feed, /Future Concert/);
  assert.doesNotMatch(feed, /Private Ticket/);
});

test('profile, now and Wrapped pages render from durable activities', async () => {
  repository.ingestEntries([{
    source: 'kitsu', sourceItemId: 'home-entry', kind: 'anime', title: 'Homepage Anime',
    image: 'https://example.test/home.jpg', status: 'current',
    activityAt: '2026-07-01T12:00:00Z', rating: { value: 9, scale: 10 }, extra: { progress: 12 },
  }], '2026-07-01T13:00:00Z');
  const home = await app.request('/');
  assert.equal(home.status, 200);
  const homeHtml = await home.text();
  assert.match(homeHtml, /the newest entry on each/);
  assert.match(homeHtml, /Homepage Anime/);
  assert.match(homeHtml, /Kitsu/);
  assert.match(homeHtml, /href="\/platforms\/kitsu"/);
  assert.match(homeHtml, /class="home-metric-label">Public entries/);
  assert.match(homeHtml, /<h2>Platforms<\/h2>/);
  assert.match(homeHtml, /Time by platform/);
  assert.match(homeHtml, /Active days/);
  assert.match(homeHtml, /Activity rhythm/);
  assert.doesNotMatch(homeHtml, /Top albums/);
  assert.doesNotMatch(homeHtml, /Top artists/);
  assert.doesNotMatch(homeHtml, /Most revisited/);
  assert.doesNotMatch(homeHtml, /Music streams/);
  assert.doesNotMatch(homeHtml, /stats\.fm profile/);
  assert.doesNotMatch(homeHtml, /Up next/);
  assert.match(homeHtml, /<h2>In progress<\/h2><button type="button" class="info"/);
  assert.doesNotMatch(homeHtml, />coming up</);
  assert.doesNotMatch(homeHtml, />in progress</);
  assert.doesNotMatch(homeHtml, />archive entries</);
  assert.doesNotMatch(homeHtml, /highlights from/);
  assert.doesNotMatch(homeHtml, /class="board-stats"/);
  assert.doesNotMatch(homeHtml, /class="priority-grid"/);
  assert.doesNotMatch(homeHtml, /More recent highlights/);
  assert.doesNotMatch(homeHtml, /Balanced timeline/);
  assert.doesNotMatch(homeHtml, /Personal infoboard/);
  assert.doesNotMatch(homeHtml, /One timeline for everything worth remembering/);
  assert.equal(load(homeHtml)('.site-nav a[aria-current="page"]').attr('href'), '/');
  assert.match(homeHtml, /property="og:image" content="http:\/\/localhost:3000\/og\.png\?v=life-rings-muted"/);
  assert.doesNotMatch(homeHtml, /src="\/card\//);
  assert.match(homeHtml, /<link rel="stylesheet" href="\/styles\.css\?v=[0-9a-f]{8}">/);
  const stylesVersion = homeHtml.match(/\/styles\.css\?v=([0-9a-f]{8})/)![1];
  const styles = await app.request(`/styles.css?v=${stylesVersion}`);
  assert.equal(styles.status, 200);
  assert.match(styles.headers.get('content-type') ?? '', /text\/css/);
  assert.equal(styles.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  const css = await styles.text();
  assert.match(css, /img\[data-adaptive-media\]\{aspect-ratio:var\(--media-ratio,.75\)/);
  // Card previews keep the whole card in view, whatever its proportions.
  assert.match(css, /\.card-preview img\{[^}]*object-fit:contain/);
  assert.match(css, /\.platform-card-grid img\{[^}]*object-fit:contain/);
  for (const font of ['Figtree-Regular', 'Figtree-Bold', 'InstrumentSerif-Regular']) {
    const response = await app.request(`/fonts/${font}.ttf`);
    assert.equal(response.status, 200, `${font} is served`);
    assert.equal(response.headers.get('content-type'), 'font/ttf');
  }
  assert.match(homeHtml, /Math\.min\(2, Math\.max\(0\.5, naturalRatio\)\)/);
  assert.equal(load(homeHtml)('#in-progress .poster').length > 0 || /Nothing in progress/.test(homeHtml), true);
  const og = await app.request('/og.png');
  assert.equal(og.status, 200);
  assert.equal(og.headers.get('content-type'), 'image/png');
  for (const [url, size] of [['/favicon.png', 32], ['/apple-touch-icon.png', 180], ['/logos/infovore.png', 512]] as const) {
    assert.ok(homeHtml.includes(url), `homepage references ${url}`);
    const response = await app.request(url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/png');
    const png = Buffer.from(await response.arrayBuffer());
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
  const cards = await app.request('/cards');
  assert.equal(cards.status, 200);
  const cardsHtml = await cards.text();
  assert.match(cardsHtml, /<h1>Share cards<\/h1>/);
  assert.match(cardsHtml, /id="word-cloud"/);
  assert.match(cardsHtml, /src="\/card\/word-cloud\.webp\?v=/);
  const cloudCard = await app.request('/card/word-cloud.svg');
  assert.equal(cloudCard.status, 200);
  assert.match(cloudCard.headers.get('content-type') ?? '', /image\/svg\+xml/);
  assert.match(await cloudCard.text(), /^<svg width="520"/);
  assert.match(cardsHtml, /id="word-cloud-plain"/);
  const plainCard = await app.request('/card/word-cloud-plain.png');
  assert.equal(plainCard.status, 200);
  assert.match(plainCard.headers.get('content-type') ?? '', /image\/png/);
  assert.equal(load(cardsHtml)('.site-nav a[aria-current="true"]').attr('href'), '/platforms');
  assert.ok(load(cardsHtml)('.site-footer a[href="/cards"]').length, 'cards stay reachable from every page');
  assert.match(cardsHtml, /<link rel="stylesheet" href="\/styles\.css\?v=/);
  const profile = await app.request('/profile');
  assert.equal(profile.status, 200);
  assert.match(await profile.text(), /<h1>Archive<\/h1>/);
  const now = await app.request('/now');
  const nowHtml = await now.text();
  assert.match(nowHtml, /Future Concert/);
  assert.equal(load(nowHtml)('.site-nav a[aria-current="page"]').attr('href'), '/now');
  const wrappedJson = await (await app.request('/api/wrapped/2099.json')).json() as { totalActivities: number };
  assert.equal(wrappedJson.totalActivities, 1);
  const wrapped = await app.request('/wrapped/2099');
  const wrappedHtml = await wrapped.text();
  assert.match(wrappedHtml, /2099 Wrapped/);
  assert.equal(load(wrappedHtml)('.site-nav a[aria-current="page"]').attr('href'), '/profile');
  const status = await (await app.request('/status')).json() as { refresh: { intervalMinutes: number; nextScheduledAt: string | null; running: unknown[] } };
  assert.equal(status.refresh.intervalMinutes, 60);
  // Tests never start the scheduler, so no timer is armed.
  assert.equal(status.refresh.nextScheduledAt, null);
  assert.deepEqual(status.refresh.running, []);
});

test('urtube platform page leads with opted-in watches and uses its own branding', async (t) => {
  const previous = config.urtube.publicRecent;
  t.after(() => { config.urtube.publicRecent = previous; });
  const mirror = normalizeYoutube(urtubeSummary('28d'), urtubeSummary('all'), { baseUrl: 'https://urtube.test', handle: 'sky', ownerName: 'Sky' });
  mirror.extra.recentVideos = [
    { videoId: 'recentvideo', title: 'Latest watch', channelTitle: 'Channel', watchedAt: '2026-09-02T17:30:00.000Z', precision: 'exact' },
    { videoId: 'dateonlyvid', title: 'Date-only watch', channelTitle: 'Another channel', watchedAt: '2026-09-02T04:00:00.000Z', precision: 'day' },
  ];
  setCache('data:youtube', mirror);
  const platformIndex = await (await app.request('/platforms')).text();
  assert.match(platformIndex, /href="\/platforms\/urtube"/);
  assert.match(platformIndex, /403 watches/);
  assert.doesNotMatch(platformIndex, /Platform mirror/i);
  assert.match(platformIndex, /src="\/logos\/urtube\.svg"/);
  const logoResponse = await app.request('/logos/urtube.svg');
  assert.equal(logoResponse.status, 200);
  assert.equal(logoResponse.headers.get('content-type'), 'image/svg+xml');
  assert.equal((await app.request('/logos/missing.svg')).status, 404);
  const oldPath = await app.request('/platforms/youtube');
  assert.equal(oldPath.status, 301);
  assert.equal(oldPath.headers.get('location'), '/platforms/urtube');
  config.urtube.publicRecent = false;
  assert.doesNotMatch(await (await app.request('/platforms/urtube')).text(), /Latest watch/);
  config.urtube.publicRecent = true;
  const dashboardPage = await app.request('/platforms/urtube');
  assert.equal(dashboardPage.status, 200);
  const dashboardHtml = await dashboardPage.text();
  assert.match(dashboardHtml, /href="https:\/\/urtube\.test\/sky">Open on urtube/);
  assert.match(dashboardHtml, /class="platform-avatar" src="\/logos\/urtube\.svg"/);
  const $ = load(dashboardHtml);
  assert.equal($('.platform-main > section').first().attr('id'), 'recent-watches');
  assert.deepEqual($('#recent-watches h3').map((_, title) => $(title).text()).get(), ['Latest watch', 'Date-only watch']);
  assert.deepEqual($('#recent-watches time').map((_, time) => $(time).attr('datetime')).get(), ['2026-09-02T17:30:00.000Z', '2026-09-02']);
  assert.match($('#recent-watches time').first().text(), /Sep 3, 2026.*01:30/);
  assert.equal($('#recent-watches time').last().text(), 'Sep 2, 2026');
  assert.match(dashboardHtml, /Most watched videos · last 28 days/);
  assert.match(dashboardHtml, /Top channels · last 28 days/);
  assert.match(dashboardHtml, /Theo - t3\.gg/);
  assert.match(load(dashboardHtml)('.platform-tags').text(), /Music Performance 79/);
  assert.match(dashboardHtml, /Mirrored Top Video/);
  assert.match(load(dashboardHtml)('.rank-value').text(), /1\.6h1 play/);
  const mirrorJson = await (await app.request('/api/youtube.json')).text();
  assert.match(mirrorJson, /"lifetimeWatches":40652/);
  assert.doesNotMatch(mirrorJson, /Latest watch|recentVideos/);
  const health = await app.request('/healthz');
  assert.equal(health.status, 200);
  assert.match(await health.text(), /"source":"youtube","fresh":true/);

  const mcpResponse = await app.request('/mcp', {
    method: 'POST',
    headers: {
      host: 'localhost:3000',
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 91,
      method: 'tools/call',
      params: { name: 'get_recent_activities', arguments: { limit: 100, source: 'youtube' } },
    }),
  });
  assert.equal(mcpResponse.status, 200);
});

test('platform index and dedicated mirrors render source-native content', async () => {
  const statsfm: SourceSnapshot<{
    topAlbums: Array<{ name: string; artist: string; image: string; streams: number }>;
    topArtists: Array<{ name: string; image: string; streams: number }>;
  }> = {
    source: 'statsfm',
    profile: { id: 'sky', name: 'Sky', avatar: 'https://example.test/avatar.jpg', url: 'https://stats.fm/sky' },
    stats: { weeklyStreams: 42, weeklyMinutes: 180 },
    entries: [{
      source: 'statsfm', sourceItemId: 'track', kind: 'music', title: 'Mirror Song',
      image: 'https://example.test/song.jpg', status: 'listened',
      activityAt: '2026-07-28T12:00:00Z', rating: null, extra: { artist: 'Mirror Artist', album: 'Mirror Album' },
    }],
    extra: {
      topAlbums: [{ name: 'Mirror Album', artist: 'Mirror Artist', image: 'https://example.test/album.jpg', streams: 12 }],
      topArtists: [{ name: 'Mirror Artist', image: 'https://example.test/artist.jpg', streams: 20 }],
    },
  };
  setCache('data:statsfm', statsfm);

  const index = await app.request('/platforms');
  const indexHtml = await index.text();
  assert.equal(index.status, 200);
  assert.match(indexHtml, /<h1>Platforms<\/h1>/);
  assert.doesNotMatch(indexHtml, /Platform mirror/i);
  assert.match(indexHtml, /href="\/platforms\/statsfm"/);
  assert.match(indexHtml, /Manual events/);
  assert.equal(load(indexHtml)('.site-nav a[aria-current="page"]').attr('href'), '/platforms');
  assert.ok(load(indexHtml)('.site-nav a[href="/"]').length);
  const indexPage = load(indexHtml);
  for (const [source, logo] of Object.entries({
    backloggd: 'backloggd.png', kitsu: 'kitsu.png', statsfm: 'statsfm.png',
    simkl: 'simkl.png', hardcover: 'hardcover.png', events: 'events.svg',
  })) {
    const src = `/logos/${logo}`;
    assert.equal(indexPage(`.platform-tile[href="/platforms/${source}"] img`).attr('src'), src);
    assert.equal((await app.request(src)).status, 200, src);
  }
  assert.doesNotMatch(indexHtml, /example\.test\/avatar\.jpg/);

  const mirror = await app.request('/platforms/statsfm');
  const mirrorHtml = await mirror.text();
  assert.equal(mirror.status, 200);
  // The page is about the platform: its mark and name lead, with one h1.
  assert.match(mirrorHtml, /class="platform-avatar" src="\/logos\/statsfm\.png"/);
  assert.equal(load(mirrorHtml)('h1').text(), 'stats.fm');
  assert.match(mirrorHtml, /Mirror Song/);
  assert.match(mirrorHtml, /Mirror Album/);
  assert.match(mirrorHtml, /Top albums this week/);
  assert.match(mirrorHtml, /Top artists this week/);
  assert.match(mirrorHtml, /Streams this week/);
  assert.match(mirrorHtml, /<h2>Share cards<\/h2>/);
  assert.match(mirrorHtml, /src="\/card\/statsfm\.webp\?v=/);
  assert.match(mirrorHtml, /src="\/card\/statsfm-albums\.webp\?v=/);
  assert.match(mirrorHtml, /src="\/card\/statsfm-artists\.webp\?v=/);
  assert.match(mirrorHtml, /<img data-adaptive-media src="https:\/\/example\.test\/song\.jpg"/);
  assert.match(mirrorHtml, /<img[^>]* src="https:\/\/example\.test\/album\.jpg"/);
  assert.match(mirrorHtml, /<link rel="stylesheet" href="\/styles\.css\?v=/);

  const manual = await app.request('/platforms/events');
  assert.equal(manual.status, 200);
  assert.match(await manual.text(), /Future Concert/);
  assert.equal((await app.request('/platforms/unknown')).status, 404);
  // Browsers get a page with a way on; scripts keep the plain text.
  const browser = { headers: { accept: 'text/html' } };
  const unknown = await app.request('/platforms/unknown', browser);
  assert.equal(unknown.status, 404);
  assert.match(await unknown.text(), /<h1>No such platform<\/h1>/);
  const unsynced = await app.request('/platforms/hardcover', browser);
  assert.equal(unsynced.status, 503);
  assert.match(await unsynced.text(), /Waiting for the first sync[\s\S]*href="\/status"/);
  const badYear = await app.request('/wrapped/1899', browser);
  assert.equal(badYear.status, 400);
  assert.match(await badYear.text(), /<h1>No such year<\/h1>/);
  assert.match(await (await app.request('/wrapped/1899')).text(), /^year must be between/);
});

test('MCP Streamable HTTP exposes the managed lifelog tools', async () => {
  const call = async (body: Record<string, unknown>) => {
    const response = await app.request('/mcp', {
      method: 'POST', headers: { host: 'localhost:3000', 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 200);
    return response.json() as Promise<{ result: Record<string, any> }>;
  };
  const initialized = await call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
  assert.equal(initialized.result.serverInfo.name, 'infovore');
  const listed = await call({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  assert.deepEqual(listed.result.tools.map((tool: { name: string }) => tool.name), [
    'get_recent_activities', 'search_lifelog', 'get_current_media', 'get_upcoming_events', 'get_annual_summary', 'get_health_summary', 'get_dayflow_summary',
    'search_wallpapers', 'get_wallpapers_for_work', 'get_wallpaper_gaps',
  ]);
  const summary = await call({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_annual_summary', arguments: { year: 2099 } } });
  assert.equal(summary.result.structuredContent.totalActivities, 1);
  const health = await call({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_health_summary', arguments: {} } });
  assert.equal(health.result.structuredContent.source, 'health');
  assert.doesNotMatch(JSON.stringify(health.result.structuredContent), /app-health-record-1|com\.garmin|beatsPerMinute/);
  const badHost = await app.request('http://evil.test/mcp', { method: 'POST', headers: { host: 'evil.test' } });
  assert.equal(badHost.status, 421);
});

test('time spent surfaces on the homepage, platform pages, /stats, and the JSON API', async () => {
  repository.ingestEntries([{
    source: 'statsfm', sourceItemId: 'timed-track', kind: 'music', title: 'Timed Song',
    image: '', status: 'listened', activityAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
    rating: null, extra: { artist: 'Mirror Artist', durationMs: 3_600_000 },
  }]);
  const simkl = (totalMinutes: number): SourceSnapshot => ({
    source: 'simkl', profile: { id: '1', name: 'Sky', avatar: '', url: '' },
    stats: { totalMinutes }, entries: [], extra: {},
  });
  repository.recordTimeLedger(simkl(100), new Date(Date.now() - 60 * 60 * 1000));
  repository.recordTimeLedger(simkl(130));

  const homeHtml = await (await app.request('/')).text();
  const recorded = load(homeHtml)('.home-metric').first();
  assert.equal(recorded.find('.home-metric-label').text(), 'Time recorded');
  assert.match(recorded.find('.home-metric-value').text(), /^\d+%$/);
  assert.match(homeHtml, /of the last 28 days/);
  assert.match(homeHtml, /class="home-metric-label">Active days</);
  assert.match(homeHtml, /Time by platform/);
  assert.doesNotMatch(homeHtml, /class="home-metric-label">Music streams/);
  assert.ok(load(homeHtml)('.site-nav a[href="/stats"]').length);
  assert.doesNotMatch(homeHtml, /In the last 24 hours this system recorded/);

  const mirrorHtml = await (await app.request('/platforms/statsfm')).text();
  assert.match(mirrorHtml, /<h2>Time spent<\/h2>/);
  assert.match(mirrorHtml, /individual stream durations/);

  const stats = await app.request('/stats');
  assert.equal(stats.status, 200);
  const statsHtml = await stats.text();
  assert.match(statsHtml, /Every period side by side/);
  // One window at a time, as links; an unknown window falls back to 28 days.
  const windowOf = async (path: string) => load(await (await app.request(path)).text())('.segmented a[aria-current]').attr('aria-label');
  assert.equal(await windowOf('/stats'), 'Last 28 days');
  assert.equal(await windowOf('/stats?window=week'), 'This week');
  assert.equal(await windowOf('/stats?window=nonsense'), 'Last 28 days');
  assert.match(statsHtml, /class="time-method">measured</);
  assert.match(statsHtml, /class="time-method">estimated</);
  assert.match(statsHtml, /How these numbers are made/);
  assert.equal(load(statsHtml)('.site-nav a[aria-current="page"]').attr('href'), '/stats');

  const json = await (await app.request('/api/time-spent.json')).json() as {
    generatedAt: string;
    sources: Array<{ source: string; method: string; windows: Record<string, number> }>;
    total: Record<string, number>;
    measuredTotal: Record<string, number>;
  };
  const statsfmSpent = json.sources.find((entry) => entry.source === 'statsfm');
  assert.equal(statsfmSpent?.method, 'measured');
  assert.ok((statsfmSpent?.windows.last24h ?? 0) >= 3600);
  const simklSpent = json.sources.find((entry) => entry.source === 'simkl');
  assert.equal(simklSpent?.method, 'estimated');
  assert.equal(simklSpent?.windows.allTime, 1800);
  assert.ok(json.total.last24h > json.measuredTotal.last24h);
});

test.after(() => repository.close());

test('responses are compressed when the client accepts it', async () => {
  const plain = await app.request('/');
  assert.equal(plain.headers.get('content-encoding'), null);
  const gzipped = await app.request('/', { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(gzipped.headers.get('content-encoding'), 'gzip');
  assert.ok((await gzipped.arrayBuffer()).byteLength < (await plain.text()).length / 3);
  const png = await app.request('/favicon.png', { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(png.headers.get('content-encoding'), null, 'already-compressed images are left alone');
});

test('the Kitsu platform shows library shelves after sync and supports older snapshots', async () => {
  const snapshot: SourceSnapshot = {
    source: 'kitsu',
    profile: { id: 'sky', name: 'Sky', avatar: '', url: 'https://kitsu.app/users/sky' },
    stats: {},
    entries: [{
      source: 'kitsu', kind: 'anime', status: 'current', title: 'Recent title',
      image: '', activityAt: '2026-07-11T00:00:00Z', rating: null, extra: { progress: 2 },
    }],
    extra: {},
  };
  setCache('data:kitsu', snapshot);
  const legacy = await app.request('/platforms/kitsu');
  assert.equal(legacy.status, 200);
  assert.match(await legacy.text(), /<h2>Anime<\/h2>[\s\S]*Recent title/);

  const current: KitsuLibraryEntry = {
    id: '1', title: 'Recent title', image: '', thumbnail: '', url: 'https://kitsu.app/anime/recent-title',
    status: 'current', rating: null, progress: 2, total: 12, progressedAt: '2026-07-11T00:00:00Z', addedAt: null,
  };
  const planned = { ...current, id: '2', title: 'A & B', status: 'planned', progress: 0 };
  setCache('data:kitsu', { ...snapshot, extra: { library: { anime: [current], manga: [planned] } } });
  const $ = load(await (await app.request('/platforms/kitsu')).text());
  assert.equal($('.library-tile').attr('href'), current.url);
  assert.equal($('.kitsu-tile-meta').text(), '2/12 episodes');
  assert.equal($('#manga-library summary').text(), 'Plan to read · 1');
  assert.equal($('#manga-library details').attr('open'), undefined);
  assert.equal($('#manga-library tbody td').first().text(), 'A & B');
  assert.match($('.platform-main').text(), /Recent anime/);
  assert.match($('.about-copy').text(), /2 library entries/);
  assert.equal($('a[href="/api/kitsu.json"]').length, 1);
});

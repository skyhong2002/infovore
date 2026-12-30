import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { chartRecords, newResults, withStars } from './results.js';

const day = '2026-01-01';
const chart = { songTitle: 'Test', genre: 1, level: 4, record: { good: 52, ok: 11, bad: 4, highScore: 820000, stageCount: 6 } };
const confirmed = { day, title: 'Test', difficulty: 'oni', score: 820000, good: 52, ok: 11, bad: 4 };
test('baseline excludes older rows, count changes keep repeats without inventing judgements', () => {
  const batch = { fresh: [chart] };
  assert.deepEqual(newResults(batch, undefined, day), []);
  assert.deepEqual(chartRecords([chart]), [{ title: 'Test', difficulty: 'oni', genre: 1, score: 820000, plays: 6, good: 52, ok: 11, bad: 4 }]);
  assert.deepEqual(newResults(batch, undefined, day, [confirmed]), [
    { ...confirmed, genre: 1, stageCount: 6, dateBasis: 'confirmed', plays: 1 },
  ]);
  assert.deepEqual(newResults(batch, [chart], day), []);
  const updates = newResults(batch, [{ ...chart, record: { stageCount: 3 } }], day);
  assert.equal(updates[0].plays, 3);
  assert.equal(updates[0].dateBasis, 'observed');
  const song = { title: 'Test', courses: { oni: { level: 7 } } };
  assert.equal(withStars(updates, [song])[0].stars, 7);
  assert.equal(withStars(updates, [song, song])[0].stars, undefined);
  const other = { title: 'Test', courses: { oni: { level: 8, maxCombo: 67, isBranched: 0 } } };
  assert.equal(withStars(updates, [song, other])[0].stars, 8);
  assert.equal(withStars(updates, [other, other])[0].stars, undefined);
});

test('bundled ABTH parser syncs only safe fields, retries the same batch and stops on a different card', async () => {
  const state = {};
  const posts = [];
  const badges = [];
  let launch, click, badge, danRanks, rankings = true, archive = true, card = '000000000001';
  const event = { addListener() {} };
  const chrome = {
    runtime: { getURL: () => 'config', onInstalled: { addListener(fn) { launch = fn; } }, onStartup: event },
    action: { onClicked: { addListener(fn) { click = fn; } }, setBadgeText({ text }) { badge = text; badges.push(text); }, setTitle() {} },
    alarms: { create() {}, onAlarm: event },
    storage: { local: { get: () => state, set: obj => Object.assign(state, obj) } },
  };
  const fields = { good: 52, ok: 11, ng: 4, pound: 3, combo: 23, stage: 6, clear: 2, full_combo: 1, dondaful_combo: 0 };
  const html = `<div id="recentScoreList"><div class="scoreUser">
    <li class="songNameTitleScore"><h2 class="songNameFontjpop">Test</h2></li>
    <img class="levelIcon" src="icon_course02_4_640.png"><img class="crownIcon" src="crown_03_640.png">
    <div class="scoreScore">820,000点</div>
    ${'<div class="playDataArea option"></div>'.repeat(5)}
    ${Object.entries(fields).map(([field, n]) => `<div class="playDataArea"><img class="score_name" src="score_name_${field}_640.png"><div class="playDataScore">${n}回</div></div>`).join('')}
    </div></div>`;
  const fetch = async (url, options) => {
    if (url === 'config') return Response.json({ token: 'x'.repeat(32), confirmed: [confirmed], rankings, archive, danRanks });
    if (url.endsWith('mypage_top.php')) return new Response(`<div class="detail"><p>region</p><p>太鼓番：${card}</p></div><input id="_tckt" value="fake">`);
    if (url.endsWith('update_score.php')) return Response.json({ result: 0 });
    if (url.endsWith('history_recent_score.php')) return new Response(html);
    if (url.endsWith('dan_detail.php?dan=6')) {
      const counts = { good: 52, ok: 11, ng: 4, pound: 3, combo: 23, hit: 66 };
      return new Response(`<div class="head_update_day">スコア更新日時：2026/01/02 00:19:00</div>
        <span class="total_score_score">123456</span><div class="songLisrAreanamco"><span class="songName">Course song</span>
        <img src="level_icon_4_640.png"><div class="scoreDetailTable">
        ${Object.entries(counts).map(([field, value]) => `<div><img src="score_name_${field}_640.png">${value}回</div>`).join('')}
        </div></div><div class="songLisrArea"><span class="songName">Unplayed</span><img src="level_icon_4_640.png"></div>`);
    }
    if (url.includes('taiko.wiki')) return Response.json([]);
    assert.equal(url, 'https://infovore.skyhong.tw/api/ingest/taiko');
    posts.push(JSON.parse(options.body));
    return Response.json({ ok: posts.length !== 1 });
  };
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : ['2026-01-01T03:00:00Z'])); } }
  vm.runInNewContext(readFileSync('dist/worker.js', 'utf8'), {
    chrome, crypto, fetch, atob, URLSearchParams, TextEncoder, AbortSignal, Date: Clock, setTimeout, console,
  });
  await launch();
  assert.deepEqual(badges, ['…', '1', '…', 'SEND']);
  assert.equal(badge, 'SEND');
  assert.ok(state.pending);
  assert.equal(state.previous, undefined);
  const retry = state.pending;
  await click();
  assert.deepEqual(posts[0], posts[1]);
  assert.deepEqual(posts[0], { charts: chartRecords([chart]), results: [{ ...confirmed, genre: 1, stageCount: 6, dateBasis: 'confirmed', plays: 1 }] });
  assert.equal(badge, 'OK');
  assert.equal(state.archived, 'plays');
  await click();
  assert.deepEqual(posts[2], { results: [] });
  card = '000000000002';
  await click();
  assert.equal(badge, 'CARD');
  assert.equal(posts.length, 3);
  card = '000000000001';
  archive = 'false';
  state.pending = retry;
  await click();
  assert.deepEqual(posts[3], { results: posts[0].results });
  assert.equal(state.archived, false);
  await click();
  assert.deepEqual(posts[4], { results: [] });
  archive = true;
  await click();
  assert.deepEqual(posts[5], { results: [], charts: chartRecords([chart]) });
  danRanks = [6];
  await click();
  assert.deepEqual(posts[6], { results: [{ title: 'Course song', difficulty: 'oni', day, dateBasis: 'confirmed',
    plays: 1, dan: 6, courseScore: 123456, good: 52, ok: 11, bad: 4 }] });
  await click();
  assert.deepEqual(posts[7], { results: [] });
  // Upgrade a pre-ranking baseline on a quiet day, exactly once.
  state.archived = true;
  await click();
  assert.deepEqual(posts[8], { results: [], charts: chartRecords([chart]) });
  await click();
  assert.deepEqual(posts[9], { results: [] });
  state.pending = retry;
  rankings = false;
  await click();
  assert.equal('plays' in posts[10].charts[0], false);
});

test('artwork matches official titles and credits, rejects unrelated covers and only sends changes', async () => {
  const { matchArtwork, syncArtwork } = await import('./artwork.js');
  const artworkUrl100 = 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/jacket.jpg/100x100bb.jpg';
  const song = { title: '春！', titleEn: 'Spring', artists: ['Official Artist'] };
  const hit = { trackName: '春! - Spring', artistName: 'Official Artist', artworkUrl100 };
  const image = artworkUrl100.replace('100x100', '200x200');
  assert.equal(matchArtwork(song, [hit]), image);
  assert.equal(matchArtwork(song, [{ ...hit, artistName: 'Another Artist' }]), undefined);
  assert.equal(matchArtwork(song, [{ ...hit, trackName: '春！ (Cover)' }]), undefined);
  assert.equal(matchArtwork(song, [{ ...hit, artworkUrl100: 'https://unrelated.example/100x100bb.jpg' }]), undefined);
  const row = { title: song.title, difficulty: 'oni' };
  const local = { get: () => ({ songIds: { [JSON.stringify([row.title, row.difficulty])]: 1 },
    artwork: { 1: { image, retry: Date.now() + 60000 } } }) };
  const batches = [];
  const charts = [row, row];
  const request = async (url, options) => {
    if (url.endsWith('/api/taiko.json')) return Response.json({ data: { entries: [], extra: { charts } } });
    assert.equal(url, 'https://custom.example/api/ingest/taiko');
    batches.push(JSON.parse(options.body));
    return Response.json({ ok: true });
  };
  const refresh = () => syncArtwork(local, 'token', request, 'https://custom.example');
  await refresh();
  assert.equal(batches.length, 0);
  charts.pop();
  await refresh();
  row.image = image;
  await refresh();
  assert.deepEqual(batches, [{ results: [], artwork: [row] }]);
});

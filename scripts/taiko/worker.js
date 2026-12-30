import { parseRecentPlaysPage } from 'abth/hiroba-dom-parser/recent-plays-page';
import { parseRefreshToken } from 'abth/hiroba-dom-parser/refresh-token';
import { inMaintenance } from 'abth/hiroba-writes/maintenance';
import { readRecentPlays } from 'abth/recent-plays/read';
import { parse } from 'node-html-parser';
import { newResults, withStars } from './results.js';

const local = chrome.storage.local;
const origin = 'https://donderhiroba.jp';
const alarm = 'taiko';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const day = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const request = (url, options) => fetch(url, {
  redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(20000), ...options,
});
async function hiroba(path, options) {
  const response = await request(origin + path, { credentials: 'include', ...options });
  if (!response.ok) throw Error();
  return response.text();
}
async function account(html) {
  const line = parse(html).querySelectorAll('.detail p')[1]?.text ?? '';
  const id = line.match(/[：:]\s*(\d{12})\s*$/)?.[1];
  if (!id) throw Error();
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id)))).join('.');
}
async function badge(text, title) {
  await chrome.action.setBadgeText({ text });
  await chrome.action.setTitle({ title: 'Infovore · Taiko — ' + title });
}
let step;
async function sync() {
  step = 'CFG';
  const config = await (await fetch(chrome.runtime.getURL('config.json'))).json();
  if (!config.token || config.token.length < 32) throw Error();
  const { owner, previous, pending } = await local.get(['owner', 'previous', 'pending']);
  if (pending) return send(pending, config.token);
  if (inMaintenance(new Date())) return badge('Zz', 'Maintenance, will retry');
  step = 'AUTH';
  await badge('…', 'Checking Donder Hiroba');
  const top = await hiroba('/mypage_top.php');
  const current = await account(top);
  step = 'CARD';
  if (owner && current !== owner) throw Error();
  step = 'UP';
  const token = parseRefreshToken(top);
  if (!token.ok) throw Error();
  const answer = await hiroba('/ajax/update_score.php', {
    method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' },
    body: new URLSearchParams({ _tckt: token.value.reveal() }),
  });
  if (!['0', 0].includes(JSON.parse(answer).result)) throw Error();
  step = 'READ';
  const batch = await readRecentPlays({
    previous: previous ?? null,
    async fetchPage(page) {
      // A first walk can exceed the MV3 worker idle timeout. Reporting
      // progress via the action API keeps it active between page reads.
      await badge(String(page), 'Reading recent charts · page ' + page);
      if (page > 1) await wait(900);
      const suffix = page === 1 ? '' : '?page=' + page;
      return parseRecentPlaysPage(await hiroba('/history_recent_score.php' + suffix));
    },
  });
  if (!batch.ok) throw Error();
  step = 'CARD';
  if (current !== await account(await hiroba('/mypage_top.php'))) throw Error();
  let results = newResults(batch.value, previous, day(), config.confirmed);
  if (!previous && config.confirmed?.length && !results.length) throw Error();
  if (results.length) {
    // Only the public catalogue is fetched. No personal query or cookies.
    try {
      const songs = await (await request('https://taiko.wiki/api/v1/song/all')).json();
      results = withStars(results, songs);
    } catch { /* Missing stars are preferable to losing a chart. */ }
  }
  const next = { results, previous: batch.value.plays, owner: current };
  await local.set({ pending: next });
  await send(next, config.token);
}
async function send({ results, previous, owner }, token) {
  step = 'SEND';
  await badge('…', 'Sending records to Infovore');
  const response = await request('https://infovore.skyhong.tw/api/ingest/taiko', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ results }),
  });
  if (!response.ok || !(await response.json()).ok) throw Error();
  await local.set({ previous, owner, pending: null });
  await badge('OK', day() + ' · ' + results.length + ' new records · click to sync');
}
let running;
function run() {
  if (!running) running = sync().catch(() => badge(step, 'Sync paused at ' + step + ' · click to retry'))
    .finally(() => { running = null; });
  return running;
}
async function start() {
  await chrome.alarms.create(alarm, { periodInMinutes: 15 });
  await run();
}
chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(start);
chrome.alarms.onAlarm.addListener(event => { if (event.name === alarm) return run(); });
chrome.action.onClicked.addListener(run);

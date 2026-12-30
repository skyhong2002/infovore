import { request, synchronize } from './sync.js';

const local = chrome.storage.local;
const origin = 'https://donderhiroba.jp';
const alarm = 'taiko';
async function hiroba(path, options) {
  const response = await request(origin + path, { credentials: 'include', ...options });
  if (!response.ok) throw Error();
  return response.text();
}
async function badge(text, title) {
  await chrome.action.setBadgeText({ text });
  await chrome.action.setTitle({ title: 'Infovore · Taiko — ' + title + ' · click to sync' });
}
async function sync() {
  const config = await (await fetch(chrome.runtime.getURL('config.json'))).json();
  await synchronize({ config, local, hiroba, badge });
}
let running;
function run() {
  if (!running) running = sync().catch(() => badge('CFG', 'Check configuration'))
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

import { html, sourceLabel } from './pages.js';

// One vocabulary for "is this platform up to date", shared by Home, every
// platform page and /status, so the pages cannot disagree about what is wrong.
//   fresh     synced within its own threshold, last attempt fine
//   retrying  still within the threshold, but the last attempt failed
//   auth      the platform refused our key: waiting will not fix it
//   delayed   older than its threshold; the last good data is shown
//   never     nothing has ever arrived
export type SyncState = 'fresh' | 'retrying' | 'auth' | 'delayed' | 'never';
export interface SyncFacts { source: string; at: string | null; delayed: boolean; error: string | null }

// Read with a key of ours; the others are public pages, where a 403 is a block, not a bad key.
const KEYED_SOURCES = new Set(['simkl', 'hardcover', 'pocketlog']);

export function syncState({ source, at, delayed, error }: SyncFacts): SyncState {
  if (KEYED_SOURCES.has(source) && /\bHTTP (401|403)\b/.test(error ?? '')) return 'auth';
  if (!at) return 'never';
  if (delayed) return 'delayed';
  return error ? 'retrying' : 'fresh';
}

export const SYNC_LABEL: Record<SyncState, string> = {
  fresh: 'Fresh', retrying: 'Retrying', auth: 'Needs a new key', delayed: 'Delayed', never: 'Not synced yet',
};

// Sent by a phone or a Mac: the server cannot fetch these itself.
export const DEVICE_SOURCES: Record<string, string> = { health: 'the Infovore app on the phone', dayflow: 'the sync companion on the Mac', computai: 'the sync companion on the Mac' };

const names = (items: SyncFacts[]) => items.map((item) => sourceLabel(item.source)).join(', ');
const are = (items: SyncFacts[]) => items.length === 1 ? 'platform is' : 'platforms are';

// Plain sentences, worst first; empty when nothing needs attention.
export function syncProblems(facts: SyncFacts[]): string[] {
  const of = (...states: SyncState[]) => facts.filter((item) => states.includes(syncState(item)));
  const auth = of('auth'), delayed = of('delayed'), never = of('never');
  if (facts.length && never.length === facts.length) return ['No platform has synced yet.'];
  return [
    auth.length ? `${names(auth)} refused the saved key and ${auth.length === 1 ? 'needs' : 'need'} a new one.` : '',
    delayed.length ? `${delayed.length} ${are(delayed)} showing older data: ${names(delayed)}.` : '',
    never.length ? `${names(never)} ${never.length === 1 ? 'has' : 'have'} never synced.` : '',
  ].filter(Boolean);
}

// The banner on a platform's own page: how old the data is and what to do.
export function syncNotice(facts: SyncFacts, when: (iso: string) => string): string {
  const state = syncState(facts);
  if (state === 'fresh' || state === 'never') return '';
  const from = DEVICE_SOURCES[facts.source];
  const age = facts.at ? `<strong>This data is from ${html(when(facts.at))}.</strong>` : '';
  const reason = state === 'auth' ? `${html(sourceLabel(facts.source))} refused the saved key. Replace it on the server to sync.`
    : state === 'retrying' ? 'The last attempt to refresh failed. It is tried again on the next run.'
    : from ? `Nothing newer has arrived from ${from}. Open it and check that it is syncing.`
    : 'Newer syncs have failed. It is tried again on every run.';
  return `<div class="notice" role="note">${NOTICE_ICON}<span>${age} ${reason}</span>${state === 'auth' || from ? `<a href="${fixLink(facts.source)}">How to fix ↗</a>` : ''}<a href="/status">Sync status</a></div>`;
}

// Where each fix is described. The guide lives with the code; the key itself
// is only ever set on the server.
const GUIDE = 'https://github.com/skyhong2002/infovore';
export function fixLink(source: string): string {
  return ({ health: `${GUIDE}/tree/main/android`, dayflow: `${GUIDE}/blob/main/scripts/DAYFLOW.md`, computai: `${GUIDE}/blob/main/scripts/COMPUTAI.md`, pocketlog: `${GUIDE}#phone-activity` } as Record<string, string>)[source] ?? `${GUIDE}#sources`;
}

// Keep the last successful sync distinct from the latest attempt.
export function syncHeadline(facts: SyncFacts[], when: (iso: string) => string): string {
  const old = facts.filter((item) => item.at && item.delayed);
  // A refused key with recent data: nothing is old yet, but nothing new will come.
  const stopped = facts.filter((item) => item.at && !item.delayed && syncState(item) === 'auth');
  const retrying = facts.filter((item) => syncState(item) === 'retrying');
  const never = facts.filter((item) => !item.at);
  if (never.length === facts.length) return '';
  const list = (parts: string[]) => parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
  return [stopped.length ? `${list(stopped.map((item) => sourceLabel(item.source)))} cannot refresh, so ${stopped.length === 1 ? 'its' : 'their'} numbers will fall behind.` : '',
    retrying.length ? `The last refresh failed for ${list(retrying.map((item) => sourceLabel(item.source)))}.` : '',
    old.length ? `${list(old.map((item) => `${sourceLabel(item.source)} is from ${when(item.at!)}`))}.` : '',
    never.length ? `${list(never.map((item) => sourceLabel(item.source)))} ${never.length === 1 ? 'has' : 'have'} no data yet.` : ''].filter(Boolean).join(' ');
}
export const NOTICE_ICON = '<svg class="icon notice-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 2.8 19.5h18.4zM12 10v4.5M12 17.2v.1"/></svg>';

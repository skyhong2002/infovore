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

export function syncState({ at, delayed, error }: Omit<SyncFacts, 'source'>): SyncState {
  if (!at) return 'never';
  if (/\b(401|403)\b/.test(error ?? '')) return 'auth';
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
  const age = `<strong>This data is from ${html(when(facts.at!))}.</strong>`;
  const reason = state === 'auth' ? `${html(sourceLabel(facts.source))} refused the saved key, so nothing newer will arrive until it is replaced.`
    : state === 'retrying' ? 'The last attempt to refresh failed. It is tried again on the next run.'
    : from ? `Nothing newer has arrived from ${from}. Open it and check that it is syncing.`
    : 'Newer syncs have failed. It is tried again on every run.';
  return `<div class="notice" role="note"><span>${age} ${reason}</span><a href="/status">See sync status</a></div>`;
}

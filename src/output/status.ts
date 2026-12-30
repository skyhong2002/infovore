import { SYNC_LABEL, syncProblems, fixLink, syncState, type SyncFacts, type SyncState } from './sync-state.js';
import { html, platformLogo, platformPath, shell, sourceLabel } from './pages.js';
import { syncAge } from './home.js';
import { dateFormat } from '../data/time.js';

// Upstream messages can contain profile URLs, query parameters or account names.
// Only the structured timing format from summaryFailure is safe to pass through.
const summaryTiming = /^(youtube: summary range=(?:28d|all) (?:timed out|failed) waiting for (?:headers|body) after \d{1,10}ms) \((TimeoutError|TypeError|Error|SyntaxError|AbortError)(?:\/(\w+))?\)$/;
const networkCodes = new Set(['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'UND_ERR_SOCKET']);
export function publicError(error: string | null | undefined): string | null {
  if (!error) return null;
  // UrTube joins failures from two independent summary requests.
  return error.split(/; (?=youtube: )/, error.startsWith('youtube: ') ? 2 : 1).map((part) => {
    const timing = summaryTiming.exec(part);
    if (timing) {
      const [, message, name, code] = timing;
      return `${message} (${name}${networkCodes.has(code) ? '/' + code : ''})`;
    }
    if (part.startsWith('youtube: urtube has no public dashboard for ')) return 'HTTP 404';
    const http = /^(?:[\w.]+: |PocketLog )?(HTTP [1-5]\d\d)\b/.exec(part);
    if (http) return http[1];
    return /timed? ?out|deadline/i.test(part) ? 'Sync timed out' : 'Sync failed';
  }).join('; ');
}

// These sources are pushed by devices, so the server only knows the last
// successful push; a failing device shows up here as "Delayed" once stale.
const PUSHED_SOURCES = new Set(['health', 'dayflow', 'computai', 'taiko']);

// delayAfterHours: after how long without a successful sync the source counts
// as delayed (shorter for device-pushed Health); `delayed` is that verdict.
export interface StatusSource {
  source: string; lastFetched: string | null; error: string | null; json: string;
  delayed?: boolean; delayAfterHours?: number;
}
export interface StatusView {
  ownerName: string;
  maxSourceAgeHours: number;
  intervalMinutes: number;
  nextScheduledAt: string | null;
  running: string[];
  sources: StatusSource[];
  now?: Date;
}

function errorSummary(error: string): string {
  const http = /HTTP (\d{3})/.exec(error);
  if (http) return `Last attempt failed (HTTP ${http[1]})`;
  if (/timed? ?out|deadline/i.test(error)) return 'Last attempt timed out';
  return 'Last attempt failed';
}

// A readable version of /status for people; /status.json keeps the machine view.
export function statusPage(view: StatusView): string {
  const now = view.now ?? new Date();
  const absolute = (iso: string) => `${dateFormat('en', { timeZone: 'Asia/Taipei', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))} GMT+8`;
  const limit = (source: StatusSource) => source.delayAfterHours ?? view.maxSourceAgeHours;
  const isStale = (source: StatusSource) => {
    const age = source.lastFetched ? now.getTime() - Date.parse(source.lastFetched) : null;
    return age === null || age > limit(source) * 3_600_000;
  };
  const facts = view.sources.map((source): SyncFacts => ({ source: source.source, at: source.lastFetched, delayed: isStale(source), error: source.error }));
  const stateOf = (source: StatusSource) => syncState({ source: source.source, at: source.lastFetched, delayed: isStale(source), error: source.error });
  // What needs attention first; the rest keeps its order.
  const RANK: Record<SyncState, number> = { auth: 0, delayed: 1, never: 2, retrying: 3, fresh: 4 };
  const rows = [...view.sources].sort((a, b) => RANK[stateOf(a)] - RANK[stateOf(b)]).map((source) => {
    const kind = stateOf(source);
    const pushed = PUSHED_SOURCES.has(source.source);
    const state = SYNC_LABEL[kind];
    const tone = ({ fresh: 'ok', retrying: 'warn', delayed: 'warn', auth: 'bad', never: 'idle' } as const)[kind];
    const fix = kind === 'auth' || (kind === 'delayed' && pushed) || kind === 'never' ? ` <a href="${fixLink(source.source)}">${kind === 'never' ? 'How to set it up' : 'How to fix'} ↗</a>` : '';
    const icon = kind === 'fresh' ? '✓' : kind === 'retrying' ? '↻' : kind === 'never' ? '–' : '!';
    const running = view.running.includes(source.source) ? '<span class="status-running">syncing now</span>' : '';
    const detail = kind === 'auth' ? `${errorSummary(source.error!)}. Waiting will not fix it: the saved key has to be replaced on the server.`
      : kind === 'delayed' ? `${source.error ? `${errorSummary(source.error)}. ` : ''}Older than ${limit(source)} h, showing the last good data${pushed ? '. Pushed from a device: check that the device app is running and syncing.' : ''}`
      : kind === 'never' ? pushed ? 'Waiting for the first push from the device.' : source.error ? errorSummary(source.error) : 'Waiting for the first refresh.'
      : source.error ? `${errorSummary(source.error)}. It tries again on the next run`
      : pushed ? 'Pushed from a device' : '';
    // On phones the column headers are hidden and each row is a card, so every cell carries its
    // column's name: visible for the time, note and data, read-only for the state chip.
    const label = (name: string) => `<span class="status-label">${name}</span>`;
    return `<tr><th scope="row"><a href="${platformPath(source.source)}"><img src="${platformLogo(source.source)}" alt="" width="28" height="28">${html(sourceLabel(source.source))}</a></th>
      <td>${label('State')}<span class="status-chip ${tone}"><i aria-hidden="true">${icon}</i>${state}</span>${running}</td>
      <td>${label('Last successful sync')}${source.lastFetched ? `<time datetime="${html(source.lastFetched)}">${html(syncAge(source.lastFetched, now))}</time><span class="status-abs">${html(absolute(source.lastFetched))}</span>` : '—'}</td>
      <td>${label('Note')}${detail ? `${html(detail)}${fix}` : '<span class="status-quiet">—</span>'}</td>
      <td>${label('Data')}<a href="${html(source.json)}">JSON</a></td></tr>`;
  }).join('');
  // Sources with their own delay threshold (device-pushed ones), named in the note.
  const shorter = view.sources.filter((source) => limit(source) !== view.maxSourceAgeHours)
    .map((source) => `${sourceLabel(source.source)} after ${limit(source)} hours`);
  const problems = syncProblems(facts);
  const retrying = view.sources.filter((source) => stateOf(source) === 'retrying').length;
  const summary = !view.sources.length ? 'No platform is configured.'
    : problems.length ? problems.join(' ')
    : retrying ? `${retrying === 1 ? 'One platform is' : `${retrying} platforms are`} retrying after a failed attempt.` : 'All platforms synced recently.';
  const intro = `<section class="page-intro"><div><h1>Sync status</h1><p class="status-summary ${problems.length ? 'bad' : retrying ? 'warn' : 'ok'}">${html(summary)}</p>
    <p>The main collector runs every ${view.intervalMinutes} minutes${view.running.length ? '. A refresh is running now' : view.nextScheduledAt ? `, next ${html(syncAgeFuture(view.nextScheduledAt, now))}` : ''}. ${view.sources.some((s) => s.source === 'pocketlog') ? 'PocketLog follows its own schedule. ' : ''}Health, Dayflow and AI agents arrive when their devices sync. Places and hand-logged events have no sync of their own, so they are not listed.</p></div></section>`;
  const table = `<div class="time-table-wrap" tabindex="0" role="region" aria-label="Sync status by platform"><table class="time-table status-table"><thead><tr><th scope="col">Platform</th><th scope="col">State</th><th scope="col">Last successful sync</th><th scope="col">Note</th><th scope="col">Data</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="feed-note">“Delayed” means the platform has not synced for over ${view.maxSourceAgeHours} hours${shorter.length ? html(` (device-pushed: ${shorter.join(', ')})`) : ''}. A platform with no new activity can still be fresh. Error details stay on the server. Health, Dayflow and AI agents are pushed by devices, so their failures are reported on the device and appear here only as a delay.</p>
    <p class="feed-note"><a href="/status.json">Machine-readable status</a> · <a href="/healthz">Health check</a></p>`;
  const styles = '.status-table th,.status-table td{text-align:left!important;vertical-align:top;white-space:normal}.status-table th[scope=row] a,.status-table td a{display:inline-block;padding:4px 0}.status-table th[scope=row] a{color:var(--text);font-weight:700;text-decoration:none}.status-table th:nth-child(1){width:150px}.status-table th:nth-child(2){width:170px}.status-table th:nth-child(3){width:190px}.status-table th:last-child{width:70px}.status-table td:nth-child(3){white-space:nowrap}.status-summary{font-weight:700}.page-intro .status-summary{color:var(--text);margin-bottom:6px}.status-table th[scope=row] a{align-items:center;display:inline-flex;gap:10px}.status-table th img{border-radius:7px;object-fit:contain}.status-running{color:var(--quiet);display:block;font-size:13px;margin-top:3px}.status-chip{align-items:center;border-radius:999px;display:inline-flex;font-size:13.5px;font-weight:700;gap:6px;padding:3px 11px;white-space:nowrap}.status-chip i{font-style:normal}.status-chip.ok{background:color-mix(in srgb,var(--ok) 16%,transparent);color:var(--ok)}.status-chip.warn{background:color-mix(in srgb,var(--warn) 18%,transparent);color:var(--warn)}.status-chip.bad{background:var(--danger);color:#fff}.status-chip.idle{background:var(--surface-raised);color:var(--muted)}.status-abs{color:var(--quiet);display:block;font-size:12.5px}.status-quiet{color:var(--quiet)}.status-table tbody th{background:none;color:var(--text);font-size:14px;letter-spacing:0;text-transform:none}.status-label{display:none}@media(max-width:640px){.status-label{color:var(--quiet);display:block;font-size:13px;font-weight:700;letter-spacing:.04em}.status-table td:nth-child(2) .status-label{clip:rect(0 0 0 0);clip-path:inset(50%);height:1px;overflow:hidden;position:absolute;white-space:nowrap;width:1px}.status-table thead{display:none}.status-table tr{border-top:1px solid var(--line);display:grid;gap:4px 12px;grid-template-columns:minmax(0,1fr) auto;padding:12px 16px}.status-table tbody tr:first-child{border-top:0}.status-table tbody th,.status-table td{border:0;padding:0!important}.status-table td:nth-child(2){text-align:right!important}.status-table td:nth-child(4){grid-column:1/-1;order:5}.status-table td:nth-child(4):has(.status-quiet){display:none}.status-table td:last-child{align-self:end;text-align:right!important}.status-table td:last-child .status-label{clip:rect(0 0 0 0);clip-path:inset(50%);height:1px;overflow:hidden;position:absolute;width:1px}.status-abs{display:inline;margin-left:6px}}';
  return shell(`${view.ownerName} · sync status`, intro + table, 'api', styles, { path: '/status' });
}

function syncAgeFuture(iso: string, now: Date): string {
  const minutes = Math.round((Date.parse(iso) - now.getTime()) / 60_000);
  if (!Number.isFinite(minutes)) return '';
  if (minutes <= 1) return 'in a minute';
  return minutes < 60 ? `in ${minutes} min` : `in ${Math.round(minutes / 60)} h`;
}

// One shape for every dead end: what happened, then the ways on.
export function problemPage(ownerName: string, title: string, message: string, links: Array<{ href: string; label: string; note: string }>, active: 'api' | 'profile' = 'api'): string {
  const body = `<section class="page-intro"><div><h1>${html(title)}</h1><p>${message}</p></div></section>
    <ul class="way-on">${links.map((link) => `<li><a href="${html(link.href)}"><strong>${html(link.label)}</strong><span>${html(link.note)}</span></a></li>`).join('')}</ul>`;
  return shell(`${ownerName} · ${title.toLowerCase()}`, body, active, '', { noindex: true });
}

export function notFoundPage(ownerName: string, path: string): string {
  return problemPage(ownerName, 'Nothing here', `There is no page at <code>${html(path.slice(0, 120))}</code>. It may have moved, or the link may be mistyped.`, [
    { href: '/search', label: 'Search the archive', note: 'Find a title, artist, channel or venue' },
    { href: '/now', label: 'See what is happening now', note: 'In progress, coming up and just happened' },
    { href: '/', label: 'Go to the home page', note: 'Time, platforms and the last seven days' },
  ]);
}

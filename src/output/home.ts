import { coverageSources, platformColors } from './rhythm.js';
import type { PlatformOverview } from './overview.js';
import { recordedCoverage, type CoverageDay } from '../data/coverage.js';
import type { DailyTimeSeries, TimeMethod, TimeSpentSummary, TimeWindows } from '../data/database.js';
import type { CloudTerm } from './cloud.js';
import { dayflowDay, type DayflowSnapshot } from '../dayflow/types.js';
import { taipeiDay, dateFormat } from '../data/time.js';
import type { Activity } from '../data/types.js';
import { html, info, platformLogo, platformPath, shell, sourceLabel, sparkline, timeAmount } from './pages.js';
import { posterShelf } from './log.js';
import { NOTICE_ICON, SYNC_LABEL, syncHeadline, syncState, type SyncFacts } from './sync-state.js';
import { activityMeta } from './activity-meta.js';

export interface HomepageData {
  ownerName: string;
  avatar: string;
  lastUpdated: string | null;
  allActivities: Activity[];
  recentActivities: Activity[];
  platformOverviews?: PlatformOverview[];
  timeSpent: TimeSpentSummary | null;
  publicActivityCount: number;
  connectedSources: number;
  coverage?: CoverageDay[];
  // Fraction of the last 28 days with any recording, overlaps counted once.
  recordedShare?: number | null;
  dayflow?: DayflowSnapshot | null;
  // PocketLog phone activity, in the same shape as Dayflow.
  pocketlog?: DayflowSnapshot | null;
  healthSleepTime?: TimeWindows | null;
  agentTime?: TimeWindows | null;
  // Seconds per day for the last 28 days per source, for trends.
  daily?: DailyTimeSeries | null;
  // Public entries first collected in the last 7 days and the 7 before.
  recentEntryCount?: number;
  cloudTerms?: CloudTerm[] | null;
  // Items in progress right now, by the same rule as the Now page.
  inProgress?: Activity[] | null;
}

const homeStyles = `
.home-head{align-items:center;display:grid;gap:14px 20px;grid-template-columns:auto minmax(0,1fr) auto;margin-bottom:28px}
.home-avatar,.home-avatar-placeholder{background:var(--surface-raised);border-radius:50%;display:block;height:72px;object-fit:cover;width:72px}
.home-avatar-placeholder{align-items:center;color:var(--accent);display:flex;font-family:var(--display);font-size:42px;justify-content:center}
.home-head h1{font-family:var(--display);font-size:clamp(42px,5vw,58px);font-weight:400;letter-spacing:-.02em;line-height:1;margin:0 0 6px}
.home-head p{color:var(--muted);font-size:16.5px;margin:0}
.home-fresh{align-items:center;display:flex;flex-wrap:wrap;gap:0 10px;margin-top:4px!important}.home-head .home-fresh,.home-fresh time{color:var(--quiet);font-size:14.5px}.home-fresh a{align-items:center;color:var(--ok);display:inline-flex;font-weight:600;gap:7px;min-height:28px;text-decoration:none}.home-fresh a:hover{text-decoration:underline}.home-fresh i{background:var(--ok);border-radius:50%;height:8px;width:8px}
.home-links{display:flex;gap:4px}.home-links a{border-radius:999px;color:var(--muted);display:inline-flex;align-items:center;font-size:15px;min-height:44px;padding:6px 12px;text-decoration:none}.home-links a:hover{background:var(--surface-raised);color:var(--text)}
.home-metric-grid{border-block:1px solid var(--line);display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin-top:48px}
.home-metric{padding:18px 24px}.home-metric:first-child{padding-left:0}.home-metric+.home-metric{border-left:1px solid var(--line)}
.home-metric-head{align-items:center;display:flex}.home-metric-label{color:var(--muted);font-size:15px;font-weight:600}
.home-metric-row{align-items:center;display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:4px}
.home-metric-value{color:var(--text);font-size:34px;font-variant-numeric:tabular-nums;letter-spacing:-.03em;line-height:1.1}
.home-metric-note{color:var(--quiet);display:block;font-size:14px;margin-top:4px}
.home-coverage-axis,.home-coverage-day{display:grid;gap:14px;grid-template-columns:86px minmax(0,1fr) 54px}.home-coverage-axis{color:var(--quiet);font-size:13px;font-variant-numeric:tabular-nums;margin-bottom:6px}.home-coverage-hours{display:flex;justify-content:space-between}
.home-coverage-day{align-items:center;padding:5px 0}.home-coverage-label{display:contents}.home-coverage-label time{color:var(--text);font-size:14.5px;font-weight:600;grid-column:1;grid-row:1}.home-coverage-label time small{color:var(--quiet);font-size:13px;font-weight:400;margin-left:5px}.home-coverage-label span{color:var(--muted);font-size:14.5px;font-variant-numeric:tabular-nums;grid-column:3;grid-row:1;text-align:right}
.home-coverage-track{background:linear-gradient(to right,transparent calc(25% - 1px),var(--line-strong) calc(25% - 1px) 25%,transparent 25% calc(50% - 1px),var(--line-strong) calc(50% - 1px) 50%,transparent 50% calc(75% - 1px),var(--line-strong) calc(75% - 1px) 75%,transparent 75%),var(--surface-raised);border-radius:6px;grid-column:2;grid-row:1;min-height:20px;overflow:hidden;padding:3px 0}
.home-coverage-lane{height:7px;margin:1px 0;position:relative}.home-coverage-lane span{border-radius:2px;height:100%;min-width:2px;position:absolute;top:0}
.home-rhythm-legend{color:var(--muted);display:flex;flex-wrap:wrap;font-size:14px;gap:4px 16px;margin-top:12px;padding-left:100px}.home-rhythm-legend i,.home-time-label i{border-radius:3px;display:inline-block;flex:none;height:10px;margin-right:7px;width:10px}
.home-time-list{column-gap:48px;display:grid;grid-auto-columns:minmax(0,1fr);grid-auto-flow:column;grid-template-rows:repeat(var(--rows),auto)}
.home-time-row{align-items:center;border-top:1px solid var(--line);color:inherit;display:grid;gap:12px;grid-template-columns:minmax(0,1fr) 44px 66px;min-height:46px;text-decoration:none}
.home-time-label{align-items:center;color:var(--text);display:flex;font-size:15px;min-width:0}.home-time-row:hover .home-time-label{color:var(--accent);text-decoration:underline}
.home-time-share{color:var(--quiet);font-size:14px;font-variant-numeric:tabular-nums;text-align:right}.home-time-value{font-size:15px;font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
.share-track{height:18px;margin-bottom:12px}
.home-platform-scroller{display:grid;gap:0 40px;grid-template-columns:repeat(2,minmax(0,1fr))}
.home-platform-tile{align-items:start;border-top:1px solid var(--line);color:inherit;display:grid;gap:4px 14px;grid-template-columns:44px minmax(0,1fr);padding:16px 0;text-decoration:none}
.home-platform-tile>img{border-radius:11px;height:44px;object-fit:contain;width:44px}.home-platform-tile>img[src="/logos/healthconnect.png"]{background:#fff;border:1px solid var(--line);padding:6px}
.home-platform-copy{min-width:0}.home-platform-source{align-items:baseline;color:var(--muted);display:flex;flex-wrap:wrap;font-size:14px;gap:0 10px;justify-content:space-between}
.home-platform-title{color:var(--text);display:block;font-size:16.5px;font-weight:700;line-height:1.3;overflow-wrap:anywhere}.home-platform-tile:hover .home-platform-title{color:var(--accent);text-decoration:underline}
.home-platform-meta{color:var(--muted);display:block;font-size:14.5px;line-height:1.45}
.home-platform-sync{color:var(--quiet);font-size:13px;font-weight:400}.home-platform-sync.warn{color:var(--warn);font-weight:600}
.home-recent-item{color:var(--muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;font-size:14.5px;line-height:1.45;margin-top:2px;overflow:hidden}.home-recent-item time{color:var(--quiet);font-variant-numeric:tabular-nums}.home-recent-title{margin:0 2px 0 4px}.home-recent-title{color:var(--text);font-weight:600}
.cloud-more{display:contents}
.today{border-block:1px solid var(--line);padding:18px 0 16px}.today .section-heading{margin-bottom:8px}.today .section-heading>div{align-items:baseline;gap:0 10px}.today-date{color:var(--muted);font-size:15.5px}
.today-facts{display:grid;gap:10px 28px;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));list-style:none;margin:0;padding:0}.today-facts a{color:inherit;display:block;padding:4px 0;text-decoration:none}.today-facts strong{display:block;font-family:var(--display);font-size:44px;font-variant-numeric:tabular-nums;font-weight:400;letter-spacing:-.02em;line-height:1.05}.today-facts span{color:var(--muted);font-size:15px}.today-facts .late strong{color:var(--quiet)}.today-facts small{color:var(--warn);display:block;font-size:13px;font-weight:600;white-space:nowrap}.today-facts a:hover span{color:var(--accent);text-decoration:underline}
.today-latest{color:var(--muted);font-size:15px;margin:10px 0 0}.today-latest strong{color:var(--text)}.today+.content-section{margin-top:40px}
.start{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);max-width:780px;padding:26px 30px}.start h2{font-size:22px;margin:0 0 4px}.start p{color:var(--muted);margin:0}.start ol{margin:14px 0 0;padding-left:22px}.start li{padding:7px 0 7px 6px}.start li a{white-space:nowrap}.waiting{display:grid;gap:14px 24px;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));list-style:none;margin:0;padding:0}.waiting li{align-items:center;color:var(--muted);display:flex;gap:10px}.waiting img{border-radius:8px;object-fit:contain}
@media(max-width:900px){.home-platform-scroller{grid-template-columns:minmax(0,1fr)}}@media(max-width:620px){.home-time-list{grid-auto-flow:row}}
@media(max-width:620px){.home-head{align-items:start;gap:4px 14px;grid-template-columns:auto minmax(0,1fr);margin-bottom:22px}.home-avatar,.home-avatar-placeholder{height:56px;width:56px}.home-links,.home-fresh time{display:none}.home-head p{font-size:15px;line-height:1.4}.home-head{align-items:center!important}.today{padding:14px 0}.today-facts{gap:8px 14px;grid-template-columns:repeat(3,minmax(0,1fr))}.today-facts strong{font-size:33px}.today-facts span{font-size:14px}#in-progress .shelf>li:nth-child(n+4){display:none}.home-metric-grid{grid-template-columns:repeat(3,auto);margin-top:36px}.home-metric{padding:14px 12px}.home-metric:last-child{padding-right:0}.home-metric-label{font-size:14px}.home-metric-value{font-size:25px}.home-metric-note{font-size:13px}.home-metric .spark,.home-metric .info{display:none}.home-metric-row{margin-top:2px}
.home-coverage-axis,.home-coverage-day{gap:8px;grid-template-columns:34px minmax(0,1fr) 44px}.home-coverage-label time small{display:none}.home-coverage-label time,.home-coverage-label span{font-size:13.5px}.home-rhythm-legend{padding-left:0}.cloud-more,.home-platform-meta,.home-recent-item{display:none}.home-platform-tile{align-items:center;grid-template-columns:36px minmax(0,1fr);padding:10px 0}.home-platform-tile>img{height:36px;width:36px}.home-platform-title{font-size:15.5px}}
`;

const TAIPEI = 'Asia/Taipei';
const shortWeekday = dateFormat('en', { timeZone: TAIPEI, weekday: 'short' });
const monthDay = dateFormat('en', { timeZone: TAIPEI, month: 'short', day: 'numeric' });
const todayFormat = dateFormat('en', { timeZone: TAIPEI, weekday: 'long', month: 'long', day: 'numeric' });
const clock = dateFormat('en-GB', { timeZone: TAIPEI, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

// "today 19:57", "yesterday 21:30", "Dec 16": when the newest item happened.
function latestWhen(activity: Activity, now = new Date()): string {
  const raw = activity.occurredAt ?? activity.firstSeenAt;
  const at = new Date(raw);
  if (activity.occurredAtPrecision === 'label' || Number.isNaN(at.getTime())) return html(raw);
  const day = taipeiDay(at);
  const yesterday = taipeiDay(new Date(+now - 86_400_000));
  const label = day === taipeiDay(now) ? 'Today' : day === yesterday ? 'Yesterday' : monthDay.format(at);
  return `<time datetime="${html(at.toISOString())}">${label}${activity.occurredAtPrecision === 'exact' && (label === 'Today' || label === 'Yesterday') ? ` ${clock.format(at)}` : ''}</time>`;
}

function shareLabel(share: number | null | undefined): string {
  return share ? `${Math.round(share * 100)}%` : '—';
}

// The platform list follows the same 28 days as the recorded-time share and
// falls back to lifetime totals until two platforms have recent time.
function homeTimeWindow(timeSpent: TimeSpentSummary | null): { key: 'last28d' | 'allTime'; label: string } {
  const recentSources = timeSpent?.sources.filter((entry) => entry.windows.last28d > 0).length ?? 0;
  return recentSources >= 2 ? { key: 'last28d', label: 'in the last 28 days' } : { key: 'allTime', label: 'all time' };
}

function last28Days(): string {
  return new Date(Date.parse(`${dayflowDay()}T00:00:00Z`) - 27 * 86_400_000).toISOString().slice(0, 10);
}



function profileAvatar(data: HomepageData): string {
  if (data.avatar) return `<img class="home-avatar" src="${html(data.avatar)}" alt="" loading="eager">`;
  return `<span class="home-avatar-placeholder" aria-hidden="true">${html(data.ownerName.slice(0, 1).toUpperCase())}</span>`;
}

function syncLine(item: PlatformOverview): string {
  const sync = item.sync;
  if (!sync) return '';
  const state = syncState({ source: item.source, at: sync.at, delayed: sync.state === 'stale', error: sync.error ?? null });
  const when = sync.at ? `<time datetime="${html(sync.at)}">${html(syncAge(sync.at))}</time>` : '';
  if (state === 'fresh') return `<span class="home-platform-sync">Synced ${when}</span>`;
  const label = state === 'delayed' ? (sync.error ? 'Sync delayed · refresh failed' : 'Sync delayed')
    : state === 'never' && sync.error ? 'First sync failed' : SYNC_LABEL[state];
  return `<span class="home-platform-sync warn">${label}${when ? ` · last good data ${when}` : ''}</span>`;
}

// "just now", "35 min ago", "5 h ago", "3 days ago": how long since the source synced.
export function syncAge(iso: string, now = new Date()): string {
  const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60_000));
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 2) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hoursAgo = Math.round(minutes / 60);
  if (hoursAgo < 48) return `${hoursAgo} h ago`;
  return `${Math.round(hoursAgo / 24)} days ago`;
}

// One entry per platform: what it adds up to, then the newest thing on it.
function overviewTile(item: PlatformOverview, latest: Activity | undefined): string {
  // "Reading: X" above and X again below would say it twice.
  const newest = latest && !item.title.includes(latest.title)
    ? `<span class="home-recent-item">${latestWhen(latest)} <span class="home-recent-title">${html(latest.title)}</span> <span class="home-recent-meta">${activityMeta(latest)}</span></span>` : '';
  return `<a class="home-platform-tile" href="${platformPath(item.source)}">
    <img src="${platformLogo(item.source)}" alt="" width="44" height="44" loading="lazy">
    <span class="home-platform-copy"><span class="home-platform-source">${html(sourceLabel(item.source))}${syncLine(item)}</span><span class="home-platform-title">${html(item.title)}</span><span class="home-platform-meta">${html(item.detail)}</span>${newest}</span>
  </a>`;
}

function metric(label: string, value: string, note: string, options: { tip?: string; series?: number[]; change?: string } = {}): string {
  return `<div class="home-metric"><span class="home-metric-head"><span class="home-metric-label">${html(label)}</span>${options.tip ? info(options.tip) : ''}</span><div class="home-metric-row"><strong class="home-metric-value">${html(value)}</strong>${options.series ? sparkline(options.series, { width: 104, height: 28, label: `${label} · last 28 days` }) : ''}</div><span class="home-metric-note">${html(note)}${options.change ? ` ${options.change}` : ''}</span></div>`;
}

// Public activities per Taipei day over the last 28 days, oldest first.
function dailyActivityCounts(activities: Activity[], days: string[]): number[] {
  const index = new Map(days.map((day, position) => [day, position]));
  const counts = new Array<number>(days.length).fill(0);
  for (const activity of activities) {
    const raw = activity.occurredAt ?? activity.firstSeenAt;
    const parsed = new Date(raw);
    const day = Number.isNaN(parsed.getTime()) ? raw?.slice(0, 10) : taipeiDay(parsed);
    const position = index.get(day);
    if (position !== undefined) counts[position] += 1;
  }
  return counts;
}

// Text word cloud of the last 28 days, sized by attention and linked to search.
function cloudSection(terms: CloudTerm[]): string {
  if (!terms.length) return '';
  const max = Math.max(...terms.map((term) => term.weight), 1);
  const min = Math.min(...terms.map((term) => term.weight));
  const ranked = [...terms].sort((a, b) => b.weight - a.weight);
  const hot = new Set(ranked.slice(0, 8).map((term) => term.label));
  // Spread the biggest words through the middle instead of stacking them first.
  const ordered: CloudTerm[] = [];
  ranked.forEach((term, index) => (index % 2 ? ordered.push(term) : ordered.unshift(term)));
  const lesser = new Set(ranked.slice(26).map((term) => term.label));
  const items = ordered.map((term) => {
    const scale = max > min ? (term.weight - min) / (max - min) : 0.5;
    const size = Math.round(15 + Math.sqrt(scale) * 21);
    const cls = hot.has(term.label) ? 'hot' : '';
    // Phones keep the 26 heaviest words; the rest stay one tap away on the share card.
    const wrap = (link: string) => lesser.has(term.label) ? `<span class="cloud-more">${link}</span>` : link;
    return wrap(`<a class="${cls}" href="/search?q=${encodeURIComponent(term.label)}" style="--s:${size}px" title="${html(sourceLabel(term.source))} · ${html(term.kind)} · ${term.count} ${term.count === 1 ? 'time' : 'times'}">${html(term.label)}</a>`);
  }).join('');
  return `<section class="content-section"><div class="section-heading"><div><h2>On repeat</h2>${info('Artists, games, channels, books and work topics from the last 28 days, sized by attention; the eight biggest are blue. Select a word to search.')}</div><a href="/cards#word-cloud">Share card →</a></div><div class="cloud">${items}</div></section>`;
}

interface TimeEntry { source: string; method: TimeMethod; windows: { last28d: number; allTime: number } }

function timeLabel(source: string): string {
  return source === 'dayflow' ? 'Dayflow · active' : source === 'pocketlog' ? 'Phone · active' : source === 'health-sleep' ? 'Health · sleep' : source === 'health' ? 'Health · exercise' : source === 'computai' ? 'AI agents · working' : sourceLabel(source);
}

function timeEntries(window: { key: 'last28d' | 'allTime' }, timeSpent: TimeSpentSummary | null, sleepTime?: TimeWindows | null, dayflow?: DayflowSnapshot | null, agentTime?: TimeWindows | null, pocketlog?: DayflowSnapshot | null): { entries: TimeEntry[]; computerSeconds: number; phoneSeconds: number } {
  const today = dayflowDay();
  const active = (snapshot?: DayflowSnapshot | null) => snapshot?.extra.daily.filter(day => day.day <= today && (window.key === 'allTime' || day.day >= last28Days())).reduce((sum, day) => sum + day.activeMinutes * 60, 0) ?? 0;
  const computerSeconds = active(dayflow), phoneSeconds = active(pocketlog);
  const entries: TimeEntry[] = [...(timeSpent?.sources ?? []), ...(computerSeconds ? [{ source: 'dayflow', method: 'measured' as const, windows: { last28d: computerSeconds, allTime: computerSeconds } }] : []),
    ...(phoneSeconds ? [{ source: 'pocketlog', method: 'measured' as const, windows: { last28d: phoneSeconds, allTime: phoneSeconds } }] : []), ...(sleepTime ? [{ source: 'health-sleep', method: 'measured' as const, windows: sleepTime }] : []), ...(agentTime ? [{ source: 'computai', method: 'measured' as const, windows: agentTime }] : [])]
    .filter((entry) => entry.windows[window.key] > 0)
    .sort((a, b) => b.windows[window.key] - a.windows[window.key]);
  return { entries, computerSeconds, phoneSeconds };
}

// Where the time went: one bar for the split, one list for the amounts. The
// list is the bar's legend, so each platform is named, linked and measured once.
function timeSection(timeSpent: TimeSpentSummary | null, sleepTime?: TimeWindows | null, dayflow?: DayflowSnapshot | null, agentTime?: TimeWindows | null, pocketlog?: DayflowSnapshot | null): string {
  const window = homeTimeWindow(timeSpent);
  const { entries, computerSeconds, phoneSeconds } = timeEntries(window, timeSpent, sleepTime, dayflow, agentTime, pocketlog);
  const heading = (tip: string, note: string) => `<div class="section-heading"><div><h2>Time by platform</h2>${tip}<p>${note}</p></div><a href="/stats">Compare periods →</a></div>`;
  if (!entries.length) return `<section class="content-section">${heading('', 'No time has been recorded yet.')}<div class="empty-state"><strong>Nothing to split up yet</strong><p>Time appears after the first platform sync.</p></div></section>`;
  const total = entries.reduce((sum, entry) => sum + entry.windows[window.key], 0);
  const rows = entries.map((entry) => {
    const seconds = entry.windows[window.key];
    const share = seconds / total;
    const color = platformColors[entry.source] ?? '#8caacb';
    const label = timeLabel(entry.source);
    return { share, color, label, seconds, row: `<a class="home-time-row" href="${entry.source === 'health-sleep' ? '/platforms/health#sleep' : platformPath(entry.source)}" data-source="${html(entry.source)}"><span class="home-time-label"><i style="background:${color}" aria-hidden="true"></i>${html(label)}</span><span class="home-time-share">${share < 0.005 ? '&lt;1%' : `${Math.round(share * 100)}%`}</span><strong class="home-time-value">${entry.method === 'estimated' ? '~' : ''}${timeAmount(seconds)}</strong></a>` };
  });
  const notes = [
    'Added up per platform, so an hour of music while working counts for both.',
    computerSeconds ? 'Dayflow is active computer time.' : '',
    phoneSeconds ? 'Phone is non-idle app time from PocketLog.' : '',
    entries.some((entry) => entry.source === 'health-sleep') ? 'Sleep is whole recorded sessions, including time awake.' : '',
    entries.some((entry) => entry.source === 'computai') ? 'AI agents is wall-clock time with any Claude Code or Codex session producing output; parallel sessions count once.' : '',
    'The Time page leaves out computer, phone and sleep.', '~ marks estimates.',
  ].filter(Boolean).join(' ');
  return `<section class="content-section">${heading(info(notes), `${html(timeAmount(total))} ${window.label}. Includes sleep and computer time; overlaps count for each.`)}
    <div class="share-track" aria-hidden="true">${rows.map((entry) => `<span style="flex:${entry.share.toFixed(4)} 0 0;background:${entry.color}" title="${html(entry.label)} · ${html(timeAmount(entry.seconds))}"></span>`).join('')}</div>
    <div class="home-time-list" style="--rows:${Math.ceil(rows.length / 2)}">${rows.map((entry) => entry.row).join('')}</div></section>`;
}

function rhythmSection(coverage: CoverageDay[]): string {
  const days = coverage.slice(0, 7);
  const recorded = (seconds: number) => seconds ? timeAmount(seconds) : '—';
  const at = (hour: number) => `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.min(59, Math.floor((hour % 1) * 60 + 0.00001))).padStart(2, '0')}`;
  const present = new Set(days.flatMap((day) => day.lanes.map((lane) => lane.source)));
  const legend = Object.entries(coverageSources).filter(([source]) => present.has(source))
    .map(([, source]) => `<span><i style="background:${source.color}"></i>${source.label}</span>`).join('');
  const rows = days.map((day, index) => {
    const noon = new Date(`${day.day}T12:00:00+08:00`);
    return `<div class="home-coverage-day" data-day="${day.day}" data-recorded-seconds="${day.recordedSeconds}">
    <div class="home-coverage-label"><time datetime="${day.day}">${index === 0 && day.day === taipeiDay(new Date()) ? '<span class="visually-hidden">Today, </span>' : ''}${shortWeekday.format(noon)}<small>${monthDay.format(noon)}</small></time><span>${html(recorded(day.recordedSeconds))}</span></div>
    <div class="home-coverage-track" role="img" aria-label="${day.day}: ${day.recordedSeconds ? `${html(timeAmount(day.recordedSeconds))} recorded out of 24 hours` : 'nothing recorded'}">
      ${day.lanes.length ? day.lanes.map((lane) => `<div class="home-coverage-lane" data-source="${html(lane.source)}">${lane.spans.map((span) => `<span style="left:${span.startHour / 24 * 100}%;width:${(span.endHour - span.startHour) / 24 * 100}%;background:${coverageSources[lane.source]?.color ?? '#8caacb'}" title="${html(coverageSources[lane.source]?.label ?? lane.source)} · ${at(span.startHour)}–${at(span.endHour)}"></span>`).join('')}</div>`).join('') : '<div class="home-coverage-lane"></div>'}
    </div></div>`;
  }).join('');
  return `<section class="content-section"><div class="section-heading"><div><h2>Activity rhythm</h2>${info('Each row is one day in Taipei, midnight to midnight, one lane per source. The total counts overlapping time once. Dayflow counts active computer time only. Music uses track length; YouTube uses measured or, failing that, estimated watch time. Daily totals and events without a duration cannot be placed on the clock.')}<p>When things were recorded over the last 7 days</p></div><a href="/card/activity-rhythm.svg">Share card →</a></div>
    <div class="home-coverage-axis" aria-hidden="true"><span></span><span class="home-coverage-hours"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></span><span></span></div>${rows}
    ${legend ? `<div class="home-rhythm-legend">${legend}</div>` : '<p class="muted">Nothing has been recorded this week.</p>'}</section>`;
}

// What today adds up to so far, before anything that needs scrolling. Only
// sources that recorded something today take a place; nothing reads as zero.
function todaySection(data: HomepageData, latest: Activity | undefined, now = new Date()): string {
  const today = taipeiDay(now);
  const on = (activity: Activity) => taipeiDay(activity.occurredAt ?? activity.firstSeenAt) === today;
  const items = data.allActivities.filter((activity) => activity.occurredAt && activity.occurredAtPrecision !== 'label' && on(activity));
  const health = (status: string) => items.filter((activity) => activity.source === 'health' && activity.status === status);
  const active = (snapshot?: DayflowSnapshot | null) => (snapshot?.extra.daily.find((day) => day.day === dayflowDay(now))?.activeMinutes ?? 0) * 60;
  const sleep = health('sleep').reduce((sum, activity) => sum + Number(activity.extra.asleepSeconds ?? activity.extra.sessionSeconds ?? 0), 0);
  // Without stages only the recording's length is known, not the time asleep.
  const staged = health('sleep').every((activity) => activity.extra.asleepSeconds !== undefined && activity.extra.asleepSeconds !== null);
  const steps = Number(health('steps')[0]?.extra.steps ?? 0);
  const workouts = health('workout').reduce((sum, activity) => sum + Number(activity.extra.durationMinutes ?? 0) * 60, 0);
  const songs = items.filter((activity) => activity.source === 'statsfm').length;
  // A late source keeps its place and says so; a quiet one is simply left out.
  const late = (source: string) => { const sync = data.platformOverviews?.find((item) => item.source === source)?.sync; return sync?.at && sync.state === 'stale' ? monthDay.format(new Date(sync.at)) : ''; };
  const facts: Array<[string, string, string, string?]> = [
    [sleep ? timeAmount(sleep) : '', staged ? 'asleep' : 'sleep recorded', '/platforms/health#sleep', late('health')],
    [steps ? steps.toLocaleString('en') : '', 'steps', '/platforms/health', late('health')],
    [workouts ? timeAmount(workouts) : '', 'exercise', '/platforms/health'],
    [active(data.dayflow) ? timeAmount(active(data.dayflow)) : '', 'at the computer', '/platforms/dayflow', late('dayflow')],
    [active(data.pocketlog) ? timeAmount(active(data.pocketlog)) : '', 'on the phone', '/platforms/pocketlog', late('pocketlog')],
    [songs ? String(songs) : '', songs === 1 ? 'song' : 'songs', '/platforms/statsfm', late('statsfm')],
  ];
  const shown = facts.filter(([value, , , missing]) => value || missing);
  const newest = latest ? `<p class="today-latest">Latest: <strong>${html(latest.title)}</strong>${latest.extra.artist ? ` by ${html(latest.extra.artist)}` : ''}, ${latestWhen(latest, now).replace(/>(Today|Yesterday)/, (_, word: string) => `>${word.toLowerCase()}`)}</p>` : '';
  return `<section class="today" aria-labelledby="today-title"><div class="section-heading"><div><h2 id="today-title">Today</h2><span class="today-date">${html(todayFormat.format(now))}</span></div><a href="/now#recent">Just happened →</a></div>${shown.length
    ? `<ul class="today-facts">${shown.map(([value, label, href, missing]) => `<li${value ? '' : ' class="late"'}><a href="${href}"><strong>${value || '—'}</strong><span>${label}</span>${value ? '' : `<small>last data ${html(missing!)}</small>`}</a></li>`).join('')}</ul>` : '<p class="muted">Nothing recorded yet today.</p>'}${newest}</section>`;
}

const HOME_SHELF = 6;

export function homePage(data: HomepageData): string {
  const overviews = data.platformOverviews ?? [];
  // The newest entry per platform; recentActivities arrive newest first.
  const latest = new Map<string, Activity>();
  for (const activity of data.recentActivities) if (!latest.has(activity.source)) latest.set(activity.source, activity);
  const facts = overviews.flatMap((item) => item.sync ? [{ source: item.source, at: item.sync.at, delayed: item.sync.state === 'stale', error: item.sync.error ?? null }] : []);
  const headline = syncHeadline(facts, (iso) => monthDay.format(new Date(iso)));
  const summary = facts.some((item) => !item.at || item.delayed) ? 'Some numbers are not up to date.' : 'Sync needs attention.';
  const notice = headline ? `<div class="notice home-status-sub">${NOTICE_ICON}<span><strong>${summary}</strong> ${html(headline)}</span><a href="/status">Sync status</a></div>` : '';
  const inProgress = data.inProgress ?? [];
  const coverageDays = [...(data.coverage ?? [])].sort((a, b) => a.day.localeCompare(b.day));
  const recordedSeries = coverageDays.map((day) => day.recordedSeconds);
  const activitySeries = dailyActivityCounts(data.allActivities, coverageDays.length ? coverageDays.map((day) => day.day) : (data.daily?.days ?? []));
  const added = data.recentEntryCount ?? 0;
  const full = `${notice}
    ${todaySection(data, data.recentActivities.find((activity) => activity.occurredAtPrecision === 'exact' && !['health', 'computai'].includes(activity.source)))}
    <section class="content-section" id="in-progress"><div class="section-heading"><div><h2>In progress</h2>${info('Games logged in the last 14 days, plus shows, anime, manga and books with progress in the last 60 days. Older ones are listed as paused on the Now page.')}</div><a href="/now">${inProgress.length > HOME_SHELF ? `All ${inProgress.length} on Now →` : 'Open Now →'}</a></div>${inProgress.length
      ? posterShelf(inProgress.slice(0, HOME_SHELF), 'current') : '<div class="empty-state"><strong>Nothing in progress</strong><p>Games, shows and books appear here once there is progress on them.</p></div>'}</section>
    ${rhythmSection(data.coverage ?? recordedCoverage([]))}
    <section class="home-metric-grid" aria-label="The last 28 days">
      ${metric('Time recorded', shareLabel(data.recordedShare), 'of the last 28 days, overlaps counted once', { tip: 'Share of the last 28 days with any recording. Dayflow idle time, daily totals and events without a duration are excluded.', series: recordedSeries.some(Boolean) ? recordedSeries : undefined })}
      ${metric('Active days', `${activitySeries.filter(Boolean).length}/${activitySeries.length || 28}`, 'with any activity', { tip: 'Taipei days in the last 28 with at least one public activity. The line counts activities per day.', series: activitySeries.some(Boolean) ? activitySeries : undefined })}
      ${metric('Public entries', data.publicActivityCount.toLocaleString('en'), added ? `${added.toLocaleString('en')} media entries in 7 days` : 'in the archive', { tip: 'Public activities from every source: synced media, lifetime YouTube watches from urtube, each Health sleep, workout and day of steps, each Dayflow day, and each AI agent work block.' })}
    </section>
    ${timeSection(data.timeSpent, data.healthSleepTime, data.dayflow, data.agentTime, data.pocketlog)}
    <section class="content-section" id="recent"><div class="section-heading"><div><h2>Platforms</h2><p>The running total and the newest entry on each</p></div><a href="/now#recent">Just happened →</a></div>${overviews.length
      ? `<div class="home-platform-scroller">${overviews.map((item) => overviewTile(item, latest.get(item.source))).join('')}</div>`
      : '<div class="empty-state"><strong>No platforms connected yet</strong><p>Each platform appears here once it is configured.</p></div>'}</section>
    ${cloudSection(data.cloudTerms ?? [])}`;
  // A brand-new site gets one page of what to do, not seven empty sections.
  const untouched = overviews.length > 0 && !data.allActivities.length && overviews.every((item) => !item.sync || item.sync.state === 'never');
  const start = `<section class="start"><h2>Nothing has synced yet</h2><p>Each platform fills in by itself once it can be read. Three things to check:</p>
      <ol><li><strong>Accounts.</strong> Add the keys and user names for the platforms you use. <a href="https://github.com/skyhong2002/infovore#sources">What each platform needs ↗</a></li>
      <li><strong>Devices.</strong> Health, computer and AI agent time arrive from the phone and the Mac once their companions are set up. <a href="https://github.com/skyhong2002/infovore/tree/main/android">Set up the Android app ↗</a></li>
      <li><strong>First refresh.</strong> Connected accounts refresh on a schedule. <a href="/status">Watch the sync status</a></li></ol></section>
    <section class="content-section"><div class="section-heading"><div><h2>Waiting for data</h2></div></div><ul class="waiting">${overviews.filter((item) => item.sync).map((item) => `<li><img src="${platformLogo(item.source)}" alt="" width="32" height="32"><span>${html(sourceLabel(item.source))}<br>${syncLine(item)}</span></li>`).join('')}</ul></section>`;
  const body = `<section class="home-head" aria-labelledby="home-title">${profileAvatar(data)}<div><h1 id="home-title">${html(data.ownerName)}</h1><p>Everything watched, read, played, heard and attended<span class="wide-only">, from ${html(data.connectedSources)} platforms</span>.</p>${data.lastUpdated && !headline
      ? `<p class="home-fresh"><a href="/status"><i aria-hidden="true"></i>All ${facts.length} sources up to date</a> <time>${html(data.lastUpdated)}</time></p>`
      : `<p class="home-fresh">${data.lastUpdated ? `Updated ${html(data.lastUpdated)}` : 'Waiting for the first sync'}</p>`}</div>
      <nav class="home-links" aria-label="Take it with you"><a href="/feed.xml">RSS</a><a href="/api">API</a><a href="/cards">Share cards</a></nav></section>
    ${untouched ? start : full}`;
  return shell(`${data.ownerName} · overview`, body, 'home', homeStyles, { path: '/' });
}

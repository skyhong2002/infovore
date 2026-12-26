import type { DailyTimeSeries, SourceTimeSpent, TimeSpentSummary, TimeWindows } from '../data/database.js';
import { platformColors } from './rhythm.js';
import { delta, html, info, platformLogo, platformPath, shell, sourceLabel, sparkline, sum, timeAmount } from './pages.js';
import { timeNotes } from './platforms.js';
import { CHIP_STRIP_SCRIPT, inlineScript, TIME_TABLE_SCRIPT } from './scripts.js';

const WINDOW_COLUMNS: Array<{ key: keyof TimeWindows; title: string }> = [
  { key: 'last24h', title: 'Last 24 h' },
  { key: 'last28d', title: 'Last 28 days' },
  { key: 'day', title: 'Today' },
  { key: 'week', title: 'This week' },
  { key: 'month', title: 'This month' },
  { key: 'year', title: 'This year' },
  { key: 'allTime', title: 'All time' },
];

const WINDOW_NOTES: Partial<Record<keyof TimeWindows, string>> = {
  last24h: 'Rolling 24 hours for instant-based sources; day-granular sources count today in Taipei.',
  last28d: 'Rolling 28 Taipei calendar days, including today.',
  week: 'Calendar week starting Monday, Taipei time.',
};

function cell(seconds: number, approx: string): string {
  return seconds ? `${approx}${timeAmount(seconds)}` : '—';
}

function totalApprox(summary: TimeSpentSummary, window: keyof TimeWindows): string {
  return summary.sources.some((entry) => entry.method === 'estimated' && entry.windows[window] > 0) ? '~' : '';
}

// What the Time table covers, grouped the way the page describes it. A source
// missing here still shows up in the scope text under its own label, so the
// sentence always names every row of the table.
type TimeScopeGroup = 'media' | 'events' | 'health' | 'agents';
export const TIME_SCOPE: Record<string, { group: TimeScopeGroup; label: string }> = {
  backloggd: { group: 'media', label: 'games' },
  simkl: { group: 'media', label: 'shows' },
  kitsu: { group: 'media', label: 'anime' },
  hardcover: { group: 'media', label: 'books' },
  statsfm: { group: 'media', label: 'music' },
  youtube: { group: 'media', label: 'urtube' },
  events: { group: 'events', label: 'manually logged events' },
  health: { group: 'health', label: 'exercise from Health' },
  computai: { group: 'agents', label: 'AI agent working time' },
};
const SCOPE_GROUPS: TimeScopeGroup[] = ['media', 'events', 'health', 'agents'];

function listText(items: string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

// Dayflow computer time and sleep never enter the table; they are tracked on
// their own pages.
export function timeScope(sources: string[]): string {
  const present = new Set(sources);
  const scoped = Object.entries(TIME_SCOPE).filter(([source]) => present.has(source));
  const parts = SCOPE_GROUPS.flatMap((group) => {
    const labels = scoped.filter(([, scope]) => scope.group === group).map(([, scope]) => scope.label);
    if (!labels.length) return [];
    return group === 'media' ? [`Media platforms (${labels.join(', ')})`] : labels;
  });
  parts.push(...sources.filter((source) => !TIME_SCOPE[source]).map(sourceLabel));
  const included = parts.length ? `${html(listText(parts))}. ` : 'No platform has recorded time yet. ';
  const agents = present.has('computai') ? ' AI agent time is wall-clock time with an agent running, not attention.' : '';
  return `${included}Computer activity (Dayflow) and sleep are not in this table, so its totals are smaller than “Time by platform” on Home; see <a href="/platforms/dayflow">Dayflow</a> and <a href="/platforms/health#sleep">Sleep</a>.${agents} Overlapping activity is counted per platform, so totals can exceed wall-clock time.`;
}

const SHORT: Record<TimeWindowKey, string> = { last24h: '24h', last28d: '28d', day: 'Day', week: 'Week', month: 'Month', year: 'Year', allTime: 'All' };
const EMPTY_SERIES: number[] = [];

function weekDelta(series: number[], approx: string): string {
  const current = sum(series, series.length - 7, series.length);
  const previous = sum(series, series.length - 14, series.length - 7);
  return delta(current, previous, (value) => `${approx}${timeAmount(value)}`);
}

function sourceRow(entry: SourceTimeSpent, series: number[]): string {
  const approx = entry.method === 'estimated' ? '~' : '';
  const values = WINDOW_COLUMNS.map(({ key }) => `<td data-value="${entry.windows[key]}">${cell(entry.windows[key], approx)}</td>`).join('');
  const current = sum(series, series.length - 7, series.length);
  const previous = sum(series, series.length - 14, series.length - 7);
  const note = timeNotes[entry.source];
  return `<tr><td data-value="${html(sourceLabel(entry.source))}"><a href="${platformPath(entry.source)}">${html(sourceLabel(entry.source))}</a><span class="time-method-inline">${html(entry.method)}</span></td>
    <td data-value="${html(entry.method)}"><span class="time-method">${html(entry.method)}</span>${note ? info(note) : ''}</td>
    <td class="time-trend" data-value="${sum(series, 0, series.length)}">${sparkline(series, { color: platformColors[entry.source] ?? 'var(--accent)', label: `${sourceLabel(entry.source)} · daily time over the last 28 days` })}</td>
    <td data-value="${current - previous}">${weekDelta(series, approx)}</td>${values}</tr>`;
}

export type TimeWindowKey = keyof TimeWindows;
export const TIME_WINDOW_KEYS = WINDOW_COLUMNS.map(({ key }) => key);

const WINDOW_NAMES: Record<TimeWindowKey, string> = {
  last24h: 'in the last 24 hours', last28d: 'in the last 28 days', day: 'today', week: 'this week', month: 'this month', year: 'this year', allTime: 'all time',
};

// One window at a time, as plain links: works without JavaScript, can be
// shared, and answers "where did my week go" before the full table does.
function windowView(summary: TimeSpentSummary, daily: DailyTimeSeries, window: TimeWindowKey): string {
  const picker = `<nav class="segmented periods" aria-label="Period">${WINDOW_COLUMNS.map(({ key, title }) => `<a href="/stats${key === 'last28d' ? '' : `?window=${key}`}"${key === window ? ' aria-current="true"' : ''} aria-label="${title}"><span class="wide-only">${title}</span><span class="narrow-only">${SHORT[key]}</span></a>`).join('')}</nav>`;
  const active = summary.sources.filter((entry) => entry.windows[window] > 0).sort((a, b) => b.windows[window] - a.windows[window]);
  const totalSeries = daily.days.map((_, index) => Object.values(daily.sources).reduce((total, series) => total + (series[index] ?? 0), 0));
  const trend = window === 'last28d' && totalSeries.some(Boolean);
  const note = WINDOW_NOTES[window];
  const max = Math.max(1, ...active.map((entry) => entry.windows[window]));
  const rows = active.map((entry) => {
    const approx = entry.method === 'estimated' ? '~' : '';
    const series = daily.sources[entry.source] ?? EMPTY_SERIES;
    return `<li><a class="time-row" href="${platformPath(entry.source)}"><img src="${platformLogo(entry.source)}" alt="" width="32" height="32"><span class="time-row-name">${html(sourceLabel(entry.source))}</span>
      <span class="bar" aria-hidden="true"><span style="width:${Math.max(1, Math.round(entry.windows[window] / max * 100))}%;background:${platformColors[entry.source] ?? 'var(--accent)'}"></span></span><strong>${cell(entry.windows[window], approx)}</strong>${trend ? `<span class="time-row-change">${weekDelta(series, approx)}</span>` : ''}</a></li>`;
  }).join('');
  const total = `<div class="time-total"><p><strong>${cell(summary.total[window], totalApprox(summary, window))}</strong> <span>${WINDOW_NAMES[window]}${note ? info(note) : ''}</span><small>Computer, phone and sleep time not included</small></p>${trend
    ? `<div class="metric-trend">${sparkline(totalSeries, { width: 320, height: 56, label: 'All platforms · daily time over the last 28 days' })}<span>Last 7 days ${weekDelta(totalSeries, totalApprox(summary, 'last28d'))} on the 7 before</span></div>` : ''}</div>`;
  return `<section>${picker}${total}${rows ? `${trend ? '<p class="time-rows-head" aria-hidden="true">vs prior 7 days</p>' : ''}<ol class="time-rows">${rows}</ol>` : `<div class="empty-state"><strong>Nothing recorded ${WINDOW_NAMES[window]}</strong><p>Pick a longer period above.</p></div>`}</section>`;
}

export function statsPage(ownerName: string, summary: TimeSpentSummary, daily: DailyTimeSeries = { days: [], sources: {} }, window: TimeWindowKey = 'last28d'): string {
  const totalSeries = daily.days.map((_, index) => Object.values(daily.sources).reduce((total, series) => total + (series[index] ?? 0), 0));
  const intro = `<section class="page-intro"><div><h1>Time</h1><p>How long ${html(ownerName)} has spent with each platform, as far as it can be measured or estimated.</p></div></section>`;
  const headline = summary.sources.length ? windowView(summary, daily, window) : '';
  // The rows arrive sorted by all-time total (largest first); say so on that
  // heading so the initial order is announced before any click.
  const allTimeSorted = summary.sources.every((entry, index, all) => index === 0 || all[index - 1].windows.allTime >= entry.windows.allTime);
  const table = summary.sources.length
    ? `<section class="content-section"><details class="fold compare" id="compare"><summary>Compare every period side by side</summary><div class="section-heading"><div><h2 class="visually-hidden">Every period side by side</h2>${info('Select a column heading to sort. Trend covers the last 28 days; the change compares the last 7 days with the 7 before. ~ marks estimates.')}</div><a href="/api/time-spent.json">JSON</a></div>
      <p class="time-table-hint" aria-hidden="true">Scroll the table sideways for more windows →</p><label class="time-window-pick" hidden>Window <select id="time-window">${WINDOW_COLUMNS.map(({ title }, index) => `<option value="${index}"${WINDOW_COLUMNS[index]!.key === window ? ' selected' : ''}>${html(title)}</option>`).join('')}<option value="delta">Change vs prior 7 days</option></select></label><p id="sort-status" class="visually-hidden" role="status" aria-live="polite"></p><div class="time-table-wrap" tabindex="0" role="region" aria-label="Time by platform, scrollable"><table class="time-table">
      <thead><tr><th data-sort="text">Platform</th><th data-sort="text">Method</th><th data-sort="number">Trend · 28 d</th><th data-sort="number">vs prior 7 d</th>${WINDOW_COLUMNS.map(({ key, title }) => `<th data-sort="number"${key === 'allTime' && allTimeSorted ? ' aria-sort="descending"' : ''}>${title}</th>`).join('')}</tr></thead>
      <tbody>${summary.sources.map((entry) => sourceRow(entry, daily.sources[entry.source] ?? EMPTY_SERIES)).join('')}</tbody>
      <tfoot><tr><td>All platforms</td><td></td><td class="time-trend">${sparkline(totalSeries, { label: 'All platforms · daily time over the last 28 days' })}</td><td>${weekDelta(totalSeries, totalApprox(summary, 'last28d'))}</td>${WINDOW_COLUMNS.map(({ key }) =>
        `<td>${cell(summary.total[key], totalApprox(summary, key))}</td>`).join('')}</tr></tfoot>
      </table></div></details></section>${inlineScript(TIME_TABLE_SCRIPT)}`
    : '<div class="empty-state"><strong>No time recorded yet</strong><p>Totals appear once the platforms have synced.</p><a class="button" href="/status">See sync status</a></div>';
  const method = `<section class="content-section"><div class="section-heading"><div><h2>How these numbers are made</h2></div></div>
    <dl class="method-list">
    <div><dt>What is included</dt><dd class="page-intro-aside time-scope">${timeScope(summary.sources.map((entry) => entry.source))}</dd></div>
    <div><dt>Measured</dt><dd>Health time comes from exact exercise-session start and end times. stats.fm time comes from individual stream durations, with longer windows read from its full history. Backloggd uses the per-day playtime logged on each game, including its backfilled session history.</dd></div>
    <div><dt>Estimated ~</dt><dd>YouTube time is mirrored per day from urtube, which blends extension-measured seconds, saved progress and video length; every sync replaces the whole series. Simkl and Kitsu report only lifetime totals, so their time is the growth of those totals between syncs. It accumulates from the day this tracking was deployed and is day-granular, so "last 24 h" means today in Taipei.</dd></div>
    <div><dt>Scheduled or derived ~</dt><dd>Attended events count their scheduled start–end span (2 h when no end time was recorded). Books count pages at a ~30 pages/hour pace on the day they were finished. Both are estimates of engagement, not measurements.</dd></div>
    </dl></section>`;
  return shell(`${ownerName} · time`, `${intro}${headline}${table}${method}${inlineScript(CHIP_STRIP_SCRIPT)}`, 'stats', '', { path: '/stats' });
}

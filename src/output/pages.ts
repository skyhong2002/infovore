import type { Activity } from '../data/types.js';
import type { ActivityPage, WrappedSummary } from '../data/database.js';
import { config } from '../config.js';
import { PLAYING_WINDOW_DAYS, STALE_AFTER_DAYS } from '../data/status.js';
import { delayText } from '../location/zones.js';
import { activityLog, highlight, kindLabel, posterShelf, ticketList, workLink } from './log.js';
import { platformColors } from './rhythm.js';
import { baseStyles } from './styles.js';
import { createHash } from 'node:crypto';
import { dateFormat, taipeiDay } from '../data/time.js';
import { flagOf } from '../location/regions.js';
import { ADAPTIVE_MEDIA_SCRIPT, CHIP_STRIP_SCRIPT, INFO_SCRIPT, inlineScript, SCROLL_REGION_SCRIPT, THEME_INIT_SCRIPT, THEME_TOGGLE_SCRIPT } from './scripts.js';

export function html(value: unknown): string {
  return String(value ?? '').replace(/[<>&'"]/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&#39;', '"': '&quot;' }[char]!));
}

export function hours(seconds: number | null): string {
  if (seconds === null) return '—';
  return `${(Math.round(seconds / 360) / 10).toLocaleString('en', { maximumFractionDigits: 1 })}h`;
}

export function duration(seconds: number | null): string {
  if (seconds === null) return 'Unknown length';
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

// Sub-hour amounts read better in minutes ("24m", not "0.4h").
export function timeAmount(seconds: number): string {
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))}m`;
  return hours(seconds);
}

export const stylesVersion = createHash('sha1').update(baseStyles).digest('hex').slice(0, 8);


// Inline SVG sparkline: one series, no axes, sized for a table cell or tile.
export function sparkline(values: number[], options: { width?: number; height?: number; color?: string; label?: string } = {}): string {
  const width = options.width ?? 96;
  const height = options.height ?? 26;
  const color = options.color ?? 'var(--accent)';
  if (!values.length || values.every((value) => !value)) {
    return `<svg class="spark" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true"><line x1="0" y1="${height - 1.5}" x2="${width}" y2="${height - 1.5}" stroke="var(--line-strong)" stroke-dasharray="2 3"/></svg>`;
  }
  const max = Math.max(...values, 1);
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const points = values.map((value, index) => `${(index * step).toFixed(1)},${(height - 2 - (value / max) * (height - 4)).toFixed(1)}`);
  const area = `M0,${height} L${points.join(' L')} L${width},${height} Z`;
  return `<svg class="spark" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${html(options.label ?? 'trend')}"><path d="${area}" fill="${color}" fill-opacity=".14"/><polyline points="${points.join(' ')}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

// A small "how is this computed" button. The note is a sibling tooltip that
// shows on hover, keyboard focus or tap and closes on Escape; it stays out of
// the surrounding heading or label so their text and accessible names are not
// polluted. The "i" glyph is CSS-generated, so innerText never picks it up.
let infoSequence = 0;
export function info(note: string, label = 'How this is calculated'): string {
  infoSequence = (infoSequence + 1) % 1_000_000;
  const id = `tip-${createHash('sha1').update(note).digest('hex').slice(0, 6)}-${infoSequence}`;
  return `<button type="button" class="info" aria-label="${html(label)}" aria-describedby="${id}" aria-expanded="false" aria-controls="${id}"></button><span class="info-tip" id="${id}" role="tooltip">${html(note)}</span>`;
}


// Change against the previous period, rendered as a signed chip.
export function delta(current: number, previous: number, format: (value: number) => string): string {
  if (!current && !previous) return '<span class="delta flat">—</span>';
  const diff = current - previous;
  if (Math.abs(diff) < 1e-9) return '<span class="delta flat">= 0</span>';
  const cls = diff > 0 ? 'up' : 'down';
  return `<span class="delta ${cls}">${diff > 0 ? '▲' : '▼'} ${html(format(Math.abs(diff)))}</span>`;
}

export function sum(values: number[], from: number, to: number): number {
  let total = 0;
  for (let index = Math.max(0, from); index < Math.min(values.length, to); index += 1) total += values[index] ?? 0;
  return total;
}

export type PageKey = 'home' | 'now' | 'platforms' | 'profile' | 'cards' | 'stats' | 'search' | 'api';


const icon = (path: string) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const SEARCH_ICON = icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>');

// Five destinations: the header row on wide screens, a thumb-reachable bar
// with icons on phones. Everything else hangs off one of them or the footer.
const navigation: Array<{ key: PageKey; label: string; href: string; icon: string; also?: PageKey[] }> = [
  { key: 'home', label: 'Home', href: '/', icon: icon('<path d="M4 11.5 12 4l8 7.5V20h-5.5v-5h-5v5H4z"/>') },
  { key: 'now', label: 'Now', href: '/now', icon: icon('<circle cx="12" cy="12" r="8.5"/><path d="m10 8.5 5.5 3.5-5.5 3.5z"/>') },
  { key: 'stats', label: 'Time', href: '/stats', icon: icon('<path d="M4.5 20V11M9.5 20V5M14.5 20v-6.5M19.5 20V8.5"/>') },
  { key: 'platforms', label: 'Platforms', href: '/platforms', icon: icon('<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>'), also: ['cards'] },
  { key: 'profile', label: 'Archive', href: '/profile', icon: icon('<path d="M4 5h16v4H4zM5.5 9v10.5h13V9M10 13h4"/>'), also: ['search'] },
];

const themeToggle = `<button class="theme-toggle" id="theme-toggle" type="button" aria-label="Switch between light and dark" title="Light or dark"><svg class="icon-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg><svg class="icon-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg></button>`;

// A stable public page names its own path as canonical (always on the public
// base URL, never the request host); query-driven pages such as search opt out
// of indexing instead.
export interface PageMeta { path?: string; noindex?: boolean }

export function shell(title: string, body: string, active: PageKey, extraStyles = '', meta: PageMeta = {}): string {
  const nav = navigation.map((item) =>
    `<a href="${item.href}"${item.key === active ? ' aria-current="page"' : item.also?.includes(active) ? ' aria-current="true"' : ''}>${item.icon}<span>${item.label}</span></a>`
  ).join('');
  const owner = config.ownerName;
  const description = html(`${owner}'s personal infoboard for everything watched, read, played, heard, attended, and moved.`);
  const canonical = meta.path ? `${config.publicBaseUrl}${meta.path}` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="description" content="${description}">
  ${canonical ? `<link rel="canonical" href="${html(canonical)}"><meta property="og:url" content="${html(canonical)}">` : ''}${meta.noindex ? '<meta name="robots" content="noindex, follow">' : ''}
  <meta property="og:type" content="website"><meta property="og:title" content="${html(title)} · infovore"><meta property="og:description" content="${description}"><meta property="og:image" content="${html(config.publicBaseUrl)}/og.png?v=life-rings-muted">
  <meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${html(title)} · infovore"><meta name="twitter:description" content="${description}"><meta name="twitter:image" content="${html(config.publicBaseUrl)}/og.png?v=life-rings-muted">
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon.png?v=muted"><link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=muted"><meta name="theme-color" media="(prefers-color-scheme: light)" content="#f4f3ef"><meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0e0f12"><link rel="alternate" type="application/rss+xml" title="infovore" href="/feed.xml"><title>${html(title)} · infovore</title>
  ${inlineScript(THEME_INIT_SCRIPT)}<link rel="preload" href="/fonts/Figtree-Regular.ttf" as="font" type="font/ttf" crossorigin><link rel="stylesheet" href="/styles.css?v=${stylesVersion}">${extraStyles ? `<style>${extraStyles}</style>` : ''}</head><body>
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="site-header"><div class="site-header-inner"><a class="site-brand" href="/"><img class="brand-mark" src="/logos/infovore.png?v=muted" alt="" width="34" height="34"><strong>infovore</strong></a><nav class="site-nav" aria-label="Primary">${nav}</nav><div class="site-tools">${active === 'search' || active === 'profile' ? '' : `<form class="site-search" action="/search" role="search"><input type="search" name="q" placeholder="Search the archive" aria-label="Search the archive" autocomplete="off"><button type="submit" aria-label="Search">${SEARCH_ICON}</button></form><a class="site-search-link" href="/search" aria-label="Search the archive">${SEARCH_ICON}</a>`}${themeToggle}</div></div></header>
  <main class="site-main" id="main" tabindex="-1">${body}</main>
  <footer class="site-footer"><div class="footer-about"><a class="site-brand" href="/"><img class="brand-mark" src="/logos/infovore.png?v=muted" alt="" width="34" height="34"><strong>infovore</strong></a><p>${html(owner)}'s media, activities and plans gathered into one personal home.</p></div>
  <div class="footer-group"><span>Look back</span><a href="/wrapped">Year in review</a><a href="/profile">Archive</a><a href="/search">Search</a></div>
  <div class="footer-group"><span>Take it with you</span><a href="/cards">Share cards</a><a href="/feed.xml">RSS</a><a href="/api">API</a></div>
  <div class="footer-group"><span>Behind it</span><a href="/status">Sync status</a><a href="https://github.com/skyhong2002/infovore">Source code</a></div></footer>
  ${inlineScript(THEME_TOGGLE_SCRIPT)}${inlineScript(ADAPTIVE_MEDIA_SCRIPT)}${inlineScript(INFO_SCRIPT)}</body></html>`;
}

export function platformPath(source: string): string {
  return '/platforms/' + (source === 'youtube' ? 'urtube' : encodeURIComponent(source));
}

// The brand mark of a platform; self-hosted, so it always loads.
export function platformLogo(source: string): string {
  const file = ({ youtube: 'urtube.svg', computai: 'computai.svg', events: 'events.svg', taiko: 'taiko.svg', health: 'healthconnect.png' } as Record<string, string>)[source] ?? `${source}.png`;
  return `/logos/${file}`;
}

export function sourceLabel(source: string): string {
  return ({ backloggd: 'Backloggd', kitsu: 'Kitsu', statsfm: 'stats.fm', simkl: 'Simkl', hardcover: 'Hardcover', youtube: 'urtube', health: 'Health', dayflow: 'Dayflow', pocketlog: 'PocketLog', computai: 'ComputAI', places: 'Places', events: 'Manual', taiko: 'Taiko no Tatsujin' } as Record<string, string>)[source] ?? source;
}

// Coarse relative age for the present view: "today", "12 days ago", "4 months ago".
export function relativeAge(iso: string | null, now = new Date()): string {
  const parsed = Date.parse(iso ?? '');
  if (!Number.isFinite(parsed)) return '';
  // Calendar days in Taipei, so 23:00 last night is yesterday at breakfast.
  const days = Math.round((Date.parse(taipeiDay(now)) - Date.parse(taipeiDay(new Date(parsed)))) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  if (days < 365) { const months = Math.round(days / 30); return `${months} ${months === 1 ? 'month' : 'months'} ago`; }
  const years = Math.round(days / 365);
  return `${years} ${years === 1 ? 'year' : 'years'} ago`;
}

const creatorOf = (activity: Activity) => { const name = activity.extra.artist || activity.extra.author || activity.extra.venue; return name ? ` by ${html(name)}` : ''; };

export interface SearchFilters {
  query: string;
  source: string;
  kind: string;
  /** One work's entries, reached from a grouped result (src/data/work-key.ts). */
  work?: string;
  year?: number;
}

/**
 * [bySource]: every searchable entry per platform. [matchingBySource], given while a search or
 * kind filter is active: the entries per platform that match it (the other filters applied, not
 * the platform), which the platform filters then show instead of the totals.
 */
export interface SearchGroups {
  titles: { data: Array<{ activity: Activity; count: number; work: string }>; total: number };
  people: Array<{ role: 'artist' | 'author' | 'venue'; name: string; count: number }>;
}

export function searchPage(ownerName: string, filters: SearchFilters, page: ActivityPage, bySource: Record<string, number>, kinds: string[],
  matchingBySource?: Record<string, number>, groups: SearchGroups | null = null): string {
  const params = (overrides: Partial<SearchFilters> & { offset?: number; entries?: boolean }) => {
    // Only paging stays inside one work; every other link leads out of it.
    const next = { ...filters, work: undefined, ...overrides };
    const query = new URLSearchParams();
    if (next.query) query.set('q', next.query);
    if (next.source) query.set('source', next.source);
    if (next.kind) query.set('kind', next.kind);
    if (next.work) query.set('work', next.work);
    if (next.work && next.year) query.set('year', String(next.year));
    if (overrides.entries ?? (Boolean(next.query) && !groups)) query.set('view', 'entries');
    if (groups && overrides.offset) query.set('view', 'titles');
    if (overrides.offset) query.set('offset', String(overrides.offset));
    const text = query.toString();
    return `/search${text ? `?${text}` : ''}`;
  };
  const active = Boolean(filters.query || filters.source || filters.kind);
  const searchable = Object.values(bySource).reduce((total, count) => total + count, 0);
  const intro = `<section class="page-intro search-intro${active ? ' searching' : ''}"><div><h1>Search</h1><p>Titles, artists, channels, venues and tags from the media platforms and events ${html(ownerName)} has synced.</p></div></section>`;
  const form = searchForm(filters, !active);
  // Platforms keep their place by size; while filtering, the ones with matches come first.
  const countOf = (source: string) => matchingBySource ? matchingBySource[source] ?? 0 : bySource[source];
  const sources = Object.keys(bySource).sort((a, b) => countOf(b) - countOf(a) || bySource[b] - bySource[a]);
  const unit = (count: number) => matchingBySource ? (count === 1 ? 'matching entry' : 'matching entries') : (count === 1 ? 'entry' : 'entries');
  const sourceChips = `<div class="search-filters" role="group" aria-label="Filter by platform"><a href="${params({ source: '', offset: 0 })}"${filters.source ? '' : ' aria-current="true"'}>All platforms</a>${sources.map((source) => {
    const count = countOf(source);
    return `<a href="${params({ source, offset: 0 })}"${filters.source === source ? ' aria-current="true"' : ''}${count ? '' : ' class="chip-zero"'}>${html(sourceLabel(source))}<span class="visually-hidden">,</span> <small class="chip-count">${count.toLocaleString('en')}<span class="visually-hidden"> ${unit(count)}</span></small></a>`;
  }).join('')}</div>`;
  const kindChips = kinds.length ? `<div class="search-filters" role="group" aria-label="Filter by kind"><a href="${params({ kind: '', offset: 0 })}"${filters.kind ? '' : ' aria-current="true"'}>All kinds</a>${kinds.map((kind) =>
    `<a href="${params({ kind, offset: 0 })}"${filters.kind === kind ? ' aria-current="true"' : ''}>${html(kindLabel(kind))}</a>`).join('')}</div>` : '';
  const chosen = [filters.source ? sourceLabel(filters.source) : '', filters.kind ? kindLabel(filters.kind) : ''].filter(Boolean).join(', ');
  // On a phone the rows of filters scroll sideways, so what is chosen is also said here.
  const chosenChips = chosen ? `<ul class="chosen-filters" aria-label="Active filters">${([['source', filters.source && sourceLabel(filters.source)], ['kind', filters.kind && kindLabel(filters.kind)]] as const)
    .filter(([, label]) => label).map(([key, label]) => `<li><a href="${html(params({ [key]: '', offset: 0 }))}" aria-label="Remove filter ${html(label)}">${html(label)}<span aria-hidden="true">×</span></a></li>`).join('')}</ul>` : '';
  const clear = filters.source || filters.kind
    ? `<a class="button" href="${params({ source: '', kind: '', offset: 0 })}">Clear filters</a>` : '';
  const people = groups?.people.length ? `<section class="search-people"><h2>People and places</h2><ul>${groups.people.map((item) => `<li><a href="/search?q=${encodeURIComponent(item.name)}">${highlight(item.name, filters.query)}</a><span>${item.role === 'artist' ? 'Artist' : item.role === 'author' ? 'Author' : 'Venue'} · ${item.count.toLocaleString('en')} ${item.count === 1 ? 'entry' : 'entries'}</span></li>`).join('')}</ul></section>` : '';
  const views = filters.work ? `<p class="search-work">${page.data.length ? `Only <strong>${html(page.data[0]!.title)}</strong>${creatorOf(page.data[0]!)}${filters.year ? ` in ${filters.year}` : ''}. ` : ''}<a href="${html(params({ entries: false }))}">${filters.query ? `All results for “${html(filters.query)}”` : `Everything in ${html(chosen)}`}</a></p>`
    : filters.query && page.total ? `<nav class="segmented search-views" aria-label="View"><a href="${params({ entries: false })}"${groups ? ' aria-current="true"' : ''}>Titles${groups ? ` · ${groups.titles.total.toLocaleString('en')}` : ''}</a><a href="${params({ entries: true })}"${groups ? '' : ' aria-current="true"'}>Every entry · ${page.total.toLocaleString('en')}</a></nav>` : '';
  const results = groups && groups.titles.data.length
    ? `${people}<section><h2 class="search-heading">Titles</h2>${activityLog(groups.titles.data.map((item) => item.activity), { query: filters.query, flat: true, counts: groups.titles.data.map((item) => item.count), links: groups.titles.data.map((item) => workLink(item.activity, item.work, filters.query)) })}</section>`
    : !groups && page.data.length
    ? `<h2 class="visually-hidden">Results</h2>${activityLog(page.data, { query: filters.query })}`
    : `<div class="empty-state"><strong>${active ? `Nothing matched${filters.query ? ` “${html(filters.query)}”` : ''}${chosen ? ` in ${html(chosen)}` : ''}` : 'The archive is empty'}</strong>
      <p>${active ? 'Try a shorter word, or one name instead of a whole title.' : 'Entries appear here after the first platform sync.'}</p>${clear}${active && !clear ? '<a class="button" href="/search">Start over</a>' : ''}</div>`;
  const range = !groups && page.total > page.data.length ? `, showing ${page.offset + 1}–${Math.min(page.total, page.offset + page.limit)}` : '';
  // The scope note stays in one place, after the count it explains.
  const summary = `<div class="search-summary"><p role="status">${active
    ? `<strong>${page.total.toLocaleString('en')} matching ${page.total === 1 ? 'entry' : 'entries'}</strong> of ${searchable.toLocaleString('en')} searchable entries${range}.`
    : `<strong>${searchable.toLocaleString('en')} searchable entries</strong>, newest first${range}.`} Times are Taipei, GMT+8.</p>${chosenChips}${page.data.length ? clear : ''}</div>`;
  const scope = `<p class="search-hint">Individual YouTube watches, health, Dayflow and AI agent records are not searchable here. See <a href="/platforms/urtube">urtube</a>, <a href="/platforms/health">Health</a>, <a href="/platforms/dayflow">Dayflow</a> and <a href="/platforms/computai">ComputAI</a>.</p>`;
  const total = groups?.titles.total ?? page.total;
  const previous = page.offset > 0 ? `<a class="button" href="${params({ work: filters.work, offset: Math.max(0, page.offset - page.limit) })}">← ${groups ? 'Previous' : 'Newer'}</a>` : '<span></span>';
  const next = page.offset + page.limit < total ? `<a class="button" href="${params({ work: filters.work, offset: page.offset + page.limit })}">${groups ? 'Next' : 'Older'} →</a>` : '<span></span>';
  const pager = total > page.limit ? `<nav class="pager" aria-label="Pagination">${previous}<span class="muted">${page.offset + 1}–${Math.min(total, page.offset + page.limit)} of ${total.toLocaleString('en')}</span>${next}</nav>` : '';
  return shell(`${ownerName} · search${filters.query ? ` · ${filters.query}` : ''}`, `${intro}${form}${filters.query ? '' : scope}<div class="filter-rows">${sourceChips}${kindChips}</div>${summary}${views}${results}${pager}${filters.query ? scope : ''}${inlineScript(CHIP_STRIP_SCRIPT)}`, 'search', '', { noindex: true });
}

function searchForm(filters: SearchFilters, autofocus = false): string {
  return `<form class="search-form" action="/search" role="search"><input type="search" name="q" value="${html(filters.query)}" placeholder="An artist, a game, a book, a venue…" aria-label="Search the archive" autocomplete="off"${autofocus ? ' autofocus' : ''}>${filters.source ? `<input type="hidden" name="source" value="${html(filters.source)}">` : ''}${filters.kind ? `<input type="hidden" name="kind" value="${html(filters.kind)}">` : ''}<button type="submit">Search</button></form>`;
}

export interface ApiDocs {
  baseUrl: string;
  sources: string[];
  cards: Array<{ title: string; cards: Array<{ name: string; title: string }> }>;
}

export function apiPage(ownerName: string, docs: ApiDocs): string {
  const row = (path: string, description: string, params = '') => `<tr><td><code>${html(path)}</code></td><td>${description}${params ? `<br><span class="muted">${params}</span>` : ''}</td></tr>`;
  // Each endpoint table scrolls inside its own named, focusable region, so a long path or
  // value never widens the page on a narrow phone; cells also wrap long tokens (styles.ts).
  // SCROLL_REGION_SCRIPT removes the tab stop and landmark from a region that does not overflow.
  const table = (id: string, title: string, note: string, rows: string) =>
    `<h2 id="${id}">${title}</h2>${note}<div class="table-scroll" tabindex="0" role="region" aria-labelledby="${id}" data-scroll-region="${id}"><table>
    <thead><tr><th scope="col">Endpoint</th><th scope="col">Returns</th></tr></thead><tbody>
    ${rows}
    </tbody></table></div>`;
  const intro = `<section class="page-intro"><div><h1>API</h1><p>Everything on this site is also available as JSON, RSS and image cards. Read-only, no key, no rate limit beyond good manners.</p></div><div class="page-intro-aside">Base URL <code>${html(docs.baseUrl)}</code></div></section>`;
  const rules = `<section class="card"><p class="muted">All endpoints are <code>GET</code> and return UTF-8 JSON unless noted. Times are ISO 8601 in UTC; "a day" means a Taipei (UTC+8) calendar day. Only <em>public</em> activities are exposed: raw health samples, private events and Dayflow screen text never leave the server. Responses are not cached by the server, but the data behind them refreshes hourly, so please do not poll faster than that. Content belongs to the original platforms; credit "${html(ownerName)} · infovore" when you reuse it.</p></section>`;
  const activities = table('api-activities', 'Activities', '', `${row('/api/activities.json', 'A page of public activities, newest first, as <code>{ data, total, limit, offset }</code>.', 'Query: <code>q</code> text match on title and metadata · <code>source</code> platform id · <code>kind</code> media kind · <code>status</code> · <code>since</code>/<code>until</code> ISO instants · <code>limit</code> (1–500, default 100) · <code>offset</code> (from 0). Numbers outside the range are clamped and anything else uses the default.')}
    ${row('/feed.json', 'The latest 100 activities in the same shape.', 'Query: <code>limit</code>, with the same normalization as activities')}
    ${row('/feed.xml', 'RSS 2.0 feed of the latest 100 activities.')}
    ${row('/api/wrapped/<year>.json', 'A year-in-review summary: totals by source and kind, most active titles, average rating.', 'Years 2000–2200')}`);
  const time = table('api-time', 'Time', '', row('/api/time-spent.json', 'Recorded time per platform across seven windows (<code>last24h</code>, <code>last28d</code>, <code>day</code>, <code>week</code>, <code>month</code>, <code>year</code>, <code>allTime</code>) in seconds, each marked <code>measured</code> or <code>estimated</code>, plus <code>daily</code>: seconds per Taipei day for the last 28 days per source.'));
  const mirrors = table('api-mirrors', 'Platform mirrors', '<p class="muted">The last snapshot pulled from each connected platform, as <code>{ fetchedAt, data }</code> where <code>data</code> carries <code>profile</code>, <code>stats</code>, <code>entries</code> and a platform-specific <code>extra</code>.</p>',
    docs.sources.map((source) => row(`/api/${source}.json`, `${html(sourceLabel(source))} snapshot.`)).join(''));
  const cards = table('api-cards', 'Cards', '<p class="muted">Rendered share cards, in <code>.svg</code> (vector), <code>.png</code> and <code>.webp</code>. Pass <code>?scale=2</code> for retina rasters where supported.</p>',
    [{ title: 'Across platforms', cards: [{ name: 'now', title: 'Right now' }, { name: 'word-cloud', title: 'Word cloud' }, { name: 'word-cloud-plain', title: 'Word cloud without a frame' }, { name: 'activity-rhythm', title: 'Seven days of recording' }] }, ...docs.cards]
      .map((group) => `<tr><td><strong>${html(group.title)}</strong></td><td><ul class="api-cards">${group.cards.map((card) => `<li><code>/card/${html(card.name)}.svg</code> ${html(card.title)}</li>`).join('')}</ul></td></tr>`).join(''));
  const service = table('api-service', 'Service', '', `${row('/status.json', 'Collector status as JSON: refresh schedule, public activity count, latest run per source with its error category only (no upstream details), card list, and each source\'s last fetch.')}
    ${row('/status', 'The same freshness information as a readable HTML page for browsers; requests without <code>text/html</code> in <code>Accept</code> get the JSON above.')}
    ${row('/healthz', '<code>healthy</code>, <code>degraded</code> or <code>unhealthy</code> (HTTP 503) from source freshness.')}
    ${row('/mcp', '<code>POST</code>, not <code>GET</code>: Model Context Protocol endpoint (JSON-RPC) exposing the archive as tools for AI agents.')}`);
  const examples = `<h2 id="api-examples">Examples</h2><pre tabindex="0" role="region" aria-labelledby="api-examples" data-scroll-region="api-examples"><code># Everything with "Daft Punk" in it, last 90 days
curl -s '${html(docs.baseUrl)}/api/activities.json?q=Daft%20Punk&since=2026-07-06T00:00:00Z' | jq '.data[] | {title, source, occurredAt}'

# Hours per platform this month
curl -s '${html(docs.baseUrl)}/api/time-spent.json' | jq '.sources[] | {source, hours: (.windows.month / 3600 | floor)}'

# Embed a card
&lt;img src="${html(docs.baseUrl)}/card/now.webp" width="520" alt="What ${html(ownerName)} is up to"&gt;</code></pre>`;
  // The page is long on a phone (the card list alone runs for screens): jump links to each section.
  const sections: Array<[string, string]> = [['api-activities', 'Activities'], ['api-time', 'Time'], ['api-mirrors', 'Platform mirrors'],
    ['api-cards', 'Cards'], ['api-service', 'Service'], ['api-examples', 'Examples']];
  const toc = `<nav class="api-toc" aria-label="On this page"><ul>${sections.map(([id, label]) => `<li><a href="#${id}">${label}</a></li>`).join('')}</ul></nav>`;
  return shell(`${ownerName} · API`, `<div class="api-doc">${intro}${toc}${rules}${activities}${time}${mirrors}${cards}${service}${examples}</div>${inlineScript(SCROLL_REGION_SCRIPT)}`, 'api',
    '.api-toc ul{display:flex;flex-wrap:wrap;gap:8px;list-style:none;margin:0 0 18px;padding:0}.api-toc a{border:1px solid var(--line);border-radius:999px;display:inline-flex;align-items:center;min-height:36px;padding:4px 14px}.api-doc h2[id]{scroll-margin-top:84px}.api-cards{display:grid;gap:6px 18px;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));list-style:none;margin:0;padding:0}', { path: '/api' });
}

export interface NowExtras {
  paused?: Activity[];
  queued?: Activity[];
  now?: Date;
  /** Region of the latest fix outside the privacy zones, at least [delayHours] old (src/location/public.ts). */
  lastSeen?: { region: string; country: string; local: string; code: string; day: string; delayHours: number } | null;
}

const lastSeenDay = dateFormat('en', { timeZone: 'UTC', month: 'short', day: 'numeric' });

export function nowPage(ownerName: string, current: Activity[], upcoming: Activity[], recent: Activity[], extras: NowExtras = {}): string {
  const now = extras.now ?? new Date();
  const paused = extras.paused ?? [];
  const queued = extras.queued ?? [];
  const section = (id: string, title: string, note: string, tip: string, body: string) => `<section class="content-section" id="${id}"><div class="section-heading"><div><h2>${title}</h2>${tip ? info(tip) : ''}</div><span>${note}</span></div>${body}</section>`;
  const nothing = (title: string, note: string) => `<div class="empty-state"><strong>${title}</strong><p>${note}</p></div>`;
  const pausedBlock = paused.length
    ? `<details class="fold paused" id="paused"><summary>${paused.length} paused</summary><p class="muted">Still marked in progress, but untouched for over ${STALE_AFTER_DAYS} days.</p>${posterShelf(paused, 'paused', now)}</details>`
    : '';
  const seen = extras.lastSeen;
  const place = seen
    ? `<p class="now-place"><a href="/platforms/places">Last seen around</a> ${flagOf(seen.code)} ${html(seen.region === seen.country ? seen.country : `${seen.region}${seen.local ? ` ${seen.local}` : ''}, ${seen.country}`)} on ${html(lastSeenDay.format(new Date(`${seen.day}T00:00:00Z`)))}, shown at least ${delayText(seen.delayHours)} late.</p>`
    : '';
  const intro = `<section class="page-intro"><div><h1>Now</h1><p>What ${html(ownerName)} is in the middle of, what is coming up, and what just happened.</p>${place}</div></section>`;
  return shell(`${ownerName} · now`, intro
    + section('in-progress', 'In progress', current.length ? `${current.length} ${current.length === 1 ? 'title' : 'titles'}, latest first` : '', `Touched within ${STALE_AFTER_DAYS} days. A game counts for ${PLAYING_WINDOW_DAYS} days after a session.`,
      (current.length ? posterShelf(current, 'current', now, 6) : nothing('Nothing open right now', 'Games, shows, anime, manga and books appear here once there is progress on them.')) + pausedBlock)
    + (upcoming.length ? section('upcoming', 'Upcoming events', '', '', ticketList(upcoming, now)) : '')
    + section('recent', 'Just happened', recent.length ? 'Taipei time' : '', 'Recent media, sleep, exercise and daily steps. Sources that record many times a day are sampled so the rest stays visible.',
      recent.length ? activityLog(recent, { now, limit: 14 }) : nothing('No activity yet', 'Entries appear here after the first platform sync.'))
    + (queued.length ? section('up-next', 'Up next', `${queued.length} queued, newest first`, 'Watchlists, planned anime and manga, and the to-read shelf.', posterShelf(queued, 'queued', now, 6)) : ''), 'now', '', { path: '/now' });
}

export interface ArchiveExtras { years?: number[]; now?: Date; searchable?: number }

export function profilePage(ownerName: string, total: number, bySource: Record<string, number>, latest: Activity[], extras: ArchiveExtras = {}): string {
  const now = extras.now ?? new Date();
  const year = Number(taipeiDay(now).slice(0, 4));
  const years = [...new Set([year, ...(extras.years ?? [])])].filter((value) => value <= year).sort((a, b) => b - a);
  const max = Math.max(1, ...Object.values(bySource));
  const sources = Object.entries(bySource).map(([source, count]) => `<li><a class="source-row" href="${platformPath(source)}"><img src="${platformLogo(source)}" alt="" width="32" height="32" loading="lazy"><span>${html(sourceLabel(source))}</span><span class="bar" aria-hidden="true"><span style="width:${Math.max(1, Math.round(count / max * 100))}%;background:${platformColors[source] ?? 'var(--accent)'}"></span></span><strong>${count.toLocaleString('en')}</strong></a></li>`).join('');
  const seen = new Set<string>();
  // Newest first; tickets and plans still ahead belong to Now, not to the record.
  const distinct = latest.filter((activity) => {
    const key = `${activity.source}:${activity.sourceItemId ?? activity.title}`;
    if (seen.has(key) || Date.parse(activity.occurredAt ?? '') > now.getTime()) return false;
    seen.add(key);
    return true;
  }).slice(0, 12);
  const body = `<section class="page-intro"><div><h1>Archive</h1><p><strong class="archive-total">${total.toLocaleString('en')}</strong> public activities, kept after the original platform has moved on.</p></div></section>
    ${searchForm({ query: '', source: '', kind: '' })}
    ${extras.searchable ? `<p class="search-hint">Searches ${extras.searchable.toLocaleString('en')} media and event entries. YouTube watches, health, computer and AI records are on their <a href="/platforms">platform pages</a>.</p>` : ''}
    <nav class="year-list" aria-label="Year in review"><span>Year in review</span>${years.map((value) => `<a href="/wrapped/${value}">${value}</a>`).join('')}</nav>
    <div class="archive-grid"><section><div class="section-heading"><div><h2>Latest additions</h2></div><a href="/search">All entries →</a></div>${distinct.length ? activityLog(distinct, { now }) : '<div class="empty-state"><strong>Nothing collected yet</strong><p>Entries appear here after the first platform sync.</p></div>'}</section>
    <section><div class="section-heading"><div><h2>By platform</h2></div><span>${Object.keys(bySource).length} active</span></div>${sources ? `<ul class="source-list">${sources}</ul>` : '<p class="muted">No platform has synced yet.</p>'}</section></div>`;
  return shell(`${ownerName} · archive`, body, 'profile', '', { path: '/profile' });
}

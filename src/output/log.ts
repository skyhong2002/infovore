import { taikoCover } from './taiko-cover.js';
import { dayflowDay } from '../dayflow/types.js';
import type { Activity } from '../data/types.js';
import { dateFormat, taipeiDay } from '../data/time.js';
import { activityMeta, mediaProgress } from './activity-meta.js';
import { html, platformPath, relativeAge, sourceLabel } from './pages.js';
import { platformColors } from './rhythm.js';

// The two shapes every list of activities uses. `activityLog` answers "what
// happened when": rows under Taipei day headings. `posterShelf` shows things
// still open (in progress, paused, queued), where the cover is the identity.

const TZ = 'Asia/Taipei';
const weekday = dateFormat('en', { timeZone: TZ, weekday: 'long' });
const monthDay = dateFormat('en', { timeZone: TZ, month: 'short', day: 'numeric' });
const fullDay = dateFormat('en', { timeZone: TZ, year: 'numeric', month: 'short', day: 'numeric' });
const clockFormat = dateFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

const instant = (activity: Activity) => activity.occurredAt ?? activity.firstSeenAt;

function parsed(activity: Activity): Date | null {
  const raw = instant(activity);
  const date = new Date(raw);
  return activity.occurredAtPrecision !== 'label' && /^\d{4}-\d{2}-\d{2}/.test(raw) && Number.isFinite(date.getTime()) ? date : null;
}

const daysBetween = (day: string, today: string) => Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);

function dayHeading(day: string, now: Date): string {
  const date = new Date(`${day}T12:00:00+08:00`);
  const ago = daysBetween(day, taipeiDay(now));
  const label = day.slice(0, 4) === taipeiDay(now).slice(0, 4) ? monthDay.format(date) : fullDay.format(date);
  const main = ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : ago === -1 ? 'Tomorrow' : ago > 1 && ago < 7 ? weekday.format(date) : label;
  return `${main}<small>${main === label ? weekday.format(date) : label}</small>`;
}

// Drawn for entries without a cover, so a gap still says what it stands for.
const KIND_ICONS: Record<string, string> = {
  game: '<path d="M7 8h10a4 4 0 0 1 4 4.6l-.6 3.2a2.3 2.3 0 0 1-4 1.1L14.5 15h-5l-1.9 1.900a2.3 2.3 0 0 1-4-1.100L3 12.600A4 4 0 0 1 7 8zM8 10.500v3M6.5 12h3M16 12h.010"/>',
  book: '<path d="M5 4.500h11.500A1.5 1.5 0 0 1 18 6v14H6.500A1.5 1.5 0 0 1 5 18.500zM5 18.500A1.5 1.5 0 0 1 6.5 17H18"/>',
  music: '<path d="M9 17.500V6l10-2v11.5"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/>',
  event: '<path d="M4 7h16v3.500a1.8 1.8 0 0 0 0 3.500V17H4v-3a1.8 1.8 0 0 0 0-3.500zM14 7v10"/>',
  fitness: '<path d="M3 12h4l2.5-6 4.5 12 2.5-6H21"/>',
  screen: '<rect x="3.5" y="5" width="17" height="12" rx="1.8"/><path d="m10 8.5 4.5 2.5-4.5 2.500zM8 20h8"/>',
};
KIND_ICONS.manga = KIND_ICONS.book!;
export const kindIcon = (kind: string) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${KIND_ICONS[kind] ?? KIND_ICONS.screen}</svg>`;

export function highlight(title: string, query: string): string {
  const needle = query.trim();
  const at = needle ? title.toLocaleLowerCase('en-US').indexOf(needle.toLocaleLowerCase('en-US')) : -1;
  if (at < 0) return html(title);
  return `${html(title.slice(0, at))}<mark>${html(title.slice(at, at + needle.length))}</mark>${html(title.slice(at + needle.length))}`;
}

// Only daily roll-ups have a page of their own to open.
function rowHref(activity: Activity): string {
  if (activity.source === 'health') return `/platforms/health${activity.status === 'sleep' ? '#sleep' : ''}`;
  return ['dayflow', 'pocketlog', 'computai'].includes(activity.source) ? platformPath(activity.source) : '';
}

const shortDay = (day: string, now: Date) => {
  const date = new Date(`${day}T12:00:00+08:00`), ago = daysBetween(day, taipeiDay(now));
  return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : day.slice(0, 4) === taipeiDay(now).slice(0, 4) ? monthDay.format(date) : fullDay.format(date);
};

// Marks the search text inside already escaped markup without touching tags or entities.
function markMeta(markup: string, query: string): string {
  const needle = html(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return markup.split(/(<[^>]*>)/).map((part) => part.startsWith('<') ? part : part.replace(new RegExp(`(${needle})|&[#\\w]+;`, 'gi'), (all, hit) => hit ? `<mark>${hit}</mark>` : all)).join('');
}

// Search also reads fields a row does not show, such as the album: name the one that matched.
function matchedElsewhere(activity: Activity, query: string): string {
  const needle = query.toLocaleLowerCase('en-US');
  if (!needle || `${activity.title} ${activityMeta(activity)}`.toLocaleLowerCase('en-US').includes(needle)) return '';
  const field = ['album', 'organizer', 'tags'].find((key) => String(activity.extra[key] ?? '').toLocaleLowerCase('en-US').includes(needle));
  return field ? `${field === 'tags' ? 'tagged' : field} ${markMeta(html(activity.extra[field]), query)}` : '';
}

/** Search showing one work's entries, by the same rule that counted them (src/data/work-key.ts); all of them without [query]. */
export function workLink(activity: Activity, work: string, query = '', year?: number): string {
  return `/search?${new URLSearchParams({ ...(query ? { q: query } : {}), source: activity.source, kind: activity.mediaKind, work, ...(year ? { year: String(year) } : {}), view: 'entries' })}`;
}

export interface LogOptions {
  /** Dates in the rows instead of day headings. */
  flat?: boolean;
  now?: Date;
  /** How many entries each row stands for, in the same order (grouped search results). */
  counts?: number[];
  /** Where a row that stands for several entries leads, in the same order. */
  links?: string[];
  /** Search text to mark in titles. */
  query?: string;
  /** Rows shown before the rest folds away. */
  limit?: number;
  /** Extra markup per row, already escaped (Dayflow keywords). */
  tags?: (activity: Activity) => string;
  /** Leave the platform name out where the whole page is one platform. */
  hideSource?: boolean;
}

export function activityRow(activity: Activity, options: LogOptions = {}, count = 0, link = ''): string {
  const date = parsed(activity);
  const time = date && activity.occurredAtPrecision === 'exact' ? clockFormat.format(date) : '';
  // A grouped row opens every entry behind it.
  const href = count > 1 && link ? html(link) : rowHref(activity);
  const query = options.query?.trim() ?? '';
  const title = highlight(activity.title, query);
  const art = activity.source === 'taiko' ? taikoCover(activity.title, activity.image) : activity.image
    ? `<img data-adaptive-media src="${html(activity.image)}" alt="" loading="lazy">`
    : `<span class="log-blank">${kindIcon(activity.mediaKind)}</span>`;
  const source = options.hideSource ? '' : `<span class="log-source" style="--dot:${platformColors[activity.source] ?? 'var(--quiet)'}">${html(sourceLabel(activity.source))}</span>`;
  const detail = [source, query ? markMeta(activityMeta(activity, options.now), query) : activityMeta(activity, options.now), matchedElsewhere(activity, query)].filter(Boolean).join(' · ');
  const day = date ? taipeiDay(date) : '';
  const now = options.now ?? new Date();
  // A daily total is still counting until the day is over.
  const today = activity.source === 'health' ? taipeiDay(now)
    : activity.source === 'dayflow' || activity.source === 'pocketlog' ? dayflowDay(now) : null;
  const total = today ? day === today ? 'So far' : 'All day' : '';
  const when = date && options.flat ? `<time datetime="${html(time ? instant(activity) : day)}">${shortDay(day, now)}</time>${!time && total ? `<br>${total}` : ''}`
    : time ? `<time datetime="${html(instant(activity))}">${time}</time>`
    : date ? `<time datetime="${html(day)}">${total}</time>`
    : html(instant(activity));
  return `<li class="log-row${activity.source === 'health' ? ' health-activity' : ''}" id="activity-${html(activity.id)}" data-source="${html(activity.source)}">
    <span class="log-art" aria-hidden="true">${art}</span>
    <div class="log-copy"><${options.flat ? 'h3' : 'h4'}>${href ? `<a href="${href}">${title}</a>` : title}</${options.flat ? 'h3' : 'h4'}><div class="entry-meta"><span class="entry-meta-main">${detail}</span></div>${options.tags?.(activity) ?? ''}</div>
    <span class="log-when">${count > 1 ? `<strong>${count.toLocaleString('en')} ${activity.mediaKind === 'music' ? 'plays' : 'entries'}</strong><br>` : ''}${count > 1 ? when.replace(/>(Today|Yesterday)</, (word) => word.toLowerCase()).replace(/>(?=[A-Z0-9])/, '>last ') : when}</span></li>`;
}

function groups(activities: Activity[], options: LogOptions): string {
  const now = options.now ?? new Date();
  if (options.flat) return `<ul class="log-list">${activities.map((item, index) => activityRow(item, options, options.counts?.[index], options.links?.[index])).join('')}</ul>`;
  const days = new Map<string, Activity[]>();
  for (const activity of activities) {
    const date = parsed(activity);
    const key = date ? taipeiDay(date) : '';
    (days.get(key) ?? days.set(key, []).get(key)!).push(activity);
  }
  return [...days].map(([day, items]) => `<section class="log-day"><h3>${day ? dayHeading(day, now) : 'Undated'}</h3><ul class="log-list">${items.map((item) => activityRow(item, options)).join('')}</ul></section>`).join('');
}

export function activityLog(activities: Activity[], options: LogOptions = {}): string {
  const limit = options.limit ?? activities.length;
  // Day headings help when days hold several rows. A book finished every few
  // weeks reads better as one list with the date in the row.
  const days = new Set(activities.map((activity) => { const date = parsed(activity); return date ? taipeiDay(date) : ''; })).size;
  if (options.flat === undefined && activities.length > 2 && days > activities.length * 0.7) options = { ...options, flat: true };
  // Folding one or two rows costs a click and saves nothing.
  if (activities.length <= limit + 2) return `<div class="log">${groups(activities, options)}</div>`;
  const rest = activities.slice(limit);
  return `<div class="log">${groups(activities.slice(0, limit), options)}<details class="fold"><summary>Show ${rest.length} more</summary>${groups(rest, options)}</details></div>`;
}

export type ShelfContext = 'current' | 'paused' | 'queued';

const KIND: Record<string, string> = { ai: 'AI', video: 'Video' };
export const kindLabel = (kind: string): string => KIND[kind] ?? kind.slice(0, 1).toUpperCase() + kind.slice(1);

export function poster(activity: Activity, context: ShelfContext, now = new Date()): string {
  const { text, share } = mediaProgress(activity);
  const age = relativeAge(instant(activity), now);
  // The length of a series is in the bar; the words say where to pick it up.
  const next = activity.extra.nextToWatch ? `next ${activity.extra.nextToWatch}` : '';
  const detail = context === 'queued'
    ? activity.extra.author ? `by ${activity.extra.author}` : ''
    : next || text || (activity.extra.author ? `by ${activity.extra.author}` : '');
  const image = activity.image ? `<img src="${html(activity.image)}" alt="" loading="lazy">` : `<span class="poster-blank">${kindIcon(activity.mediaKind)}</span>`;
  return `<li><a class="poster poster-${context}" id="activity-${html(activity.id)}" href="${platformPath(activity.source)}">
    <span class="poster-art" aria-hidden="true">${image}${share !== null && context !== 'queued' ? `<span class="poster-bar" title="${html(text)}"><span style="width:${Math.round(share * 100)}%"></span></span>` : ''}</span>
    <h3>${html(activity.title)}</h3><p>${[kindLabel(activity.mediaKind), detail].filter(Boolean).map(html).join(' · ')}</p>
    ${age ? `<p class="poster-age"><span class="wide-only">${html(sourceLabel(activity.source))} · </span>${context === 'queued' ? 'added ' : ''}${age}</p>` : ''}</a></li>`;
}

export function posterShelf(activities: Activity[], context: ShelfContext, now = new Date(), limit = activities.length): string {
  const list = (items: Activity[]) => `<ul class="shelf">${items.map((item) => poster(item, context, now)).join('')}</ul>`;
  if (activities.length <= limit) return list(activities);
  return `${list(activities.slice(0, limit))}<details class="fold"><summary>Show ${activities.length - limit} more</summary>${list(activities.slice(limit))}</details>`;
}

export function ticketList(events: Activity[], now = new Date()): string {
  return `<ul class="ticket-list">${events.map((event) => {
    const at = new Date(instant(event));
    const [month, day] = monthDay.format(at).split(' ');
    const ahead = daysBetween(taipeiDay(at), taipeiDay(now)) * -1;
    const countdown = ahead === 0 ? 'today' : ahead === 1 ? 'tomorrow' : `in ${ahead} days`;
    const year = taipeiDay(at).slice(0, 4) === taipeiDay(now).slice(0, 4) ? '' : ` ${taipeiDay(at).slice(0, 4)}`;
    return `<li class="ticket"><time class="ticket-date" datetime="${html(instant(event))}">${month}${year}<b>${day}</b></time><div><h3>${html(event.title)}</h3>
      <p>${[`${weekday.format(at).slice(0, 3)} ${event.occurredAtPrecision === 'exact' ? clockFormat.format(at) : ''}`.trim(), event.extra.venue, countdown, event.status === 'ticketed' ? 'have a ticket' : ''].filter(Boolean).map(html).join(' · ')}</p></div></li>`;
  }).join('')}</ul>`;
}

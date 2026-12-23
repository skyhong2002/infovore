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

function highlight(title: string, query: string): string {
  const needle = query.trim();
  const at = needle ? title.toLocaleLowerCase('en-US').indexOf(needle.toLocaleLowerCase('en-US')) : -1;
  if (at < 0) return html(title);
  return `${html(title.slice(0, at))}<mark>${html(title.slice(at, at + needle.length))}</mark>${html(title.slice(at + needle.length))}`;
}

// Only daily roll-ups have a page of their own to open.
function rowHref(activity: Activity): string {
  if (activity.source === 'health') return `/platforms/health${activity.status === 'sleep' ? '#sleep' : ''}`;
  return ['dayflow', 'computai'].includes(activity.source) ? platformPath(activity.source) : '';
}

export interface LogOptions {
  now?: Date;
  /** Search text to mark in titles. */
  query?: string;
  /** Rows shown before the rest folds away. */
  limit?: number;
  /** Extra markup per row, already escaped (Dayflow keywords). */
  tags?: (activity: Activity) => string;
  /** Leave the platform name out where the whole page is one platform. */
  hideSource?: boolean;
}

export function activityRow(activity: Activity, options: LogOptions = {}): string {
  const date = parsed(activity);
  const time = date && activity.occurredAtPrecision === 'exact' ? clockFormat.format(date) : '';
  const href = rowHref(activity);
  const title = highlight(activity.title, options.query ?? '');
  const art = activity.image
    ? `<img data-adaptive-media src="${html(activity.image)}" alt="" loading="lazy">`
    : `<span class="log-blank">${html(activity.title.slice(0, 1).toUpperCase())}</span>`;
  const source = options.hideSource ? '' : `<span class="log-source" style="--dot:${platformColors[activity.source] ?? 'var(--quiet)'}">${html(sourceLabel(activity.source))}</span>`;
  const detail = [source, activityMeta(activity, options.now)].filter(Boolean).join(' · ');
  const when = time ? `<time datetime="${html(instant(activity))}">${time}</time>`
    : date ? `<time datetime="${html(taipeiDay(date))}">${activity.source === 'health' || activity.source === 'dayflow' ? 'All day' : ''}</time>`
    : html(instant(activity));
  return `<li class="log-row${activity.source === 'health' ? ' health-activity' : ''}" id="activity-${html(activity.id)}" data-source="${html(activity.source)}">
    <span class="log-art" aria-hidden="true">${art}</span>
    <div class="log-copy"><h4>${href ? `<a href="${href}">${title}</a>` : title}</h4><div class="entry-meta"><span class="entry-meta-main">${detail}</span></div>${options.tags?.(activity) ?? ''}</div>
    <span class="log-when">${when}</span></li>`;
}

function groups(activities: Activity[], options: LogOptions): string {
  const now = options.now ?? new Date();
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
  const next = activity.extra.nextToWatch ? `next ${activity.extra.nextToWatch}` : '';
  const detail = context === 'queued'
    ? activity.extra.author ? `by ${activity.extra.author}` : ''
    : [text, next].filter(Boolean).join(' · ');
  const image = activity.image ? `<img src="${html(activity.image)}" alt="" loading="lazy">` : `<span class="poster-blank">${html(activity.title.slice(0, 1).toUpperCase())}</span>`;
  return `<li><a class="poster poster-${context}" id="activity-${html(activity.id)}" href="${platformPath(activity.source)}">
    <span class="poster-art" aria-hidden="true">${image}${share !== null && context !== 'queued' ? `<span class="poster-bar"><span style="width:${Math.round(share * 100)}%"></span></span>` : ''}</span>
    <h3>${html(activity.title)}</h3><p>${[kindLabel(activity.mediaKind), detail].filter(Boolean).map(html).join(' · ')}</p>
    ${age ? `<p class="poster-age">${html(sourceLabel(activity.source))} · ${context === 'queued' ? 'added ' : ''}${age}</p>` : ''}</a></li>`;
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

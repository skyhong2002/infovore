import { config } from '../config.js';
import { dayflowDetails } from './dayflow.js';
import { computaiDetails } from './computai.js';
import { placesDetails } from './places.js';
import { kitsuShowboard } from './kitsu-library.js';
import type { PlacesExtra } from '../location/public.js';
import type { ComputaiExtra } from '../computai/types.js';
import type { DayflowExtra } from '../dayflow/types.js';
import type { SourceTimeSpent } from '../data/database.js';
import type { MediaEntry, SourceSnapshot } from '../data/types.js';
import type { HealthConnectExtra, HealthDailySummary } from '../health/types.js';
import type { KitsuExtra } from '../sources/kitsu.js';
import { html, info, platformLogo, platformPath, shell, timeAmount } from './pages.js';
import { activityLog, ticketList } from './log.js';
import { syncNotice, type SyncFacts } from './sync-state.js';
import { dayRow, foldedDays } from './days.js';
import { platformOverview } from './overview.js';
import { syncAge } from './home.js';
import { CHIP_STRIP_SCRIPT, inlineScript } from './scripts.js';
import type { Activity } from '../data/types.js';
import { sleepSection } from './sleep.js';
import type { YoutubeRecentVideo } from '../sources/youtube.js';
import { dateFormat, taipeiDay } from '../data/time.js';

export interface PlatformDefinition {
  source: string;
  title: string;
  description: string;
  accent: string;
  url?: string;
  jsonUrl?: string;
  cards?: string[];
  // Brand mark for the index and for detail pages without a profile avatar.
  logo?: string;
}

export interface PlatformSummary {
  definition: PlatformDefinition;
  snapshot: SourceSnapshot<unknown> | null;
  fetchedAt: string | null;
}

const kindLabels: Record<string, string> = {
  game: 'Recently played',
  anime: 'Anime',
  manga: 'Manga',
  movie: 'Movies',
  show: 'Shows',
  book: 'Books',
  music: 'Recent tracks',
  video: 'Videos',
  event: 'Events',
  fitness: 'Daily health and workouts',
  computer: 'Daily computer activity',
  ai: 'AI agent work blocks',
};

// Machine-facing snapshot stats (raw units for the time ledger and
// timeSpent()) that would render as absurd tiles.
const hiddenStats = new Set([
  'todayMinutes',
  'records',
  'animeSeconds',
  'totalExerciseSeconds',
  'weekMinutes',
  'monthMinutes',
  'yearMinutes',
  'lifetimeMinutes',
]);

// Stat tiles whose key alone would mislead. ComputAI adds up parallel sessions
// over its 30-day report, unlike Home's wall-clock agent time.
const statLabels: Record<string, string> = {
  playedThisYear: 'Played this year', gamesPlayed: 'Games played', backlog: 'In backlog',
  animeCompleted: 'Anime finished', animeEpisodes: 'Episodes watched', animeHours: 'Hours of anime, as Kitsu counts', mangaCompleted: 'Manga finished', mangaChapters: 'Chapters read',
  weeklyStreams: 'Streams this week', weeklyMinutes: 'Minutes this week', weeklyUniqueTracks: 'Different tracks', weeklyUniqueArtists: 'Different artists',
  moviesCompleted: 'Movies watched', showsWatching: 'Shows in progress', showsCompleted: 'Shows finished', totalMinutes: 'Minutes in total, as Simkl counts',
  readCount: 'Books read', currentlyReadingCount: 'Reading now', toReadCount: 'To read',
  watchEvents: 'Watches in 28 days', uniqueVideos: 'Different videos', uniqueChannels: 'Different channels', estimatedHours: 'Hours in 28 days', lifetimeWatches: 'Watches in total', lifetimeHours: 'Hours in total',
  recordedDays: 'Recorded days', weeklyHours: 'Hours this week', weeklyActiveHours: 'Active hours this week',
  tokens: 'Tokens in 30 days', sessionsAtOnce: 'Most sessions at once', promptCachePercent: 'Read from prompt cache',
  trackedDays: 'Tracked days', totalSteps: 'Steps in total', averageDailySteps: 'Steps on an average day', totalDistanceKm: 'Kilometres in total',
  exploredKm2: 'km² explored', kmLast30Days: 'km in 30 days', events: 'Events',
  agentHours: 'Agent-hours, parallel sessions added up',
};

export const timeNotes: Record<string, string> = {
  statsfm: "Measured from individual stream durations; the longer windows come from stats.fm's full listening history.",
  simkl: "Estimated from the growth of Simkl's lifetime watch total between syncs — accumulating since this tracking was deployed.",
  kitsu: "Estimated from the growth of Kitsu's lifetime anime time between syncs — accumulating since this tracking was deployed.",
  backloggd: 'From the per-day playtime logged on Backloggd; recently played games sync their full session history.',
  hardcover: 'Estimated from page counts at a ~30 pages/hour pace, attributed to the day each book was finished.',
  events: 'Estimated from each attended event’s scheduled start–end time, defaulting to 2 h when no end time was recorded.',
  youtube: 'Per-day estimates mirrored from urtube — extension-measured seconds where available, otherwise saved progress and video length; every sync replaces the whole daily series.',
  computai: 'Measured wall-clock time with any Claude Code or Codex session producing output, on every machine; parallel sessions count once.',
  health: 'Measured from Health Connect exercise-session start and end times. Raw biometric samples remain outside the public timeline and feeds.',
};

// These report only a lifetime total; time counts from the first sync that saw it grow.
const ACCRUED = new Set(['simkl', 'kitsu']);

function timeSection(timeSpent: SourceTimeSpent): string {
  const windows = timeSpent.windows;
  if (!windows.allTime) return '';
  const approx = timeSpent.method === 'estimated' ? '~' : '';
  const heading = timeSpent.source === 'health' ? 'Exercise time' : 'Time spent';
  const note = timeNotes[timeSpent.source];
  const cells: Array<[string, number]> = [['Today', windows.day], ['This week', windows.week], ['This month', windows.month], ['This year', windows.year], [ACCRUED.has(timeSpent.source) ? 'Since tracking began' : 'All time', windows.allTime]];
  return `<section class="time-strip"><h2>${heading}</h2>${info(`${timeSpent.method === 'estimated' ? 'Estimated (~). ' : 'Measured. '}${note ?? ''}`)}<dl>${cells.map(([name, seconds]) => `<div><dt>${name}</dt><dd>${seconds ? approx + timeAmount(seconds) : '—'}</dd></div>`).join('')}</dl></section>`;
}

function number(value: number): string {
  return new Intl.NumberFormat('en').format(value);
}

function label(value: string): string {
  const words = value.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replaceAll('_', ' ').toLowerCase();
  return words.slice(0, 1).toUpperCase() + words.slice(1);
}
const taikoLabels: Record<string, string> = {
  plays: 'Logged plays', results: 'Dated results', songs: 'Logged songs', charts: 'Archived charts',
};
const statLabel = (key: string, source: string) => (source === 'taiko' ? taikoLabels[key] : statLabels[key]) ?? label(key);
// Billions of tokens in full digits help nobody.
const statValue = (value: number) => value >= 1e7 ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value) : number(value);

function date(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return dateFormat('en', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: 'short', day: 'numeric',
  }).format(parsed);
}

// A snapshot entry as an activity, so platform pages list things the same way
// as Now, Archive and Search. Entries without a date keep upstream's order.
function asActivity(entry: MediaEntry, index: number): Activity {
  const exact = /T\d{2}:/.test(entry.activityAt);
  return {
    id: `${entry.source}-${index}`, dedupeKey: '', source: entry.source, sourceItemId: entry.sourceItemId ?? null, type: '', mediaKind: entry.kind,
    title: entry.title, image: entry.image, status: entry.status ?? null, occurredAt: entry.activityAt || null,
    occurredAtPrecision: exact ? 'exact' : /^\d{4}-\d{2}-\d{2}$/.test(entry.activityAt) ? 'day' : 'label',
    rating: entry.rating, visibility: 'public', extra: entry.extra, firstSeenAt: entry.activityAt, lastSeenAt: entry.activityAt,
  };
}

const ENTRY_LIMIT = 12;

function entryTags(activity: Activity): string {
  return Array.isArray(activity.extra.tags) && activity.extra.tags.length
    ? `<div class="log-tags">${activity.extra.tags.map((tag) => `<span>${html(tag)}</span>`).join('')}</div>` : '';
}

function entrySection(title: string, items: MediaEntry[], now: Date, limit = ENTRY_LIMIT): string {
  const all = items.map(asActivity);
  // Plans still ahead read as tickets, not as something that happened.
  const ahead = all.filter((item) => item.mediaKind === 'event' && Date.parse(item.occurredAt ?? '') > +now).sort((a, b) => Date.parse(a.occurredAt!) - Date.parse(b.occurredAt!));
  const rest = all.filter((item) => !ahead.includes(item));
  return `${ahead.length ? `<section><div class="platform-section-heading"><h2>Upcoming</h2></div>${ticketList(ahead, now)}</section>` : ''}
    ${rest.length ? `<section><div class="platform-section-heading"><h2>${html(ahead.length ? 'Past events' : title)}</h2><span>${rest.length} ${rest.length === 1 ? 'entry' : 'entries'}</span></div>
      ${activityLog(rest, { now, limit, hideSource: true, tags: entryTags })}</section>` : ''}`;
}

// Undated lists (videos by watch time) are a ranking, not a log.
function rankedEntries(title: string, items: MediaEntry[]): string {
  return `<section><div class="platform-section-heading"><h2>${html(title)}</h2><span>${items.length} videos</span></div>
    <ol class="rank-list">${items.map((entry, index) => `<li><span class="platform-rank">${index + 1}</span>${entry.image ? `<img src="${html(entry.image)}" alt="" loading="lazy" width="80" height="45">` : '<span></span>'}
      <div><h3>${entry.extra.url ? `<a href="${html(entry.extra.url)}">${html(entry.title)}</a>` : html(entry.title)}</h3><p>${html(entry.extra.channel ?? '')}</p></div><span class="rank-value"><strong>${html(entry.extra.playtime ?? '')}</strong>${html(entry.extra.plays ?? '')} ${Number(entry.extra.plays) === 1 ? 'play' : 'plays'}</span></li>`).join('')}</ol></section>`;
}

type RankedItem = Record<string, unknown>;

function objectItems(value: unknown): RankedItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is RankedItem => Boolean(item && typeof item === 'object'));
}

function ranked(title: string, value: unknown, describe: (item: RankedItem) => string, imageKey = 'image', amount: (item: RankedItem) => string = () => ''): string {
  const items = objectItems(value);
  if (!items.length) return '';
  return `<section><div class="platform-section-heading"><h2>${html(title)}</h2></div>
    <ol class="rank-list rank-columns" style="--rows:${Math.ceil(items.length / 2)}">${items.map((item, index) => `<li>
      <span class="platform-rank">${index + 1}</span>
      ${item[imageKey] ? `<img class="rank-square" src="${html(item[imageKey])}" alt="" loading="lazy" width="48" height="48">` : '<span></span>'}
      <div><h3>${html(item.name)}</h3><p>${describe(item)}</p></div><span class="rank-value">${amount(item)}</span></li>`).join('')}</ol></section>`;
}

const artist = (item: RankedItem) => html(item.artist ?? '');
const streams = (item: RankedItem) => `<strong>${html(item.streams)}</strong> streams`;
const watchTime = (item: RankedItem) => `<strong>${timeAmount(Number(item.estimatedWatchSeconds) || 0)}</strong> ${html(item.watches)} plays`;

function topicChips(title: string, value: unknown): string {
  const items = objectItems(value);
  if (!items.length) return '';
  return `<section><div class="platform-section-heading"><h2>${html(title)}</h2><span>Watches per topic, classified by AI</span></div>
    <div class="platform-tags">${items.map((item) => `<span>${html(item.name)} <b>${html(item.watches)}</b></span>`).join('')}</div></section>`;
}

function workoutSection(entries: MediaEntry[], total: number): string {
  const workouts = entries.filter((entry) => entry.status === 'workout');
  if (!workouts.length) return '';
  const longest = Math.max(1, ...workouts.map((entry) => Number(entry.extra.durationMinutes ?? 0)));
  const rows = workouts.map((entry) => {
    const minutes = Number(entry.extra.durationMinutes ?? 0);
    const at = new Date(entry.activityAt);
    const time = Number.isFinite(at.getTime()) ? `, started ${clock.format(at)}` : '';
    return dayRow(taipeiDay(at), `<span style="width:${Math.max(1, Math.round(minutes / longest * 100))}%"></span>`, `${minutes} min`, `<b>${html(entry.title)}</b>${time}`);
  });
  return `<section><div class="platform-section-heading"><h2>Workouts</h2><span>${total > workouts.length ? `Latest ${workouts.length} of ${total}` : `${workouts.length} recorded`}</span></div>${foldedDays(rows)}</section>`;
}

function healthDetails(extra: HealthConnectExtra, entries: MediaEntry[], workoutTotal: number): string {
  const daily = Array.isArray(extra.daily) ? extra.daily.slice(0, 30) : [];
  const latest = extra.latest ?? {};
  const measurement = (name: string, value: string, at: string | null) =>
    `<div class="platform-stat"><span>${html(name)}</span><strong>${html(value)}</strong>${at ? `<small>${html(date(at))}</small>` : ''}</div>`;
  const measurements = [
    latest.weightKilograms == null ? '' : measurement('Weight', `${latest.weightKilograms} kg`, latest.weightAt),
    latest.bodyFatPercentage == null ? '' : measurement('Body fat', `${latest.bodyFatPercentage}%`, latest.bodyFatAt),
  ].join('');
  // Sleep belongs to the day of waking and means time asleep, as in the chart
  // above; without stages only the length of the recording is known.
  const slept = new Map((extra.sleep?.days ?? []).map((day) => {
    const known = day.intervals.filter((session) => session.stageSeconds.unknown < session.sessionSeconds);
    return [day.day, known.length ? `${timeAmount(known.reduce((sum, session) => sum + session.asleepSeconds, 0))} asleep` : `${timeAmount(day.sessionSeconds)} in bed, stages unknown`] as const;
  }));
  const maxSteps = Math.max(1, ...daily.map((day) => day.steps));
  const dayRows = daily.map((day: HealthDailySummary) => {
    const metrics = [
      day.distanceMeters ? `${(day.distanceMeters / 1000).toFixed(1)} km` : '',
      day.exerciseSeconds ? `${Math.round(day.exerciseSeconds / 60)} min active` : '',
      slept.get(day.day) ?? '',
      day.kilocalories ? `${number(day.kilocalories)} kcal` : '',
      day.heartRateAverage ? `${day.heartRateAverage} bpm (${day.heartRateMinimum}–${day.heartRateMaximum})` : '',
    ].filter(Boolean).join(' · ');
    return dayRow(day.day, `<span style="width:${day.steps ? Math.max(1, Math.round(day.steps / maxSteps * 100)) : 0}%"></span>`, `${number(day.steps)} steps`, html(metrics || 'No other measurements'));
  });
  const coverage = Object.entries(extra.coverage ?? {}).map(([type, count]) =>
    `<span>${html(label(type))} <b>${number(count)}</b></span>`
  ).join('');
  return `${measurements ? `<section><div class="platform-section-heading"><h2>Latest measurements</h2></div><div class="platform-stats">${measurements}</div></section>` : ''}
    <section><div class="platform-section-heading"><h2>Last 30 days</h2><span>Taipei calendar days</span></div>
    ${dayRows.length ? foldedDays(dayRows) : '<div class="empty-state"><strong>No daily summaries yet</strong><p>They fill in as the first import progresses.</p></div>'}</section>
    ${workoutSection(entries, workoutTotal)}
    <section><div class="platform-section-heading"><h2>What is stored</h2><span>Private record counts</span></div>
    <div class="platform-tags">${coverage || '<span>Waiting for Health Connect data</span>'}</div>
    <div class="platform-note">This page exposes daily aggregates, recent workout summaries, and sleep start/end times with sleep stages. Raw heart-rate samples, record identifiers, device identifiers, notes, and the names of the apps that wrote the data remain private.</div></section>`;
}

function platformNav(active?: string): string {
  const sources = [
    ['backloggd', 'Backloggd'],
    ...(config.taiko.token && config.sourceEnabled('taiko') ? [['taiko', 'Taiko']] : []),
    ['kitsu', 'Kitsu'],
    ['statsfm', 'stats.fm'],
    ['simkl', 'Simkl'],
    ['hardcover', 'Hardcover'],
    ['youtube', 'urtube'],
    ['health', 'Health'],
    ['dayflow', 'Dayflow'],
    ['pocketlog', 'PocketLog'],
    ['computai', 'ComputAI'],
    ['places', 'Places'],
    ['events', 'Manual'],
  ];
  return `<nav class="platform-nav" aria-label="Platforms">${sources.map(([source, title]) =>
    `<a href="${platformPath(source!)}"${active === source ? ' aria-current="page"' : ''}><img src="${platformLogo(source!)}" alt="" width="20" height="20">${title}</a>`
  ).join('')}</nav>`;
}

const GROUPS: Array<{ title: string; note: string; sources: string[] }> = [
  { title: 'Media', note: 'Read from the accounts themselves', sources: ['backloggd', 'taiko', 'kitsu', 'statsfm', 'simkl', 'hardcover', 'youtube'] },
  { title: 'Body, computer and places', note: 'Sent by the phone and the Mac', sources: ['health', 'dayflow', 'pocketlog', 'computai', 'places'] },
  { title: 'By hand', note: '', sources: ['events'] },
];

export function platformIndexPage(ownerName: string, platforms: PlatformSummary[], now = new Date()): string {
  const row = ({ definition, snapshot, fetchedAt }: PlatformSummary) => {
    const overview = platformOverview(definition.source, '', snapshot, now);
    const sync = fetchedAt ? `<time datetime="${html(fetchedAt)}">${html(syncAge(fetchedAt, now))}</time>` : ['places', 'events'].includes(definition.source) ? '' : 'Not synced yet';
    return `<li><a class="platform-tile" href="${platformPath(definition.source)}"><img src="${platformLogo(definition.source)}" alt="" width="44" height="44">
      <div><h3>${html(definition.title)}</h3><p>${html(definition.description)}</p></div><div class="platform-tile-fact"><strong>${html(overview.title)}</strong><span>${html(overview.detail)}</span></div><span class="platform-tile-sync">${sync}</span></a></li>`;
  };
  const known = new Set(GROUPS.flatMap((group) => group.sources));
  const sections = [...GROUPS, { title: 'Other', note: '', sources: platforms.map((item) => item.definition.source).filter((source) => !known.has(source)) }].map((group) => {
    const items = group.sources.flatMap((source) => platforms.filter((item) => item.definition.source === source));
    return items.length ? `<section class="content-section"><div class="section-heading"><div><h2>${group.title}</h2></div><span>${group.note}</span></div><ul class="platform-index">${items.map(row).join('')}</ul></section>` : '';
  }).join('');
  const intro = `<section class="page-intro"><div><h1>Platforms</h1><p>A read-only copy of what each connected account holds for ${html(ownerName)}. Open one for its own statistics, library and share cards.</p></div><div class="page-intro-aside"><a href="/cards">All share cards →</a><br><a href="/status">Sync status →</a></div></section>`;
  return shell(`${ownerName} · platforms`, `${intro}${sections}`, 'platforms', '', { path: '/platforms' });
}

// A configured platform with nothing to show yet, or a name that is not one.
export function platformProblemPage(ownerName: string, definition: PlatformDefinition | null, { slug = '', known = [], error = null }: { slug?: string; known?: PlatformDefinition[]; error?: string | null } = {}): string {
  const notice = definition && error ? syncNotice({ source: definition.source, at: null, delayed: true, error }, syncAge) : '';
  const body = definition
    ? `<section class="platform-hero"><img class="platform-avatar" src="${platformLogo(definition.source)}" alt=""><div><h1>${html(definition.title)}</h1><p>${html(definition.description)}</p></div></section>
      ${notice || `<div class="empty-state"><strong>Waiting for the first sync</strong><p>Nothing from ${html(definition.title)} has arrived yet, so there is no page to show. It fills in by itself once a sync succeeds.</p><a class="button" href="/status">See sync status</a></div>`}`
    : `<section class="page-intro"><div><h1>No such platform</h1><p>There is no platform called “${html(slug.slice(0, 60))}” here. These are the ones that exist.</p></div></section><ul class="platform-index">${known.map((item) => `<li><a class="platform-tile" href="${platformPath(item.source)}"><img src="${platformLogo(item.source)}" alt="" width="44" height="44"><div><h3>${html(item.title)}</h3><p>${html(item.description)}</p></div></a></li>`).join('')}</ul>`;
  return shell(`${ownerName} · ${definition?.title ?? 'platform not found'}`, `${definition ? platformNav(definition.source) : ''}${body}${inlineScript(CHIP_STRIP_SCRIPT)}`, 'platforms', '', { noindex: true });
}

const noticeTime = dateFormat('en', { timeZone: 'Asia/Taipei', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const clock = dateFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const watchDay = dateFormat('en', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: 'short', day: 'numeric',
});
const watchDateTime = dateFormat('en', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: 'short', day: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function youtubeRecentSection(videos: YoutubeRecentVideo[] | undefined): string {
  const row = (video: YoutubeRecentVideo) => {
    const watchedAt = new Date(video.watchedAt);
    const dayOnly = video.precision === 'day';
    const datetime = dayOnly ? taipeiDay(watchedAt) : video.watchedAt;
    const videoId = encodeURIComponent(video.videoId);
    return `<li><img src="https://i.ytimg.com/vi/${videoId}/mqdefault.jpg" alt="" width="104" height="58" loading="lazy"><div><h3><a href="https://www.youtube.com/watch?v=${videoId}">${html(video.title)}</a></h3>
        <p>${html(video.channelTitle)}</p></div><time class="rank-value" datetime="${html(datetime)}">${html((dayOnly ? watchDay : watchDateTime).format(watchedAt))}</time></li>`;
  };
  const shown = 6;
  const contents = videos?.length
    ? `<ol class="rank-list watch-list">${videos.slice(0, shown).map(row).join('')}</ol>${videos.length > shown ? `<details class="fold"><summary>Show ${videos.length - shown} more</summary><ol class="rank-list watch-list">${videos.slice(shown).map(row).join('')}</ol></details>` : ''}`
    : `<div class="empty-state"><strong>${videos ? 'Nothing watched lately' : 'Temporarily unavailable'}</strong><p>${videos ? 'No watches recorded in the last 28 days.' : 'Recent watches are temporarily unavailable. The totals below are from the last good sync.'}</p></div>`;
  return `<section id="recent-watches"><div class="platform-section-heading"><h2>Recently watched</h2><span>Taipei time</span></div>${contents}</section>`;
}

export function platformPage(
  ownerName: string,
  definition: PlatformDefinition,
  snapshot: SourceSnapshot<unknown>,
  fetchedAt: string | null,
  cardVersions: Record<string, string> = {},
  timeSpent: SourceTimeSpent | null = null,
  libraryHtml = '',
  leadHtml = '',
  freshness: SyncFacts | null = null,
): string {
  const now = new Date();
  const source = definition.source;
  const profileUrl = snapshot.profile.url || definition.url;
  const kitsuLibrary = source === 'kitsu' ? (snapshot.extra as Partial<KitsuExtra> | null)?.library : null;
  const coverage = kitsuLibrary ? `${number(kitsuLibrary.anime.length + kitsuLibrary.manga.length)} library entries`
    : source === 'taiko' ? `${number(snapshot.stats.charts ?? 0)} archived charts · ${number(snapshot.stats.results)} dated results`
    : source === 'pocketlog' || source === 'dayflow' ? `${number(snapshot.stats.recordedDays ?? 0)} recorded days`
    : `${number(snapshot.entries.length)} synced entries`;
  const waiting = source === 'places' ? 'Updated with every sync, shown after a delay' : source === 'events' ? 'Kept by hand' : 'Not synced yet';
  // Before the first sync there is nothing to total or to share.
  const blank = !fetchedAt && !['places', 'events'].includes(source);
  const stats = Object.entries(snapshot.stats).filter(([key]) => !hiddenStats.has(key)).map(([key, value]) =>
    `<div class="platform-stat"><strong>${statValue(value)}${key === 'promptCachePercent' ? '%' : ''}</strong><span>${html(statLabel(key, source))}</span></div>`).join('');
  const recent = kitsuLibrary ? snapshot.entries.filter((entry) => entry.status !== 'planned')
    // Steps, sleep and agent totals already have day-by-day sections of their own.
    : ['health', 'dayflow', 'pocketlog'].includes(source) ? [] : snapshot.entries;
  const kinds = [...new Set(recent.map((entry) => entry.kind))];
  const entries = kinds.map((kind) => {
    const items = recent.filter((entry) => entry.kind === kind);
    if (source === 'taiko') return entrySection('Dated results', items, now, Math.max(ENTRY_LIMIT,
      items.filter(item => item.activityAt === items[0]?.activityAt).length));
    if (source === 'youtube') return rankedEntries('Most watched videos · last 28 days', items);
    const title = kindLabels[kind] ?? kind;
    return entrySection(kitsuLibrary ? `Recent ${title.toLowerCase()}` : title, items, now, kitsuLibrary ? 6 : undefined);
  }).join('');
  const nothing = `<div class="empty-state"><strong>Nothing collected yet</strong><p>${source === 'events' ? 'Concerts, exhibitions and other outings appear here once they are logged.' : `Entries from ${html(definition.title)} appear here after the next sync.`}</p></div>`;
  const platformEntries = kitsuLibrary ? kitsuShowboard(kitsuLibrary, entries)
    : entries || (source === 'taiko' && libraryHtml ? '' : ['dayflow', 'places', 'pocketlog', 'health', 'computai'].includes(source) ? '' : nothing);
  const extra = (snapshot.extra && typeof snapshot.extra === 'object' ? snapshot.extra : {}) as Record<string, unknown>;
  const extras = [
    source === 'dayflow' || source === 'pocketlog' ? dayflowDetails(extra as unknown as DayflowExtra, source) : '',
    source === 'computai' ? computaiDetails(extra as unknown as ComputaiExtra) : '',
    source === 'places' ? placesDetails(extra as unknown as PlacesExtra) : '',
    ranked('Top artists this week', extra.topArtists, () => '', 'image', streams),
    ranked('Top albums this week', extra.topAlbums, artist, 'image', streams),
    ranked('Top channels · last 28 days', extra.topChannels, () => '', 'thumbnailUrl', watchTime),
    topicChips('Topics · last 28 days', extra.topics),
  ].join('');
  const cards = definition.cards?.length && !blank
    ? `<section><div class="platform-section-heading"><h2>Share cards</h2><a href="/cards#${html(source)}">Copy or embed →</a></div>
      <div class="platform-card-grid">${definition.cards.map((name) => {
        const suffix = cardVersions[name] ? `?v=${html(cardVersions[name])}` : '';
        return `<a href="/card/${html(name)}.svg${suffix}"><img src="/card/${html(name)}.webp${suffix}" alt="${html(cardTitle(name))} card, full size" loading="lazy"></a>`;
      }).join('')}</div></section>`
    : '';
  const jsonUrl = html(definition.jsonUrl ?? `/api/activities.json?source=${source}`);
  const searchable = !['places', 'pocketlog', 'health', 'dayflow', 'computai', 'youtube'].includes(source);
  const facts: Array<[string, string]> = [
    ...(profileUrl ? [['Original', `<a href="${html(profileUrl)}">${html(profileUrl.replace(/^https?:\/\//, '').replace(/\/$/, ''))} ↗</a>`] as [string, string]] : []),
    ['Synced', fetchedAt ? `<time datetime="${html(fetchedAt)}">${html(date(fetchedAt))}</time>` : waiting],
    ...(source === 'places' ? [] : [['Holds', coverage] as [string, string]]),
    ['Data', `<a href="${jsonUrl}">JSON</a>${searchable ? ` · <a href="/search?source=${html(source)}">Search entries</a>` : ''}`],
    ...(typeof extra.yearExtras === 'string' && extra.yearExtras ? [['Also this year', html(extra.yearExtras)] as [string, string]] : []),
  ];
  const about = `<section class="about-copy"><h2>About this copy</h2><dl class="fact-list">${facts.map(([term, value]) => `<div><dt>${term}</dt><dd>${value}</dd></div>`).join('')}</dl></section>`;
  const body = `${platformNav(source)}
    <section class="platform-hero"><img class="platform-avatar" src="${source === 'taiko' ? '/logos/taikologo.png' : platformLogo(source)}" alt="">
      <div><h1>${html(definition.title)}</h1><p>${html(definition.description)}</p></div>
      <div class="platform-actions">${profileUrl ? `<a class="button" href="${html(profileUrl)}">${source === 'youtube' ? 'Open on urtube' : 'View original'} ↗</a>` : ''}<span class="platform-freshness">${fetchedAt ? `Synced <time datetime="${html(fetchedAt)}">${html(syncAge(fetchedAt, now))}</time>` : waiting}</span></div>
    </section>
    ${freshness ? syncNotice(freshness, (iso) => `${noticeTime.format(new Date(iso))}, ${syncAge(iso, now)}`) : ''}
    ${stats && !blank ? `<section class="platform-stats platform-totals" aria-label="Totals">${stats}</section>` : ''}
    ${timeSpent ? timeSection(timeSpent) : ''}
    <div class="platform-main">${source === 'health' ? `${sleepSection(extra as unknown as HealthConnectExtra)}${healthDetails(extra as unknown as HealthConnectExtra, snapshot.entries, Number(snapshot.stats.workouts ?? 0))}` : ''}${leadHtml}${extras}${platformEntries}${libraryHtml}${cards}${about}</div>${inlineScript(CHIP_STRIP_SCRIPT)}`;
  // Health keeps Health Connect's own blue.
  return shell(`${definition.title} · ${snapshot.profile.name}`, source === 'health' ? `<div class="health-platform">${body}</div>` : body, 'platforms', '', { path: platformPath(source) });
}

// Card names as people would say them, for alt text and the gallery.
const CARD_TITLES: Record<string, string> = {
  now: 'Right now', 'activity-rhythm': 'Activity rhythm', 'word-cloud': 'Word cloud', 'word-cloud-plain': 'Word cloud, words only',
  'ai-agents': 'AI agents, dark', 'ai-agents-light': 'AI agents, light', statsfm: 'stats.fm overview', 'statsfm-albums': 'Top albums', 'statsfm-artists': 'Top artists',
  simkl: 'Simkl overview', 'simkl-shows': 'Shows', 'simkl-movies': 'Movies', kitsu: 'Kitsu overview', 'kitsu-anime': 'Anime', 'kitsu-manga': 'Manga',
  youtube: 'urtube overview', 'youtube-channels': 'Top channels', 'youtube-topics': 'Topics', dayflow: 'Dayflow week', 'dayflow-keywords': 'Keywords', 'dayflow-categories': 'Categories',
  pocketlog: 'PocketLog week', 'pocketlog-keywords': 'Phone topics', 'pocketlog-categories': 'Phone categories',
  health: 'Health overview', 'health-sleep': 'Sleep', 'health-sleep-stages': 'Sleep stages', 'health-exercise': 'Exercise', 'health-steps': 'Steps', backloggd: 'Recent games', hardcover: 'Bookshelf',
};
export const cardTitle = (name: string): string => CARD_TITLES[name] ?? label(name.replaceAll('-', ' '));

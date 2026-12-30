import { agentName, type WorkBlock } from '../computai/types.js';
import { dateFormat } from '../data/time.js';
import type { Activity } from '../data/types.js';
import { healthActivityMeta } from './health-activity.js';
import { html, timeAmount } from './pages.js';

// Statuses that say nothing a reader needs (every stats.fm row is `listened`).
const HIDDEN_STATUSES = new Set(['listened', 'work_block', 'daily_summary']);

// A work block: when, how many sessions, which agents and projects. Daily
// summaries from before segments were synced have only a token count.
function computaiMeta(activity: Activity): string {
  const e = activity.extra as Partial<WorkBlock>;
  if (!e.start || !e.end) return 'Claude Code and Codex · every machine';
  const clock = (iso: string) => dateFormat('en', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  return [`${clock(e.start)}–${clock(e.end)}`, `${e.sessions} ${e.sessions === 1 ? 'session' : 'sessions'}`,
    (e.sources ?? []).map(agentName).join(', '), (e.projects ?? []).slice(0, 3).join(', ')].filter(Boolean).join(' · ');
}

// One line of human-readable detail for an activity, already HTML-escaped:
// the artist, author or channel, progress, platform and playtime — never the
// raw internal status labels such as `work_block` or `daily_summary`.
// Events keep their source status, but an "upcoming"/"ticketed" event whose
// Taipei date is already past reads as "date passed" so it is not presented
// as still ahead. It does not claim attendance.
const FORWARD_STATUSES = new Set(['upcoming', 'ticketed', 'planned']);
export function eventStatusLabel(activity: Activity, now = new Date()): string | null {
  const status = activity.status;
  if (!status || !FORWARD_STATUSES.has(status)) return null;
  const when = Date.parse(activity.occurredAt ?? '');
  if (!Number.isFinite(when)) return null;
  const day = (ms: number) => new Date(ms + 8 * 3_600_000).toISOString().slice(0, 10);
  return day(when) < day(now.getTime()) ? `date passed · was ${status.replaceAll('_', ' ')}` : null;
}

// Upstream status codes as a reader would say them.
const STATUS_TEXT: Record<string, string> = {
  plantowatch: 'plan to watch', planned: 'planned', on_hold: 'on hold', hold: 'on hold', 'to-read': 'to read', attended: 'went',
};
function statusText(activity: Activity): string {
  const status = activity.status ?? '';
  if (status === 'current') return activity.mediaKind === 'manga' ? 'reading' : 'watching';
  return STATUS_TEXT[status] ?? status.replaceAll('_', ' ');
}

// How far along something is: words for the line, a share when the length is known.
export function mediaProgress(activity: Pick<Activity, 'mediaKind' | 'extra' | 'status'>): { text: string; share: number | null } {
  const { watchedEpisodes, totalEpisodes, progress } = activity.extra;
  if (watchedEpisodes != null && Number(totalEpisodes) > 0) {
    return { text: `${watchedEpisodes} of ${totalEpisodes} episodes`, share: Math.min(1, Number(watchedEpisodes) / Number(totalEpisodes)) };
  }
  if (progress == null || progress === '' || progress === 0) return { text: '', share: null };
  if (activity.status === 'completed' && ['anime', 'manga'].includes(activity.mediaKind)) {
    return { text: `${progress} ${activity.mediaKind === 'manga' ? 'chapter' : 'episode'}${Number(progress) === 1 ? '' : 's'}`, share: null };
  }
  const unit = activity.mediaKind === 'manga' ? 'chapter ' : activity.mediaKind === 'anime' ? 'episode ' : 'progress ';
  return { text: `${unit}${progress}`, share: null };
}

// Some services shout their platform names (SPOTIFY).
const platformName = (value: unknown) => {
  const name = String(value);
  return /^[A-Z]{5,}$/.test(name) ? name.slice(0, 1) + name.slice(1).toLowerCase() : name;
};

const danNames = ['五級', '四級', '三級', '二級', '一級', '初段', '二段', '三段', '四段', '五段', '六段', '七段', '八段', '九段', '十段'];
const taikoCourses: Record<string, string> = { easy: '簡單', normal: '普通', hard: '困難', oni: '鬼', ura: '裏鬼' };
export function taikoCourse(difficulty: string, stars?: number): string {
  return taikoCourses[difficulty] + (stars ? ` ★${stars}` : '');
}

export function activityMeta(activity: Activity, now = new Date()): string {
  if (activity.source === 'taiko') {
    const e = activity.extra;
    return html([
      e.dan ? danNames[Number(e.dan) - 1] : '',
      taikoCourse(String(e.difficulty), Number(e.stars)),
      e.score == null ? '' : `${Number(e.score).toLocaleString('en')} pts`,
      `良 ${e.good} · 可 ${e.ok} · 不可 ${e.bad}`,
      e.dan ? `段位總分 ${Number(e.courseScore).toLocaleString('en')}` : '',
      Number(e.plays) > 1 ? `${e.plays} plays` : '',
      e.dateBasis === 'observed' ? 'observed' : '',
    ].filter(Boolean).join(' · '));
  }
  if (activity.source === 'health') return html(healthActivityMeta(activity));
  if (activity.source === 'dayflow' || activity.source === 'pocketlog') return html(`${timeAmount(Number(activity.extra.activeMinutes) * 60)} active · ${timeAmount(Number(activity.extra.idleMinutes) * 60)} idle`);
  if (activity.source === 'computai') return html(computaiMeta(activity));
  const details: string[] = [];
  const add = (value: unknown) => details.push(html(value));
  if (activity.status && !HIDDEN_STATUSES.has(activity.status)) add(eventStatusLabel(activity, now) ?? statusText(activity));
  if (activity.extra.artist) add(activity.extra.artist);
  else if (activity.extra.author) add(`by ${activity.extra.author}`);
  else if (activity.extra.channel) add(activity.extra.channel);
  const { text: progress } = mediaProgress(activity);
  if (progress) add(progress);
  if (activity.extra.platform) add(platformName(activity.extra.platform));
  if (activity.extra.playtime) add(activity.extra.playtime);
  if (activity.extra.venue) add(activity.extra.venue);
  if (activity.extra.distanceKm) add(`${activity.extra.distanceKm} km`);
  if (activity.extra.kilocalories) add(`${activity.extra.kilocalories} kcal`);
  if (activity.extra.exerciseMinutes) add(`${activity.extra.exerciseMinutes} min active`);
  if (activity.extra.sleepHours) add(`${activity.extra.sleepHours} h sleep`);
  if (activity.extra.heartRateAverage) add(`${activity.extra.heartRateAverage} bpm avg`);
  if (activity.extra.year) add(activity.extra.year);
  if (activity.rating) details.push(`★ ${html(activity.rating.value)}/${html(activity.rating.scale)}`);
  return details.join(' · ');
}

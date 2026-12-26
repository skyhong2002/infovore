import type { SourceSnapshot } from '../data/types.js';
import type { HealthConnectSnapshot } from '../health/types.js';
import type { DayflowSnapshot } from '../dayflow/types.js';
import { compactNumber, type ComputaiSnapshot } from '../computai/types.js';
import { dateFormat, taipeiDay } from '../data/time.js';
import { timeAmount } from './pages.js';
import { delayText } from '../location/zones.js';

const eventDay = dateFormat('en', { timeZone: 'Asia/Taipei', weekday: 'short', month: 'short', day: 'numeric' });

// `sync` is the source's own last successful sync, so a quiet platform (no new
// activity) is not confused with a stalled one.
export interface PlatformSync { state: 'fresh' | 'stale' | 'never'; at: string | null; error?: string | null }
export interface PlatformOverview { source: string; image: string; title: string; detail: string; sync?: PlatformSync }
export function platformSync(fetchedAt: number | string | null | undefined, maxAgeHours: number, now = new Date()): PlatformSync {
  const ms = typeof fetchedAt === 'string' ? Date.parse(fetchedAt) : fetchedAt ?? NaN;
  if (!Number.isFinite(ms) || !ms) return { state: 'never', at: null };
  return { state: now.getTime() - ms > maxAgeHours * 3_600_000 ? 'stale' : 'fresh', at: new Date(ms).toISOString() };
}
export function platformOverview(source: string, image: string, snapshot: SourceSnapshot<unknown> | null | undefined, now = new Date()): PlatformOverview {
  const result = (title: string, detail: string, art = image) => ({ source, image: art, title, detail });
  if (!snapshot) return result('Waiting for sync', 'Platform summary will appear after syncing.');
  const stats = snapshot.stats;
  const count = (key: string) => typeof stats[key] === 'number' ? stats[key].toLocaleString('en') : '—';
  const extra = (snapshot.extra ?? {}) as Record<string, unknown>;
  const top = (key: string) => (extra[key] as Array<{ name: string; image?: string; thumbnailUrl?: string }> | undefined)?.[0];
  const current = snapshot.entries.filter(entry => entry.visibility !== 'private' && entry.visibility !== 'summary'
    && ['current', 'reading', 'watching', 'playing'].includes(entry.status ?? ''));
  if (source === 'dayflow') {
    if (!stats.recordedDays && !(extra.daily as unknown[] | undefined)?.length) return result('Waiting for the first sync', 'Computer time appears once the Mac has sent a day.');
    const pools = (snapshot as DayflowSnapshot).extra.keywordPools;
    const topics = pools?.distinctive.slice(0, 3).map(k => k.name).join(' · ');
    return result(`${count('weeklyActiveHours')}h active this week`, topics ? `Distinctive lately: ${topics}` : `${count('recordedDays')} recorded days`);
  }
  if (source === 'pocketlog') {
    if (!stats.recordedDays && !(extra.daily as unknown[] | undefined)?.length) return result('Waiting for the first sync', 'Phone time appears once PocketLog has been read.');
    const pools = (snapshot as DayflowSnapshot).extra.keywordPools;
    const topics = pools?.distinctive.slice(0, 3).map(k => k.name).join(' · ');
    return result(`${count('weeklyHours')}h on the phone this week`, topics ? `Distinctive lately: ${topics}` : `${count('recordedDays')} recorded days`);
  }
  if (source === 'computai') {
    const report = (snapshot as ComputaiSnapshot).extra.report;
    return report ? result(`${compactNumber(report.tokens)} tokens in 30 days`,
      `${Math.round(report.agentHours)} agent hours${report.models[0] ? ` · top model ${report.models[0].model}` : ''}`)
      : result('Waiting for the first report', 'AI agent usage appears after the Mac syncs.');
  }
  if (source === 'statsfm') {
    const artist = top('topArtists');
    return result(artist ? `Top artist: ${artist.name}` : `${count('weeklyStreams')} weekly listens`,
      `${count('weeklyMinutes')} min · ${count('weeklyUniqueArtists')} artists · weekly summary`, artist?.image || image);
  }
  if (source === 'health') {
    const today = taipeiDay(now), from = taipeiDay(new Date(+now - 6 * 86400000));
    const days = (snapshot as HealthConnectSnapshot).extra.sleep?.days.filter(day => day.day >= from && day.day <= today && day.sessionSeconds > 0) ?? [];
    if (!days.length) return result('No sleep records in recent 7 days', 'Sleep averages appear as records arrive.');
    // "Sleep" is time asleep wherever the stages are known; only then does it leave out time awake in bed.
    const staged = days.filter(day => day.intervals?.length && day.intervals.every(session => session.stageSeconds.unknown < session.sessionSeconds));
    const amount = staged.length ? staged.reduce((sum, day) => sum + day.intervals.reduce((total, session) => total + session.asleepSeconds, 0), 0) / staged.length
      : days.reduce((sum, day) => sum + day.sessionSeconds, 0) / days.length;
    return result(`${timeAmount(amount)} average sleep`, `Recent 7 days · ${(staged.length || days.length)} recorded days${staged.length ? '' : ' · time awake included'}`);
  }
  if (source === 'youtube') {
    const channel = top('topChannels');
    return result(channel ? `Top channel: ${channel.name}` : `${count('uniqueVideos')} videos in 28 days`,
      `${count('watchEvents')} watches · ${count('uniqueChannels')} channels · recent 28 days`, channel?.thumbnailUrl || image);
  }
  if (source === 'hardcover') return result(current[0] ? `Reading: ${current[0].title}` : `${count('readCount')} books read`,
    `${count('currentlyReadingCount')} reading · ${count('toReadCount')} to read`, current[0]?.image || image);
  if (source === 'kitsu') return result(current.length ? `${current.length} in progress` : `${count('animeCompleted')} anime completed`,
    `${count('animeEpisodes')} episodes · ${count('mangaChapters')} manga chapters · lifetime`);
  if (source === 'simkl') return result(`${count('showsWatching')} shows in progress`,
    `${count('moviesCompleted')} movies · ${count('showsCompleted')} shows completed`);
  if (source === 'backloggd') return result(`${count('playedThisYear')} games played this year`,
    `${count('gamesPlayed')} played · ${count('backlog')} in backlog`);
  if (source === 'places') {
    const later = `Regions and distances appear at least ${delayText(Number(extra.delayHours))} after recording.`;
    const regions = (extra.regions as Array<{ region: string; country: string }> | undefined) ?? [];
    if (!regions.length && !stats.exploredKm2) return result('Nowhere yet', later);
    const latest = regions[0];
    // The delayed fog has nothing public until the delay has passed; lead with regions then.
    return result(stats.exploredKm2 ? `${count('exploredKm2')} km² explored` : `${count('regions')} regions visited`, latest
      ? `${count('regions')} regions · lately ${latest.region === latest.country ? latest.country : latest.region} · ${count('kmLast30Days')} km in 30 days`
      : later);
  }
  if (source === 'events') {
    const upcoming = snapshot.entries.filter(entry => ['upcoming', 'ticketed'].includes(entry.status ?? '')
      && Date.parse(entry.activityAt) >= +now).sort((a, b) => Date.parse(a.activityAt) - Date.parse(b.activityAt));
    return upcoming[0] ? result(`Next: ${upcoming[0].title}`, `${eventDay.format(new Date(upcoming[0].activityAt))} · ${upcoming.length} upcoming`, upcoming[0].image || image)
      : result(`${count('attended')} events attended`, 'No upcoming events scheduled');
  }
  return result('Platform summary', 'Explore your library and statistics.');
}

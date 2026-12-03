import { z } from 'zod';
import { config } from '../config.js';
import type { MediaEntry, SourceSnapshot } from '../data/types.js';
import type { YoutubeWatchInterval } from '../data/database.js';

// YouTube tracking lives in urtube (https://urtube.observe.tw), which keeps
// the private watch history and exposes public-safe aggregates per handle at
// /u/<handle>/summary.json. infovore mirrors two windows of that summary:
// the last 28 days for the platform page and cards, and the lifetime series
// for the time ledger. Exact watch timestamps are not on the public summary,
// so mirrored videos carry plays and time rather than a date. With a dashboard
// token, the private intervals feed additionally supplies each watch's clock
// time and seconds for coverage (see syncYoutubeIntervals).

const count = z.coerce.number().finite().catch(0);
const optionalString = z.string().catch('');

const summarySchema = z.object({
  range: z.string(),
  generatedAt: z.string().catch(() => new Date().toISOString()),
  stats: z.object({
    watchEvents: count,
    uniqueVideos: count,
    uniqueChannels: count,
    estimatedWatchSeconds: count,
    contentCoveredSeconds: count,
    actualWatchedSeconds: z.coerce.number().finite().nullable().catch(null),
    metadataCoverage: count,
    topicCoverage: count,
  }),
  daily: z.array(z.object({
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    watches: count,
    estimatedWatchSeconds: count,
  })).catch([]),
  topChannels: z.array(z.object({
    channelId: z.string().nullable().catch(null),
    name: z.string(),
    thumbnailUrl: optionalString,
    watches: count,
    estimatedWatchSeconds: count,
  })).catch([]),
  topVideos: z.array(z.object({
    videoId: z.string(),
    title: z.string(),
    url: z.string(),
    channelTitle: optionalString,
    thumbnailUrl: optionalString,
    durationSeconds: z.coerce.number().finite().nullable().catch(null),
    watches: count,
    estimatedWatchSeconds: count,
  })).catch([]),
  topics: z.array(z.object({
    slug: z.string(),
    name: z.string(),
    watches: count,
    estimatedWatchSeconds: count,
  })).catch([]),
  keywords: z.array(z.object({ term: z.string(), videos: count, score: count })).catch([]),
});

export type YoutubeSummary = z.infer<typeof summarySchema>;
export type YoutubeWindowStats = YoutubeSummary['stats'] & { range: string };
export type YoutubeChannel = YoutubeSummary['topChannels'][number];
export type YoutubeVideo = YoutubeSummary['topVideos'][number];
export type YoutubeTopic = YoutubeSummary['topics'][number];
export type YoutubeKeyword = YoutubeSummary['keywords'][number];
export type YoutubeDay = YoutubeSummary['daily'][number];

export interface YoutubeRecentVideo {
  videoId: string;
  title: string;
  channelTitle: string;
  watchedAt: string;
  precision: 'exact' | 'day';
}

export interface YoutubeExtra {
  dashboardUrl: string;
  generatedAt: string;
  // Last 28 days: what the platform page and cards show.
  recent: YoutubeWindowStats;
  lifetime: YoutubeWindowStats;
  topChannels: YoutubeChannel[];
  topVideos: YoutubeVideo[];
  recentVideos?: YoutubeRecentVideo[];
  topics: YoutubeTopic[];
  keywords: YoutubeKeyword[];
  // Lifetime per-day estimates (Taipei calendar days) for the time ledger.
  daily: YoutubeDay[];
}

export interface YoutubeMirrorOptions {
  baseUrl: string;
  handle: string;
  ownerName: string;
}

function timeLabel(seconds: number): string {
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))}m`;
  return `${Math.round(seconds / 360) / 10}h`;
}

function windowStats(summary: YoutubeSummary): YoutubeWindowStats {
  return { ...summary.stats, range: summary.range };
}

export function normalizeYoutube(
  recentDoc: unknown,
  lifetimeDoc: unknown,
  options: YoutubeMirrorOptions,
): SourceSnapshot<YoutubeExtra> {
  const recent = summarySchema.parse(recentDoc);
  const lifetime = summarySchema.parse(lifetimeDoc);
  const dashboardUrl = `${options.baseUrl}/${options.handle}`;
  // Aggregates only: the mirrored videos never enter the public timeline or
  // feeds, they exist for the platform page and cards.
  const entries: MediaEntry[] = recent.topVideos.map((video) => ({
    sourceItemId: video.videoId,
    visibility: 'summary',
    source: 'youtube',
    kind: 'video',
    title: video.title,
    image: video.thumbnailUrl,
    status: 'watched',
    activityAt: '',
    rating: null,
    extra: {
      channel: video.channelTitle,
      url: video.url,
      plays: video.watches,
      playtime: timeLabel(video.estimatedWatchSeconds),
    },
  }));
  return {
    source: 'youtube',
    profile: { id: options.handle, name: options.ownerName, avatar: '', url: dashboardUrl },
    stats: {
      watchEvents: recent.stats.watchEvents,
      uniqueVideos: recent.stats.uniqueVideos,
      uniqueChannels: recent.stats.uniqueChannels,
      estimatedHours: Math.round(recent.stats.estimatedWatchSeconds / 3600),
      lifetimeWatches: lifetime.stats.watchEvents,
      lifetimeHours: Math.round(lifetime.stats.estimatedWatchSeconds / 3600),
    },
    entries,
    extra: {
      dashboardUrl,
      generatedAt: recent.generatedAt,
      recent: windowStats(recent),
      lifetime: windowStats(lifetime),
      topChannels: recent.topChannels,
      topVideos: recent.topVideos,
      topics: recent.topics,
      keywords: recent.keywords,
      daily: lifetime.daily,
    },
  };
}

const SUMMARY_TIMEOUT_MS = 20000;

// Where a summary request failed: before response headers, or while reading
// the body. Network errors and aborts carry the class and nested cause code
// only, never the URL, so the message stays safe for /healthz and the logs.
function summaryFailure(range: string, phase: 'headers' | 'body', elapsedMs: number, err: unknown): Error {
  const name = err instanceof Error ? err.name : typeof err;
  const cause = err instanceof Error ? (err.cause as { code?: unknown } | undefined)?.code : undefined;
  const reason = name === 'TimeoutError' ? 'timed out' : 'failed';
  return new Error(`youtube: summary range=${range} ${reason} waiting for ${phase} after ${elapsedMs}ms (${name}${typeof cause === 'string' ? `/${cause}` : ''})`);
}

async function getSummary(range: '28d' | 'all'): Promise<unknown> {
  const { baseUrl, handle } = config.urtube;
  // This projection keeps topics/keywords and the time ledger, but skips
  // UrTube's channel race and topic trend work that this mirror never reads.
  const url = `${baseUrl}/u/${encodeURIComponent(handle)}/summary.json?range=${range}&detail=summary`;
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': config.userAgent },
      signal: AbortSignal.timeout(SUMMARY_TIMEOUT_MS),
    });
  } catch (err) {
    throw summaryFailure(range, 'headers', elapsed(), err);
  }
  const headersMs = elapsed();
  if (res.status === 404) throw new Error(`youtube: urtube has no public dashboard for "${handle}" (${url})`);
  if (!res.ok) throw new Error(`youtube: HTTP ${res.status} for ${url}`);
  let doc: unknown;
  try {
    doc = await res.json();
  } catch (err) {
    throw summaryFailure(range, 'body', elapsed(), err);
  }
  console.log(`[refresh] youtube summary range=${range} headers ${headersMs}ms, body ${elapsed() - headersMs}ms`);
  return doc;
}

export async function fetchYoutube(): Promise<SourceSnapshot<YoutubeExtra>> {
  // Settle both windows so a failure reports every range, not just the first.
  const [recent, lifetime, recentVideos] = await Promise.allSettled([
    getSummary('28d'), getSummary('all'), fetchYoutubeRecentVideos(),
  ]);
  if (recent.status === 'rejected' || lifetime.status === 'rejected') {
    const failures = [recent, lifetime].flatMap((r) => r.status === 'rejected' ? [r.reason instanceof Error ? r.reason.message : String(r.reason)] : []);
    throw new Error(failures.join('; '));
  }
  const snapshot = normalizeYoutube(recent.value, lifetime.value, { ...config.urtube, ownerName: config.ownerName });
  if (recentVideos.status === 'fulfilled' && recentVideos.value) {
    snapshot.extra.recentVideos = recentVideos.value;
  }
  return snapshot;
}

const intervalsSchema = z.object({
  nextSince: z.string().datetime({ offset: true }).nullable(),
  intervals: z.array(z.object({
    eventId: z.string().min(1),
    videoId: z.string().regex(/^[\w-]{11}$/).nullable().catch(null),
    title: optionalString,
    channelTitle: optionalString,
    watchedAt: z.string().datetime({ offset: true }),
    precision: z.enum(['exact', 'day']).catch('day'),
    actualWatchedSeconds: z.coerce.number().finite().nullable().catch(null),
    estimatedWatchSeconds: z.coerce.number().finite().nullable().catch(null),
  })),
});

export interface YoutubeIntervalStore {
  youtubeIntervalCheckpoint(): string | null;
  upsertYoutubeWatchIntervals(rows: YoutubeWatchInterval[]): number;
}

const INTERVAL_PAGE = 5000;
const INTERVAL_MAX_PAGES = 50;
// urtube revises the newest estimates as later events arrive, so each sync
// re-reads the day before the checkpoint.
const INTERVAL_OVERLAP_MS = 86_400_000;

async function getIntervalPage(since: string, signal: AbortSignal): Promise<z.infer<typeof intervalsSchema>> {
  const { baseUrl, handle, dashboardToken } = config.urtube;
  const url = `${baseUrl}/u/${encodeURIComponent(handle)}/intervals.json?since=${encodeURIComponent(since)}&limit=${INTERVAL_PAGE}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${dashboardToken}`, 'User-Agent': config.userAgent },
    signal,
    redirect: 'error',
  });
  if (!res.ok) throw new Error(`youtube: intervals HTTP ${res.status}`);
  const body: unknown = await res.json().catch(() => {
    signal.throwIfAborted();
    throw new Error('youtube: invalid intervals JSON');
  });
  const result = intervalsSchema.safeParse(body);
  if (!result.success) throw new Error('youtube: invalid intervals page');
  return result.data;
}

async function* getIntervalPages(since: string, signal?: AbortSignal) {
  for (let page = 0; page < INTERVAL_MAX_PAGES; page++) {
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(30_000);
    const { intervals, nextSince } = await getIntervalPage(since, signal ? AbortSignal.any([signal, timeout]) : timeout);
    signal?.throwIfAborted();
    if (nextSince !== null) {
      if (!intervals.length) throw new Error('youtube: empty intervals page with a continuation');
      if (!(Date.parse(nextSince) > Date.parse(since))) {
        throw new Error('youtube: intervals cursor did not advance');
      }
    }
    yield intervals;
    if (nextSince === null) return;
    // Compare instants, but send back the server's cursor as received.
    since = nextSince;
  }
  throw new Error(`youtube: intervals pagination exceeded ${INTERVAL_MAX_PAGES} pages`);
}

// Project only the latest distinct, identifiable videos from the same
// 28-day period as the overview. The interval cursor runs oldest first.
async function fetchYoutubeRecentVideos(): Promise<YoutubeRecentVideo[] | undefined> {
  if (!config.urtube.publicRecent || !config.urtube.dashboardToken) return undefined;
  const signal = AbortSignal.timeout(15_000);
  const since = new Date(Date.now() - 28 * 86_400_000).toISOString();
  const videos = new Map<string, YoutubeRecentVideo>();
  for await (const intervals of getIntervalPages(since, signal)) {
    for (const { videoId, title, channelTitle, watchedAt, precision } of intervals) {
      if (!videoId || !title.trim()) continue;
      const timestamp = new Date(watchedAt).toISOString();
      const previous = videos.get(videoId);
      if (previous && (previous.watchedAt > timestamp ||
        (previous.watchedAt === timestamp && previous.precision === 'exact'))) continue;
      videos.set(videoId, { videoId, title, channelTitle, watchedAt: timestamp, precision });
    }
  }
  return [...videos.values()].sort((a, b) =>
    b.watchedAt.localeCompare(a.watchedAt) || a.videoId.localeCompare(b.videoId)).slice(0, 10);
}

// Pull every watch interval since the stored checkpoint (all history on the
// first run) and keep only its clock time and seconds. Returns rows stored,
// or null when no dashboard token is configured.
export async function syncYoutubeIntervals(store: YoutubeIntervalStore, signal?: AbortSignal): Promise<number | null> {
  if (!config.urtube.dashboardToken) return null;
  const checkpoint = store.youtubeIntervalCheckpoint();
  const since = checkpoint ? new Date(Date.parse(checkpoint) - INTERVAL_OVERLAP_MS).toISOString() : '2000-01-01T00:00:00.000Z';
  let stored = 0;
  for await (const intervals of getIntervalPages(since, signal)) {
    signal?.throwIfAborted();
    stored += store.upsertYoutubeWatchIntervals(intervals.map((entry) => ({
      eventId: entry.eventId,
      watchedAt: new Date(entry.watchedAt).toISOString(),
      precision: entry.precision,
      seconds: entry.actualWatchedSeconds ?? entry.estimatedWatchSeconds ?? 0,
      method: entry.actualWatchedSeconds === null ? 'estimated' : 'measured',
    })));
  }
  return stored;
}

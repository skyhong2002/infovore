import { buildRhythmCard } from './output/rhythm.js';
import { backloggdLibrarySection } from './output/backloggd-library.js';
import { syncBackloggdLibrary } from './backloggd/sync.js';
import { join, dirname } from 'node:path';
import { measureRead } from './data/read-timing.js';
import { buildNowCard } from './output/now.js';
import { buildCloudTerms, buildWordCloudCard, type CloudEntry, type CloudTerm } from './output/cloud.js';
import { taikoArchive, taikoRanking } from './output/taiko.js';
import { platformOverview, platformSync } from './output/overview.js';
import { notFoundPage, problemPage, publicError, statusPage, type StatusSource } from './output/status.js';
import { securityHeaders } from './security-headers.js';
import { buildDayflowCard, buildDayflowKeywordsCard, buildDayflowCategoriesCard } from './output/dayflow.js';
import { buildAiAgentsCard, buildAiAgentsLightCard } from './output/computai.js';
import type { ComputaiSnapshot } from './computai/types.js';
import { dayflowDay, type DayflowSnapshot } from './dayflow/types.js';
import { activityFromEntry } from './data/activity.js';
import { IN_PROGRESS_STATUSES, PAUSED_STATUSES, QUEUED_STATUSES, isQueued, selectCurrent, selectQueued } from './data/status.js';
import { recordedShare } from './data/coverage.js';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Hono, type Context } from 'hono';
import { locationPage, locationScript } from './output/location.js';
import { landJson, placesMapScript, placesMapVersion } from './output/places-map.js';
import { delayText } from './location/zones.js';
import { lastSeenRegion, placesRecentPng, placesSnapshot, publicCutoff, PUBLIC_MAX_ZOOM } from './location/public.js';
import { RECENT_BANDS, RECENT_MAX_ZOOM, type RecentBand } from './location/recent.js';
import { compress } from 'hono/compress';
import { config } from './config.js';
import { getCache, restoreCache, setCache, setCacheError } from './data/cache.js';
import { taipeiDay } from './data/time.js';
import { Repository, type DailyTimeSeries, type TimeSpentSummary, type TimeWindows } from './data/database.js';
import { selectHomepageActivities } from './data/activity.js';
import { scheduleState, withDeadline } from './data/schedule.js';
import type { SourceSnapshot } from './data/types.js';
import { fetchBackloggd } from './sources/backloggd.js';
import { fetchKitsu } from './sources/kitsu.js';
import { fetchStatsfm } from './sources/statsfm.js';
import { fetchSimkl } from './sources/simkl.js';
import { fetchHardcover } from './sources/hardcover.js';
import { fetchYoutube, syncYoutubeIntervals, type YoutubeExtra } from './sources/youtube.js';
import { rasterize } from './output/render.js';
import { RasterCache } from './output/raster-cache.js';
import { activityRss } from './output/feed.js';
import { apiPage, html, nowPage, platformPath, profilePage, searchPage, shell, stylesVersion } from './output/pages.js';
import { wrappedPage } from './output/wrapped.js';
import type { SyncFacts } from './output/sync-state.js';
import { baseStyles } from './output/styles.js';
import { COPY_SCRIPT, inlineScript } from './output/scripts.js';
import { homePage } from './output/home.js';
import { dashboardActivities } from './health/home.js';
import { cardTitle, platformIndexPage, platformPage, platformProblemPage, youtubeRecentSection, type PlatformDefinition, type PlatformSummary } from './output/platforms.js';
import { statsPage, TIME_WINDOW_KEYS } from './output/stats.js';
import { sitemapXml } from './seo.js';
import { handleMcpRequest } from './mcp.js';
import { buildBackloggdCard } from './output/backloggd.js';
import { buildKitsuCard, buildKitsuAnimeCard, buildKitsuMangaCard } from './output/kitsu.js';
import { buildStatsfmCard, buildStatsfmAlbumsCard, buildStatsfmArtistsCard } from './output/statsfm.js';
import { buildSimklCard, buildSimklMoviesCard, buildSimklShowsCard } from './output/simkl.js';
import { buildHardcoverCard } from './output/hardcover.js';
import { buildYoutubeChannelsCard, buildYoutubeOverviewCard, buildYoutubeTopicsCard } from './output/youtube.js';
import { buildHealthCard, buildHealthSleepCard, buildHealthSleepStagesCard, buildHealthExerciseCard, buildHealthStepsCard } from './output/health.js';

// Registration point: a new source module goes in `src/sources/`, returns a
// `SourceSnapshot`, and gets one entry here. A new output module goes in
// `src/output/`, takes a `SourceSnapshot`, and gets one entry in `cards`
// below (or its own registry, for a non-card output like a feed) — neither
// registration touches any other source or output module.
const fetchers: Record<string, () => Promise<SourceSnapshot<unknown>>> = {
  backloggd: fetchBackloggd,
  kitsu: fetchKitsu,
  statsfm: fetchStatsfm,
  simkl: fetchSimkl,
  hardcover: fetchHardcover,
  youtube: fetchYoutube,
};

interface CardDefinition {
  source: string;
  build: (data: SourceSnapshot<unknown>) => Promise<string>;
}

function defineCard<T>(source: string, build: (data: SourceSnapshot<T>) => Promise<string>): CardDefinition {
  return { source, build: (data) => build(data as SourceSnapshot<T>) };
}

const cards: Record<string, CardDefinition> = {
  backloggd: defineCard('backloggd', buildBackloggdCard),
  kitsu: defineCard('kitsu', buildKitsuCard),
  'kitsu-anime': defineCard('kitsu', buildKitsuAnimeCard),
  'kitsu-manga': defineCard('kitsu', buildKitsuMangaCard),
  statsfm: defineCard('statsfm', buildStatsfmCard),
  'statsfm-albums': defineCard('statsfm', buildStatsfmAlbumsCard),
  'statsfm-artists': defineCard('statsfm', buildStatsfmArtistsCard),
  simkl: defineCard('simkl', buildSimklCard),
  'simkl-movies': defineCard('simkl', buildSimklMoviesCard),
  'simkl-shows': defineCard('simkl', buildSimklShowsCard),
  hardcover: defineCard('hardcover', buildHardcoverCard),
  youtube: defineCard('youtube', buildYoutubeOverviewCard),
  'youtube-channels': defineCard('youtube', buildYoutubeChannelsCard),
  'youtube-topics': defineCard('youtube', buildYoutubeTopicsCard),
  dayflow: defineCard('dayflow', buildDayflowCard),
  'dayflow-keywords': defineCard('dayflow', buildDayflowKeywordsCard),
  'dayflow-categories': defineCard('dayflow', buildDayflowCategoriesCard),
  pocketlog: defineCard('pocketlog', buildDayflowCard),
  'pocketlog-keywords': defineCard('pocketlog', buildDayflowKeywordsCard),
  'pocketlog-categories': defineCard('pocketlog', buildDayflowCategoriesCard),
  health: defineCard('health', buildHealthCard),
  'health-sleep': defineCard('health', buildHealthSleepCard),
  'health-sleep-stages': defineCard('health', buildHealthSleepStagesCard),
  'health-exercise': defineCard('health', buildHealthExerciseCard),
  'health-steps': defineCard('health', buildHealthStepsCard),
  'ai-agents': defineCard('computai', buildAiAgentsCard),
  'ai-agents-light': defineCard('computai', buildAiAgentsLightCard),
};

// The ingest token can be shared with other sources. Publishing Health also requires opt-in via SOURCES when set.
function healthEnabled(): boolean {
  return Boolean(config.healthConnect.token) && config.sourceEnabled('health');
}

const repository = new Repository(config.databasePath, { dayflowQuality: Boolean(config.dayflow.quality) });

async function renderCards(name: string, data: SourceSnapshot<unknown>): Promise<void> {
  for (const [cardName, card] of Object.entries(cards)) {
    if (card.source !== name) continue;
    try {
      setCache(`svg:${cardName}`, await card.build(data));
    } catch (err) {
      console.error(`[render] ${cardName} failed:`, err);
    }
  }
}

// Restore the last-good snapshot before making network requests. A restart
// therefore serves data immediately and an upstream outage cannot blank the
// site.
for (const saved of repository.loadSnapshots()) {
  restoreCache(`data:${saved.snapshot.source}`, saved.snapshot, Date.parse(saved.fetchedAt), saved.error ?? undefined);
  await renderCards(saved.snapshot.source, saved.snapshot);
}
if (healthEnabled()) {
  await renderCards('health', repository.healthConnectSnapshot(config.ownerName));
}

// One refresh per source at a time. A refresh still pending after the deadline
// is failed and released; if it ever resumes, it is ignored instead of
// overwriting a newer run.
const SOURCE_DEADLINE_MS = 10 * 60_000;
// Left by `backloggd-backfill crawl`; the daily library sync updates it in place.
const backloggdArchivePath = process.env.BACKLOGGD_ARCHIVE_PATH
  ?? join(dirname(config.databasePath), 'backloggd-archive.json');
const runningSources = new Map<string, number>();

// Daily and never fatal: runs detached so a slow crawl cannot hold the source
// refresh lock, keeps the last good library when it fails, and the next
// hourly refresh retries.
let backloggdLibraryRunning = false;
async function refreshBackloggdLibrary(): Promise<void> {
  if (backloggdLibraryRunning) return;
  backloggdLibraryRunning = true;
  try {
    const synced = await syncBackloggdLibrary(repository, { archivePath: backloggdArchivePath, username: config.backloggd.username });
    if (synced) console.log(`[refresh] backloggd library ok (${synced.inserted} new activities, ${synced.datedGames} dated games)`);
  } catch (err) {
    console.error(`[refresh] backloggd library failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    backloggdLibraryRunning = false;
  }
}

async function refreshSource(name: string, isRetry = false, deadlineMs = SOURCE_DEADLINE_MS): Promise<void> {
  if (runningSources.has(name)) {
    console.warn(`[refresh] ${name} skipped: previous run still in progress`);
    return;
  }
  runningSources.set(name, Date.now());
  let syncId: number | null = null;
  let settled = false;
  try {
    syncId = repository.startSync(name);
    const id = syncId;
    await withDeadline((async () => {
      const data = await fetchers[name]();
      if (settled) return;
      const fetchedAt = new Date();
      const persisted = measureRead('source_persistence', () => repository.finishSync(id, data, fetchedAt.toISOString()));
      settled = true;
      // Publish the same snapshot and sync time a restart would restore.
      // The separate time ledger can fail after the archive has committed.
      restoreCache(`data:${name}`, data, fetchedAt.getTime());
      try {
        measureRead('time_ledger', () => repository.recordTimeLedger(data));
      } catch {
        console.error(`[refresh] ${name} time ledger failed`);
      }
      await renderCards(name, data);
      console.log(`[refresh] ${name} ok (${persisted.inserted} new, ${persisted.updated} seen)`);
      if (name === 'backloggd') void refreshBackloggdLibrary();
      if (name === 'youtube') {
        // Coverage intervals ride along with the summary refresh but must not
        // fail the public mirror when the private feed is unavailable.
        try {
          const stored = await syncYoutubeIntervals(repository);
          if (stored !== null) console.log(`[refresh] youtube intervals ok (${stored} rows)`);
        } catch (err) {
          console.error(`[refresh] youtube intervals failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    })(), deadlineMs, `${name} refresh`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[refresh] ${name} failed: ${msg}`);
    // Data already persisted means only post-processing failed; the run stands.
    if (!settled) {
      settled = true;
      setCacheError(`data:${name}`, msg);
      try {
        if (syncId !== null) repository.failSync(syncId, name, msg);
      } catch (dbErr) {
        console.error(`[refresh] ${name} could not record failure: ${dbErr instanceof Error ? dbErr.message : String(dbErr)}`);
      }
      if (!isRetry) {
        setTimeout(() => void refreshSource(name, true, deadlineMs), 2 * 60 * 1000);
      }
    }
  } finally {
    runningSources.delete(name);
  }
}

const activeSources = Object.keys(fetchers).filter((n) => config.sourceEnabled(n));

async function refreshAll(): Promise<void> {
  await Promise.allSettled(activeSources.map((n) => refreshSource(n)));
  if (healthEnabled()) {
    await renderCards('health', repository.healthConnectSnapshot(config.ownerName));
  }
}

const app = new Hono();
// HTML and SVG cards are large and highly compressible; Traefik does not compress.
app.use('*', compress());
// Baseline hardening (including the CSP, see security-headers.ts) for every
// response. Framing is limited to this origin.
app.use('*', async (c, next) => {
  await next();
  for (const [name, value] of Object.entries(securityHeaders)) c.header(name, value);
});
// Private location history (src/location): a data-free page plus two reads
// that need the location token. Never part of the public projections.
const locationReady = (c: Context): Response | null => {
  c.header('Cache-Control', 'no-store');
  c.header('X-Robots-Tag', 'noindex, nofollow');
  c.header('Vary', 'Authorization');
  if (!config.location.token) return c.json({ error: 'Location is not configured' }, 404);
  const auth = c.req.header('authorization');
  const supplied = Buffer.from(auth?.startsWith('Bearer ') ? auth.slice(7) : '');
  const expected = Buffer.from(config.location.token);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return c.json({ error: 'Unauthorized' }, 401);
  return null;
};
app.get('/location', (c) => {
  if (!config.location.token) return c.notFound();
  c.header('X-Robots-Tag', 'noindex, nofollow');
  c.header('Cache-Control', 'no-store');
  return c.html(locationPage());
});
app.get('/location.js', (c) => c.body(locationScript, 200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' }));
app.get('/api/location/status', (c) => locationReady(c) ?? c.json(repository.location.status()));
// Fog of World exploration mirrored from Dropbox (src/fog): its totals and a
// fog overlay per map tile (dark where unexplored), drawn over the location map.
app.get('/api/location/fog/status', (c) => locationReady(c) ?? c.json({ configured: Boolean(config.fog.dropbox), ...repository.fog.status() }));
app.get('/api/location/fog/:z/:x/:file', (c) => {
  const refused = locationReady(c);
  if (refused) return refused;
  const match = /^(\d+)\.png$/.exec(c.req.param('file'));
  const png = match ? repository.fog.png(Number(c.req.param('z')), Number(c.req.param('x')), Number(match[1])) : null;
  if (!png) return c.json({ error: 'Invalid tile' }, 400);
  return c.body(new Uint8Array(png), 200, { 'Content-Type': 'image/png' });
});
app.get('/api/location/days', (c) => {
  const refused = locationReady(c);
  if (refused) return refused;
  const from = c.req.query('from') ?? '', to = c.req.query('to') ?? '';
  const valid = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
  const span = valid(from) && valid(to) ? (Date.parse(to) - Date.parse(from)) / 86_400_000 : -1;
  if (span < 0 || span > 62) return c.json({ error: 'Invalid range' }, 400);
  return c.json({ days: repository.location.recordedDays(from, to) });
});
app.get('/api/location/day', (c) => {
  const refused = locationReady(c);
  if (refused) return refused;
  const day = c.req.query('day') ?? taipeiDay(new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) {
    return c.json({ error: 'Invalid day' }, 400);
  }
  return c.json(repository.location.day(day));
});
// Public Places (src/location/public.ts): regions, distances and a coarse fog
// map, delayed and with the privacy zones left out. Off without a zone.
const placesEnabled = Boolean(config.places) && config.sourceEnabled('places');
const placesPlatform: PlatformDefinition = {
  source: 'places', title: 'Places', accent: '#7fd8be', jsonUrl: '/api/places.json', logo: '/logos/places.png',
  description: `Ground explored in Fog of World, regions visited and distance travelled, ${config.places ? `at least ${delayText(config.places.delayHours)} behind` : 'delayed'} and with private areas left out.`,
};
const currentPlaces = (now = new Date()) => placesSnapshot(repository.location, repository.fog, config.places!, config.ownerName, now);
app.get('/places.js', (c) => c.body(placesMapScript, 200, {
  'Content-Type': 'text/javascript; charset=utf-8',
  'Cache-Control': c.req.query('v') === placesMapVersion ? 'public, max-age=31536000, immutable' : 'no-cache',
}));
app.get('/places/land.json', (c) => c.body(new Uint8Array(landJson), 200, {
  'Content-Type': 'application/json',
  'Cache-Control': c.req.query('v') === placesMapVersion ? 'public, max-age=31536000, immutable' : 'no-cache',
}));
app.get('/api/places.json', (c) => {
  if (!placesEnabled) return c.notFound();
  c.header('Cache-Control', 'no-cache');
  return c.json(currentPlaces().extra);
});
app.get('/api/places/recent/:band/:z/:x/:file', (c) => {
  if (!placesEnabled) return c.notFound();
  const band = c.req.param('band') as RecentBand;
  const match = /^(\d+)\.png$/.exec(c.req.param('file'));
  const z = Number(c.req.param('z'));
  const png = match && RECENT_BANDS.includes(band) && z <= RECENT_MAX_ZOOM
    ? placesRecentPng(repository.location, repository.fog, config.places!, config.ownerName, band, z, Number(c.req.param('x')), Number(match[1])) : null;
  if (!png) return c.json({ error: 'Invalid tile' }, 400);
  return c.body(new Uint8Array(png), 200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' });
});
app.get('/api/places/fog/:z/:x/:file', (c) => {
  if (!placesEnabled) return c.notFound();
  const match = /^(\d+)\.png$/.exec(c.req.param('file'));
  const z = Number(c.req.param('z'));
  const cutoff = new Date(publicCutoff(config.places!, new Date())).toISOString();
  const png = match && z <= PUBLIC_MAX_ZOOM
    ? repository.fog.publicPng(z, Number(c.req.param('x')), Number(match[1]), cutoff, config.places!.zones) : null;
  if (!png) return c.json({ error: 'Invalid tile' }, 400);
  return c.body(new Uint8Array(png), 200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' });
});
const dayflowEnabled = Boolean(config.dayflow.token) && config.sourceEnabled('dayflow');
// PocketLog (src/pocketlog): phone activity the ingest service reads from the
// owner's PocketLog server. Only daily category time and fixed-vocabulary
// keywords are public.
const pocketlogEnabled = Boolean(config.pocketlog) && config.sourceEnabled('pocketlog');
const pocketlogPlatform: PlatformDefinition = {
  source: 'pocketlog', title: 'PocketLog', accent: '#b5adff', cards: ['pocketlog', 'pocketlog-keywords', 'pocketlog-categories'],
  jsonUrl: '/api/pocketlog.json', logo: '/logos/pocketlog.png',
  description: 'Daily phone activity, category breakdowns and active time from PocketLog.',
};
const currentPocketlog = (now = new Date()) => repository.pocketlog.snapshot(config.ownerName, now);
app.get('/api/pocketlog.json', (c) => {
  if (!pocketlogEnabled) return c.json({ error: 'PocketLog is not configured' }, 404);
  c.header('Cache-Control', 'no-cache');
  return c.json({ fetchedAt: repository.pocketlog.status().lastSuccessAt, data: currentPocketlog() });
});
const taikoEnabled = Boolean(config.taiko.token) && config.sourceEnabled('taiko');
const taikoPlatform: PlatformDefinition = {
  source: 'taiko', title: '太鼓の達人 · Taiko no Tatsujin', accent: '#ff7254', logo: '/logos/taiko.png',
  jsonUrl: '/api/taiko.json', url: 'https://donderhiroba.jp/',
  description: 'Arcade scores and hit counts from Donder Hiroba. Repeat plays can share one chart record. Dates marked “observed” are the day the change was first seen in Taipei.',
};
const currentTaiko = () => repository.taikoSnapshot(config.ownerName);
app.get('/api/taiko.json', (c) => {
  if (!taikoEnabled) return c.json({ error: 'Taiko is not configured' }, 404);
  c.header('Cache-Control', 'no-cache');
  return c.json({ data: currentTaiko() });
});
const computaiEnabled = Boolean(config.computai.token) && config.sourceEnabled('computai');

// Health inspects sync metadata only. Register it before snapshot/card
// middleware so a probe neither starts nor waits for unrelated rendering.
app.get('/healthz', (c) => {
  const now = Date.now();
  const maxAgeMs = config.maxSourceAgeHours * 60 * 60 * 1000;
  // `fresh` (MAX_SOURCE_AGE_HOURS) decides the overall status as before;
  // `delayed` uses the source's own threshold (shorter for Health, which a
  // phone pushes) and only informs: a phone that stopped syncing is not an
  // outage of this service, so it never turns healthy into degraded early.
  const entry = (source: string, ageMs: number | null, error: string | null) => {
    const delayAfterHours = config.delayAfterHours(source);
    return {
      source, fresh: ageMs !== null && ageMs <= maxAgeMs, ageMs, error,
      delayed: ageMs === null || ageMs > delayAfterHours * 3_600_000, delayAfterHours,
    };
  };
  const sources: Array<ReturnType<typeof entry>> = activeSources.map((name) => {
    const cached = getCache(`data:${name}`);
    return entry(name, cached?.data ? now - cached.fetchedAt : null, publicError(cached?.error));
  });
  if (healthEnabled()) {
    const lastSyncedAt = repository.healthConnectStatus().lastSyncedAt;
    sources.push(entry('health', lastSyncedAt ? now - Date.parse(lastSyncedAt) : null, null));
  }
  if (dayflowEnabled) {
    const synced = repository.dayflow.status().lastSyncedAt;
    sources.push(entry('dayflow', synced ? now - Date.parse(synced) : null, null));
  }
  if (computaiEnabled) {
    const synced = repository.computai.status().lastSyncedAt;
    sources.push(entry('computai', synced ? now - Date.parse(synced) : null, null));
  }
  if (pocketlogEnabled) {
    const status = repository.pocketlog.status();
    sources.push(entry('pocketlog', status.lastSuccessAt ? now - Date.parse(status.lastSuccessAt) : null, status.lastError ? 'sync failed' : null));
  }
  if (taikoEnabled) {
    const synced = repository.taikoSyncedAt();
    sources.push(entry('taiko', synced ? now - Date.parse(synced) : null, null));
  }
  const freshCount = sources.filter((source) => source.fresh).length;
  const status = freshCount === 0 ? 'unhealthy' : sources.every((source) => source.fresh && !source.error) ? 'healthy' : 'degraded';
  return c.json({ status, maxSourceAgeHours: config.maxSourceAgeHours, sources }, status === 'unhealthy' ? 503 : 200);
});

// Stable public HTML pages only: no search/query variants, JSON, cards, MCP or
// ingest. A platform is listed only while its page serves 200, i.e. it has a
// last-good snapshot (restored from SQLite, so an upstream outage keeps it).
// Like /healthz, registered before the card middleware; rebuilt at most hourly.
let sitemapCache: { hour: number; body: string } | null = null;
app.get('/sitemap.xml', (c) => {
  const hour = Math.floor(Date.now() / (60 * 60_000));
  if (sitemapCache?.hour !== hour) {
    const platforms = sections.filter((s) => s.source === 'health' || getCache(`data:${s.source}`)?.data).map((s) => s.source);
    if (repository.countBySource().events) platforms.push('events');
    if (taikoEnabled) platforms.push('taiko');
    if (placesEnabled) platforms.push('places');
    if (pocketlogEnabled) platforms.push('pocketlog');
    sitemapCache = { hour, body: sitemapXml(config.publicBaseUrl, [
      '/', '/now', '/stats', '/platforms', ...platforms.map(platformPath),
      '/profile', '/cards', ...repository.activityYears().map((year) => `/wrapped/${year}`),
    ]) };
  }
  c.header('Content-Type', 'application/xml; charset=UTF-8');
  c.header('Cache-Control', 'public, max-age=3600');
  return c.body(sitemapCache.body);
});

// Cards that clip "in progress" spans at the current time are keyed on a
// coarse clock so a visit every minute does not re-render them every minute.
const QUARTER_HOUR = 15 * 60_000;
const HOUR = 60 * 60_000;
const roundedNow = (step: number) => new Date(Math.floor(Date.now() / step) * step);
// New Dayflow data rebuilds the snapshot before the request continues. When
// only the clock moved (today's in-progress totals), it rebuilds at most every
// five minutes, after the response, so no visitor waits for it.
const FIVE_MINUTES = 5 * 60_000;
let dayflowRevision = -1;
let dayflowClock = -1;
let dayflowRefresh: ReturnType<typeof setTimeout> | null = null;
const activityCards = {
  dayflow: { revision: '', pending: null as Promise<void> | null },
  pocketlog: { revision: '', pending: null as Promise<void> | null },
};
async function refreshActivityCards(source: keyof typeof activityCards, revision: number, snapshot: () => DayflowSnapshot) {
  const state = activityCards[source];
  if (state.pending) await state.pending;
  const key = `${revision}:${Math.floor(Date.now() / QUARTER_HOUR)}`;
  if (state.revision === key) return;
  const render = async () => {
    const data = snapshot();
    const rendered = await Promise.all(Object.entries(cards).filter(([, card]) => card.source === source)
      .map(async ([name, card]) => [name, await card.build(data)] as const));
    for (const [name, svg] of rendered) setCache(`svg:${name}`, svg);
    state.revision = key;
  };
  if (state.revision.startsWith(`${revision}:`) && getCache(`svg:${source}`)?.data) {
    state.pending = new Promise((resolve) => setTimeout(resolve, 0)).then(render).catch((error) => {
      console.error(`Could not refresh ${source} cards`, error);
    }).finally(() => { state.pending = null; });
  } else {
    state.pending = render().finally(() => { state.pending = null; });
    await state.pending;
  }
}
function rebuildDayflow(status = repository.dayflow.status()): void {
  restoreCache('data:dayflow', repository.dayflow.snapshot(config.ownerName), status.lastSyncedAt ? Date.parse(status.lastSyncedAt) : 0);
  dayflowRevision = status.revision;
  dayflowClock = Math.floor(Date.now() / FIVE_MINUTES);
}
app.use('*', async (c, next) => {
  if (dayflowEnabled && c.req.method === 'GET') {
    const status = repository.dayflow.status();
    if (status.revision !== dayflowRevision || !getCache('data:dayflow')) rebuildDayflow(status);
    else if (Math.floor(Date.now() / FIVE_MINUTES) !== dayflowClock && !dayflowRefresh) {
      dayflowRefresh = setTimeout(() => { dayflowRefresh = null; rebuildDayflow(); }, 0);
    }
    if (c.req.path === '/cards' || c.req.path === '/platforms/dayflow' || /^\/card\/dayflow(?:-keywords|-categories)?\.(svg|png|webp)$/.test(c.req.path)) {
      await refreshActivityCards('dayflow', status.revision, () => getCache<DayflowSnapshot>('data:dayflow')!.data!);
    }
  }
  if (pocketlogEnabled && c.req.method === 'GET' &&
      (c.req.path === '/cards' || c.req.path === '/platforms/pocketlog' || /^\/card\/pocketlog(?:-keywords|-categories)?\.(svg|png|webp)$/.test(c.req.path))) {
    await refreshActivityCards('pocketlog', repository.pocketlog.status().revision, currentPocketlog);
  }
  await next();
});

// ComputAI pushes one rolling 30-day report from the Mac; re-render its cards
// only when a newer report arrives.
let computaiRevision = -1;
let computaiRender: Promise<void> | null = null;
app.use('*', async (c, next) => {
  if (computaiEnabled && c.req.method === 'GET') {
    if (computaiRender) await computaiRender;
    const status = repository.computai.status();
    if (status.revision !== computaiRevision) {
      computaiRender = (async () => {
        const snapshot = repository.computai.snapshot(config.ownerName);
        restoreCache('data:computai', snapshot, status.lastSyncedAt ? Date.parse(status.lastSyncedAt) : 0);
        const rendered = await Promise.all(Object.entries(cards).filter(([, card]) => card.source === 'computai')
          .map(async ([name, card]) => [name, await card.build(snapshot)] as const));
        for (const [name, svg] of rendered) setCache(`svg:${name}`, svg);
        computaiRevision = status.revision;
      })();
      try { await computaiRender; } finally { computaiRender = null; }
    }
  }
  await next();
});

// This card combines sources, so its cache follows the resulting coverage,
// including independent ingestion and midnight rollover, rather than one sync.
let rhythmKey = '';
let rhythmRender: Promise<void> | null = null;
app.use('*', async (c, next) => {
  if (c.req.method === 'GET' && (c.req.path === '/cards' || /^\/card\/activity-rhythm\.(svg|png|webp)$/.test(c.req.path))) {
    if (rhythmRender) await rhythmRender;
    const now = roundedNow(QUARTER_HOUR);
    const days = repository.activityCoverage(now, { dayflow: dayflowEnabled, computai: computaiEnabled, pocketlog: pocketlogEnabled,
      health: healthEnabled() });
    const key = JSON.stringify(days);
    if (key !== rhythmKey) {
      rhythmRender = (async () => {
        setCache('svg:activity-rhythm', await buildRhythmCard(config.ownerName, days));
        rhythmKey = key;
      })();
      try { await rhythmRender; } finally { rhythmRender = null; }
    }
  }
  await next();
});

// The card includes the last successful sync even when the selected rows stay the same.
let nowCardKey = '';
let nowCardRender: Promise<void> | null = null;
app.use('*', async (c, next) => {
  if (c.req.method === 'GET' && (c.req.path === '/cards' || /^\/card\/now\.(svg|png|webp)$/.test(c.req.path))) {
    if (nowCardRender) await nowCardRender;
    const now = new Date(Math.floor(Date.now() / 60000) * 60000);
    const { activities } = dashboardView(now);
    const current = selectCurrent([...activities, ...presentCandidates()], now, 4).current;
    const upcoming = upcomingActivities(now.toISOString(), 3);
    // Health, Dayflow and ComputAI have dedicated cards; keep this one to media and events.
    const recent = latestSourceActivities(activities.filter((a) => !['health', 'dayflow', 'computai'].includes(a.source))).slice(0, 5);
    const updated = lastUpdatedLabel();
    const key = JSON.stringify([updated, now.toISOString().slice(0, 10), ...[current, upcoming, recent].map((list) => list.map((a) => `${a.id}:${a.status}`))]);
    if (key !== nowCardKey) {
      nowCardRender = (async () => {
        setCache('svg:now', await buildNowCard(config.ownerName, { current, upcoming, recent, updated }));
        nowCardKey = key;
      })();
      try { await nowCardRender; } finally { nowCardRender = null; }
    }
  }
  await next();
});

// The word cloud spans every media source over a rolling window, so its cache
// follows the resulting term list (which also moves as days fall out of the
// window) rather than any one sync.
const WORD_CLOUD_DAYS = 28;
let wordCloudKey = '';
let dayflowCloudCache: { key: string; terms: CloudEntry[] } | null = null;
let wordCloudRender: Promise<void> | null = null;
// Terms for the rolling word cloud, cached per hour and Dayflow revision.
let cloudTermsCache: { key: string; terms: CloudTerm[] } | null = null;
function currentCloudTerms(): CloudTerm[] {
    return measureRead('cloud_terms', readCloudTerms);
}
function readCloudTerms(): CloudTerm[] {
    const now = roundedNow(HOUR);
    const cacheKey = `${+now}:${dayflowEnabled ? repository.dayflow.status().revision : ''}:${repository.countPublicActivities()}`;
    if (cloudTermsCache?.key === cacheKey) return cloudTermsCache.terms;
    const since = new Date(now.getTime() - WORD_CLOUD_DAYS * 86_400_000).toISOString();
    const youtube = getCache<SourceSnapshot<YoutubeExtra>>('data:youtube')?.data;
    const extras: CloudEntry[] = [];
    if (dayflowEnabled) {
      // Keyword extraction over 28 days of Dayflow text only reruns for new data or a new hour.
      const key = `${repository.dayflow.status().revision}:${+now}`;
      if (dayflowCloudCache?.key !== key) {
        dayflowCloudCache = { key, terms: repository.dayflow.cloudTerms(dayflowDay(new Date(since)), now)
          .map((keyword) => ({ source: 'dayflow', kind: 'computer' as const, label: keyword.name, count: keyword.mentions, seconds: keyword.seconds })) };
      }
      extras.push(...dayflowCloudCache.terms);
    }
    if (healthEnabled()) {
      extras.push(...repository.healthExerciseSince(since)
        .map((exercise) => ({ source: 'health', kind: 'fitness' as const, label: exercise.title, count: exercise.sessions, seconds: exercise.seconds })));
    }
    const terms = buildCloudTerms(repository.activitiesSince(since).filter((activity) => !isQueued(activity.status)), youtube?.extra.topChannels ?? [], extras);
    cloudTermsCache = { key: cacheKey, terms };
    return terms;
}
app.use('*', async (c, next) => {
  if (c.req.method === 'GET' && (c.req.path === '/cards' || /^\/card\/word-cloud(?:-plain)?\.(svg|png|webp)$/.test(c.req.path))) {
    if (wordCloudRender) await wordCloudRender;
    const terms = currentCloudTerms();
    const key = JSON.stringify(terms);
    if (key !== wordCloudKey) {
      wordCloudRender = (async () => {
        setCache('svg:word-cloud', await buildWordCloudCard(terms, { days: WORD_CLOUD_DAYS, ownerName: config.ownerName }));
        setCache('svg:word-cloud-plain', await buildWordCloudCard(terms, { days: WORD_CLOUD_DAYS, ownerName: config.ownerName, plain: true }));
        wordCloudKey = key;
      })();
      try { await wordCloudRender; } finally { wordCloudRender = null; }
    }
  }
  await next();
});

// The ingest service writes the shared database independently of the hourly
// source refresh. Regenerate Health's card when a new batch arrives.
let healthCardRevision = '';
let healthCardRefresh: Promise<void> | null = null;
app.use('*', async (c, next) => {
  if (healthEnabled() && (
    c.req.path === '/platforms/health' || c.req.path === '/cards' ||
    /^\/card\/health(?:-[a-z-]+)?\.(svg|png|webp)$/.test(c.req.path)
  )) {
    if (healthCardRefresh) await healthCardRefresh;
    const synced = repository.healthConnectStatus().lastSyncedAt;
    const revision = `${synced}:${new Date().toISOString().slice(0, 10)}`;
    const rendered = Boolean(getCache('svg:health')?.data);
    // Startup already rendered these cards from the current data.
    if (!healthCardRevision && rendered) healthCardRevision = revision;
    if (revision !== healthCardRevision) {
      const render = async () => {
        const snapshot = repository.healthConnectSnapshot(config.ownerName);
        // Publish one coherent revision only after every variant renders successfully.
        const variants = await Promise.all(Object.entries(cards).filter(([, card]) => card.source === 'health')
          .map(async ([name, card]) => [name, await card.build(snapshot)] as const));
        for (const [name, svg] of variants) setCache(`svg:${name}`, svg);
        healthCardRevision = revision;
      };
      // Same sync, only the date moved: serve yesterday's render once and
      // refresh after this response.
      if (healthCardRevision.startsWith(`${synced}:`) && rendered) {
        healthCardRefresh = new Promise((resolve) => setTimeout(resolve, 0)).then(render).finally(() => { healthCardRefresh = null; });
      } else {
        healthCardRefresh = render();
        try { await healthCardRefresh; } finally { healthCardRefresh = null; }
      }
    }
  }
  await next();
});
const ogImage = readFileSync(new URL('../assets/og.png', import.meta.url));

for (const [route, file] of [
  ['/favicon.png', 'favicon.png'],
  ['/apple-touch-icon.png', 'apple-touch-icon.png'],
] as const) {
  const image = readFileSync(new URL(`../assets/brand/${file}`, import.meta.url));
  app.get(route, (c) => {
    c.header('Content-Type', 'image/png');
    c.header('Cache-Control', 'public, max-age=604800');
    return c.body(image.buffer.slice(image.byteOffset, image.byteOffset + image.byteLength) as ArrayBuffer);
  });
}

// The shared stylesheet is fingerprinted by content, so it can be cached for a
// year while the (uncached) pages always link the current version.
app.get('/styles.css', (c) => {
  c.header('Content-Type', 'text/css; charset=utf-8');
  c.header('Cache-Control', c.req.query('v') === stylesVersion ? 'public, max-age=31536000, immutable' : 'no-cache');
  return c.body(baseStyles);
});

const webFonts = new Map<string, Buffer>();
app.get('/fonts/:file{(Figtree-Regular|Figtree-Bold|InstrumentSerif-Regular)\\.ttf}', (c) => {
  const file = c.req.param('file');
  let font = webFonts.get(file);
  if (!font) {
    font = readFileSync(new URL(`../assets/fonts/${file}`, import.meta.url));
    webFonts.set(file, font);
  }
  c.header('Content-Type', 'font/ttf');
  c.header('Cache-Control', 'public, max-age=31536000, immutable');
  return c.body(font.buffer.slice(font.byteOffset, font.byteOffset + font.byteLength) as ArrayBuffer);
});

// Site and platform brand marks shipped in-repo (assets/logos); the pattern keeps
// requests to plain file names.
app.get('/logos/:file{[a-z]+\\.(svg|png)}', (c) => {
  const file = c.req.param('file');
  let body: Buffer;
  try {
    body = readFileSync(new URL(`../assets/logos/${file}`, import.meta.url));
  } catch {
    return c.text('not found', 404);
  }
  c.header('Content-Type', file.endsWith('.svg') ? 'image/svg+xml' : 'image/png');
  c.header('Cache-Control', 'public, max-age=604800');
  return c.body(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer);
});

app.get('/og.png', (c) => {
  c.header('Content-Type', 'image/png');
  c.header('Cache-Control', 'public, max-age=604800');
  return c.body(ogImage.buffer.slice(ogImage.byteOffset, ogImage.byteOffset + ogImage.byteLength) as ArrayBuffer);
});

// Platform sections for the optional card gallery and status endpoint.
// URLs derive from config so a self-hosted instance links to its own profiles;
// only sections whose source is enabled are shown.
const allSections: PlatformDefinition[] = [
  { source: 'dayflow', title: 'Dayflow', description: 'Daily computer activity, category breakdowns and active time from Dayflow.', accent: '#b5adff', cards: ['dayflow', 'dayflow-keywords', 'dayflow-categories'], jsonUrl: '/api/dayflow.json', logo: '/logos/dayflow.png' },
  { source: 'backloggd', title: 'Backloggd', description: 'Games played, backlog totals, platforms and recent sessions.', accent: '#8dd3a8', url: `https://backloggd.com/u/${config.backloggd.username}/`, cards: ['backloggd'], logo: '/logos/backloggd.png' },
  { source: 'kitsu', title: 'Kitsu', description: 'Anime and manga progress, ratings and library status.', accent: '#f779a1', url: `https://kitsu.app/users/${config.kitsu.slug}`, cards: ['kitsu', 'kitsu-anime', 'kitsu-manga'], logo: '/logos/kitsu.png' },
  { source: 'statsfm', title: 'stats.fm', description: 'Recent listens, weekly totals, top albums and top artists.', accent: '#1ed760', url: `https://stats.fm/${config.statsfm.username}`, cards: ['statsfm', 'statsfm-albums', 'statsfm-artists'], logo: '/logos/statsfm.png' },
  { source: 'simkl', title: 'Simkl', description: 'Movies, TV and anime collected into one watch history.', accent: '#7bb8ff', url: `https://simkl.com/${config.simkl.userId}/`, cards: ['simkl', 'simkl-shows', 'simkl-movies'], logo: '/logos/simkl.png' },
  { source: 'hardcover', title: 'Hardcover', description: 'Reading shelf, completed books, authors and ratings.', accent: '#d6b98c', url: `https://hardcover.app/@${config.hardcover.username}`, cards: ['hardcover'], logo: '/logos/hardcover.png' },
  {
    source: 'youtube', title: 'urtube', description: 'Recent YouTube watches, viewing time, top channels and topics.',
    accent: '#ff453a', url: `${config.urtube.baseUrl}/${config.urtube.handle}`, cards: ['youtube', 'youtube-channels', 'youtube-topics'],
    logo: '/logos/urtube.svg?v=brand', jsonUrl: '/api/youtube.json',
  },
  {
    source: 'computai', title: 'ComputAI', description: 'AI agent tokens, hours and models across Claude Code and Codex on every machine, as a rolling 30-day report.',
    accent: '#58a6ff', cards: ['ai-agents', 'ai-agents-light'], jsonUrl: '/api/computai.json', logo: '/logos/computai.svg',
  },
  {
    source: 'health', title: 'Health Connect', description: 'Daily movement, workouts, sleep, heart rate and body measurements from Android and Garmin.',
    accent: '#a8c7fa', cards: ['health', 'health-sleep', 'health-sleep-stages', 'health-exercise', 'health-steps'], jsonUrl: '/api/health.json', logo: '/logos/healthconnect.png',
  },
];

const sections = allSections.filter((s) =>
  config.sourceEnabled(s.source) && (s.source !== 'dayflow' || dayflowEnabled) && (s.source !== 'computai' || computaiEnabled) && (s.source !== 'health' || healthEnabled())
);
const cardSections = [...sections, ...(pocketlogEnabled ? [pocketlogPlatform] : [])].filter((s) => s.cards?.length);
const manualPlatform: PlatformDefinition = {
  source: 'events', title: 'Manual events', description: 'Concerts, performances and real-world activities recorded by hand.',
  accent: '#c39bff', logo: '/logos/events.svg',
};

// YouTube watches live in urtube; the mirrored snapshot carries the lifetime
// count so archive totals still include them.
function youtubeLifetimeWatches(): number {
  const stats = getCache<SourceSnapshot<unknown>>('data:youtube')?.data?.stats;
  return Number(stats?.lifetimeWatches ?? 0) || 0;
}

// Cache-buster: a short hash of the card's SVG content, so the URL only
// changes when the rendered card actually changes. Unchanged data across
// refreshes keeps the same URL → the browser serves it from cache instead of
// re-downloading megabytes of identical images.
// Some card SVGs are megabytes; hash each rendered string once.
const versions = new Map<string, { svg: string; hash: string }>();
function version(cardName: string): string {
  const svg = getCache<string>(`svg:${cardName}`)?.data;
  if (!svg) return '0';
  const known = versions.get(cardName);
  if (known?.svg === svg) return known.hash;
  const hash = createHash('sha1').update(svg).digest('hex').slice(0, 12);
  versions.set(cardName, { svg, hash });
  return hash;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const GMT8_OFFSET_MS = 8 * 60 * 60 * 1000;

function formatGmt8(ts: number): string {
  const d = new Date(ts + GMT8_OFFSET_MS); // shift to GMT+8 wall time, read via UTC getters
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${hh}:${mm} GMT+8`;
}

// When a source last synced successfully (cache time for fetched platforms,
// the push timestamp for Health, Dayflow and ComputAI).
function sourceSyncedAt(source: string): number | string | null {
  if (source === 'taiko') return taikoEnabled ? repository.taikoSyncedAt() : null;
  if (source === 'health') return healthEnabled() ? repository.healthConnectStatus().lastSyncedAt : null;
  if (source === 'dayflow') return dayflowEnabled ? repository.dayflow.status().lastSyncedAt : null;
  if (source === 'computai') return computaiEnabled ? repository.computai.status().lastSyncedAt : null;
  if (source === 'pocketlog') return pocketlogEnabled ? repository.pocketlog.status().lastSuccessAt : null;
  const cached = getCache(`data:${source}`);
  return cached?.data ? cached.fetchedAt : null;
}

// Why the last attempt failed, category only; device-pushed sources report on the device.
function sourceError(source: string): string | null {
  if (source === 'pocketlog') return pocketlogEnabled ? publicError(repository.pocketlog.status().lastError) : null;
  return publicError(getCache(`data:${source}`)?.error);
}

// What a platform's own page says about the age of its data.
function platformFreshness(source: string, now = Date.now()): SyncFacts {
  const at = sourceSyncedAt(source);
  const iso = at === null ? null : new Date(at).toISOString();
  return { source, at: iso, delayed: iso === null || now - Date.parse(iso) > config.delayAfterHours(source) * 3_600_000, error: sourceError(source) };
}

// The most recent successful fetch across active sources.
function lastUpdatedLabel(): string | null {
  const timestamps = activeSources
    .map(sourceSyncedAt)
    .filter((t): t is number => typeof t === 'number');
  const healthSyncedAt = healthEnabled() ? repository.healthConnectStatus().lastSyncedAt : null;
  if (healthSyncedAt) timestamps.push(Date.parse(healthSyncedAt));
  const dayflowSyncedAt = dayflowEnabled ? repository.dayflow.status().lastSyncedAt : null;
  if (dayflowSyncedAt) timestamps.push(Date.parse(dayflowSyncedAt));
  const computaiSyncedAt = computaiEnabled ? repository.computai.status().lastSyncedAt : null;
  if (computaiSyncedAt) timestamps.push(Date.parse(computaiSyncedAt));
  const taikoSyncedAt = taikoEnabled ? repository.taikoSyncedAt() : null;
  if (taikoSyncedAt) timestamps.push(Date.parse(taikoSyncedAt));
  const phoneSyncedAt = pocketlogEnabled ? repository.pocketlog.status().lastSuccessAt : null;
  if (phoneSyncedAt) timestamps.push(Date.parse(phoneSyncedAt));
  return timestamps.length ? formatGmt8(Math.max(...timestamps)) : null;
}

function dashboardView(now: Date) {
  const healthSnapshot = healthEnabled()
    ? repository.healthConnectSnapshot(config.ownerName, now) : null;
  const dayflow = dayflowEnabled ? getCache<DayflowSnapshot>('data:dayflow')?.data : null;
  const pocketlog = pocketlogEnabled ? currentPocketlog(now) : null;
  const daily = [...(dayflow?.entries ?? []), ...(pocketlog?.entries ?? [])]
    .map((entry) => activityFromEntry(entry, `${entry.activityAt}T04:00:00+08:00`));
  const agents = computaiEnabled ? getCache<ComputaiSnapshot>('data:computai')?.data?.entries
    .map((entry) => activityFromEntry(entry, entry.activityAt.includes('T') ? entry.activityAt : `${entry.activityAt}T00:00:00+08:00`)) ?? [] : [];
  return { healthSnapshot, activities: dashboardActivities([...repository.listActivities(500), ...repository.latestPublicActivitiesBySource(now), ...daily, ...agents], healthSnapshot, now) };
}

// The overview metric is the share of the last 28 days with any recording; the
// rhythm panel shows the first week of the same coverage.
const HOME_COVERAGE_DAYS = 28;
app.get('/', (c) => measureRead('homepage', () => {
  const now = new Date();
  const { healthSnapshot, activities: combined } = dashboardView(now);
  const coverage = repository.activityCoverage(now, { dayflow: dayflowEnabled, health: Boolean(healthSnapshot), computai: computaiEnabled, pocketlog: pocketlogEnabled }, HOME_COVERAGE_DAYS);
  const recent = latestSourceActivities(combined);
  const profileSnapshot = getCache<SourceSnapshot>('data:statsfm')?.data;
  const sourceCounts = repository.countBySource();
  const publicActivityCount = repository.countPublicActivities() + youtubeLifetimeWatches() + ingestedAllTimeCounts().total;
  const connectedSources = sections.length + Number(taikoEnabled) + (sourceCounts.events ? 1 : 0) + (placesEnabled ? 1 : 0) + (pocketlogEnabled ? 1 : 0);
  c.header('Cache-Control', 'no-cache');
  return c.html(homePage({
    ownerName: config.ownerName,
    avatar: profileSnapshot?.profile.avatar ?? '',
    lastUpdated: lastUpdatedLabel(),
    allActivities: combined,
    recentActivities: recent,
    platformOverviews: [
      ...sections.map(section => ({ ...platformOverview(section.source, section.logo ?? `/logos/${section.source}.png`,
        section.source === 'health' ? healthSnapshot : getCache<SourceSnapshot<unknown>>(`data:${section.source}`)?.data, now),
        sync: { ...platformSync(sourceSyncedAt(section.source), config.delayAfterHours(section.source), now), error: sourceError(section.source) } })),
      ...(taikoEnabled ? [{ ...platformOverview('taiko', taikoPlatform.logo!, currentTaiko(), now),
        sync: platformSync(repository.taikoSyncedAt(), config.delayAfterHours('taiko'), now) }] : []),
      ...(pocketlogEnabled ? [{ ...platformOverview('pocketlog', pocketlogPlatform.logo!, currentPocketlog(now) as SourceSnapshot<unknown>, now),
        sync: { ...platformSync(sourceSyncedAt('pocketlog'), config.delayAfterHours('pocketlog'), now), error: sourceError('pocketlog') } }] : []),
      ...(placesEnabled ? [platformOverview('places', placesPlatform.logo!, currentPlaces(now) as SourceSnapshot<unknown>, now)] : []),
      ...(sourceCounts.events ? [platformOverview('events', '', manualEventsSnapshot(), now)] : []),
    ],
    timeSpent: repository.timeSpent(),
    publicActivityCount,
    connectedSources,
    dayflow: dayflowEnabled ? getCache<DayflowSnapshot>('data:dayflow')?.data : null,
    pocketlog: pocketlogEnabled ? currentPocketlog(now) : null,
    coverage,
    recordedShare: recordedShare(coverage, now),
    healthSleepTime: healthSnapshot ? repository.healthConnectSleepTime(now) : null,
    agentTime: computaiEnabled ? repository.computai.agentTime(now) : null,
    daily: repository.dailyTime(now),
    // Count when it happened, so importing old entries cannot inflate this week.
    recentEntryCount: repository.queryActivities({ since: new Date(now.getTime() - 7 * 86_400_000).toISOString(), until: now.toISOString(), limit: 1 }).total,
    cloudTerms: currentCloudTerms(),
    inProgress: selectCurrent([...combined, ...presentCandidates()], now).current,
  }));
}));

function manualEventsSnapshot(): SourceSnapshot {
  const page = repository.queryActivities({ source: 'events', limit: 500 });
  const entries = page.data.map((activity) => ({
    sourceItemId: activity.sourceItemId ?? activity.id,
    source: 'events',
    kind: 'event' as const,
    title: activity.title,
    image: activity.image,
    status: activity.status ?? undefined,
    activityAt: activity.occurredAt ?? activity.firstSeenAt,
    rating: activity.rating,
    extra: activity.extra,
  }));
  return {
    source: 'events',
    profile: { id: 'manual', name: config.ownerName, avatar: '', url: '' },
    stats: {
      events: page.total,
      attended: entries.filter((entry) => entry.status === 'attended').length,
      upcoming: entries.filter((entry) => ['upcoming', 'ticketed'].includes(entry.status ?? '')).length,
    },
    entries,
    extra: {},
  };
}

app.get('/platforms', (c) => {
  const connected: PlatformSummary[] = sections.map((definition) => {
    if (definition.source === 'health') {
      const status = repository.healthConnectStatus();
      return {
        definition,
        snapshot: repository.healthConnectSnapshot(config.ownerName),
        fetchedAt: status.lastSyncedAt,
      };
    }
    const cached = getCache<SourceSnapshot<unknown>>(`data:${definition.source}`);
    return {
      definition,
      snapshot: cached?.data ?? null,
      fetchedAt: cached?.data ? new Date(cached.fetchedAt).toISOString() : null,
    };
  });
  if (taikoEnabled) connected.push({ definition: taikoPlatform, snapshot: currentTaiko(), fetchedAt: repository.taikoSyncedAt() });
  if (pocketlogEnabled) connected.push({ definition: pocketlogPlatform, snapshot: currentPocketlog() as SourceSnapshot<unknown>, fetchedAt: repository.pocketlog.status().lastSuccessAt });
  if (placesEnabled) connected.push({ definition: placesPlatform, snapshot: currentPlaces() as SourceSnapshot<unknown>, fetchedAt: null });
  connected.push({ definition: manualPlatform, snapshot: manualEventsSnapshot(), fetchedAt: null });
  c.header('Cache-Control', 'no-cache');
  return c.html(platformIndexPage(config.ownerName, connected));
});

// Goodreads → Hardcover move; must precede the :source route to match.
app.get('/platforms/goodreads', (c) => c.redirect('/platforms/hardcover', 301));
app.get('/platforms/youtube', (c) => c.redirect(platformPath('youtube'), 301));
app.get('/platforms/:source', (c) => {
  const slug = c.req.param('source');
  const source = slug === 'urtube' ? 'youtube' : slug;
  const definition = source === 'events' ? manualPlatform : source === 'places' && placesEnabled ? placesPlatform
    : source === 'taiko' && taikoEnabled ? taikoPlatform
    : source === 'pocketlog' && pocketlogEnabled ? pocketlogPlatform
    : sections.find((section) => section.source === source);
  const readable = (c.req.header('accept') ?? '').includes('text/html');
  if (!definition) return readable ? c.html(platformProblemPage(config.ownerName, null, { slug, known: [...sections, ...(taikoEnabled ? [taikoPlatform] : []), ...(pocketlogEnabled ? [pocketlogPlatform] : []), ...(placesEnabled ? [placesPlatform] : []), manualPlatform] }), 404) : c.text('Platform not found', 404);
  if (source === 'taiko') {
    c.header('Cache-Control', 'no-cache');
    const snapshot = currentTaiko();
    return c.html(platformPage(config.ownerName, definition, snapshot, repository.taikoSyncedAt(), {}, null,
      taikoArchive(snapshot.extra.charts), taikoRanking(snapshot.extra.ranking), platformFreshness('taiko')));
  }
  if (source === 'pocketlog') {
    c.header('Cache-Control', 'no-cache');
    const cardVersions = Object.fromEntries((definition.cards ?? []).map((name) => [name, version(name)]));
    return c.html(platformPage(config.ownerName, definition, currentPocketlog(), repository.pocketlog.status().lastSuccessAt, cardVersions, null, '', '', platformFreshness('pocketlog')));
  }
  if (source === 'places') {
    c.header('Cache-Control', 'no-cache');
    return c.html(platformPage(config.ownerName, definition, currentPlaces() as SourceSnapshot<unknown>, null));
  }
  if (source === 'events') {
    c.header('Cache-Control', 'no-cache');
    const eventsTime = repository.timeSpent().sources.find((entry) => entry.source === 'events') ?? null;
    return c.html(platformPage(config.ownerName, definition, manualEventsSnapshot(), null, {}, eventsTime));
  }
  if (source === 'health') {
    c.header('Cache-Control', 'no-cache');
    const status = repository.healthConnectStatus();
    const timeSpent = repository.timeSpent().sources.find((entry) => entry.source === 'health') ?? null;
    return c.html(platformPage(
      config.ownerName,
      definition,
      repository.healthConnectSnapshot(config.ownerName),
      status.lastSyncedAt,
      Object.fromEntries((definition.cards ?? []).map((name) => [name, version(name)])),
      timeSpent, '', '', platformFreshness('health'),
    ));
  }
  const cached = getCache<SourceSnapshot<unknown>>(`data:${source}`);
  if (!cached?.data) return readable ? c.html(platformProblemPage(config.ownerName, definition, { error: sourceError(source) }), 503) : c.text('Platform has not completed its first sync yet', 503);
  c.header('Cache-Control', 'no-cache');
  const cardVersions = Object.fromEntries((definition.cards ?? []).map((name) => [name, version(name)]));
  const timeSpent = ['statsfm', 'simkl', 'kitsu', 'backloggd', 'hardcover', 'youtube', 'computai'].includes(source)
    ? timeSpentWithAgents().summary.sources.find((entry) => entry.source === source) ?? null
    : null;
  const library = source === 'backloggd' ? backloggdLibrarySection(repository.backloggdLibrary.read()) : '';
  const lead = source === 'youtube' && config.urtube.publicRecent
    ? youtubeRecentSection((cached.data.extra as YoutubeExtra).recentVideos)
    : '';
  return c.html(platformPage(config.ownerName, definition, cached.data, new Date(cached.fetchedAt).toISOString(), cardVersions, timeSpent, library, lead, platformFreshness(source)));
});

app.get('/cards', (c) => {
  const card = (name: string, note = '') => {
    const ready = Boolean(getCache<string>(`svg:${name}`)?.data);
    const title = cardTitle(name);
    if (!ready) return `<li class="card-item" id="${name}"><div class="card-pending">Not drawn yet. It appears after the first sync.</div><h3>${html(title)}</h3></li>`;
    const embed = `[![${title}](${config.publicBaseUrl}/card/${name}.webp)](${config.publicBaseUrl})`;
    const tag = `<a href="${config.publicBaseUrl}"><img src="${config.publicBaseUrl}/card/${name}.webp" width="520" alt="${title}"></a>`;
    return `<li class="card-item" id="${name}"><a class="card-preview" href="/card/${name}.svg?v=${version(name)}"><img src="/card/${name}.webp?v=${version(name)}" alt="${html(title)} card, full size" width="520" loading="lazy"></a>
      <h3>${html(title)}</h3>${note ? `<p>${html(note)}</p>` : ''}<div class="card-actions"><span class="card-copy"><button type="button" class="button" data-copy="${html(embed)}" hidden>Copy Markdown</button><button type="button" class="button" data-copy="${html(tag)}" hidden>Copy HTML</button></span><span class="card-formats"><a href="/card/${name}.svg" aria-label="${html(title)} as SVG">SVG</a><a href="/card/${name}.png" aria-label="${html(title)} as PNG">PNG</a><a href="/card/${name}.webp" aria-label="${html(title)} as WebP">WebP</a></span></div></li>`;
  };
  const group = (id: string, title: string, link: string, items: string) => `<section class="content-section" id="${id}"><div class="section-heading"><div><h2>${html(title)}</h2></div>${link}</div><ul class="card-grid">${items}</ul></section>`;
  const across = group('all', 'Across platforms', '', card('now', 'In progress, up next, and the latest item from each platform')
    + card('activity-rhythm', 'Seven days of recording, hour by hour')
    + card('word-cloud', `What came up most in the last ${WORD_CLOUD_DAYS} days`)
    + card('word-cloud-plain', `The same ${WORD_CLOUD_DAYS} days without a frame`));
  const body = across + cardSections.map((s) => group(s.source, s.title, `<a href="${platformPath(s.source)}">Open ${html(s.title)} →</a>`, s.cards!.map((name) => card(name)).join(''))).join('');
  const updated = lastUpdatedLabel();
  c.header('Cache-Control', 'no-cache');
  const intro = `<div class="context-line"><a href="/platforms">← Platforms</a></div><section class="page-intro"><div><h1>Share cards</h1>
    <p>Pictures of the same data, for a profile page or a README. They redraw after every sync, so an embedded card stays current.${updated ? ` Last synced ${html(updated)}.` : ''}</p></div></section>
    <nav class="search-filters" aria-label="Jump to"><a href="#all">Across platforms</a>${cardSections.map((s) => `<a href="#${s.source}">${html(s.title)}</a>`).join('')}</nav>`;
  return c.html(shell(`${config.ownerName} · cards`, `${intro}${body}${inlineScript(COPY_SCRIPT)}`, 'cards', '', { path: '/cards' }));
});

// delayed: no successful sync for longer than the source's delayAfterHours
// (MAX_SOURCE_AGE_HOURS, or shorter for device-pushed Health; see config).
function statusSources(now = Date.now()): StatusSource[] {
  const source = (name: string, lastFetched: string | null, error: string | null, json: string): StatusSource => {
    const delayAfterHours = config.delayAfterHours(name);
    const delayed = lastFetched === null || now - Date.parse(lastFetched) > delayAfterHours * 3_600_000;
    return { source: name, lastFetched, error, json, delayed, delayAfterHours };
  };
  const sources = activeSources.map((name) => {
    const entry = getCache(`data:${name}`);
    return source(name, entry?.data ? new Date(entry.fetchedAt).toISOString() : null, publicError(entry?.error), `/api/${name}.json`);
  });
  if (taikoEnabled) sources.push(source('taiko', repository.taikoSyncedAt(), null, '/api/taiko.json'));
  if (healthEnabled()) sources.push(source('health', repository.healthConnectStatus().lastSyncedAt, null, '/api/health.json'));
  if (dayflowEnabled) sources.push(source('dayflow', repository.dayflow.status().lastSyncedAt, null, '/api/dayflow.json'));
  if (computaiEnabled) sources.push(source('computai', repository.computai.status().lastSyncedAt, null, '/api/computai.json'));
  if (pocketlogEnabled) {
    const status = repository.pocketlog.status();
    sources.push(source('pocketlog', status.lastSuccessAt, publicError(status.lastError), '/api/pocketlog.json'));
  }
  return sources;
}

// Machine view of the collector. Runs are listed only for sources that are
// still configured (a retired source's last failure is history, not status),
// and errors keep their category without upstream URLs.
function statusJson() {
  const sources = statusSources();
  const configured = new Set(sources.map((source) => source.source));
  return {
    owner: config.ownerName,
    refresh: {
      intervalMinutes: config.refreshIntervalMinutes,
      // The boundary a timer is actually armed for; null while a cycle runs
      // or before the scheduler starts.
      nextScheduledAt: isoOrNull(scheduleState.armedFor),
      cycleStartedAt: isoOrNull(scheduleState.cycleStartedAt),
      cycleCompletedAt: isoOrNull(scheduleState.cycleCompletedAt),
      running: [...runningSources].map(([source, startedAt]) => ({ source, startedAt: new Date(startedAt).toISOString() })),
    },
    database: {
      activities: repository.countPublicActivities(),
      latestRuns: repository.latestRuns().filter((run) => configured.has(run.source)).map((run) => ({ ...run, error: publicError(run.error) })),
    },
    cards: cardSections.flatMap((s) => s.cards ?? []).map((n) => `/card/${n}.svg`),
    sources,
  };
}

// Browsers get a readable page; scripts (no text/html in Accept) and
// /status.json keep the JSON contract.
app.get('/status', (c) => {
  const accept = c.req.header('accept') ?? '';
  if (c.req.query('format') !== 'json' && accept.includes('text/html')) {
    c.header('Cache-Control', 'no-cache');
    c.header('Vary', 'Accept');
    return c.html(statusPage({
      ownerName: config.ownerName,
      maxSourceAgeHours: config.maxSourceAgeHours,
      intervalMinutes: config.refreshIntervalMinutes,
      nextScheduledAt: isoOrNull(scheduleState.armedFor),
      running: [...runningSources.keys()],
      sources: statusSources(),
    }));
  }
  c.header('Vary', 'Accept');
  return c.json(statusJson());
});
app.get('/status.json', (c) => c.json(statusJson()));

app.get('/api/activities.json', (c) => {
  const page = repository.queryActivities({
    limit: Number(c.req.query('limit') ?? 100), offset: Number(c.req.query('offset') ?? 0),
    source: c.req.query('source'), kind: c.req.query('kind'), status: c.req.query('status'),
    query: c.req.query('q'), since: c.req.query('since'), until: c.req.query('until'),
  });
  return c.json(page);
});

app.get('/feed.json', (c) => c.json(repository.queryActivities({ limit: Number(c.req.query('limit') ?? 100) })));

app.get('/feed.xml', (c) => {
  c.header('Content-Type', 'application/rss+xml; charset=UTF-8');
  return c.body(activityRss(repository.listActivities(120).filter((activity) => !isQueued(activity.status)).slice(0, 100), config.publicBaseUrl, config.ownerName));
});

app.get('/profile', (c) => c.html(profilePage(
  config.ownerName,
  repository.countPublicActivities() + youtubeLifetimeWatches() + ingestedAllTimeCounts().total,
  mergeCounts({
    ...repository.countBySource(),
    ...(youtubeLifetimeWatches() ? { youtube: youtubeLifetimeWatches() } : {}),
  }, ingestedAllTimeCounts().bySource),
  // Music arrives by the dozen; sampled, the newest book or game stays in view.
  selectHomepageActivities(uniqueItems(repository.listActivities(500)), 12, 0.35, 0.15),
  { years: repository.activityYears(), searchable: repository.countPublicActivities() },
)));

function uniqueItems<T extends { source: string; sourceItemId: string | null; title: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.source}:${item.sourceItemId ?? item.title.toLocaleLowerCase('en-US')}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Items still flagged in progress upstream can sit far behind the newest 500
// timeline rows, so fetch them by status rather than by recency.
function presentCandidates() {
  return repository.activitiesByStatus([...IN_PROGRESS_STATUSES, ...PAUSED_STATUSES]);
}

function upcomingActivities(now: string, limit = 12) {
  return uniqueItems(repository.queryActivities({ kind: 'event', since: now, limit: 100 }).data)
    .sort((a, b) => Date.parse(a.occurredAt ?? '') - Date.parse(b.occurredAt ?? ''))
    .slice(0, limit);
}

function latestSourceActivities(items: ReturnType<Repository['listActivities']>) {
  const seen = new Set<string>();
  return uniqueItems(items).filter((item) => {
    if (seen.has(item.source)) return false;
    seen.add(item.source);
    return true;
  });
}

app.get('/now', (c) => {
  const now = new Date();
  const { activities } = dashboardView(now);
  const { current, paused } = selectCurrent([...activities, ...presentCandidates()], now);
  const upcoming = upcomingActivities(now.toISOString());
  // Daily roll-ups (AI work blocks, computer days, health) are frequent; keep
  // a few each so media and games stay visible.
  // One entry per title: a show's every episode or a game's every session is a
  // separate moment in the archive, but here only the latest one matters.
  const recent = selectHomepageActivities(uniqueItems(activities), 24, 0.15, 0.1, { sources: ['computai', 'dayflow', 'health', 'pocketlog'], perSource: 3 });
  const queued = selectQueued(repository.activitiesByStatus([...QUEUED_STATUSES]));
  c.header('Cache-Control', 'no-cache');
  const lastSeen = placesEnabled ? lastSeenRegion(repository.location, config.places!, now) : null;
  return c.html(nowPage(config.ownerName, current, upcoming, recent, { paused, queued, now, lastSeen: lastSeen && { ...lastSeen, delayHours: config.places!.nowDelayHours } }));
});

function requestedYear(value: string | undefined): number {
  const year = Number(value ?? taipeiDay(new Date()).slice(0, 4));
  if (!Number.isInteger(year) || year < 2000 || year > 2200) throw new Error('year must be between 2000 and 2200');
  return year;
}

// Health, Dayflow and ComputAI are ingested into their own tables rather than
// the activities table, so counts of "activities" add them here, in the same
// units the timeline shows: a sleep, a workout or a day of steps; a Dayflow
// day; an AI agent work block.
interface IngestedCounts { bySource: Record<string, number>; byKind: Record<string, number>; total: number }
function ingestedActivityCounts(start: Date | null, end: Date | null): IngestedCounts {
  const bySource: Record<string, number> = {};
  const byKind: Record<string, number> = {};
  const add = (source: string, kind: string, count: number) => {
    if (count <= 0) return;
    bySource[source] = (bySource[source] ?? 0) + count;
    byKind[kind] = (byKind[kind] ?? 0) + count;
  };
  if (healthEnabled()) {
    const health = repository.healthActivityCounts(start?.toISOString(), end?.toISOString());
    add('health', 'fitness', health.sleep + health.workouts + health.stepDays);
  }
  if (dayflowEnabled) add('dayflow', 'computer', repository.dayflow.dayCount(start ? taipeiDay(start) : undefined, end ? taipeiDay(end) : undefined));
  if (computaiEnabled) add('computai', 'ai', repository.computai.periodSummary(start ?? new Date(0), end ?? new Date()).workBlocks);
  return { bySource, byKind, total: Object.values(bySource).reduce((sum, count) => sum + count, 0) };
}

// All-time counts feed Home and Archive on every request; they only move when
// one of the stores receives data, or at most hourly.
let ingestedAllTime: { key: string; counts: IngestedCounts } | null = null;
function ingestedAllTimeCounts(): IngestedCounts {
  const key = [
    Math.floor(Date.now() / HOUR),
    healthEnabled() ? repository.healthConnectStatus().lastSyncedAt : '',
    dayflowEnabled ? repository.dayflow.status().revision : '',
    computaiEnabled ? repository.computai.status().revision : '',
  ].join(':');
  if (ingestedAllTime?.key !== key) ingestedAllTime = { key, counts: ingestedActivityCounts(null, null) };
  return ingestedAllTime.counts;
}

function mergeCounts(base: Record<string, number>, extra: Record<string, number>): Record<string, number> {
  const merged = { ...base };
  for (const [key, count] of Object.entries(extra)) merged[key] = (merged[key] ?? 0) + count;
  return Object.fromEntries(Object.entries(merged).sort((a, b) => b[1] - a[1]));
}

// Recorded time and ComputAI agent activity for one Taipei calendar year.
function wrappedExtras(year: number, now = new Date()) {
  const start = new Date(Date.UTC(year, 0, 1) - 8 * 3_600_000);
  const end = new Date(Math.min(+now, Date.UTC(year + 1, 0, 1) - 8 * 3_600_000));
  return {
    time: repository.yearTime(year, now),
    agents: computaiEnabled && +end > +start ? repository.computai.periodSummary(start, end) : null,
    years: repository.activityYears(),
    highlights: repository.wrappedHighlights(year),
    ingested: +end > +start ? ingestedActivityCounts(start, new Date(Date.UTC(year + 1, 0, 1) - 8 * 3_600_000)) : null,
  };
}

function wrappedSummary(year: number, ingested: IngestedCounts | null) {
  const summary = repository.wrapped(year);
  if (!ingested?.total) return summary;
  return { ...summary, totalActivities: summary.totalActivities + ingested.total,
    bySource: mergeCounts(summary.bySource, ingested.bySource), byKind: mergeCounts(summary.byKind, ingested.byKind) };
}

app.get('/api/wrapped/:file{[0-9]{4}\\.json}', (c) => {
  try {
    const year = requestedYear(c.req.param('file').replace(/\.json$/, ''));
    const { time, agents, ingested } = wrappedExtras(year);
    return c.json({ ...wrappedSummary(year, ingested), time, agents });
  }
  catch (error) { return c.json({ error: error instanceof Error ? error.message : String(error) }, 400); }
});


app.get('/search', (c) => {
  const filters = { query: (c.req.query('q') ?? '').trim().slice(0, 120), source: (c.req.query('source') ?? '').trim(), kind: (c.req.query('kind') ?? '').trim(), work: undefined as string | undefined, year: undefined as number | undefined };
  // One work is only named within its source and medium.
  if (filters.source && filters.kind) filters.work = c.req.query('work')?.slice(0, 600) || undefined;
  const year = Number(c.req.query('year'));
  if (filters.work && Number.isInteger(year) && year >= 2000 && year <= 2200) filters.year = year;
  const offset = Number(c.req.query('offset'));
  // Existing links with a positive offset paged individual entries.
  const view = c.req.query('view') ?? (Number.isFinite(offset) && offset > 0 ? 'entries' : 'titles');
  const groupedView = filters.query && !filters.work && view === 'titles';
  const page = repository.queryActivities({ query: filters.query || undefined, source: filters.source || undefined, kind: filters.kind || undefined, work: filters.work, wrappedYear: filters.year, limit: groupedView ? 40 : 48, offset });
  const kinds = [...new Set(repository.listActivities(500).map((activity) => activity.mediaKind))].sort();
  // While a search or kind filter is active, each platform filter counts its matches.
  const matching = filters.query || filters.kind
    ? repository.countMatchingBySource({ query: filters.query || undefined, kind: filters.kind || undefined })
    : undefined;
  // A search finds things first (a song once, with its count); every single
  // play or session is one step away.
  const grouped = groupedView
    ? { titles: repository.searchTitles({ query: filters.query, source: filters.source || undefined, kind: filters.kind || undefined }, page.limit, page.offset),
      people: page.offset || filters.kind || filters.source ? [] : repository.searchPeople(filters.query) } : null;
  c.header('Cache-Control', 'no-cache');
  return c.html(searchPage(config.ownerName, filters, page, repository.countBySource(), kinds, matching, grouped));
});

app.get('/api', (c) => c.html(apiPage(config.ownerName, {
  baseUrl: config.publicBaseUrl,
  sources: [...activeSources, ...(taikoEnabled ? ['taiko'] : []), ...(healthEnabled() ? ['health'] : []), ...(dayflowEnabled ? ['dayflow'] : []), ...(computaiEnabled ? ['computai'] : []), ...(pocketlogEnabled ? ['pocketlog'] : []), ...(placesEnabled ? ['places'] : [])],
  cards: cardSections.map((s) => ({ title: s.title, cards: s.cards!.map((name) => ({ name, title: cardTitle(name) })) })),
})));

// The per-platform time ledger plus ComputAI agent time, which lives in its
// own store. Home adds agent time to its own panel, so this merge stays here
// rather than in Repository.timeSpent().
function timeSpentWithAgents(now = new Date()): { summary: TimeSpentSummary; daily: DailyTimeSeries } {
  const summary = repository.timeSpent(now);
  const daily = repository.dailyTime(now);
  if (!computaiEnabled) return { summary, daily };
  const windows = repository.computai.agentTime(now);
  if (!windows.allTime) return { summary, daily };
  const total = { ...summary.total };
  for (const key of Object.keys(total) as Array<keyof TimeWindows>) total[key] += windows[key];
  return {
    summary: { ...summary, sources: [...summary.sources, { source: 'computai', method: 'measured' as const, windows }].sort((a, b) => b.windows.allTime - a.windows.allTime), total },
    daily: { ...daily, sources: { ...daily.sources, computai: repository.computai.agentDaily(now, daily.days.length || 28) } },
  };
}

app.get('/stats', (c) => {
  c.header('Cache-Control', 'no-cache');
  const { summary, daily } = timeSpentWithAgents();
  const window = TIME_WINDOW_KEYS.find((key) => key === c.req.query('window')) ?? 'last28d';
  return c.html(statsPage(config.ownerName, summary, daily, window));
});

app.get('/api/time-spent.json', (c) => {
  const { summary, daily } = timeSpentWithAgents();
  return c.json({ ...summary, daily });
});

app.get('/api/dayflow.json', (c) => {
  if (!dayflowEnabled) return c.json({ error: 'Dayflow is not configured' }, 404);
  c.header('Cache-Control', 'no-cache');
  return c.json({ fetchedAt: repository.dayflow.status().lastSyncedAt, data: getCache<DayflowSnapshot>('data:dayflow')?.data });
});

app.get('/api/health.json', (c) => {
  if (!healthEnabled()) return c.json({ error: 'Health Connect is not configured' }, 404);
  const status = repository.healthConnectStatus();
  c.header('Cache-Control', 'no-cache');
  return c.json({ fetchedAt: status.lastSyncedAt, data: repository.healthConnectSnapshot(config.ownerName) });
});

app.get('/wrapped', (c) => c.redirect(`/wrapped/${taipeiDay(new Date()).slice(0, 4)}`));
app.get('/wrapped/:year', (c) => {
  try {
    const year = requestedYear(c.req.param('year'));
    c.header('Cache-Control', 'no-cache');
    const extras = wrappedExtras(year);
    return c.html(wrappedPage(config.ownerName, wrappedSummary(year, extras.ingested), extras));
  }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!(c.req.header('accept') ?? '').includes('text/html')) return c.text(message, 400);
    const thisYear = Number(taipeiDay(new Date()).slice(0, 4));
    const years = repository.activityYears().filter((year) => year <= thisYear).slice(0, 4);
    return c.html(problemPage(config.ownerName, 'No such year', 'A year in review needs a four-digit year from 2000 on.', [
      ...(years.length ? years : [thisYear]).map((year) => ({ href: `/wrapped/${year}`, label: `${year} Wrapped`, note: year === thisYear ? 'The year so far' : 'The whole year' })),
      { href: '/profile', label: 'Back to the archive', note: 'Everything collected, newest first' },
    ], 'profile'), 400);
  }
});

app.options('/mcp', (c) => {
  c.header('Access-Control-Allow-Origin', '*');
  c.header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  c.header('Access-Control-Allow-Headers', 'Content-Type, Accept, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID');
  c.header('Access-Control-Expose-Headers', 'MCP-Session-Id, MCP-Protocol-Version');
  return c.body(null, 204);
});

app.all('/mcp', async (c) => {
  const expectedHost = new URL(config.publicBaseUrl).host;
  const host = c.req.header('host') ?? '';
  if (host !== expectedHost && !/^localhost:\d+$/.test(host) && !/^127\.0\.0\.1:\d+$/.test(host)) {
    return c.json({ error: 'Invalid Host header' }, 421);
  }
  const response = await handleMcpRequest(repository, c.req.raw);
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Expose-Headers', 'MCP-Session-Id, MCP-Protocol-Version');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
});

app.get('/api/backloggd/library.json', (c) => {
  const library = repository.backloggdLibrary.read();
  if (!library) return c.json({ error: 'not found' }, 404);
  c.header('Cache-Control', 'no-cache');
  return c.json({ username: config.backloggd.username, ...library });
});

app.get('/api/:file{[a-z-]+\\.json}', (c) => {
  const name = c.req.param('file').replace(/\.json$/, '');
  const entry = getCache(`data:${name}`);
  if (!entry || entry.data === null) return c.json({ error: publicError(entry?.error) ?? 'not found' }, 404);
  if (name === 'youtube') {
    const snapshot = entry.data as SourceSnapshot<YoutubeExtra>;
    return c.json({
      fetchedAt: new Date(entry.fetchedAt).toISOString(),
      data: { ...snapshot, extra: { ...snapshot.extra, recentVideos: undefined } },
    });
  }
  return c.json({ fetchedAt: new Date(entry.fetchedAt).toISOString(), data: entry.data });
});

const MIME: Record<string, string> = {
  svg: 'image/svg+xml',
  png: 'image/png',
  webp: 'image/webp',
};

// Cache rasterized (png/webp) card bodies keyed by content, so we only encode
// once per hot card render + scale. Bound old content hashes across refreshes.
const rasterCache = new RasterCache();

// The book source moved from Goodreads to Hardcover; embeds of the old card
// (profile READMEs) follow the permanent redirect, query string included.
app.get('/card/:file{goodreads\\.(svg|png|webp)}', (c) => {
  const url = new URL(c.req.url);
  return c.redirect(`/card/hardcover.${c.req.param('file').split('.')[1]}${url.search}`, 301);
});

app.get('/card/:file{[a-z-]+\\.(svg|png|webp)}', async (c) => {
  const file = c.req.param('file');
  const dot = file.lastIndexOf('.');
  const name = file.slice(0, dot);
  const ext = file.slice(dot + 1);

  if (cards[name]?.source === 'health' && !healthEnabled()) return c.text('not found', 404);
  const svg = getCache<string>(`svg:${name}`)?.data;
  if (!svg) {
    const source = cards[name]?.source;
    return c.text(publicError(getCache(`data:${source ?? name}`)?.error) ?? 'not found', 404);
  }

  const hash = createHash('sha1').update(svg).digest('hex').slice(0, 16);
  const etag = `"${ext}-${hash}"`;
  if (c.req.header('if-none-match') === etag) return c.body(null, 304);
  c.header('Content-Type', MIME[ext]);
  c.header('ETag', etag);
  // Home-page requests carry a content-hash ?v=, so the URL changes whenever
  // the card does — cache hard. Bare requests revalidate cheaply via ETag.
  c.header('Cache-Control', c.req.query('v') ? 'public, max-age=604800, immutable' : 'public, max-age=300');

  if (ext === 'svg') return c.body(svg);

  const scale = Math.min(3, Math.max(1, Number(c.req.query('scale')) || 2));
  const key = `${name}:${ext}:${scale}:${hash}`;
  let buf = rasterCache.get(key);
  if (!buf) {
    buf = await rasterize(svg, ext as 'png' | 'webp', scale);
    rasterCache.set(key, buf);
  }
  return c.body(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
});

function isoOrNull(ms: number | null): string | null {
  return ms === null ? null : new Date(ms).toISOString();
}

// Unknown paths: a navigable page for browsers, plain text for everything else.
app.notFound((c) => {
  if ((c.req.header('accept') ?? '').includes('text/html')) return c.html(notFoundPage(config.ownerName, c.req.path), 404);
  return c.text('404 Not Found', 404);
});

// Production lifecycle is owned by app-backend.ts, behind server.ts's gateway.
export { app, repository, refreshAll, refreshSource, fetchers };

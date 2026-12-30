import { mergeCharts, publicCharts, rankedSongs, type RankedSong, type TaikoArtwork, type TaikoChart, type PublicChart } from '../sources/taiko.js';
import { recordedCoverage, type RecordedInterval } from './coverage.js';
import { LocationStore, migrateLocation } from '../location/store.js';
import { FogStore, migrateFog } from '../fog/store.js';
import { PocketlogStore, migratePocketlog } from '../pocketlog/store.js';
import { BackloggdLibraryStore, migrateBackloggdLibrary } from '../backloggd/library.js';
import { measureRead, type ReadPhase } from './read-timing.js';
import { migrateDayflowQuality } from '../dayflow/quality-store.js';
import { DayflowStore, migrateDayflow } from '../dayflow/store.js';
import { ComputaiStore, migrateComputai, migrateComputaiSegments } from '../computai/store.js';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { activityFromEntry } from './activity.js';
import {
  isMinuteFloored, migrateStatsfmPlayDuplicates, playFromRow, playMinute, samePlay, STATSFM_PLAY_COLUMNS, type StatsfmPlay,
} from './statsfm-plays.js';
import { WORK_KEY, WORK_NAMES } from './work-key.js';
import { TAIPEI_OFFSET_MS, taipeiDay, taipeiWindowStarts } from './time.js';
import { sleepDays } from '../health/sleep.js';
import { recordedSleepWindows } from '../health/home.js';
import type { Activity, SourceSnapshot } from './types.js';
import type {
  HealthConnectBatchInput,
  HealthConnectSnapshot,
  HealthConnectIngestResult,
  HealthConnectStatus,
  HealthDailySummary,
  HealthReconcileInput,
  HealthReconcileResult,
} from '../health/types.js';
import {
  countByOrigin, HealthReconcileRejected, MAX_CONFIRMED_RECONCILE_DELETES, reconcileConfirmToken,
} from '../health/types.js';

// A reconcile window may delete up to this many rows without question; above
// it, the deletion must stay within this share of the window's stored rows and
// under an absolute ceiling, or the whole batch is refused.
const RECONCILE_MAX_SILENT_DELETES = 20;
const RECONCILE_MAX_DELETE_SHARE = 0.1;
const RECONCILE_MAX_DELETES = 200;

export interface SyncRun {
  id: number;
  source: string;
  startedAt: string;
  completedAt: string | null;
  status: 'running' | 'success' | 'error';
  entriesSeen: number;
  inserted: number;
  updated: number;
  error: string | null;
}

export interface PersistResult { inserted: number; updated: number }

export interface ActivityQuery {
  limit?: number;
  offset?: number;
  source?: string;
  kind?: string;
  status?: string;
  query?: string;
  since?: string;
  until?: string;
  /** One work's entries (work-key.ts); only together with its source and kind. */
  work?: string;
  wrappedYear?: number;
}

const HIGHLIGHT_STATUS = "COALESCE(status, '') NOT IN ('planned','plantowatch','to-read','backlog','wishlist','upcoming','ticketed')";
const yearStart = (year: number) => new Date(Date.UTC(year, 0, 1) - TAIPEI_OFFSET_MS).toISOString();

/** The WHERE clause (public rows only) and its parameters for an activity query's filters. */
function activityWhere(query: ActivityQuery): { clause: string; params: string[] } {
  const where = ["visibility='public'"];
  const params: string[] = [];
  const add = (sql: string, value: string) => { where.push(sql); params.push(value); };
  if (query.source) add('source=?', query.source);
  if (query.kind) add('media_kind=?', query.kind);
  if (query.status) add('status=?', query.status);
  if (query.since) add('occurred_at>=?', query.since);
  if (query.until) add('occurred_at<=?', query.until);
  if (query.query) {
    where.push('(title LIKE ? OR extra_json LIKE ?)');
    params.push(`%${query.query}%`, `%${query.query}%`);
  }
  if (query.wrappedYear) {
    add('occurred_at>=?', yearStart(query.wrappedYear));
    add('occurred_at<?', yearStart(query.wrappedYear + 1));
    where.push(HIGHLIGHT_STATUS);
  }
  if (query.work) add(`${WORK_KEY}=?`, query.work);
  return { clause: where.join(' AND '), params };
}

export interface ActivityPage {
  data: Activity[];
  total: number;
  limit: number;
  offset: number;
}

export interface WrappedSummary {
  year: number;
  totalActivities: number;
  bySource: Record<string, number>;
  byKind: Record<string, number>;
  topTitles: Array<{ title: string; kind: string; count: number }>;
  averageRating: number | null;
  firstActivityAt: string | null;
  lastActivityAt: string | null;
}

export type TimeMethod = 'measured' | 'estimated' | 'unavailable';

export interface YoutubeWatchInterval {
  eventId: string;
  watchedAt: string;
  precision: 'exact' | 'day';
  seconds: number;
  method: 'measured' | 'estimated';
}

// Seconds per window. `last24h` rolls; `last28d` is the 28 Taipei calendar
// days ending today; the rest are Taipei calendar windows.
export interface TimeWindows {
  last24h: number;
  last28d: number;
  day: number;
  week: number;
  month: number;
  year: number;
  allTime: number;
}

export interface SourceTimeSpent {
  source: string;
  method: TimeMethod;
  windows: TimeWindows;
}

export interface DailyTimeSeries {
  days: string[];
  sources: Record<string, number[]>;
}

export interface YearTime {
  year: number;
  // Seconds per platform for the Taipei calendar year, largest first.
  sources: Array<{ source: string; method: TimeMethod; seconds: number }>;
  total: number;
  // False for past years when stats.fm's year total is only known from
  // locally synced streams (its remote year figure covers the current year).
  complete: boolean;
}

export interface TimeSpentSummary {
  generatedAt: string;
  sources: SourceTimeSpent[];
  total: TimeWindows;
  measuredTotal: TimeWindows;
}

// Estimation rates for sources with schedules or page counts instead of
// measured durations.
const EVENT_DEFAULT_SECONDS = 2 * 3600; // attended event with no scheduled end time
const SECONDS_PER_PAGE = 120;           // ~30 pages/hour reading pace

// Health Connect keeps a copy of every app that writes the same activity, so a
// day recorded by Garmin, Fitbit and the phone pedometer would count its steps
// three times. Aggregations therefore read a single data origin per data type
// and Taipei day, preferring Garmin and falling back to the other writers only
// for days Garmin did not record.
const HEALTH_ORIGIN_RANK = `CASE
  WHEN data_origin LIKE 'com.garmin.%' THEN 0
  WHEN data_origin LIKE 'com.fitbit.%' THEN 1
  WHEN data_origin LIKE 'com.google.android.apps.fitness%' THEN 2
  ELSE 3 END`;
// CROSS JOIN pins the join order: scan the records (using whatever filter the
// caller adds) and look each one up in the small preferred-origin set. Left to
// itself SQLite drives from the preferred set and rescans the records table per
// origin-day, which took seconds on a few hundred thousand step records.
// Type is part of the ranking partition, so it can be restricted before the
// origin scan. Time bounds stay outside: a preferred origin elsewhere in the
// same Taipei day must still win over an in-window lower-priority writer.
function preferredHealthRecords(types: ReadonlyArray<HealthConnectBatchInput['records'][number]['dataType']> = []): string {
  return `
  SELECT r.* FROM health_connect_records r
  CROSS JOIN (
    SELECT data_type, day, data_origin FROM (
      SELECT data_type, date(start_at, '+8 hours') day, data_origin,
        ROW_NUMBER() OVER (
          PARTITION BY data_type, date(start_at, '+8 hours')
          ORDER BY ${HEALTH_ORIGIN_RANK}, data_origin
        ) origin_rank
      FROM health_connect_records
      ${types.length ? `WHERE data_type IN (${types.map(type => `'${type}'`).join(',')})` : ''}
      GROUP BY data_type, day, data_origin
    ) WHERE origin_rank = 1
  ) preferred ON preferred.data_type = r.data_type
    AND preferred.day = date(r.start_at, '+8 hours')
    AND preferred.data_origin = r.data_origin`;
}
const PREFERRED_HEALTH_RECORDS = preferredHealthRecords();

// (occurred_at, seconds) subqueries behind the time stats, shared by the
// window totals and the per-day series.
const STATSFM_SECONDS_SQL = `
  SELECT occurred_at, COALESCE(json_extract(extra_json, '$.durationMs'), 0) / 1000.0 seconds
  FROM activities WHERE source='statsfm' AND media_kind='music' AND occurred_at IS NOT NULL
`;
const EVENTS_SECONDS_SQL = `
  SELECT occurred_at,
    COALESCE(json_extract(extra_json, '$.durationMinutes') * 60.0, ${EVENT_DEFAULT_SECONDS}) seconds
  FROM activities
  WHERE source='events' AND status='attended' AND visibility IN ('public', 'summary')
    AND occurred_at IS NOT NULL AND occurred_at<=?
`;
const HEALTH_SECONDS_SQL = `
  SELECT start_at occurred_at,
    MAX(0, (julianday(end_at)-julianday(start_at)) * 86400.0) seconds
  FROM (${preferredHealthRecords(['exercise_session'])}) health_connect_records
  WHERE data_type='exercise_session' AND end_at>=start_at
`;
const HARDCOVER_SECONDS_SQL = `
  SELECT occurred_at, json_extract(extra_json, '$.pages') * ${SECONDS_PER_PAGE}.0 seconds
  FROM activities
  WHERE source='hardcover' AND status='read' AND occurred_at IS NOT NULL
    AND json_extract(extra_json, '$.pages') > 0
`;

const EXERCISE_NAMES: Record<number, string> = {
  0: 'Workout', 2: 'Badminton', 4: 'Baseball', 5: 'Basketball', 8: 'Cycling',
  9: 'Stationary cycling', 10: 'Boot camp', 11: 'Boxing', 13: 'Calisthenics',
  14: 'Cricket', 16: 'Dancing', 25: 'Elliptical', 26: 'Exercise class',
  27: 'Fencing', 28: 'American football', 29: 'Australian football',
  31: 'Disc sports', 32: 'Golf', 33: 'Guided breathing', 34: 'Gymnastics',
  35: 'Handball', 36: 'HIIT', 37: 'Hiking', 38: 'Ice hockey',
  39: 'Ice skating', 44: 'Martial arts', 46: 'Paddling', 47: 'Paragliding',
  48: 'Pilates', 50: 'Racquetball', 51: 'Rock climbing', 52: 'Roller hockey',
  53: 'Rowing', 54: 'Rowing machine', 55: 'Rugby', 56: 'Running',
  57: 'Treadmill running', 58: 'Sailing', 59: 'Scuba diving', 60: 'Skating',
  61: 'Skiing', 62: 'Snowboarding', 63: 'Snowshoeing', 64: 'Soccer',
  65: 'Softball', 66: 'Squash', 68: 'Stair climbing', 69: 'Stair machine',
  70: 'Strength training', 71: 'Stretching', 72: 'Surfing',
  73: 'Open-water swimming', 74: 'Pool swimming', 75: 'Table tennis',
  76: 'Tennis', 78: 'Volleyball', 79: 'Walking', 80: 'Water polo',
  81: 'Weightlifting', 82: 'Wheelchair exercise', 83: 'Yoga',
};

// Per-day Backloggd playtime logs carried in the snapshot's extra. Kept
// structural (not imported from sources/) so the data layer stays below the
// source layer.
interface BackloggdDailySession {
  game: string;
  day: string;
  minutes: number;
}

function backloggdSessions(snapshot: SourceSnapshot<unknown>): BackloggdDailySession[] {
  const raw = (snapshot.extra as { sessions?: unknown } | null)?.sessions;
  if (!Array.isArray(raw)) return [];
  // Aggregate duplicate (game, day) rows — e.g. two playthroughs logged on
  // the same day — so the watermark compares against the day's full total.
  const byGameDay = new Map<string, BackloggdDailySession>();
  for (const value of raw) {
    const session = value as Partial<BackloggdDailySession> | null;
    if (!session || typeof session !== 'object') continue;
    if (typeof session.game !== 'string' || !session.game) continue;
    if (typeof session.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(session.day)) continue;
    if (typeof session.minutes !== 'number' || !Number.isFinite(session.minutes) || session.minutes <= 0) continue;
    const key = `${session.game}${session.day}`;
    const existing = byGameDay.get(key);
    if (existing) existing.minutes += session.minutes;
    else byGameDay.set(key, { game: session.game, day: session.day, minutes: session.minutes });
  }
  return [...byGameDay.values()];
}

// Lifetime totals the delta-based time ledger can watch. Only sources whose
// platform reports a cumulative time figure but no per-session durations.
function youtubeDailySeries(snapshot: SourceSnapshot<unknown>): Array<{ day: string; seconds: number; watches: number }> {
  const extra = snapshot.extra as { daily?: unknown } | null | undefined;
  if (!Array.isArray(extra?.daily)) return [];
  const series: Array<{ day: string; seconds: number; watches: number }> = [];
  for (const row of extra.daily as Array<Record<string, unknown>>) {
    const day = String(row?.day ?? '');
    const seconds = Math.round(Number(row?.estimatedWatchSeconds));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(seconds) || seconds <= 0) continue;
    series.push({ day, seconds, watches: Math.round(Number(row?.watches)) || 0 });
  }
  return series;
}

function ledgerLifetimeSeconds(snapshot: SourceSnapshot<unknown>): number | null {
  const stats = snapshot.stats ?? {};
  const value = snapshot.source === 'simkl'
    ? Number(stats.totalMinutes) * 60
    : snapshot.source === 'kitsu'
      ? Number(stats.animeSeconds)
      : NaN;
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : null;
}

const minute = (now: Date) => Math.floor(+now / 60_000);
const cachedReadPhases: Record<string, ReadPhase> = {
  list: 'activities_list', since: 'activities_since', coverage: 'coverage', latestBySource: 'latest_public',
  countPublic: 'public_count', countBySource: 'source_counts', sleepTime: 'sleep_time',
};

export class Repository {
  private readonly db: DatabaseSync;
  readonly dayflow: DayflowStore;
  readonly computai: ComputaiStore;
  readonly location: LocationStore;
  readonly fog: FogStore;
  readonly pocketlog: PocketlogStore;
  readonly backloggdLibrary: BackloggdLibraryStore;

  constructor(path: string, options: { dayflowQuality?: boolean } = {}) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    this.migrate();
    this.dayflow = new DayflowStore(this.db, options.dayflowQuality);
    this.computai = new ComputaiStore(this.db);
    this.location = new LocationStore(this.db);
    this.fog = new FogStore(this.db);
    this.pocketlog = new PocketlogStore(this.db, options.dayflowQuality);
    this.backloggdLibrary = new BackloggdLibraryStore(this.db);
  }

  close(): void { this.db.close(); }

  // Request-path reads repeat until the data changes. PRAGMA data_version moves
  // when another connection (the ingest container) commits, and total_changes()
  // counts this connection's own writes, so either invalidates every entry.
  // Keys carry a minute bucket where the answer depends on the clock.
  private readCache = new Map<string, unknown>();
  private readCacheVersion = '';
  private cached<T>(key: string, compute: () => T): T {
    return measureRead(cachedReadPhases[key.split(':', 1)[0]] ?? 'repository_read', () => this.readCached(key, compute));
  }
  private readCached<T>(key: string, compute: () => T): T {
    const data = this.db.prepare('PRAGMA data_version').get() as { data_version: number };
    const own = this.db.prepare('SELECT total_changes() changes').get() as { changes: number };
    const version = `${data.data_version}:${own.changes}`;
    if (version !== this.readCacheVersion || this.readCache.size > 500) {
      this.readCache.clear();
      this.readCacheVersion = version;
    }
    if (!this.readCache.has(key)) this.readCache.set(key, compute());
    return this.readCache.get(key) as T;
  }

  private migrate(): void {
    const version = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (version.user_version < 1) {
      this.db.exec(`
        BEGIN;
      CREATE TABLE snapshots (
        source TEXT PRIMARY KEY,
        payload_json TEXT,
        fetched_at TEXT,
        error TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE activities (
        id TEXT PRIMARY KEY,
        dedupe_key TEXT NOT NULL UNIQUE,
        source TEXT NOT NULL,
        source_item_id TEXT,
        type TEXT NOT NULL,
        media_kind TEXT NOT NULL,
        title TEXT NOT NULL,
        image TEXT NOT NULL,
        status TEXT,
        occurred_at TEXT,
        occurred_precision TEXT NOT NULL,
        rating_value REAL,
        rating_scale REAL,
        visibility TEXT NOT NULL CHECK (visibility IN ('public', 'summary', 'private')),
        extra_json TEXT NOT NULL,
        first_seen_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      );
      CREATE INDEX activities_timeline_idx ON activities(occurred_at DESC, first_seen_at DESC);
      CREATE INDEX activities_source_idx ON activities(source, last_seen_at DESC);
      CREATE TABLE sync_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source TEXT NOT NULL,
        started_at TEXT NOT NULL,
        completed_at TEXT,
        status TEXT NOT NULL CHECK (status IN ('running', 'success', 'error')),
        entries_seen INTEGER NOT NULL DEFAULT 0,
        inserted_count INTEGER NOT NULL DEFAULT 0,
        updated_count INTEGER NOT NULL DEFAULT 0,
        error TEXT
      );
      CREATE INDEX sync_runs_source_idx ON sync_runs(source, started_at DESC);
      PRAGMA user_version = 1;
      COMMIT;
      `);
    }
    const current = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (current.user_version < 2) this.migrateYoutube();
    const afterYoutube = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (afterYoutube.user_version < 3) this.migrateYoutubeActivityTypes();
    const afterActivityTypes = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (afterActivityTypes.user_version < 4) this.migrateYoutubeChannels();
    const afterYoutubeChannels = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (afterYoutubeChannels.user_version < 5) this.migrateYoutubeProgress();
    const afterYoutubeProgress = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (afterYoutubeProgress.user_version < 6) this.migrateYoutubeExtensionImports();
    const afterExtensionImports = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (afterExtensionImports.user_version < 7) this.migrateTimeLedger();
    const afterTimeLedger = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (afterTimeLedger.user_version < 8) this.migrateBackloggdDailyLedger();
    const afterBackloggdDailyLedger = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (afterBackloggdDailyLedger.user_version < 9) this.migrateHealthConnect();
    const afterHealth = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (afterHealth.user_version < 10) migrateDayflow(this.db);
    const afterDayflow = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (afterDayflow.user_version < 11) this.migrateHealthOriginIndex();
    const afterHealthOriginIndex = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (afterHealthOriginIndex.user_version < 12) this.migrateYoutubeWatchIntervals();
    const afterWatchIntervals = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (afterWatchIntervals.user_version < 13) migrateComputai(this.db);
    const afterComputai = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (afterComputai.user_version < 14) migrateComputaiSegments(this.db);
    const afterComputaiSegments = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (afterComputaiSegments.user_version < 15) this.migratePublicActivityIndexes();
    const afterPublicActivityIndexes = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (afterPublicActivityIndexes.user_version < 16) this.migrateGoodreadsToHardcover();
    const afterHardcover = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (afterHardcover.user_version < 17) migrateDayflowQuality(this.db);
    const afterDayflowQuality = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    // Version 18 created the dayflow_phone_* tables for the retired Android screen recorder
    // (replaced by PocketLog). New databases skip it; existing tables are dropped below.
    if (afterDayflowQuality.user_version < 18) this.db.exec('PRAGMA user_version = 18');
    const afterDayflowPhone = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (afterDayflowPhone.user_version < 19) this.migrateHealthRecordDevice();
    const afterHealthRecordDevice = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (afterHealthRecordDevice.user_version < 20) this.migrateHealthConfirmedDeletes();
    const afterHealthConfirmedDeletes = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    // Leaves user_version at 20 when its safety limit trips; a later
    // migration must not assume version 21 means the cleanup ran.
    if (afterHealthConfirmedDeletes.user_version < 21) migrateStatsfmPlayDuplicates(this.db);
    // Unversioned and idempotent (the statsfm step may hold user_version at 20): removes the
    // retired phone recorder's private screen text, thumbnails and cards on every boot.
    this.db.exec(`DROP TABLE IF EXISTS dayflow_phone_observations;
      DROP TABLE IF EXISTS dayflow_phone_cards; DROP TABLE IF EXISTS dayflow_phone_meta;`);
    // Unversioned for the same reason: creates the private location tables when missing.
    migrateLocation(this.db);
    migrateFog(this.db);
    migratePocketlog(this.db);
    migrateBackloggdLibrary(this.db);
  }

  // Audit trail of reconcile deletions the user explicitly confirmed beyond the
  // automatic limits. Holds only when, which device, type and window, and the
  // counts: never record ids or health values.
  private migrateHealthConfirmedDeletes(): void {
    this.db.exec('BEGIN');
    try {
      this.db.exec(`
        CREATE TABLE health_connect_confirmed_deletes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          confirmed_at TEXT NOT NULL,
          device_id TEXT NOT NULL,
          data_type TEXT NOT NULL,
          window_start TEXT NOT NULL,
          window_end TEXT NOT NULL,
          deleted_count INTEGER NOT NULL,
          checked_count INTEGER NOT NULL
        );
        PRAGMA user_version = 20;
      `);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  // Remembers which device last uploaded each Health Connect record, so a
  // reconcile window from one phone can never delete another phone's rows.
  // Older rows only get a device when every sync so far came from a single
  // device; otherwise they stay NULL and are never reconciled.
  private migrateHealthRecordDevice(): void {
    this.db.exec('BEGIN');
    try {
      this.db.exec('ALTER TABLE health_connect_records ADD COLUMN device_id TEXT');
      const devices = this.db.prepare('SELECT DISTINCT device_id FROM health_connect_syncs LIMIT 2')
        .all() as Array<{ device_id: string }>;
      if (devices.length === 1) {
        this.db.prepare('UPDATE health_connect_records SET device_id=?').run(devices[0].device_id);
      }
      this.db.exec(`
        CREATE INDEX health_connect_records_device_type_time_idx
          ON health_connect_records(device_id, data_type, start_at);
        PRAGMA user_version = 19;
      `);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  // Goodreads shut down its RSS feeds in 2026; books now come from Hardcover,
  // into which the whole Goodreads library was imported. Hardcover book ids
  // differ from Goodreads ones, so keeping the old rows would show every book
  // twice. The first Hardcover sync re-creates them under the new source.
  private migrateGoodreadsToHardcover(): void {
    this.db.exec(`
      BEGIN;
      DELETE FROM activities WHERE source='goodreads';
      DELETE FROM snapshots WHERE source='goodreads';
      DELETE FROM time_ledger WHERE source='goodreads';
      PRAGMA user_version = 16;
      COMMIT;
    `);
  }

  // Homepage reads that filter public activities by first-seen time, or one
  // source's public rows by time, otherwise read every row's payload. On a cold
  // page cache that is seconds of synchronous I/O per read, long enough to stop
  // the backend publishing health snapshots (gateway snapshot_stale 503).
  // Both indexes cover their queries; only matching rows' payloads are read.
  private migratePublicActivityIndexes(): void {
    this.db.exec(`
      BEGIN;
      CREATE INDEX IF NOT EXISTS activities_public_seen_idx ON activities(visibility, first_seen_at);
      CREATE INDEX IF NOT EXISTS activities_source_public_time_idx
        ON activities(source, visibility, occurred_at, occurred_precision, first_seen_at, id);
      PRAGMA user_version = 15;
      COMMIT;
    `);
  }

  // Clock intervals from urtube's private feed, kept to what coverage needs:
  // when, for how long, and how the seconds were obtained. Titles, channels
  // and video ids never enter this table.
  private migrateYoutubeWatchIntervals(): void {
    this.db.exec(`
      BEGIN;
      CREATE TABLE youtube_watch_intervals (
        event_id TEXT PRIMARY KEY,
        watched_at TEXT NOT NULL,
        precision TEXT NOT NULL CHECK (precision IN ('exact', 'day')),
        seconds INTEGER NOT NULL,
        method TEXT NOT NULL CHECK (method IN ('measured', 'estimated')),
        imported_at TEXT NOT NULL
      );
      CREATE INDEX youtube_watch_intervals_time_idx ON youtube_watch_intervals(watched_at DESC);
      PRAGMA user_version = 12;
      COMMIT;
    `);
  }

  youtubeIntervalCheckpoint(): string | null {
    const row = this.db.prepare('SELECT MAX(watched_at) latest FROM youtube_watch_intervals').get() as { latest: string | null };
    return row.latest ?? null;
  }

  // Estimates for the newest events are revised by urtube once the next event
  // arrives, so re-fetched rows replace what was stored.
  upsertYoutubeWatchIntervals(rows: YoutubeWatchInterval[], importedAt = new Date().toISOString()): number {
    const upsert = this.db.prepare(`
      INSERT INTO youtube_watch_intervals(event_id, watched_at, precision, seconds, method, imported_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(event_id) DO UPDATE SET watched_at=excluded.watched_at, precision=excluded.precision,
        seconds=excluded.seconds, method=excluded.method, imported_at=excluded.imported_at`);
    this.db.exec('BEGIN');
    try {
      for (const row of rows) upsert.run(row.eventId, row.watchedAt, row.precision, Math.max(0, Math.round(row.seconds)), row.method, importedAt);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return rows.length;
  }

  private migrateHealthOriginIndex(): void {
    this.db.exec(`
      BEGIN;
      CREATE INDEX IF NOT EXISTS health_connect_records_origin_day_idx
        ON health_connect_records(data_type, date(start_at, '+8 hours'), data_origin);
      PRAGMA user_version = 11;
      COMMIT;
    `);
  }

  private migrateYoutube(): void {
    const activitiesSql = (this.db.prepare(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name='activities'"
    ).get() as { sql: string }).sql;
    this.db.exec('BEGIN');
    try {
      if (!activitiesSql.includes("'summary'")) {
        this.db.exec(`
          DROP INDEX activities_timeline_idx;
          DROP INDEX activities_source_idx;
          ALTER TABLE activities RENAME TO activities_v1;
          CREATE TABLE activities (
            id TEXT PRIMARY KEY,
            dedupe_key TEXT NOT NULL UNIQUE,
            source TEXT NOT NULL,
            source_item_id TEXT,
            type TEXT NOT NULL,
            media_kind TEXT NOT NULL,
            title TEXT NOT NULL,
            image TEXT NOT NULL,
            status TEXT,
            occurred_at TEXT,
            occurred_precision TEXT NOT NULL,
            rating_value REAL,
            rating_scale REAL,
            visibility TEXT NOT NULL CHECK (visibility IN ('public', 'summary', 'private')),
            extra_json TEXT NOT NULL,
            first_seen_at TEXT NOT NULL,
            last_seen_at TEXT NOT NULL
          );
          INSERT INTO activities SELECT * FROM activities_v1;
          DROP TABLE activities_v1;
          CREATE INDEX activities_timeline_idx ON activities(occurred_at DESC, first_seen_at DESC);
          CREATE INDEX activities_source_idx ON activities(source, last_seen_at DESC);
        `);
      }
      this.db.exec(`
        CREATE TABLE youtube_imports (
          archive_hash TEXT PRIMARY KEY,
          source TEXT NOT NULL CHECK (source IN ('takeout', 'dataportability')),
          imported_at TEXT NOT NULL,
          watches_seen INTEGER NOT NULL,
          watches_inserted INTEGER NOT NULL,
          searches_seen INTEGER NOT NULL,
          searches_inserted INTEGER NOT NULL
        );
        CREATE TABLE youtube_videos (
          video_id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          channel_id TEXT,
          channel_title TEXT,
          description TEXT NOT NULL DEFAULT '',
          tags_json TEXT NOT NULL DEFAULT '[]',
          thumbnail_url TEXT NOT NULL DEFAULT '',
          duration_seconds INTEGER,
          published_at TEXT,
          category_id TEXT,
          availability TEXT NOT NULL DEFAULT 'unknown'
            CHECK (availability IN ('unknown', 'available', 'unavailable')),
          metadata_hash TEXT NOT NULL DEFAULT '',
          metadata_fetched_at TEXT
        );
        CREATE TABLE youtube_watch_events (
          event_id TEXT PRIMARY KEY,
          activity_id TEXT NOT NULL UNIQUE REFERENCES activities(id) ON DELETE CASCADE,
          video_id TEXT REFERENCES youtube_videos(video_id),
          watched_at TEXT NOT NULL,
          raw_title TEXT NOT NULL,
          raw_url TEXT NOT NULL,
          channel_id TEXT,
          channel_title TEXT,
          channel_url TEXT,
          actual_watched_seconds INTEGER,
          imported_at TEXT NOT NULL
        );
        CREATE INDEX youtube_watch_time_idx ON youtube_watch_events(watched_at DESC);
        CREATE INDEX youtube_watch_video_idx ON youtube_watch_events(video_id, watched_at DESC);
        CREATE TABLE youtube_search_events (
          event_id TEXT PRIMARY KEY,
          searched_at TEXT NOT NULL,
          query_ciphertext TEXT NOT NULL,
          imported_at TEXT NOT NULL
        );
        CREATE INDEX youtube_search_time_idx ON youtube_search_events(searched_at DESC);
        CREATE TABLE youtube_topics (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          taxonomy_version INTEGER NOT NULL,
          slug TEXT NOT NULL,
          name TEXT NOT NULL,
          description TEXT NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE(taxonomy_version, slug)
        );
        CREATE TABLE youtube_video_topics (
          video_id TEXT NOT NULL REFERENCES youtube_videos(video_id) ON DELETE CASCADE,
          topic_id INTEGER NOT NULL REFERENCES youtube_topics(id) ON DELETE CASCADE,
          rank INTEGER NOT NULL CHECK (rank BETWEEN 1 AND 3),
          confidence REAL NOT NULL,
          model TEXT NOT NULL,
          prompt_version TEXT NOT NULL,
          metadata_hash TEXT NOT NULL,
          classified_at TEXT NOT NULL,
          PRIMARY KEY(video_id, topic_id)
        );
        CREATE INDEX youtube_video_topics_rank_idx ON youtube_video_topics(topic_id, rank);
        CREATE TABLE youtube_oauth (
          id INTEGER PRIMARY KEY CHECK (id=1),
          encrypted_refresh_token TEXT NOT NULL,
          expires_at TEXT,
          scope TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE youtube_oauth_states (
          state TEXT PRIMARY KEY,
          expires_at TEXT NOT NULL,
          used_at TEXT
        );
        CREATE TABLE youtube_sync_state (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        PRAGMA user_version = 2;
        COMMIT;
      `);
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private migrateYoutubeActivityTypes(): void {
    this.db.exec(`
      BEGIN;
      ALTER TABLE youtube_watch_events ADD COLUMN activity_type TEXT NOT NULL DEFAULT 'video'
        CHECK (activity_type IN ('video', 'post', 'other'));
      ALTER TABLE youtube_search_events ADD COLUMN activity_type TEXT NOT NULL DEFAULT 'search'
        CHECK (activity_type IN ('search', 'visit', 'other'));
      PRAGMA user_version = 3;
      COMMIT;
    `);
  }

  private migrateYoutubeChannels(): void {
    this.db.exec(`
      BEGIN;
      CREATE TABLE IF NOT EXISTS youtube_channels (
        channel_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        thumbnail_url TEXT NOT NULL,
        metadata_fetched_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS youtube_channels_fetched_idx ON youtube_channels(metadata_fetched_at);
      PRAGMA user_version = 4;
      COMMIT;
    `);
  }

  private migrateYoutubeProgress(): void {
    this.db.exec(`
      BEGIN;
      CREATE TABLE youtube_progress_imports (
        scan_id TEXT PRIMARY KEY,
        observed_at TEXT NOT NULL,
        started_at TEXT NOT NULL,
        completed_at TEXT
      );
      CREATE TABLE youtube_video_progress (
        video_id TEXT PRIMARY KEY REFERENCES youtube_videos(video_id) ON DELETE CASCADE,
        progress_percent REAL,
        resume_seconds INTEGER,
        duration_seconds INTEGER,
        progress_seconds INTEGER,
        confidence TEXT NOT NULL CHECK (confidence IN ('resume', 'progress')),
        observed_at TEXT NOT NULL,
        scan_id TEXT NOT NULL REFERENCES youtube_progress_imports(scan_id)
      );
      CREATE INDEX youtube_video_progress_scan_idx
        ON youtube_video_progress(scan_id, observed_at DESC);
      PRAGMA user_version = 5;
      COMMIT;
    `);
  }

  private migrateYoutubeExtensionImports(): void {
    this.db.exec(`
      BEGIN;
      ALTER TABLE youtube_imports RENAME TO youtube_imports_v5;
      CREATE TABLE youtube_imports (
        archive_hash TEXT PRIMARY KEY,
        source TEXT NOT NULL CHECK (source IN ('takeout', 'dataportability', 'extension')),
        imported_at TEXT NOT NULL,
        watches_seen INTEGER NOT NULL,
        watches_inserted INTEGER NOT NULL,
        searches_seen INTEGER NOT NULL,
        searches_inserted INTEGER NOT NULL
      );
      INSERT INTO youtube_imports SELECT * FROM youtube_imports_v5;
      DROP TABLE youtube_imports_v5;
      PRAGMA user_version = 6;
      COMMIT;
    `);
  }

  private migrateTimeLedger(): void {
    this.db.exec(`
      BEGIN;
      CREATE TABLE time_ledger (
        day TEXT NOT NULL,
        source TEXT NOT NULL,
        seconds INTEGER NOT NULL CHECK (seconds >= 0),
        method TEXT NOT NULL CHECK (method IN ('measured', 'estimated')),
        detail_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL,
        PRIMARY KEY (day, source)
      );
      CREATE INDEX time_ledger_source_idx ON time_ledger(source, day DESC);
      CREATE TABLE time_ledger_state (
        source TEXT NOT NULL,
        key TEXT NOT NULL,
        value INTEGER NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (source, key)
      );
      PRAGMA user_version = 7;
      COMMIT;
    `);
  }

  // The Backloggd ledger switched from per-game lifetime deltas to per-day
  // playtime logs, which re-derive the full history from the log pages —
  // drop the old accumulation so the backfill cannot double-count.
  private migrateBackloggdDailyLedger(): void {
    this.db.exec(`
      BEGIN;
      DELETE FROM time_ledger WHERE source = 'backloggd';
      DELETE FROM time_ledger_state WHERE source = 'backloggd';
      PRAGMA user_version = 8;
      COMMIT;
    `);
  }

  private migrateHealthConnect(): void {
    this.db.exec(`
      BEGIN;
      CREATE TABLE health_connect_records (
        record_id TEXT PRIMARY KEY,
        data_type TEXT NOT NULL,
        data_origin TEXT NOT NULL,
        start_at TEXT NOT NULL,
        end_at TEXT NOT NULL,
        last_modified_at TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        first_seen_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      );
      CREATE INDEX health_connect_records_time_idx
        ON health_connect_records(start_at DESC);
      CREATE INDEX health_connect_records_type_time_idx
        ON health_connect_records(data_type, start_at DESC);
      CREATE TABLE health_connect_syncs (
        sync_id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        observed_at TEXT NOT NULL,
        received_at TEXT NOT NULL,
        records_seen INTEGER NOT NULL,
        inserted_count INTEGER NOT NULL,
        updated_count INTEGER NOT NULL,
        deleted_count INTEGER NOT NULL
      );
      CREATE INDEX health_connect_syncs_received_idx
        ON health_connect_syncs(received_at DESC);
      PRAGMA user_version = 9;
      COMMIT;
    `);
  }

  startSync(source: string, startedAt = new Date().toISOString()): number {
    const result = this.db.prepare(
      `INSERT INTO sync_runs(source, started_at, status) VALUES (?, ?, 'running')`
    ).run(source, startedAt);
    return Number(result.lastInsertRowid);
  }

  finishSync(id: number, snapshot: SourceSnapshot<unknown>, completedAt = new Date().toISOString()): PersistResult {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const { inserted, updated } = this.upsertEntries(snapshot.entries, completedAt);
      // A source that starts reporting a status re-identifies the same moment
      // (identity includes status); drop the older untyped twin so the archive
      // does not list it twice.
      this.db.prepare(`
        DELETE FROM activities WHERE source=? AND status IS NULL AND source_item_id IS NOT NULL AND EXISTS (
          SELECT 1 FROM activities typed WHERE typed.source=activities.source AND typed.source_item_id=activities.source_item_id
            AND typed.occurred_at IS activities.occurred_at AND typed.status IS NOT NULL
        )
      `).run(snapshot.source);
      this.db.prepare(`
        INSERT INTO snapshots(source, payload_json, fetched_at, error, updated_at)
        VALUES (?, ?, ?, NULL, ?)
        ON CONFLICT(source) DO UPDATE SET payload_json=excluded.payload_json,
          fetched_at=excluded.fetched_at, error=NULL, updated_at=excluded.updated_at
      `).run(snapshot.source, JSON.stringify(snapshot), completedAt, completedAt);
      this.db.prepare(`
        UPDATE sync_runs SET completed_at=?, status='success', entries_seen=?,
          inserted_count=?, updated_count=? WHERE id=?
      `).run(completedAt, snapshot.entries.length, inserted, updated, id);
      this.db.exec('COMMIT');
      return { inserted, updated };
    } catch (error) {
      this.rollbackKeeping();
      throw error;
    }
  }

  // Shared by synced snapshots and pushed entries; runs inside the caller's
  // transaction.
  private upsertEntries(entries: SourceSnapshot['entries'], seenAt: string): PersistResult {
    let inserted = 0;
    let updated = 0;
    const exists = this.db.prepare('SELECT 1 FROM activities WHERE id = ?');
    const upsert = this.db.prepare(`
      INSERT INTO activities (
        id, dedupe_key, source, source_item_id, type, media_kind, title, image,
        status, occurred_at, occurred_precision, rating_value, rating_scale,
        visibility, extra_json, first_seen_at, last_seen_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        dedupe_key=excluded.dedupe_key, type=excluded.type, title=excluded.title,
        image=excluded.image, status=excluded.status,
        occurred_at=excluded.occurred_at, occurred_precision=excluded.occurred_precision,
        rating_value=excluded.rating_value, rating_scale=excluded.rating_scale,
        visibility=excluded.visibility, extra_json=excluded.extra_json,
        last_seen_at=excluded.last_seen_at
    `);
    for (const entry of entries) {
      const activity = activityFromEntry(entry, seenAt);
      const wasPresent = Boolean(exists.get(activity.id));
      if (!wasPresent && activity.source === 'statsfm' && !this.admitStatsfmPlay(activity)) {
        updated++;
        continue;
      }
      upsert.run(
        activity.id, activity.dedupeKey, activity.source, activity.sourceItemId,
        activity.type, activity.mediaKind, activity.title, activity.image,
        activity.status, activity.occurredAt, activity.occurredAtPrecision,
        activity.rating?.value ?? null, activity.rating?.scale ?? null,
        activity.visibility, JSON.stringify(activity.extra), activity.firstSeenAt, activity.lastSeenAt
      );
      wasPresent || activity.firstSeenAt !== seenAt ? updated++ : inserted++;
    }
    return { inserted, updated };
  }

  // A new stats.fm row that is another shape of an already stored play (see
  // statsfm-plays.ts). A minute-floored copy is dropped and only refreshes the
  // stored row; a seconds-precision copy replaces floored rows and inherits
  // their first-seen time. Returns whether the activity should be written.
  private admitStatsfmPlay(activity: Activity): boolean {
    if (activity.occurredAtPrecision !== 'exact' || !activity.occurredAt) return true;
    const start = `${playMinute(activity.occurredAt)}:00.000Z`;
    const end = new Date(Date.parse(start) + 60_000).toISOString();
    const incoming: StatsfmPlay = {
      id: activity.id, sourceItemId: activity.sourceItemId, title: activity.title,
      artist: typeof activity.extra.artist === 'string' ? activity.extra.artist : '',
      occurredAt: activity.occurredAt, firstSeenAt: activity.firstSeenAt,
    };
    const twins = (this.db.prepare(`SELECT ${STATSFM_PLAY_COLUMNS} FROM activities
      WHERE source='statsfm' AND occurred_at>=? AND occurred_at<? AND id<>?`)
      .all(start, end, activity.id) as Record<string, unknown>[])
      .map(playFromRow).filter((row) => samePlay(incoming, row));
    if (!twins.length) return true;
    if (isMinuteFloored(activity.occurredAt)) {
      this.db.prepare('UPDATE activities SET last_seen_at=? WHERE id=?').run(activity.lastSeenAt, twins[0].id);
      return false;
    }
    const drop = this.db.prepare("DELETE FROM activities WHERE id=? AND source='statsfm'");
    for (const twin of twins) {
      drop.run(twin.id);
      if (twin.firstSeenAt < activity.firstSeenAt) activity.firstSeenAt = twin.firstSeenAt;
    }
    return true;
  }

  failSync(id: number, source: string, error: string, completedAt = new Date().toISOString()): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare(`UPDATE sync_runs SET completed_at=?, status='error', error=? WHERE id=?`)
        .run(completedAt, error, id);
      this.db.prepare(`
        INSERT INTO snapshots(source, payload_json, fetched_at, error, updated_at)
        VALUES (?, NULL, NULL, ?, ?)
        ON CONFLICT(source) DO UPDATE SET error=excluded.error, updated_at=excluded.updated_at
      `).run(source, error, completedAt);
      this.db.exec('COMMIT');
    } catch (dbError) {
      this.rollbackKeeping();
      throw dbError;
    }
  }

  // A failing ROLLBACK (e.g. no transaction left after a failed COMMIT) must
  // not replace the error that caused it.
  private rollbackKeeping(): void {
    try { this.db.exec('ROLLBACK'); } catch { /* keep the original error */ }
  }

  // Runs still marked running when the app starts belong to a process that
  // stopped mid-refresh; nothing will ever complete them.
  abandonRunningSyncs(completedAt = new Date().toISOString()): number {
    const result = this.db.prepare(
      `UPDATE sync_runs SET completed_at=?, status='error', error='abandoned: process stopped before completion' WHERE status='running'`
    ).run(completedAt);
    return Number(result.changes);
  }

  loadSnapshots(): Array<{ snapshot: SourceSnapshot<unknown>; fetchedAt: string; error: string | null }> {
    const rows = this.db.prepare(
      // Taiko keeps the undated chart archive here. Its current public view
      // is read directly from SQLite alongside the separately dated results.
      "SELECT payload_json, fetched_at, error FROM snapshots WHERE payload_json IS NOT NULL AND source!='taiko'"
    ).all() as Array<{ payload_json: string; fetched_at: string; error: string | null }>;
    return rows.map((row) => ({
      snapshot: JSON.parse(row.payload_json) as SourceSnapshot<unknown>,
      fetchedAt: row.fetched_at,
      error: row.error,
    }));
  }

  listActivities(limit = 100): Activity[] {
    return this.cached(`list:${limit}`, () => this.queryActivities({ limit }).data);
  }

  // Exercise sessions since `since`, grouped by type, with their measured
  // duration. Feeds the cross-source word cloud; titles are the Health Connect
  // exercise type names, never free text from the device.
  healthExerciseSince(since: string): Array<{ title: string; sessions: number; seconds: number }> {
    const rows = this.db.prepare(`
      SELECT json_extract(payload_json, '$.exerciseType') exercise_type, COUNT(*) sessions,
        COALESCE(SUM(MAX(0, (julianday(end_at) - julianday(start_at)) * 86400)), 0) seconds
      FROM (${preferredHealthRecords(['exercise_session'])}) health_connect_records
      WHERE data_type='exercise_session' AND start_at>=?
      GROUP BY exercise_type ORDER BY seconds DESC
    `).all(since) as Array<{ exercise_type: number | null; sessions: number; seconds: number }>;
    return rows.map((row) => ({
      title: EXERCISE_NAMES[Number(row.exercise_type ?? 0)] ?? 'Workout',
      sessions: Number(row.sessions), seconds: Math.round(Number(row.seconds)),
    }));
  }

  // Every dated public activity since `since`, newest first. Unlike
  // queryActivities this is uncapped by the API page size, so aggregate
  // views (the word cloud) see the whole window.
  activitiesSince(since: string, limit = 5000): Activity[] {
    return this.cached(`since:${since}:${limit}`, () => {
      const rows = this.db.prepare(`
        SELECT * FROM activities
        WHERE visibility='public' AND occurred_precision IN ('exact', 'day') AND occurred_at>=?
        ORDER BY occurred_at DESC, first_seen_at DESC LIMIT ?
      `).all(since, limit) as Record<string, unknown>[];
      return rows.map((row) => this.rowToActivity(row));
    });
  }

  activityCoverage(now = new Date(), enabled: { dayflow: boolean; health: boolean; computai?: boolean; pocketlog?: boolean } = { dayflow: true, health: true, computai: true }, days = 7) {
    return this.cached(`coverage:${JSON.stringify(enabled)}:${days}:${minute(now)}`, () => {
      const since = new Date(+taipeiWindowStarts(now).day - (days - 1) * 86400000).toISOString();
      const intervals: RecordedInterval[] = [];
      if (enabled.dayflow) intervals.push(...this.dayflow.recordedIntervals(taipeiDay(new Date(Date.parse(since) - 86400000)), now));
      // Agent work counts as recorded time; overlaps with the rest count once.
      if (enabled.computai) intervals.push(...this.computai.recordedIntervals(since));
      // Phone time can overlap the computer; overlaps count once here too.
      if (enabled.pocketlog) intervals.push(...this.pocketlog.recordedIntervals(since, now));
      if (enabled.health) {
        const rows = this.db.prepare(`SELECT data_type, start_at, end_at FROM (${preferredHealthRecords(['sleep_session', 'exercise_session'])}) health_connect_records
          WHERE data_type IN ('sleep_session', 'exercise_session') AND end_at >= ? AND start_at <= ?`)
          .all(since, now.toISOString()) as Array<{ data_type: string; start_at: string; end_at: string }>;
        intervals.push(...rows.map(row => ({ source: row.data_type === 'sleep_session' ? 'health-sleep' : 'health',
          start: Date.parse(row.start_at), end: Date.parse(row.end_at) })));
      }
      // Listening records have an end timestamp and duration; daily totals and
      // completion timestamps from other media cannot locate a recorded interval.
      const music = this.db.prepare(`SELECT occurred_at, json_extract(extra_json, '$.durationMs') duration
        FROM activities WHERE source = 'statsfm' AND visibility = 'public' AND occurred_precision = 'exact'
          AND occurred_at <= ? AND occurred_at >= ?`)
        .all(now.toISOString(), since) as Array<{ occurred_at: string; duration: number }>;
      intervals.push(...music.map(row => ({ source: 'statsfm', start: Date.parse(row.occurred_at) - Number(row.duration),
        end: Date.parse(row.occurred_at) })));
      // Day-precision rows are backfilled history with a placeholder clock time.
      // The indexed lower bound keeps this off a full scan; no watch runs longer
      // than the two-day margin it allows for.
      const youtube = this.db.prepare(`SELECT watched_at, seconds FROM youtube_watch_intervals
        WHERE precision = 'exact' AND seconds > 0 AND watched_at <= ? AND watched_at >= datetime(?, '-2 days')
          AND julianday(watched_at) + seconds / 86400.0 >= julianday(?)`)
        .all(now.toISOString(), since, since) as Array<{ watched_at: string; seconds: number }>;
      intervals.push(...youtube.map(row => ({ source: 'youtube', start: Date.parse(row.watched_at),
        end: Date.parse(row.watched_at) + Number(row.seconds) * 1000 })));
      return recordedCoverage(intervals, now, days);
    });
  }

  latestPublicActivitiesBySource(now = new Date()): Activity[] {
    return this.cached(`latestBySource:${minute(now)}`, () => {
      // Enumerate sources from the existing covering index. Each correlated
      // lookup keeps only its best ID (LIMIT 1), then reads that row's payload.
      // Ranking SELECT * with a window function sorted every historical image,
      // title and extra_json before discarding all but one row per source.
      const rows = this.db.prepare(`
        SELECT activity.*
        FROM (SELECT DISTINCT source FROM activities) sources
        CROSS JOIN activities activity ON activity.id = (
          SELECT candidate.id FROM activities candidate
          WHERE candidate.source = sources.source AND visibility = 'public'
            AND (occurred_at IS NULL OR occurred_precision NOT IN ('exact', 'day')
              OR (occurred_precision = 'exact' AND occurred_at <= ?)
              OR (occurred_precision = 'day' AND substr(occurred_at, 1, 10) <= ?))
          ORDER BY CASE WHEN occurred_precision IN ('exact', 'day') THEN 0 ELSE 1 END,
                   occurred_at DESC, first_seen_at DESC, id DESC
          LIMIT 1
        )
        ORDER BY sources.source
      `).all(now.toISOString(), taipeiDay(now)) as Record<string, unknown>[];
      return rows.map(row => this.rowToActivity(row));
    });
  }

  queryActivities(query: ActivityQuery = {}): ActivityPage {
    const limitValue = query.limit ?? 100;
    const offsetValue = query.offset ?? 0;
    const limit = Number.isFinite(limitValue)
      ? Math.max(1, Math.min(500, Math.floor(limitValue))) : 100;
    const offset = Number.isFinite(offsetValue)
      ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(offsetValue))) : 0;
    const { clause, params } = activityWhere(query);
    const names = query.work ? `WITH ${WORK_NAMES}` : '';
    const totalRow = this.db.prepare(`${names} SELECT COUNT(*) count FROM activities WHERE ${clause}`)
      .get(...params) as { count: number };
    const rows = this.db.prepare(`
      ${names} SELECT * FROM activities WHERE ${clause}
      ORDER BY CASE WHEN occurred_precision IN ('exact', 'day') THEN 0 ELSE 1 END,
               occurred_at DESC, first_seen_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset) as Record<string, unknown>[];
    return { data: rows.map((row) => this.rowToActivity(row)), total: Number(totalRow.count), limit, offset };
  }

  private rowToActivity(row: Record<string, unknown>): Activity {
    return {
      id: String(row.id), dedupeKey: String(row.dedupe_key), source: String(row.source),
      sourceItemId: row.source_item_id === null ? null : String(row.source_item_id),
      type: String(row.type), mediaKind: row.media_kind as Activity['mediaKind'], title: String(row.title),
      image: String(row.image), status: row.status === null ? null : String(row.status),
      occurredAt: row.occurred_at === null ? null : row.source === 'taiko' ? String(row.occurred_at).slice(0, 10) : String(row.occurred_at),
      occurredAtPrecision: row.occurred_precision as Activity['occurredAtPrecision'],
      rating: row.rating_value === null ? null : { value: Number(row.rating_value), scale: Number(row.rating_scale) },
      visibility: row.visibility as Activity['visibility'],
      extra: JSON.parse(String(row.extra_json)) as Activity['extra'],
      firstSeenAt: String(row.first_seen_at), lastSeenAt: String(row.last_seen_at),
    };
  }

  // Keep the heartbeat separate from play dates. A quiet poll advances the
  // source's freshness without changing any play. A retry after midnight
  // must not redate a result, including after a lost HTTP response.
  ingestTaiko(entries: SourceSnapshot['entries'], charts?: TaikoChart[], artwork?: TaikoArtwork[], at = new Date().toISOString()): PersistResult {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const known = this.db.prepare('SELECT 1 FROM activities WHERE id=?');
      const fresh = new Map(entries.map(entry => [activityFromEntry(entry).id, entry]));
      for (const id of fresh.keys()) if (known.get(id)) fresh.delete(id);
      const result = this.upsertEntries([...fresh.values()], taipeiDay(at));
      let archive = null;
      if (charts?.length || artwork?.length) {
        const rows = mergeCharts(this.taikoCharts(), charts ?? []);
        if (artwork?.length) {
          const key = (row: { title: string; difficulty: string }) => JSON.stringify([row.title, row.difficulty]);
          const images = new Map(artwork.map(item => [key(item), item.image]));
          const update = this.db.prepare(`UPDATE activities SET image=? WHERE source='taiko'
            AND title=? AND json_extract(extra_json, '$.difficulty')=? AND image!=?`);
          for (const item of artwork) update.run(item.image, item.title, item.difficulty, item.image);
          for (const row of rows) {
            const image = images.get(key(row));
            if (image) row.image = image;
          }
        }
        archive = JSON.stringify(rows);
      }
      this.db.prepare(`INSERT INTO snapshots(source, fetched_at, updated_at, payload_json) VALUES ('taiko', ?, ?, ?)
        ON CONFLICT(source) DO UPDATE SET fetched_at=excluded.fetched_at, updated_at=excluded.updated_at,
        payload_json=coalesce(excluded.payload_json, snapshots.payload_json)`).run(at, at, archive);
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.rollbackKeeping();
      throw error;
    }
  }

  taikoSyncedAt(): string | null {
    const row = this.db.prepare("SELECT fetched_at FROM snapshots WHERE source='taiko'").get();
    return row?.fetched_at ? String(row.fetched_at) : null;
  }

  private taikoCharts(): TaikoChart[] {
    const row = this.db.prepare("SELECT payload_json FROM snapshots WHERE source='taiko'").get();
    return row?.payload_json ? JSON.parse(String(row.payload_json)) : [];
  }

  taikoSnapshot(ownerName: string): SourceSnapshot<{ charts: PublicChart[]; ranking: RankedSong[] }> {
    return this.cached('taiko:' + ownerName, () => {
      const stats = this.db.prepare(`SELECT coalesce(sum(json_extract(extra_json, '$.plays')), 0) plays,
        count(*) results, count(DISTINCT title) songs FROM activities WHERE source='taiko' AND visibility='public'`)
        .get() as Record<string, number>;
      const entries = this.queryActivities({ source: 'taiko', limit: 100 }).data.map(activity => ({
        source: 'taiko', kind: 'game' as const, title: activity.title, status: 'played',
        activityAt: activity.occurredAt!.slice(0, 10), image: activity.image, rating: null, extra: activity.extra,
      }));
      const confirmed = this.db.prepare(`SELECT * FROM activities WHERE source='taiko' AND visibility='public'
        AND json_extract(extra_json, '$.dateBasis')='confirmed' ORDER BY occurred_at`).all().map(row => {
        const item = this.rowToActivity(row);
        return { source: 'taiko', kind: 'game' as const, title: item.title, activityAt: item.occurredAt!,
          image: '', rating: null, extra: item.extra };
      });
      const archive = this.taikoCharts();
      const charts = publicCharts(archive, confirmed);
      if (charts.length) stats.charts = charts.length;
      return { source: 'taiko', profile: { name: ownerName, id: '', avatar: '', url: '' }, stats, entries, extra: { charts, ranking: rankedSongs(archive) } };
    });
  }

  ingestEntries(entries: SourceSnapshot['entries'], seenAt = new Date().toISOString()): PersistResult {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = this.upsertEntries(entries, seenAt);
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  countActivities(): number {
    const row = this.db.prepare('SELECT COUNT(*) count FROM activities').get() as { count: number };
    return Number(row.count);
  }

  countPublicActivities(): number {
    return this.cached('countPublic', () => {
      const row = this.db.prepare("SELECT COUNT(*) count FROM activities WHERE visibility='public'").get() as { count: number };
      return Number(row.count);
    });
  }

  /**
   * Public activities per source that match [query] (its text and every other filter except
   * the source itself): the counts of the search page's platform filters while a search is
   * active, so each filter says how many results it would show.
   */
  countMatchingBySource(query: Omit<ActivityQuery, 'source' | 'limit' | 'offset'>): Record<string, number> {
    const { clause, params } = activityWhere(query);
    const rows = this.db.prepare(`SELECT source, COUNT(*) count FROM activities WHERE ${clause} GROUP BY source`)
      .all(...params) as Array<{ source: string; count: number }>;
    return Object.fromEntries(rows.map((row) => [row.source, Number(row.count)]));
  }

  /** Distinct works a search matches, titles containing the text first, then the most repeated. */
  searchTitles(query: Omit<ActivityQuery, 'limit' | 'offset'>, limit = 40, offset = 0): { data: Array<{ activity: Activity; count: number; work: string }>; total: number } {
    const { clause, params } = activityWhere(query);
    const works = `WITH ${WORK_NAMES}, found AS (SELECT *, ${WORK_KEY} work FROM activities WHERE ${clause})`;
    const total = this.db.prepare(`${works} SELECT COUNT(*) count FROM (SELECT 1 FROM found GROUP BY source, media_kind, work)`).get(...params) as { count: number };
    // SQLite takes the bare columns from the row that holds MAX(occurred_at): the newest entry.
    const rows = this.db.prepare(`${works} SELECT *, COUNT(*) entry_count, MAX(COALESCE(occurred_at, first_seen_at)) newest FROM found
      GROUP BY source, media_kind, work ORDER BY CASE WHEN instr(lower(title), lower(?)) > 0 THEN 0 ELSE 1 END, entry_count DESC, newest DESC, source, media_kind, work LIMIT ? OFFSET ?`)
      .all(...params, query.query ?? '', limit, offset) as Record<string, unknown>[];
    return { data: rows.map((row) => ({ activity: this.rowToActivity(row), count: Number(row.entry_count), work: String(row.work) })), total: Number(total.count) };
  }

  /** Artists, authors and venues whose own name contains the text, with how many public entries carry them. */
  searchPeople(text: string, limit = 6): Array<{ role: 'artist' | 'author' | 'venue'; name: string; count: number }> {
    const needle = text.trim();
    if (!needle) return [];
    return (['artist', 'author', 'venue'] as const).flatMap((role) => (this.db.prepare(`
      SELECT json_extract(extra_json, '$.${role}') name, COUNT(*) count FROM activities
      WHERE visibility='public' AND instr(lower(json_extract(extra_json, '$.${role}')), lower(?)) > 0
      GROUP BY name ORDER BY count DESC LIMIT ?`).all(needle, limit) as Array<{ name: string; count: number }>)
      .map((row) => ({ role, name: String(row.name), count: Number(row.count) })))
      .sort((a, b) => b.count - a.count).slice(0, limit);
  }

  countBySource(): Record<string, number> {
    return this.cached('countBySource', () => {
      const rows = this.db.prepare("SELECT source, COUNT(*) count FROM activities WHERE visibility='public' GROUP BY source ORDER BY count DESC")
        .all() as Array<{ source: string; count: number }>;
      return Object.fromEntries(rows.map((row) => [row.source, Number(row.count)]));
    });
  }

  wrapped(year: number): WrappedSummary {
    const bounds = [yearStart(year), yearStart(year + 1)];
    const aggregateWhere = "visibility IN ('public', 'summary') AND (source!='youtube' OR status='watched') AND occurred_at>=? AND occurred_at<?";
    const publicWhere = "visibility='public' AND occurred_at>=? AND occurred_at<?";
    const totals = this.db.prepare(`
      SELECT COUNT(*) total, AVG(rating_value * 10.0 / rating_scale) average_rating,
             MIN(occurred_at) first_at, MAX(occurred_at) last_at
      FROM activities WHERE ${aggregateWhere}
    `).get(...bounds) as { total: number; average_rating: number | null; first_at: string | null; last_at: string | null };
    const grouped = (column: 'source' | 'media_kind'): Record<string, number> => Object.fromEntries(
      (this.db.prepare(`SELECT ${column} name, COUNT(*) count FROM activities WHERE ${aggregateWhere} GROUP BY ${column} ORDER BY count DESC`)
        .all(...bounds) as Array<{ name: string; count: number }>).map((row) => [row.name, Number(row.count)])
    );
    // Each work under the title of its newest entry.
    const topTitles = this.db.prepare(`
      WITH ${WORK_NAMES}, found AS (SELECT *, ${WORK_KEY} work FROM activities WHERE ${publicWhere})
      SELECT title, kind, count FROM (SELECT title, media_kind kind, COUNT(*) count, MAX(occurred_at) FROM found
        GROUP BY source, media_kind, work) ORDER BY count DESC, title LIMIT 10
    `).all(...bounds) as Array<{ title: string; kind: string; count: number }>;
    return {
      year, totalActivities: Number(totals.total), bySource: grouped('source'), byKind: grouped('media_kind'),
      topTitles: topTitles.map((row) => ({ ...row, count: Number(row.count) })),
      averageRating: totals.average_rating === null ? null : Math.round(Number(totals.average_rating) * 10) / 10,
      firstActivityAt: totals.first_at, lastActivityAt: totals.last_at,
    };
  }

  /** What a year in review shows beyond totals: each medium's own favourites, and how the year moved. */
  wrappedHighlights(year: number, perKind = 6): { kinds: Array<{ kind: string; titles: Array<{ activity: Activity; count: number; work: string }> }>; months: number[] } {
    const start = yearStart(year), end = yearStart(year + 1);
    const months = new Array<number>(12).fill(0);
    for (const row of this.db.prepare(`SELECT CAST(strftime('%m', occurred_at, '+8 hours') AS INTEGER) month, COUNT(*) count FROM activities
      WHERE visibility='public' AND occurred_precision IN ('exact', 'day') AND occurred_at>=? AND occurred_at<? GROUP BY month`)
      .all(start, end) as Array<{ month: number; count: number }>) months[Number(row.month) - 1] = Number(row.count);
    // Songs are ranked by plays; everything else by its own rating, then by how often it came back.
    // A work met more than once is shown by its best rated entry, then its newest.
    const rows = this.db.prepare(`WITH ${WORK_NAMES}, found AS (SELECT *, ${WORK_KEY} work FROM activities
        WHERE visibility='public' AND occurred_at>=? AND occurred_at<? AND media_kind IN ('music','movie','show','anime','manga','game','book','event')
          AND ${HIGHLIGHT_STATUS})
      SELECT a.*, ranked.entry_count, ranked.work FROM (
      SELECT id, work, entry_count, ROW_NUMBER() OVER (PARTITION BY media_kind ORDER BY
        CASE WHEN media_kind='music' THEN entry_count ELSE COALESCE(rated, 0) END DESC, entry_count DESC, newest DESC) position FROM (
        SELECT id, media_kind, work, rating_value * 1.0 / rating_scale rated, COUNT(*) OVER same entry_count, MAX(occurred_at) OVER same newest,
          ROW_NUMBER() OVER (PARTITION BY media_kind, source, work ORDER BY rating_value * 1.0 / rating_scale DESC, occurred_at DESC) pick
        FROM found WINDOW same AS (PARTITION BY media_kind, source, work)) WHERE pick=1) ranked
      JOIN activities a ON a.id=ranked.id WHERE ranked.position<=? ORDER BY a.media_kind, ranked.position`).all(start, end, perKind) as Record<string, unknown>[];
    const kinds = new Map<string, Array<{ activity: Activity; count: number; work: string }>>();
    for (const row of rows) {
      const activity = this.rowToActivity(row);
      (kinds.get(activity.mediaKind) ?? kinds.set(activity.mediaKind, []).get(activity.mediaKind)!).push({ activity, count: Number(row.entry_count), work: String(row.work) });
    }
    return { kinds: [...kinds].map(([kind, titles]) => ({ kind, titles })), months };
  }

  // Fold a refreshed snapshot into the time ledger for sources that only
  // report a lifetime total (Simkl, Kitsu): the growth since the previous
  // refresh becomes estimated seconds on the day it happened. No-op for
  // sources with real per-event durations. Missing state seeds the watermark
  // without recording time, so a platform's whole history cannot land on
  // deploy day.
  recordTimeLedger(snapshot: SourceSnapshot<unknown>, now = new Date()): void {
    if (snapshot.source === 'backloggd') return this.recordBackloggdLedger(snapshot, now);
    if (snapshot.source === 'youtube') return this.recordYoutubeLedger(snapshot, now);
    const total = ledgerLifetimeSeconds(snapshot);
    if (total === null) return;
    const nowIso = now.toISOString();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const state = this.db.prepare(
        "SELECT value, updated_at FROM time_ledger_state WHERE source=? AND key='total_seconds'"
      ).get(snapshot.source) as { value: number; updated_at: string } | undefined;
      // Negative deltas (platform-side recounts, removed items) clamp to zero.
      const delta = state ? Math.max(0, total - Number(state.value)) : 0;
      if (state && delta > 0) {
        // Attribute progress to when it happened rather than when this
        // refresh saw it: the newest entry activity since the watermark.
        const observed = snapshot.entries
          .map((entry) => entry.activityAt)
          .filter((at) => /^\d{4}-\d{2}-\d{2}/.test(at) && at >= state.updated_at)
          .sort()
          .at(-1);
        this.db.prepare(`
          INSERT INTO time_ledger(day, source, seconds, method, detail_json, updated_at)
          VALUES (?, ?, ?, 'estimated', ?, ?)
          ON CONFLICT(day, source) DO UPDATE SET
            seconds=seconds+excluded.seconds,
            detail_json=excluded.detail_json,
            updated_at=excluded.updated_at
        `).run(
          taipeiDay(observed ?? now), snapshot.source, delta,
          JSON.stringify({ basis: 'lifetime-delta', deltaSeconds: delta }), nowIso
        );
      }
      this.db.prepare(`
        INSERT INTO time_ledger_state(source, key, value, updated_at)
        VALUES (?, 'total_seconds', ?, ?)
        ON CONFLICT(source, key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at
      `).run(snapshot.source, total, nowIso);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  // Backloggd logs playtime per game per day, and each (game, day) gets its
  // own watermark (`day:<slug>:<date>` in time_ledger_state) so re-scraped
  // history never double-counts while same-day growth keeps accruing. Unlike
  // the lifetime-delta sources these are explicit dated logs, so first
  // sightings record in full — that is what backfills each recently-played
  // game's whole visible history into the ledger.
  private recordBackloggdLedger(snapshot: SourceSnapshot<unknown>, now = new Date()): void {
    const sessions = backloggdSessions(snapshot);
    if (!sessions.length) return;
    const nowIso = now.toISOString();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const readState = this.db.prepare("SELECT value FROM time_ledger_state WHERE source='backloggd' AND key=?");
      const writeState = this.db.prepare(`
        INSERT INTO time_ledger_state(source, key, value, updated_at) VALUES ('backloggd', ?, ?, ?)
        ON CONFLICT(source, key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at
      `);
      const addLedger = this.db.prepare(`
        INSERT INTO time_ledger(day, source, seconds, method, detail_json, updated_at)
        VALUES (?, 'backloggd', ?, 'measured', ?, ?)
        ON CONFLICT(day, source) DO UPDATE SET
          seconds=seconds+excluded.seconds,
          detail_json=excluded.detail_json,
          updated_at=excluded.updated_at
      `);
      for (const session of sessions) {
        const seconds = Math.round(session.minutes) * 60;
        const key = `day:${session.game}:${session.day}`;
        const state = readState.get(key) as { value: number } | undefined;
        // A shrunk log (user edited a day downwards) keeps the old watermark:
        // recorded time cannot be taken back, and only growth past the old
        // value will accrue again.
        const delta = Math.max(0, seconds - Number(state?.value ?? 0));
        if (delta > 0) {
          addLedger.run(
            session.day, delta,
            JSON.stringify({ basis: 'daily-log', game: session.game, deltaSeconds: delta }), nowIso
          );
          writeState.run(key, seconds, nowIso);
        }
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private statsfmSnapshotStats(): { stats: Record<string, unknown>; fetchedAt: string } | null {
    const row = this.db.prepare(
      "SELECT payload_json, fetched_at FROM snapshots WHERE source='statsfm'"
    ).get() as { payload_json: string | null; fetched_at: string | null } | undefined;
    if (!row?.payload_json || !row.fetched_at) return null;
    try {
      const parsed = JSON.parse(row.payload_json) as SourceSnapshot<unknown>;
      return { stats: (parsed.stats ?? {}) as Record<string, unknown>, fetchedAt: row.fetched_at };
    } catch {
      return null;
    }
  }

  // Time recorded with each platform across rolling-24h, Taipei-calendar, and
  // all-time windows. YouTube and stats.fm are measured (per-event durations);
  // Simkl and Kitsu come from the estimated time ledger.
  // urtube is the system of record for YouTube time and its summary carries
  // the whole lifetime per-day series, so the mirror replaces the series
  // instead of accruing deltas: an upstream revision (a re-imported archive,
  // a corrected progress scan) shows up here unchanged.
  private recordYoutubeLedger(snapshot: SourceSnapshot<unknown>, now = new Date()): void {
    const daily = youtubeDailySeries(snapshot);
    if (!daily.length) return;
    const nowIso = now.toISOString();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare("DELETE FROM time_ledger WHERE source='youtube'").run();
      const insert = this.db.prepare(`
        INSERT INTO time_ledger(day, source, seconds, method, detail_json, updated_at)
        VALUES (?, 'youtube', ?, 'estimated', ?, ?)
      `);
      for (const entry of daily) {
        insert.run(entry.day, entry.seconds, JSON.stringify({ basis: 'urtube-daily', watches: entry.watches }), nowIso);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  // Seconds per Taipei calendar day for the last `days` days (oldest first),
  // per source, from the same subqueries as timeSpent(). Day-granular ledger
  // sources map directly; instant-based sources bucket by Taipei date.
  dailyTime(now = new Date(), days = 28): DailyTimeSeries {
    return measureRead('daily_time', () => this.readDailyTime(now, days));
  }

  private readDailyTime(now: Date, days: number): DailyTimeSeries {
    const start = new Date(+taipeiWindowStarts(now).day - (days - 1) * 86_400_000);
    const dayList = Array.from({ length: days }, (_, index) => taipeiDay(new Date(+start + index * 86_400_000)));
    const index = new Map(dayList.map((day, position) => [day, position]));
    const sources: Record<string, number[]> = {};
    const fill = (source: string, rows: Array<{ day: string; seconds: number }>) => {
      const series = new Array<number>(days).fill(0);
      let any = false;
      for (const row of rows) {
        const position = index.get(row.day);
        if (position === undefined) continue;
        series[position] += Math.round(Number(row.seconds) || 0);
        any = true;
      }
      if (any) sources[source] = series;
    };
    const byDay = (innerSql: string, ...params: string[]) => this.db.prepare(`
      SELECT date(occurred_at, '+8 hours') day, SUM(seconds) seconds FROM (${innerSql})
      WHERE occurred_at>=? GROUP BY day
    `).all(...params, start.toISOString()) as Array<{ day: string; seconds: number }>;
    fill('statsfm', byDay(STATSFM_SECONDS_SQL));
    fill('events', byDay(EVENTS_SECONDS_SQL, now.toISOString()));
    fill('health', byDay(HEALTH_SECONDS_SQL));
    fill('hardcover', byDay(HARDCOVER_SECONDS_SQL));
    const ledger = this.db.prepare('SELECT day, SUM(seconds) seconds FROM time_ledger WHERE source=? AND day>=? GROUP BY day');
    for (const source of ['simkl', 'kitsu', 'backloggd', 'youtube']) {
      fill(source, ledger.all(source, dayList[0]) as Array<{ day: string; seconds: number }>);
    }
    return { days: dayList, sources };
  }

  // Public activities carrying one of the given statuses, newest first,
  // regardless of how far back they sit in the timeline.
  activitiesByStatus(statuses: string[], limit = 300): Activity[] {
    if (!statuses.length) return [];
    const rows = this.db.prepare(`
      SELECT * FROM activities WHERE visibility='public' AND status IN (${statuses.map(() => '?').join(',')})
      ORDER BY occurred_at DESC, first_seen_at DESC LIMIT ?
    `).all(...statuses, Math.max(1, Math.min(1000, limit))) as Record<string, unknown>[];
    return rows.map((row) => this.rowToActivity(row));
  }

  // Recorded time per platform within one Taipei calendar year. The current
  // year reuses timeSpent()'s year window so it matches the Time page; past
  // years sum the same per-source data between the year's bounds.
  yearTime(year: number, now = new Date()): YearTime {
    const start = new Date(Date.UTC(year, 0, 1) - TAIPEI_OFFSET_MS);
    const end = new Date(Date.UTC(year + 1, 0, 1) - TAIPEI_OFFSET_MS);
    const finish = (sources: YearTime['sources'], complete: boolean): YearTime => {
      const kept = sources.filter((entry) => entry.seconds > 0).sort((a, b) => b.seconds - a.seconds);
      return { year, sources: kept, total: kept.reduce((total, entry) => total + entry.seconds, 0), complete };
    };
    if (+now >= +start && +now < +end) {
      return finish(this.timeSpent(now).sources.map((entry) => ({ source: entry.source, method: entry.method, seconds: entry.windows.year })), true);
    }
    if (+now < +start) return finish([], true);
    const between = (innerSql: string, ...params: string[]) => Math.round(Number((this.db.prepare(`
      SELECT COALESCE(SUM(seconds), 0) seconds FROM (${innerSql}) WHERE occurred_at>=? AND occurred_at<?
    `).get(...params, start.toISOString(), end.toISOString()) as { seconds: number }).seconds));
    const ledger = this.db.prepare('SELECT COALESCE(SUM(seconds), 0) seconds FROM time_ledger WHERE source=? AND day>=? AND day<?');
    const fromLedger = (source: string) => Math.round(Number((ledger.get(source, `${year}-01-01`, `${year + 1}-01-01`) as { seconds: number }).seconds));
    return finish([
      { source: 'statsfm', method: 'measured', seconds: between(STATSFM_SECONDS_SQL) },
      { source: 'events', method: 'estimated', seconds: between(EVENTS_SECONDS_SQL, now.toISOString()) },
      { source: 'health', method: 'measured', seconds: between(HEALTH_SECONDS_SQL) },
      { source: 'hardcover', method: 'estimated', seconds: between(HARDCOVER_SECONDS_SQL) },
      { source: 'simkl', method: 'estimated', seconds: fromLedger('simkl') },
      { source: 'kitsu', method: 'estimated', seconds: fromLedger('kitsu') },
      { source: 'backloggd', method: 'measured', seconds: fromLedger('backloggd') },
      { source: 'youtube', method: 'estimated', seconds: fromLedger('youtube') },
    ], false);
  }

  // Health Connect records counted the way the timeline shows them: one per
  // sleep session, one per workout, one per day with steps (Taipei days).
  private healthCountsRevision: string | null | undefined;
  private healthCountsMemo = new Map<string, { sleep: number; workouts: number; stepDays: number }>();
  healthActivityCounts(start = '0000', end = '9999'): { sleep: number; workouts: number; stepDays: number } {
    return measureRead('health_activity_counts', () => {
      // Every supported Health insert/update/delete appends a unique sync in
      // the same transaction. Its ID also distinguishes batches with equal
      // received_at timestamps; unrelated ingest commits do not invalidate it.
      const revision = this.healthConnectRevision();
      if (revision !== this.healthCountsRevision || this.healthCountsMemo.size >= 32) {
        this.healthCountsMemo.clear();
        this.healthCountsRevision = revision;
      }
      const key = JSON.stringify([start, end]);
      if (!this.healthCountsMemo.has(key)) this.healthCountsMemo.set(key, this.readHealthActivityCounts(start, end));
      return { ...this.healthCountsMemo.get(key)! };
    });
  }

  private readHealthActivityCounts(start: string, end: string): { sleep: number; workouts: number; stepDays: number } {
    const row = this.db.prepare(`
      SELECT
        COUNT(CASE WHEN data_type='sleep_session' THEN 1 END) sleep,
        COUNT(CASE WHEN data_type='exercise_session' THEN 1 END) workouts,
        COUNT(DISTINCT CASE WHEN data_type='steps' THEN date(start_at, '+8 hours') END) step_days
      FROM (${preferredHealthRecords(['sleep_session', 'exercise_session', 'steps'])}) records
      WHERE data_type IN ('sleep_session', 'exercise_session', 'steps') AND start_at>=? AND start_at<?
    `).get(start, end) as { sleep: number; workouts: number; step_days: number };
    return { sleep: Number(row.sleep), workouts: Number(row.workouts), stepDays: Number(row.step_days) };
  }

  // Calendar years that hold any dated public activity, newest first.
  activityYears(): number[] {
    return (this.db.prepare("SELECT DISTINCT strftime('%Y', occurred_at, '+8 hours') year FROM activities WHERE visibility='public' AND occurred_at GLOB '[12][0-9][0-9][0-9]-*' ORDER BY year DESC")
      .all() as Array<{ year: string }>).map((row) => Number(row.year)).filter((year) => year >= 2000 && year <= 2200);
  }

  // Public activities first collected on or after an instant.
  countNewSince(since: string): number {
    return measureRead('new_entry_count', () => {
      const row = this.db.prepare("SELECT COUNT(*) count FROM activities WHERE visibility='public' AND first_seen_at>=?").get(since) as { count: number };
      return Number(row.count);
    });
  }

  timeSpent(now = new Date()): TimeSpentSummary {
    return measureRead('time_spent', () => this.readTimeSpent(now));
  }

  private readTimeSpent(now: Date): TimeSpentSummary {
    const starts = taipeiWindowStarts(now);
    const cutoffs = {
      last24h: new Date(now.getTime() - 86_400_000).toISOString(),
      last28d: new Date(+starts.day - 27 * 86_400_000).toISOString(),
      day: starts.day.toISOString(),
      week: starts.week.toISOString(),
      month: starts.month.toISOString(),
      year: starts.year.toISOString(),
    };
    const sources: SourceTimeSpent[] = [];
    const windowsFrom = (row: Record<string, number | null>): TimeWindows => ({
      last24h: Math.round(Number(row.last24h ?? 0)),
      last28d: Math.round(Number(row.last28d ?? 0)),
      day: Math.round(Number(row.day ?? 0)),
      week: Math.round(Number(row.week ?? 0)),
      month: Math.round(Number(row.month ?? 0)),
      year: Math.round(Number(row.year ?? 0)),
      allTime: Math.round(Number(row.all_time ?? 0)),
    });

    // Bucket a (occurred_at, seconds) subquery into all seven windows at once.
    const activityWindows = (innerSql: string, ...innerParams: string[]): TimeWindows =>
      windowsFrom(this.db.prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN occurred_at>=? THEN seconds ELSE 0 END), 0) last24h,
          COALESCE(SUM(CASE WHEN occurred_at>=? THEN seconds ELSE 0 END), 0) last28d,
          COALESCE(SUM(CASE WHEN occurred_at>=? THEN seconds ELSE 0 END), 0) day,
          COALESCE(SUM(CASE WHEN occurred_at>=? THEN seconds ELSE 0 END), 0) week,
          COALESCE(SUM(CASE WHEN occurred_at>=? THEN seconds ELSE 0 END), 0) month,
          COALESCE(SUM(CASE WHEN occurred_at>=? THEN seconds ELSE 0 END), 0) year,
          COALESCE(SUM(seconds), 0) all_time
        FROM (${innerSql})
      `).get(
        cutoffs.last24h, cutoffs.last28d, cutoffs.day, cutoffs.week, cutoffs.month, cutoffs.year, ...innerParams
      ) as Record<string, number>);

    const local = activityWindows(STATSFM_SECONDS_SQL);
    // Local streams only reach back to when infovore started syncing; the
    // snapshot carries stats.fm-side totals for the longer windows. A remote
    // value only applies while the fetch that produced it happened inside the
    // current window (fetched before Monday ⇒ stale for "this week").
    const remote = this.statsfmSnapshotStats();
    const remoteSeconds = (key: string, windowStart: string | null): number | null => {
      if (!remote) return null;
      if (windowStart !== null && remote.fetchedAt < windowStart) return null;
      const minutes = Number(remote.stats[key]);
      return Number.isFinite(minutes) ? Math.round(minutes * 60) : null;
    };
    const statsfm: TimeWindows = {
      last24h: local.last24h,
      last28d: local.last28d,
      day: local.day,
      week: remoteSeconds('weekMinutes', cutoffs.week) ?? local.week,
      month: remoteSeconds('monthMinutes', cutoffs.month) ?? local.month,
      year: remoteSeconds('yearMinutes', cutoffs.year) ?? local.year,
      allTime: remoteSeconds('lifetimeMinutes', null) ?? local.allTime,
    };
    if (statsfm.allTime > 0) sources.push({ source: 'statsfm', method: 'measured', windows: statsfm });

    // Manual events count their scheduled start–end span (default 2 h when no
    // end time was recorded) — only once marked attended, and never from
    // private entries, which stay out of public totals entirely.
    const events = activityWindows(EVENTS_SECONDS_SQL, now.toISOString());
    if (events.allTime > 0) sources.push({ source: 'events', method: 'estimated', windows: events });

    // Health Connect exercise sessions have exact start/end instants, so the
    // duration is measured directly while raw health records stay private.
    const health = activityWindows(HEALTH_SECONDS_SQL);
    if (health.allTime > 0) sources.push({ source: 'health', method: 'measured', windows: health });

    // Books: pages × reading pace, attributed to the day the book was
    // finished. Books without a page count in the shelf RSS are skipped.
    const books = activityWindows(HARDCOVER_SECONDS_SQL);
    if (books.allTime > 0) sources.push({ source: 'hardcover', method: 'estimated', windows: books });

    const ledgerQuery = this.db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN day>=? THEN seconds ELSE 0 END), 0) last28d,
        COALESCE(SUM(CASE WHEN day>=? THEN seconds ELSE 0 END), 0) day,
        COALESCE(SUM(CASE WHEN day>=? THEN seconds ELSE 0 END), 0) week,
        COALESCE(SUM(CASE WHEN day>=? THEN seconds ELSE 0 END), 0) month,
        COALESCE(SUM(CASE WHEN day>=? THEN seconds ELSE 0 END), 0) year,
        COALESCE(SUM(seconds), 0) all_time
      FROM time_ledger WHERE source=?
    `);
    // Backloggd's ledger rows are explicit per-day playtime logs; Simkl's and
    // Kitsu's are lifetime-total deltas; YouTube's are urtube's per-day
    // estimates, mirrored as a whole series.
    const ledgerSources: Array<{ source: string; method: TimeMethod }> = [
      { source: 'simkl', method: 'estimated' },
      { source: 'kitsu', method: 'estimated' },
      { source: 'backloggd', method: 'measured' },
      { source: 'youtube', method: 'estimated' },
    ];
    for (const { source, method } of ledgerSources) {
      const row = ledgerQuery.get(
        taipeiDay(cutoffs.last28d), taipeiDay(starts.day), taipeiDay(starts.week), taipeiDay(starts.month), taipeiDay(starts.year), source
      ) as Record<string, number>;
      // Ledger data is day-granular, so "last 24 h" honestly approximates to
      // today's Taipei day.
      const windows = windowsFrom({ ...row, last24h: row.day });
      if (windows.allTime > 0) sources.push({ source, method, windows });
    }

    sources.sort((a, b) => b.windows.allTime - a.windows.allTime);
    const sum = (included: SourceTimeSpent[]): TimeWindows => {
      const total: TimeWindows = { last24h: 0, last28d: 0, day: 0, week: 0, month: 0, year: 0, allTime: 0 };
      for (const entry of included) {
        for (const key of Object.keys(total) as Array<keyof TimeWindows>) total[key] += entry.windows[key];
      }
      return total;
    };
    return {
      generatedAt: now.toISOString(),
      sources,
      total: sum(sources),
      measuredTotal: sum(sources.filter((entry) => entry.method === 'measured')),
    };
  }

  ingestHealthConnect(
    batch: HealthConnectBatchInput,
    receivedAt = new Date().toISOString(),
  ): HealthConnectIngestResult {
    const alreadyProcessed = this.db.prepare(
      'SELECT 1 FROM health_connect_syncs WHERE sync_id=?'
    ).get(batch.syncId);
    if (alreadyProcessed) {
      const repeated: HealthConnectIngestResult = { inserted: 0, updated: 0, deleted: 0, totalStored: this.healthConnectCount() };
      // A retried request whose first attempt committed: its reconcile already ran.
      if (batch.reconcile) {
        const { dataType, start, end } = batch.reconcile;
        repeated.reconciled = { dataType, start, end, checked: 0, deleted: 0, alreadyApplied: true };
      }
      return repeated;
    }

    let inserted = 0;
    let updated = 0;
    let deleted = 0;
    let reconciled: HealthReconcileResult | undefined;
    const exists = this.db.prepare('SELECT 1 FROM health_connect_records WHERE record_id=?');
    const upsert = this.db.prepare(`
      INSERT INTO health_connect_records (
        record_id, data_type, data_origin, start_at, end_at, last_modified_at,
        payload_json, first_seen_at, last_seen_at, device_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(record_id) DO UPDATE SET
        data_type=excluded.data_type,
        data_origin=excluded.data_origin,
        start_at=excluded.start_at,
        end_at=excluded.end_at,
        last_modified_at=excluded.last_modified_at,
        payload_json=excluded.payload_json,
        last_seen_at=excluded.last_seen_at,
        device_id=excluded.device_id
    `);
    const remove = this.db.prepare('DELETE FROM health_connect_records WHERE record_id=?');

    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const record of batch.records) {
        const present = Boolean(exists.get(record.id));
        upsert.run(
          record.id,
          record.dataType,
          record.dataOrigin,
          record.startTime,
          record.endTime,
          record.lastModifiedTime,
          JSON.stringify(record.payload),
          receivedAt,
          receivedAt,
          batch.deviceId,
        );
        if (present) updated++;
        else inserted++;
      }
      for (const id of new Set(batch.deletedRecordIds)) {
        if (Number(remove.run(id).changes) > 0) deleted++;
      }
      if (batch.reconcile) {
        reconciled = this.reconcileHealthWindow(batch.deviceId, batch.reconcile, remove, receivedAt);
        deleted += reconciled.deleted;
      }
      this.db.prepare(`
        INSERT INTO health_connect_syncs (
          sync_id, device_id, observed_at, received_at, records_seen,
          inserted_count, updated_count, deleted_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        batch.syncId,
        batch.deviceId,
        batch.observedAt,
        receivedAt,
        batch.records.length,
        inserted,
        updated,
        deleted,
      );
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    const result: HealthConnectIngestResult = { inserted, updated, deleted, totalStored: this.healthConnectCount() };
    if (reconciled) result.reconciled = reconciled;
    return result;
  }

  // Deletes this device's rows of the window's type that start in [start, end),
  // end before `end`, and are missing from the complete id list the app read.
  // Rows reaching the window end or beyond are never deleted by this window:
  // Health Connect's range semantics for interval records may leave them out of
  // a complete read (FakeHealthConnectClient only returns records ending before
  // the range end), so their absence proves nothing. Runs
  // inside the ingest transaction; an implausibly large deletion throws
  // HealthReconcileRejected so the caller rolls everything back. With
  // confirmDelete, the rows to delete must be exactly the set the refusal's
  // confirmToken named (same token and count) and stay within
  // MAX_CONFIRMED_RECONCILE_DELETES; the confirmed deletion is then written to
  // health_connect_confirmed_deletes in the same transaction.
  private reconcileHealthWindow(
    deviceId: string,
    window: HealthReconcileInput,
    remove: ReturnType<DatabaseSync['prepare']>,
    receivedAt: string,
  ): HealthReconcileResult {
    const startMs = Date.parse(window.start);
    const endMs = Date.parse(window.end);
    // Stored timestamps may differ in precision or offset, so the indexed text
    // range is widened by a day and the exact bounds are checked numerically.
    const day = 24 * 60 * 60 * 1000;
    const candidates = this.db.prepare(`
      SELECT record_id, data_origin, start_at, end_at FROM health_connect_records
      WHERE device_id=? AND data_type=? AND start_at >= ? AND start_at < ?
    `).all(
      deviceId,
      window.dataType,
      new Date(startMs - day).toISOString(),
      new Date(endMs + day).toISOString(),
    ) as Array<{ record_id: string; data_origin: string; start_at: string; end_at: string }>;
    const inWindow = candidates.filter((row) => {
      const rowStart = Date.parse(row.start_at);
      const rowEnd = Date.parse(row.end_at);
      return rowStart >= startMs && rowStart < endMs && rowEnd < endMs;
    });
    const keep = new Set(window.recordIds);
    const stale = inWindow.filter((row) => !keep.has(row.record_id));
    // Which source apps the rows to delete came from, so the user confirming a
    // refused deletion sees more than a count (package names and counts only).
    const byOrigin = () => countByOrigin(stale.map((row) => row.data_origin));
    // Names exactly these rows; a confirmation must bring it back unchanged.
    const token = () => reconcileConfirmToken(
      deviceId, window.dataType, startMs, endMs, stale.map((row) => row.record_id),
    );
    const refuse = () => new HealthReconcileRejected(stale.length, inWindow.length, byOrigin(), token());
    const confirmed = window.confirmDelete;
    if (confirmed) {
      // Exactly the rows the user confirmed, under the hard ceiling; anything
      // else (the source changed since, a different set of the same size, a
      // confirmation without a token, or too much) is refused with fresh
      // counts and a fresh token.
      if (stale.length !== confirmed.expected || stale.length > MAX_CONFIRMED_RECONCILE_DELETES
        || confirmed.token === undefined || confirmed.token !== token()) {
        throw refuse();
      }
    } else if (stale.length > RECONCILE_MAX_SILENT_DELETES
      && (stale.length > inWindow.length * RECONCILE_MAX_DELETE_SHARE || stale.length > RECONCILE_MAX_DELETES)) {
      throw refuse();
    }
    let deleted = 0;
    for (const row of stale) {
      if (Number(remove.run(row.record_id).changes) > 0) deleted++;
    }
    const result: HealthReconcileResult = {
      dataType: window.dataType, start: window.start, end: window.end, checked: inWindow.length, deleted,
    };
    if (confirmed) {
      this.db.prepare(`
        INSERT INTO health_connect_confirmed_deletes (
          confirmed_at, device_id, data_type, window_start, window_end, deleted_count, checked_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(receivedAt, deviceId, window.dataType, window.start, window.end, deleted, inWindow.length);
      result.confirmed = true;
      result.byOrigin = byOrigin();
    }
    return result;
  }

  private healthConnectCount(): number {
    const row = this.db.prepare('SELECT COUNT(*) count FROM health_connect_records').get() as { count: number };
    return Number(row.count);
  }

  private healthConnectRevision(): string | null {
    const latest = this.db.prepare('SELECT sync_id FROM health_connect_syncs ORDER BY rowid DESC LIMIT 1')
      .get() as { sync_id: string } | undefined;
    return latest?.sync_id ?? null;
  }

  private healthStatusMemo: { revision: string | null; status: HealthConnectStatus } | null = null;
  healthConnectStatus(): HealthConnectStatus {
    return measureRead('health_status', () => {
      // Only Health commits affect these totals and metadata. Activity/source
      // persistence and unrelated ingestion must not rescan the Health table.
      const revision = this.healthConnectRevision();
      if (this.healthStatusMemo?.revision !== revision) {
        this.healthStatusMemo = { revision, status: this.readHealthConnectStatus() };
      }
      const status = this.healthStatusMemo.status;
      return { ...status, recordsByType: { ...status.recordsByType } };
    });
  }

  private readHealthConnectStatus(): HealthConnectStatus {
    const latest = this.db.prepare(`
      SELECT device_id, received_at FROM health_connect_syncs
      ORDER BY received_at DESC LIMIT 1
    `).get() as { device_id: string; received_at: string } | undefined;
    const typeRows = this.db.prepare(`
      SELECT data_type, COUNT(*) count FROM health_connect_records
      GROUP BY data_type ORDER BY data_type
    `).all() as Array<{ data_type: string; count: number }>;
    return {
      totalStored: this.healthConnectCount(),
      lastSyncedAt: latest?.received_at ?? null,
      lastDeviceId: latest?.device_id ?? null,
      recordsByType: Object.fromEntries(typeRows.map((row) => [row.data_type, Number(row.count)])),
    };
  }

  // The snapshot aggregates every health record, so it is memoised until the
  // ingest service (a separate process on the same database) records a new
  // batch or the Taipei day rolls over, which are the only inputs it depends on.
  private healthSnapshotMemo: { key: string; snapshot: HealthConnectSnapshot } | null = null;

  healthConnectSnapshot(ownerName: string, now = new Date()): HealthConnectSnapshot {
    const key = `${ownerName}\u001f${this.healthConnectLastSyncedAt()}\u001f${taipeiDay(now)}`;
    if (this.healthSnapshotMemo?.key === key) return this.healthSnapshotMemo.snapshot;
    const snapshot = measureRead('health_snapshot', () => this.buildHealthConnectSnapshot(ownerName, now));
    this.healthSnapshotMemo = { key, snapshot };
    return snapshot;
  }

  private healthConnectLastSyncedAt(): string | null {
    const row = this.db.prepare('SELECT received_at FROM health_connect_syncs ORDER BY received_at DESC LIMIT 1')
      .get() as { received_at: string } | undefined;
    return row?.received_at ?? null;
  }

  private buildHealthConnectSnapshot(ownerName: string, now: Date): HealthConnectSnapshot {
    const status = this.healthConnectStatus();
    const sleepRows = this.db.prepare(`
      SELECT date(end_at, '+8 hours') day, start_at, end_at,
        json_extract(payload_json, '$.stages') stages_json
      FROM (${preferredHealthRecords(['sleep_session'])}) health_connect_records WHERE data_type='sleep_session'
        AND date(end_at, '+8 hours') IN (
          SELECT date(end_at, '+8 hours') FROM (${preferredHealthRecords(['sleep_session'])}) health_connect_records
          WHERE data_type='sleep_session'
          GROUP BY date(end_at, '+8 hours') ORDER BY date(end_at, '+8 hours') DESC LIMIT 30
        )
      ORDER BY end_at DESC, start_at
    `).all() as Array<{ day: string; start_at: string; end_at: string; stages_json: string | null }>;
    const cutoff = new Date(taipeiWindowStarts(now).day.getTime() - 29 * 86_400_000).toISOString();
    const totals = this.db.prepare(`
      SELECT
        COUNT(DISTINCT date(start_at, '+8 hours')) tracked_days,
        COUNT(DISTINCT CASE WHEN data_type='steps' THEN date(start_at, '+8 hours') END) step_days,
        COUNT(CASE WHEN data_type='exercise_session' THEN 1 END) workouts,
        COALESCE(SUM(CASE WHEN data_type='steps' THEN json_extract(payload_json, '$.count') ELSE 0 END), 0) steps,
        COALESCE(SUM(CASE WHEN data_type='distance' THEN json_extract(payload_json, '$.meters') ELSE 0 END), 0) meters,
        COALESCE(SUM(CASE WHEN data_type='exercise_session'
          THEN MAX(0, (julianday(end_at)-julianday(start_at))*86400.0) ELSE 0 END), 0) exercise_seconds
      FROM (${PREFERRED_HEALTH_RECORDS}) health_connect_records
    `).get() as Record<string, number>;
    const dailyRows = this.db.prepare(`
      SELECT date(start_at, '+8 hours') day,
        COALESCE(SUM(CASE WHEN data_type='steps' THEN json_extract(payload_json, '$.count') ELSE 0 END), 0) steps,
        COALESCE(SUM(CASE WHEN data_type='distance' THEN json_extract(payload_json, '$.meters') ELSE 0 END), 0) meters,
        COALESCE(SUM(CASE WHEN data_type='total_calories_burned' THEN json_extract(payload_json, '$.kilocalories') ELSE 0 END), 0) kilocalories,
        COALESCE(SUM(CASE WHEN data_type='exercise_session' THEN MAX(0, (julianday(end_at)-julianday(start_at))*86400.0) ELSE 0 END), 0) exercise_seconds,
        COALESCE(SUM(CASE WHEN data_type='sleep_session' THEN MAX(0, (julianday(end_at)-julianday(start_at))*86400.0) ELSE 0 END), 0) sleep_seconds
      FROM (${PREFERRED_HEALTH_RECORDS}) health_connect_records
      WHERE start_at>=?
      GROUP BY day ORDER BY day DESC LIMIT 30
    `).all(cutoff) as Array<Record<string, string | number>>;
    const heartRows = this.db.prepare(`
      SELECT date(COALESCE(json_extract(sample.value, '$.time'), records.start_at), '+8 hours') day,
        ROUND(AVG(json_extract(sample.value, '$.beatsPerMinute'))) average_bpm,
        MIN(json_extract(sample.value, '$.beatsPerMinute')) minimum_bpm,
        MAX(json_extract(sample.value, '$.beatsPerMinute')) maximum_bpm
      FROM (${preferredHealthRecords(['heart_rate'])}) records, json_each(records.payload_json, '$.samples') sample
      WHERE records.data_type='heart_rate' AND records.start_at>=?
      GROUP BY day
    `).all(cutoff) as Array<Record<string, string | number>>;
    const heartByDay = new Map(heartRows.map((row) => [String(row.day), row]));
    const daily: HealthDailySummary[] = dailyRows.map((row) => {
      const heart = heartByDay.get(String(row.day));
      return {
        day: String(row.day),
        steps: Math.round(Number(row.steps)),
        distanceMeters: Math.round(Number(row.meters)),
        kilocalories: Math.round(Number(row.kilocalories)),
        exerciseSeconds: Math.round(Number(row.exercise_seconds)),
        sleepSeconds: Math.round(Number(row.sleep_seconds)),
        heartRateAverage: heart ? Math.round(Number(heart.average_bpm)) : null,
        heartRateMinimum: heart ? Math.round(Number(heart.minimum_bpm)) : null,
        heartRateMaximum: heart ? Math.round(Number(heart.maximum_bpm)) : null,
      };
    });
    const latestMeasurement = (dataType: 'weight' | 'body_fat', path: string) => this.db.prepare(`
      SELECT start_at, json_extract(payload_json, ?) value
      FROM (${preferredHealthRecords([dataType])}) health_connect_records WHERE data_type=?
      ORDER BY start_at DESC LIMIT 1
    `).get(path, dataType) as { start_at: string; value: number } | undefined;
    const weight = latestMeasurement('weight', '$.kilograms');
    const bodyFat = latestMeasurement('body_fat', '$.percentage');
    const exerciseRows = this.db.prepare(`
      SELECT record_id, start_at, end_at, payload_json
      FROM (${preferredHealthRecords(['exercise_session'])}) health_connect_records WHERE data_type='exercise_session'
      ORDER BY start_at DESC LIMIT 20
    `).all() as Array<{ record_id: string; start_at: string; end_at: string; payload_json: string }>;
    const exerciseEntries = exerciseRows.map((row) => {
      const payload = JSON.parse(row.payload_json) as { exerciseType?: number; title?: string | null };
      const exerciseType = Number(payload.exerciseType ?? 0);
      const durationMinutes = Math.max(0, Math.round((Date.parse(row.end_at) - Date.parse(row.start_at)) / 60_000));
      return {
        sourceItemId: createHash('sha256').update(`health-exercise\u001f${row.record_id}`).digest('hex').slice(0, 24),
        visibility: 'summary' as const,
        source: 'health',
        kind: 'fitness' as const,
        title: payload.title || EXERCISE_NAMES[exerciseType] || `Exercise type ${exerciseType}`,
        image: '',
        status: 'workout',
        activityAt: row.start_at,
        rating: null,
        extra: { durationMinutes, exerciseType },
      };
    });
    const dailyEntries = daily.map((day) => ({
      sourceItemId: `day:${day.day}`,
      visibility: 'summary' as const,
      source: 'health',
      kind: 'fitness' as const,
      title: day.steps ? `${day.steps.toLocaleString('en')} steps` : 'Daily health summary',
      image: '',
      status: 'daily',
      activityAt: `${day.day}T00:00:00+08:00`,
      rating: null,
      extra: {
        steps: day.steps,
        distanceKm: Math.round(day.distanceMeters / 100) / 10,
        kilocalories: day.kilocalories,
        exerciseMinutes: Math.round(day.exerciseSeconds / 60),
        sleepHours: Math.round(day.sleepSeconds / 360) / 10,
        ...(day.heartRateAverage === null ? {} : { heartRateAverage: day.heartRateAverage }),
      },
    }));
    const entries = [...dailyEntries, ...exerciseEntries]
      .sort((a, b) => b.activityAt.localeCompare(a.activityAt));
    const totalSteps = Math.round(Number(totals.steps));
    const stepDays = Number(totals.step_days);
    const recentStepDays = this.db.prepare(`
      SELECT date(start_at, '+8 hours') day,
        ROUND(SUM(COALESCE(json_extract(payload_json, '$.count'), 0))) steps
      FROM (${preferredHealthRecords(['steps'])}) health_connect_records WHERE data_type='steps'
      GROUP BY day HAVING steps > 0 ORDER BY day DESC LIMIT 14
    `).all() as Array<{ day: string; steps: number }>;
    const recentExerciseDays = this.db.prepare(`
      SELECT date(start_at, '+8 hours') day, COUNT(*) sessions,
        ROUND(SUM(MAX(0, (julianday(end_at)-julianday(start_at))*86400.0))) seconds
      FROM (${preferredHealthRecords(['exercise_session'])}) health_connect_records WHERE data_type='exercise_session'
      GROUP BY day ORDER BY day DESC LIMIT 3
    `).all() as Array<{ day: string; seconds: number; sessions: number }>;
    return {
      source: 'health',
      profile: { id: 'health-connect', name: ownerName, avatar: '', url: '' },
      stats: {
        records: status.totalStored,
        trackedDays: Number(totals.tracked_days),
        workouts: Number(totals.workouts),
        totalExerciseSeconds: Math.round(Number(totals.exercise_seconds)),
        totalSteps,
        averageDailySteps: stepDays ? Math.round(totalSteps / stepDays) : 0,
        totalDistanceKm: Math.round(Number(totals.meters) / 100) / 10,
      },
      entries,
      extra: {
        daily,
        steps: { days: recentStepDays.map((day) => ({ day: day.day, steps: Number(day.steps) })) },
        exercise: { days: recentExerciseDays.map((day) => ({ day: day.day, seconds: Number(day.seconds), sessions: Number(day.sessions) })) },
        sleep: {
          days: sleepDays(sleepRows),
          totalSessions: status.recordsByType.sleep_session ?? 0,
        },
        latest: {
          weightKilograms: weight ? Math.round(Number(weight.value) * 10) / 10 : null,
          weightAt: weight?.start_at ?? null,
          bodyFatPercentage: bodyFat ? Math.round(Number(bodyFat.value) * 10) / 10 : null,
          bodyFatAt: bodyFat?.start_at ?? null,
        },
        coverage: status.recordsByType,
      },
    };
  }

  healthConnectSleepTime(now = new Date()): TimeWindows {
    return this.cached(`sleepTime:${minute(now)}`, () => {
      const rows = this.db.prepare(`SELECT start_at, end_at FROM (${preferredHealthRecords(['sleep_session'])}) health_connect_records
        WHERE data_type='sleep_session'`).all() as Array<{ start_at: string; end_at: string }>;
      return recordedSleepWindows(rows, now);
    });
  }

  latestRuns(): SyncRun[] {
    const rows = this.db.prepare(`
      SELECT r.* FROM sync_runs r
      JOIN (SELECT source, MAX(id) id FROM sync_runs GROUP BY source) latest ON latest.id=r.id
      ORDER BY r.source
    `).all() as Record<string, unknown>[];
    return rows.map((r) => ({
      id: Number(r.id), source: String(r.source), startedAt: String(r.started_at),
      completedAt: r.completed_at === null ? null : String(r.completed_at), status: r.status as SyncRun['status'],
      entriesSeen: Number(r.entries_seen), inserted: Number(r.inserted_count), updated: Number(r.updated_count),
      error: r.error === null ? null : String(r.error),
    }));
  }
}

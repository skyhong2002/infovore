import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { MediaEntry } from '../data/types.js';
import { taipeiDay } from '../data/time.js';

const count = z.number().int().min(0).max(100_000);
const scorecard = z.object({
  title: z.string().trim().min(1).max(200).regex(/^[^\p{Cc}]+$/u),
  difficulty: z.enum(['easy', 'normal', 'hard', 'oni', 'ura']),
  stars: z.number().int().min(1).max(10).optional(),
  score: z.number().int().min(0).max(10_000_000),
  good: count, ok: count, bad: count,
});
const chart = scorecard.extend({
  genre: z.number().int().min(0).max(8), plays: count.optional(),
}).strict();
const artwork = z.object({
  title: scorecard.shape.title, difficulty: scorecard.shape.difficulty,
  image: z.string().max(600).regex(/^https:\/\/is\d+-ssl\.mzstatic\.com\/image\/thumb\/(?:[\w.%~+@=-]+\/)+200x200bb\.jpg$/),
}).strict();
export type TaikoArtwork = z.infer<typeof artwork>;
export type TaikoChart = z.infer<typeof chart> & { image?: string };
export type PublicChart = Omit<TaikoChart, 'genre'> & { day: string | null };
const regularResult = scorecard.extend({
  day: z.string().date().refine(day => day <= taipeiDay(new Date())),
  dateBasis: z.enum(['confirmed', 'observed']),
  // The cumulative count identifies a chart revision, even when the score
  // hasn't changed. Keep the raw revision and genre off the activity log.
  stageCount: count.positive().optional(), genre: z.number().int().min(0).max(8).optional(),
  plays: count.positive(),
}).strict().refine(row => row.dateBasis === 'confirmed'
  ? row.plays === 1
  : row.stageCount !== undefined && row.genre !== undefined && row.plays <= row.stageCount);

// Dan Dojo reports one score for the whole course, even when it ended early.
// Per-song judgements are real, but a per-song score is unavailable.
const danResult = scorecard.omit({ score: true }).extend({
  day: z.string().date().refine(day => day <= taipeiDay(new Date())),
  dateBasis: z.literal('confirmed'), plays: z.literal(1),
  dan: z.number().int().min(1).max(15), courseScore: scorecard.shape.score,
}).strict();
const result = z.union([regularResult, danResult]);

export const taikoBatch = z.object({
  results: z.array(result).max(1000),
  charts: z.array(chart).max(1000).optional(),
  artwork: z.array(artwork).max(1000).optional(),
}).strict();

// The upstream list is capped. A shorter or empty read must never delete
// older charts. It may update a score even if the catalogue is unavailable.
export function mergeCharts(existing: TaikoChart[], incoming: TaikoChart[]): TaikoChart[] {
  const key = (row: TaikoChart) => JSON.stringify([row.title, row.genre, row.difficulty]);
  const merged = new Map(existing.map(row => [key(row), row]));
  for (const row of incoming) merged.set(key(row), { ...merged.get(key(row)), ...row });
  return [...merged.values()];
}

export function publicCharts(charts: TaikoChart[], confirmed: MediaEntry[]): PublicChart[] {
  const key = (title: string, values: MediaEntry['extra']) =>
    JSON.stringify([title, values.difficulty, values.score, values.good, values.ok, values.bad]);
  const dates = new Map(confirmed.map(row => [key(row.title, row.extra), row.activityAt]));
  return charts.map(({ genre, ...row }) => ({ ...row, day: dates.get(key(row.title, row)) ?? null }));
}

export function taikoEntry(row: z.infer<typeof result>): MediaEntry {
  const { title, day, ...fields } = row;
  const { stageCount, genre, ...extra } = { stageCount: undefined, genre: undefined, ...fields };
  // A confirmed result can also be seeded from an exact dated scorecard.
  const key = JSON.stringify('dan' in row
    ? ['dan', row.dan, day, row.courseScore, title, row.difficulty, row.good, row.ok, row.bad]
    : row.dateBasis === 'confirmed'
    ? [title, day, row.difficulty, row.score, row.good, row.ok, row.bad]
    : [title, genre, row.difficulty, stageCount]);
  return {
    source: 'taiko', kind: 'game', title, status: 'played', activityAt: day,
    sourceItemId: createHash('sha256').update(key).digest('hex'),
    image: '', rating: null, extra,
  };
}

export interface RankedSong {
  title: string;
  plays: number;
  image?: string;
  rank: number;
}

// The chart counter already includes the plays in the dated log. Count each
// chart once and keep different songs with the same title in separate genres.
export function rankedSongs(charts: TaikoChart[]): RankedSong[] {
  const songs = new Map<string, RankedSong>();
  for (const { title, genre, image, plays } of charts) {
    if (!plays) continue;
    const key = JSON.stringify([title, genre]);
    const song = songs.get(key) ?? { title, plays: 0, rank: 0, image };
    song.plays += plays;
    if (image && !song.image) song.image = image;
    songs.set(key, song);
  }
  const ordered = [...songs.values()].sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title, 'ja'));
  ordered.forEach((song, i) => {
    const prev = ordered[i - 1];
    song.rank = prev?.plays === song.plays ? prev.rank : i + 1;
  });
  return ordered;
}

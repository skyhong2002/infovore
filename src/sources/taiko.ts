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
const chart = scorecard.extend({ genre: z.number().int().min(0).max(8) }).strict();
export type TaikoChart = z.infer<typeof chart>;
export type PublicChart = Omit<TaikoChart, 'genre'> & { day: string | null };
const regularResult = scorecard.extend({
  day: z.string().date().refine(day => day <= taipeiDay(new Date())),
  dateBasis: z.enum(['confirmed', 'observed']),
  // The cumulative count identifies a chart revision, even when the score
  // hasn't changed. Never publish the lifetime counter or the genre key.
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

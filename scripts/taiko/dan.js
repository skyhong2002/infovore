import { parseDanDetailPage } from 'abth/hiroba-dom-parser/dan-pages';
import { courses } from './results.js';

// Hiroba timestamps are JST. Only the corresponding Taipei day leaves the collector.
export function danSongs(html, dan) {
  const parsed = parseDanDetailPage(html, dan, '', '', 'none');
  if (!parsed.ok) throw Error();
  const { hasRecord, totalScore, songs, updatedAt } = parsed.value;
  if (!hasRecord) return [];
  const match = updatedAt?.match(/^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}:\d{2}:\d{2})$/);
  if (!match || totalScore == null) throw Error();
  const [, year, month, date, time] = match;
  const instant = Date.parse(`${year}-${month}-${date}T${time}+09:00`);
  const day = new Date(instant + 8 * 3600000).toISOString().slice(0, 10);
  return songs.flatMap(({ title, level, record }) => {
    if (!record || !title || !courses[level]) return [];
    const { good, ok, bad } = record;
    return [{ title, difficulty: courses[level], day, dateBasis: 'confirmed', plays: 1,
      dan, courseScore: totalScore, good, ok, bad }];
  });
}

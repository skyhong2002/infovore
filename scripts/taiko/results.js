export const courses = [null, 'easy', 'normal', 'hard', 'oni', 'ura'];
const chart = row => JSON.stringify([row.songTitle, row.genre, row.level]);

// Hiroba's first read is an undated baseline. The owner can identify known
// results by exact title, course, score and all three judgements at setup.
export function newResults({ fresh }, previous, day, confirmed = []) {
  const before = new Map(previous?.map(row => [chart(row), row.record.stageCount]));
  return fresh.flatMap(row => {
    const { good, ok, bad, stageCount, highScore: score } = row.record;
    const identity = { title: row.songTitle, difficulty: courses[row.level], score, good, ok, bad };
    const match = !previous && confirmed.find(item => Object.entries(identity).every(([key, value]) => item[key] === value));
    if (!previous && !match) return [];
    const last = before.get(chart(row));
    // Absence from a capped feed tells us only that it was played at least once.
    const plays = last === undefined ? 1 : stageCount - last;
    if (plays <= 0) return [];
    return [{ ...identity, genre: row.genre ?? 0, stageCount, plays,
      day: match ? match.day : day, dateBasis: match ? 'confirmed' : 'observed' }];
  });
}

export function chartRecords(rows, counts = true) {
  return rows.map(({ songTitle: title, genre, level, record }) => ({
    title, genre: genre ?? 0, difficulty: courses[level], score: record.highScore,
    ...(counts ? { plays: record.stageCount } : {}),
    good: record.good, ok: record.ok, bad: record.bad,
  }));
}

export function catalogueSong(row, catalogue) {
  const songs = catalogue.filter(song => song.title === row.title);
  // Identical titles can refer to different songs. For a fixed chart the
  // three judgement counts add up to its exact note count.
  const matches = songs.length > 1 ? songs.filter(song => {
    const course = song.courses?.[row.difficulty];
    return course?.isBranched === 0 && course.maxCombo === row.good + row.ok + row.bad;
  }) : songs;
  return matches.length === 1 ? matches[0] : undefined;
}

export function withStars(results, catalogue) {
  return results.map(row => {
    const stars = catalogueSong(row, catalogue)?.courses?.[row.difficulty]?.level;
    return Number.isInteger(stars) && stars >= 1 && stars <= 10 ? { ...row, stars } : row;
  });
}

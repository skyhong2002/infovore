const courses = [null, 'easy', 'normal', 'hard', 'oni', 'ura'];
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

export function withStars(results, catalogue) {
  return results.map(row => {
    const matches = catalogue.filter(song => song.title === row.title);
    const stars = matches.length === 1 ? matches[0].courses?.[row.difficulty]?.level : null;
    return Number.isInteger(stars) && stars >= 1 && stars <= 10 ? { ...row, stars } : row;
  });
}

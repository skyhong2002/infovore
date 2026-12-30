// Which entries are the same work: one rule for the year's ranking, for search
// results and for the entries behind a result, so their counts agree. It reads
// stored rows only and rewrites none of them.
//
// - A source's own id names the work, whatever its title says.
// - stats.fm ids name a release, not a song: the same song can come back under
//   another id (see statsfm-plays.ts), and a play without an id stores its title
//   there. With a known artist, title and artist together name the song.
// - Without an id, title and creator name the work. When exactly one id of that
//   source and medium carries the same title and creator, the entry joins it.
const CREATOR = ['artist', 'author', 'venue'].map((field) => `NULLIF(TRIM(json_extract(extra_json, '$.${field}')), '')`).join(', ');
const NAME = `json_array(lower(TRIM(title)), lower(COALESCE(${CREATOR}, '')))`;
const FULL_NAME = `json_array(source, media_kind, lower(TRIM(title)), lower(COALESCE(${CREATOR}, '')))`;
// A Taiko id identifies a score revision, not the song.
const HAS_ID = `(source <> 'taiko' AND TRIM(COALESCE(source_item_id, '')) <> '' AND NOT (source = 'statsfm'
  AND (TRIM(COALESCE(json_extract(extra_json, '$.artist'), '')) <> '' OR lower(TRIM(source_item_id)) = lower(TRIM(title)))))`;

/** Goes after WITH in every statement that uses WORK_KEY. stats.fm, by far the most rows, never needs it. */
export const WORK_NAMES = `unnamed(src, medium, title) AS MATERIALIZED (
  SELECT DISTINCT source, media_kind, lower(TRIM(title)) FROM activities
  WHERE visibility = 'public' AND source <> 'statsfm' AND TRIM(COALESCE(source_item_id, '')) = ''),
known_works(work_name, item) AS MATERIALIZED (
  SELECT ${FULL_NAME}, MIN(source_item_id) FROM activities
  WHERE visibility = 'public' AND source <> 'statsfm' AND TRIM(COALESCE(source_item_id, '')) <> ''
    AND lower(TRIM(title)) IN (SELECT title FROM unnamed) AND (source, media_kind, lower(TRIM(title))) IN (SELECT src, medium, title FROM unnamed)
  GROUP BY 1 HAVING COUNT(DISTINCT source_item_id) = 1)`;

/** Unique within one source and medium; needs WORK_NAMES. Columns must be those of `activities`. */
export const WORK_KEY = `(CASE WHEN ${HAS_ID} THEN 'id:' || source_item_id WHEN source IN ('statsfm','taiko') THEN 'name:' || ${NAME}
  ELSE COALESCE((SELECT 'id:' || item FROM known_works WHERE work_name = ${FULL_NAME}), 'name:' || ${NAME}) END)`;

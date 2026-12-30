import { parseRecentPlaysPage } from 'abth/hiroba-dom-parser/recent-plays-page';
import { parseRefreshToken } from 'abth/hiroba-dom-parser/refresh-token';
import { inMaintenance } from 'abth/hiroba-writes/maintenance';
import { readRecentPlays } from 'abth/recent-plays/read';
import { parse } from 'node-html-parser';
import { danSongs } from './dan.js';
import { chartRecords, newResults, withStars } from './results.js';

export const infovoreOrigin = 'https://infovore.skyhong.tw';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const day = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
export const request = (url, options) => fetch(url, {
  redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(20000), ...options,
});
async function account(html) {
  const line = parse(html).querySelectorAll('.detail p')[1]?.text ?? '';
  const id = line.match(/[：:]\s*(\d{12})\s*$/)?.[1];
  if (!id) throw Error();
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id)))).join('.');
}

// Only allowlisted score fields leave the collector. Save each batch before sending it.
export async function synchronize({ config, local, hiroba, badge }) {
  const archive = config.archive === true;
  const counts = config.rankings === true;
  let step = 'CFG';
  try {
    return await sync();
  } catch {
    await badge(step, 'Sync paused at ' + step);
    return false;
  }

  async function sync() {
    if (!config.token || config.token.length < 32) throw Error();
    const { owner, previous, pending, archived, danRecords } = await local.get(['owner', 'previous', 'pending', 'archived', 'danRecords']);
    if (pending) return send(pending);
    if (inMaintenance(new Date())) return badge('Zz', 'Maintenance, will retry');
    step = 'AUTH';
    await badge('…', 'Checking Donder Hiroba');
    const top = await hiroba('/mypage_top.php');
    const current = await account(top);
    step = 'CARD';
    if (owner && current !== owner) throw Error();
    step = 'UP';
    const token = parseRefreshToken(top);
    if (!token.ok) throw Error();
    const answer = await hiroba('/ajax/update_score.php', {
      method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' },
      body: new URLSearchParams({ _tckt: token.value.reveal() }),
    });
    if (!['0', 0].includes(JSON.parse(answer).result)) throw Error();
    step = 'READ';
    const batch = await readRecentPlays({
      previous: previous ?? null,
      async fetchPage(page) {
        // A first walk can exceed the MV3 worker idle timeout. Reporting
        // progress via the action API keeps it active between page reads.
        await badge(String(page), 'Reading recent charts · page ' + page);
        if (page > 1) await wait(900);
        const suffix = page === 1 ? '' : '?page=' + page;
        return parseRecentPlaysPage(await hiroba('/history_recent_score.php' + suffix));
      },
    });
    if (!batch.ok) throw Error();
    // Course results live outside the recent chart feed. A missing course
    // page must not prevent regular scores from being saved.
    const nextDan = { ...danRecords };
    const changed = [];
    for (const rank of new Set(config.danRanks ?? [])) {
      if (!Number.isInteger(rank) || rank < 1 || rank > 15) continue;
      try {
        const rows = danSongs(await hiroba('/dan_detail.php?dan=' + rank), rank);
        if (rows.length && JSON.stringify(rows) !== JSON.stringify(nextDan[rank])) {
          changed.push(...rows);
          nextDan[rank] = rows;
        }
      } catch {
        await badge('DAN', 'Course unavailable, will retry');
      }
    }
    step = 'CARD';
    if (current !== await account(await hiroba('/mypage_top.php'))) throw Error();
    let results = newResults(batch.value, previous, day(), config.confirmed);
    if (!previous && config.confirmed?.length && !results.length) throw Error();
    results.push(...changed);
    let charts = archive && (!archived || (counts && archived !== 'plays') || batch.value.fresh.length)
      ? chartRecords(batch.value.plays, counts) : undefined;
    if (results.length || charts?.length) {
      // Only the public catalogue is fetched. No personal query or cookies.
      try {
        const songs = await (await request('https://taiko.wiki/api/v1/song/all')).json();
        results = withStars(results, songs);
        if (charts) charts = withStars(charts, songs);
      } catch { /* Missing stars are preferable to losing a chart. */ }
    }
    const next = { results, charts, previous: batch.value.plays, owner: current, danRecords: nextDan };
    await local.set({ pending: next });
    return send(next);
  }
  async function send({ results, charts, previous, owner, danRecords }) {
    results = results.filter(row => !row.dan || config.danRanks?.includes(row.dan));
    if (!archive) charts = undefined;
    else if (!counts && charts) charts = charts.map(({ plays, ...row }) => row);
    step = 'SEND';
    await badge('…', 'Sending records to Infovore');
    const response = await request(infovoreOrigin + '/api/ingest/taiko', {
      method: 'POST', headers: { Authorization: 'Bearer ' + config.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ results, charts }),
    });
    if (!response.ok || !(await response.json()).ok) throw Error();
    const enabled = Object.fromEntries(Object.entries(danRecords ?? {}).filter(([rank]) => config.danRanks?.includes(Number(rank))));
    // Upgrade older baselines once, even when the player has not played again.
    const saved = !archive ? { archived: false }
      : charts?.length ? { archived: charts[0].plays != null ? 'plays' : true } : {};
    await local.set({ previous, owner, danRecords: enabled, pending: null, ...saved });
    await badge('OK', day() + ' · ' + results.length + ' new records');
    return true;
  }
}

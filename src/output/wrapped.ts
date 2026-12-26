import type { AgentPeriod } from '../computai/store.js';
import { agentName } from '../computai/types.js';
import type { WrappedSummary, YearTime } from '../data/database.js';
import { html, info, platformPath, shell, platformLogo, sourceLabel, timeAmount } from './pages.js';
import { kindIcon, kindLabel, workLink } from './log.js';
import type { Activity } from '../data/types.js';
import { dateFormat, taipeiDay } from '../data/time.js';
import { platformColors } from './rhythm.js';

export interface WrappedExtras {
  time?: YearTime | null;
  ingested?: unknown;
  agents?: AgentPeriod | null;
  // Years with any recorded activity, for the year switcher.
  years?: number[];
  highlights?: { kinds: Array<{ kind: string; titles: Array<{ activity: Activity; count: number; work: string }> }>; months: number[] };
}

const compact = (value: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
const number = (value: number) => new Intl.NumberFormat('en').format(value);
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const KIND_ONE: Record<string, string> = { movie: 'Film', show: 'Show', anime: 'Anime', game: 'Game', book: 'Book', manga: 'Manga', event: 'Event' };
const KIND_COUNT: Record<string, string> = { fitness: 'Sleep, workouts and step days', computer: 'Computer days', ai: 'AI work blocks', music: 'Plays', video: 'Videos' };
const KIND_TITLES: Record<string, string> = { movie: 'Films', show: 'Shows', anime: 'Anime', game: 'Games', book: 'Books', manga: 'Manga', music: 'Music', event: 'Out and about' };
const monthDay = dateFormat('en', { timeZone: 'Asia/Taipei', month: 'short', day: 'numeric' });
const hours = (seconds: number) => `${number(Math.round(seconds / 360) / 10)}h`;

function stat(label: string, value: string, note = '', tip = ''): string {
  return `<div class="metric-card"><span class="metric-card-head"><span class="pill">${html(label)}</span>${tip ? info(tip) : ''}</span><span class="count">${html(value)}</span>${note ? `<span class="muted wrapped-note">${html(note)}</span>` : ''}</div>`;
}

function timeSection(time: YearTime): string {
  if (!time.sources.length) return '';
  const max = Math.max(...time.sources.map((entry) => entry.seconds));
  const rows = time.sources.map((entry) => {
    const approx = entry.method === 'estimated' ? '~' : '';
    const share = time.total ? Math.round(entry.seconds / time.total * 100) : 0;
    return `<div class="wrapped-row"><a href="${platformPath(entry.source)}">${html(sourceLabel(entry.source))}</a><div class="bar" aria-hidden="true"><span style="width:${Math.max(1, Math.round(entry.seconds / max * 100))}%;background:${platformColors[entry.source] ?? 'var(--accent)'}"></span></div><strong>${approx}${timeAmount(entry.seconds)}</strong><span class="wrapped-share">${share ? `${share}%` : '&lt;1%'}</span></div>`;
  }).join('');
  const caveat = time.complete ? '' : '<p class="feed-note">stats.fm time for past years only counts streams synced into infovore, so it can undercount.</p>';
  return `<section class="content-section"><div class="section-heading"><div><h2>Where the year went</h2></div><span>${time.sources.some((entry) => entry.method === 'estimated') ? '~' : ''}${hours(time.total)} across ${time.sources.length} ${time.sources.length === 1 ? 'platform' : 'platforms'}${time.sources.length > 1 ? ', overlaps counted for each' : ''}</span></div>
    <div class="wrapped-panel">${rows}</div>${caveat}</section>`;
}

function agentSection(agents: AgentPeriod): string {
  if (!agents.seconds && !agents.tokens) return '';
  const maxTokens = Math.max(1, ...agents.projects.map((project) => project.tokens));
  const projects = agents.projects.map((project) => `<div class="wrapped-row wrapped-row-simple"><span>${html(project.name)}</span><div class="bar"><span style="width:${Math.max(1, Math.round(project.tokens / maxTokens * 100))}%;background:${platformColors.computai}"></span></div><strong>${compact(project.tokens)}</strong></div>`).join('');
  const totalTokens = agents.agents.reduce((total, agent) => total + agent.tokens, 0) || 1;
  const split = agents.agents.filter((agent) => agent.tokens / totalTokens >= 0.01).map((agent) => `${html(agentName(agent.name))} ${Math.round(agent.tokens / totalTokens * 100)}%`).join(' · ');
  return `<section class="content-section"><div class="section-heading"><div><h2>AI agents</h2></div><a href="/platforms/computai">Open ComputAI →</a></div>
    <div class="wrapped-stats">
      ${stat('Agent time', hours(agents.seconds), `on ${agents.activeDays} days`, 'Wall-clock time with any Claude Code or Codex session producing output, on every machine; parallel sessions count once.')}
      ${stat('Tokens', compact(agents.tokens), split, 'Tokens of the sessions synced with their clock times, which began later than the 30-day report on the ComputAI page. The two totals can differ.')}
      ${stat('Sessions', number(agents.sessions), `${agents.machines} ${agents.machines === 1 ? 'machine' : 'machines'}`)}
    </div>
    ${projects ? `<div class="wrapped-panel wrapped-panel-gap"><div class="wrapped-panel-title">Top projects by tokens</div>${projects}</div>` : ''}</section>`;
}

export function wrappedPage(ownerName: string, summary: WrappedSummary, extras: WrappedExtras = {}): string {
  const { time, agents } = extras;
  // Events already ticketed for next year must not offer a review of it.
  const thisYear = Number(taipeiDay(new Date()).slice(0, 4));
  const years = (extras.years ?? []).filter((year) => year !== summary.year && year <= thisYear);
  const switcher = years.length ? `<nav class="segmented" aria-label="Year">${[...years, summary.year].sort((a, b) => b - a).map((year) => `<a href="/wrapped/${year}"${year === summary.year ? ' aria-current="true"' : ''}>${year}</a>`).join('')}</nav>` : '';
  const running = summary.year === thisYear;
  const intro = `<div class="context-line"><a href="/profile">← Archive</a></div><section class="page-intro"><div><h1>${summary.year} Wrapped</h1><p>${running ? `The year so far` : 'One year'} of ${html(ownerName)}'s media, movement and recorded time.</p></div><div class="page-intro-aside"><a href="/api/wrapped/${summary.year}.json">JSON</a></div></section>${switcher}`;
  const months = extras.highlights?.months ?? [];
  const estimated = time?.sources.some((entry) => entry.method === 'estimated');
  const headline = `<div class="wrapped-stats">
    ${stat('Activities', number(summary.totalActivities), summary.firstActivityAt ? `since ${monthDay.format(new Date(summary.firstActivityAt))}` : '', 'Dated public entries this year: every stats.fm stream and YouTube watch is one; Health adds each sleep, workout and day of steps, Dayflow each recorded day, and ComputAI each AI agent work block.')}
    ${time ? stat('Recorded time', `${estimated ? '~' : ''}${hours(time.total + (agents?.seconds ?? 0))}`, `${time.sources.length + (agents?.seconds ? 1 : 0)} ${time.sources.length + (agents?.seconds ? 1 : 0) === 1 ? 'platform' : 'platforms'}`, 'Time per platform added up, so overlapping activity on two platforms counts twice. ~ marks estimates.') : ''}
    ${stat('Average rating', summary.averageRating == null ? '—' : String(summary.averageRating), 'out of 10, across rated entries')}
  </div>`;
  const mergedTime = time && agents?.seconds
    ? { ...time, sources: [...time.sources, { source: 'computai', method: 'measured' as const, seconds: agents.seconds }].sort((a, b) => b.seconds - a.seconds), total: time.total + agents.seconds }
    : time;
  const peak = Math.max(1, ...months);
  const lastMonth = running ? Number(taipeiDay(new Date()).slice(5, 7)) : 12;
  const monthChart = months.some(Boolean) ? `<section class="content-section" id="months"><div class="section-heading"><div><h2>Month by month</h2></div><span>Media and events recorded</span></div>
    <ol class="months">${months.slice(0, lastMonth).map((count, index) => `<li><strong>${number(count)}</strong><span class="month-bar" aria-hidden="true" style="height:${count ? Math.max(3, Math.round(count / peak * 130)) : 0}px"></span><span>${MONTH_NAMES[index]}</span></li>`).join('')}</ol></section>` : '';
  const kinds = extras.highlights?.kinds ?? [];
  const shelf = (kind: string) => {
    const titles = kinds.find((group) => group.kind === kind)?.titles ?? [];
    if (!titles.length) return '';
    const total = summary.byKind[kind] ?? 0;
    const music = kind === 'music';
    return `<section class="content-section"><div class="section-heading"><div><h2>${KIND_TITLES[kind]}</h2></div><span>${music ? `${number(total)} plays, most played first` : `${number(total)} ${total === 1 ? 'entry' : 'entries'}${titles.some((item) => item.activity.rating) ? ', best rated first' : ''}`}</span></div>
      <ul class="shelf wrapped-shelf${music ? ' square' : kind === 'event' ? ' wide' : ''}">${titles.map(({ activity, count, work }) => `<li><a class="poster" href="${html(workLink(activity, work))}"><span class="poster-art" aria-hidden="true">${activity.image ? `<img src="${html(activity.image)}" alt="" loading="lazy">` : `<span class="poster-blank">${kindIcon(kind)}</span>`}</span>
        <h3>${html(activity.title)}</h3><p>${html([activity.extra.artist, activity.extra.author, activity.extra.venue].filter(Boolean).join(''))}</p><p>${music ? `${number(count)} plays` : activity.rating ? `★ ${activity.rating.value}/${activity.rating.scale}` : ''}</p></a></li>`).join('')}</ul></section>`;
  };
  const favourites = ['movie', 'show', 'anime', 'game', 'book', 'manga', 'music', 'event'].map(shelf).join('');
  // The year in a few sentences before any list: what stood out, by name.
  const best = kinds.filter((group) => group.kind !== 'music').flatMap((group) => group.titles).filter((item) => item.activity.rating)
    .sort((a, b) => b.activity.rating!.value / b.activity.rating!.scale - a.activity.rating!.value / a.activity.rating!.scale)[0];
  const song = kinds.find((group) => group.kind === 'music')?.titles[0];
  const busiest = months.indexOf(Math.max(...months, 0));
  const longest = mergedTime?.sources.find((entry) => entry.source !== 'computai');
  const moment = (label: string, value: string, note: string, href: string, art: string) => `<li><a href="${href}"><span class="moment-art" aria-hidden="true">${art}</span><span class="moment-text"><small>${label}</small><strong>${html(value)}</strong><em>${html(note)}</em></span></a></li>`;
  const cover = (image: string | undefined, kind: string) => image ? `<img src="${html(image)}" alt="" loading="eager">` : `<span class="poster-blank">${kindIcon(kind)}</span>`;
  const yearShape = months.slice(0, lastMonth).map((count, index) => `<i${index === busiest ? ' class="peak"' : ''} style="height:${Math.max(3, Math.round(count / peak * 100))}%"></i>`).join('');
  const moments = [
    best ? moment('Best rated', best.activity.title, `${KIND_ONE[best.activity.mediaKind] ?? ''}, ${best.activity.rating!.value} out of ${best.activity.rating!.scale}`, html(workLink(best.activity, best.work)), cover(best.activity.image, best.activity.mediaKind)) : '',
    song && song.count > 1 ? moment('Most played', song.activity.title, `${song.activity.extra.artist ? `${song.activity.extra.artist}, ` : ''}${number(song.count)} plays`, html(workLink(song.activity, song.work)), cover(song.activity.image, 'music')) : '',
    longest ? moment('Most time with', sourceLabel(longest.source), `${longest.method === 'estimated' ? '~' : ''}${timeAmount(longest.seconds)}`, platformPath(longest.source), `<img src="${html(platformLogo(longest.source))}" alt="">`) : '',
    months.filter(Boolean).length > 1 ? moment('Busiest month', MONTH_FULL[busiest]!, `${number(months[busiest]!)} media entries and events`, '#months', `<span class="moment-year">${yearShape}</span>`) : '',
  ].join('');
  const opening = moments ? `<ul class="moments">${moments}</ul>` : '';
  const counted = `<section class="content-section"><div class="section-heading"><div><h2>Everything counted</h2></div><span>${number(summary.totalActivities)} activities</span></div><div class="platform-tags">${Object.entries(summary.byKind).map(([kind, count]) => `<span>${html(KIND_COUNT[kind] ?? kindLabel(kind))} <b>${number(count)}</b></span>`).join('')}</div></section>`;
  const nothing = !summary.totalActivities ? `<div class="empty-state"><strong>Nothing from ${summary.year}</strong><p>No dated activity has been collected for this year${running ? ' yet' : ''}.</p><a class="button" href="/profile">Back to the archive</a></div>` : '';
  const styles = `.wrapped-row{align-items:center;border-top:1px solid var(--line);display:grid;font-size:15.5px;gap:14px;grid-template-columns:150px minmax(0,1fr) 78px 44px;min-height:46px}
.wrapped-row:first-child{border-top:0}.wrapped-row-simple{grid-template-columns:150px minmax(0,1fr) 78px}.wrapped-row>span:first-child,.wrapped-row>a{color:var(--text);font-weight:600;overflow:hidden;text-decoration:none;text-overflow:ellipsis;white-space:nowrap}.wrapped-row>a:hover{color:var(--accent);text-decoration:underline}
.wrapped-row strong,.wrapped-share{font-variant-numeric:tabular-nums;text-align:right}.wrapped-share{color:var(--quiet);font-size:14px}.wrapped-panel-title{font-size:17px;font-weight:700;margin:22px 0 4px}
.moments{display:grid;gap:14px;grid-template-columns:repeat(4,minmax(0,1fr));list-style:none;margin:0 0 8px;padding:0}.moments a{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);color:inherit;display:flex;flex-direction:column;gap:16px;height:100%;padding:18px;text-decoration:none}.moments a:hover{border-color:var(--quiet)}.moment-art{align-items:end;display:flex;height:150px}.moment-art img{border-radius:8px;display:block;max-height:100%;max-width:100%}.moment-art img[src^="/logos/"]{height:96px;width:96px}.moment-art .poster-blank{border-radius:8px;height:100%;width:100px}.moment-year{align-items:end;display:flex;gap:4px;height:100%;width:100%}.moment-year i{background:var(--line);border-radius:3px 3px 0 0;flex:1}.moment-year i.peak{background:var(--accent)}.moment-text{display:grid;gap:3px;margin-bottom:auto}.moments small{color:var(--muted);font-size:14.5px}.moments strong{font-family:var(--display);font-size:32px;font-weight:400;letter-spacing:-.01em;line-height:1.08;overflow-wrap:anywhere}.moments em{color:var(--muted);font-size:14.5px;font-style:normal}
.months{align-items:end;display:grid;gap:8px;grid-template-columns:repeat(12,minmax(0,1fr));list-style:none;margin:0;padding:0}.months li{align-items:center;color:var(--muted);display:flex;flex-direction:column;font-size:14px;gap:6px}.months strong{color:var(--text);font-size:14px;font-variant-numeric:tabular-nums}.month-bar{background:var(--accent);border-radius:5px 5px 0 0;width:100%}.wrapped-shelf.square .poster-art{aspect-ratio:1}.wrapped-shelf.wide .poster-art{aspect-ratio:3/2}
.wrapped-stats{display:grid;gap:26px 40px;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin-top:32px}.wrapped-stats .metric-card{background:none;border:0;border-top:2px solid var(--text);border-radius:0;box-shadow:none;gap:2px;padding:12px 0 0}.wrapped-stats .count{font-family:var(--display);font-size:52px;font-weight:400;letter-spacing:-.02em;line-height:1.05}.wrapped-stats .pill{color:var(--muted);font-size:15px}.wrapped-note{font-size:14px}
@media(max-width:760px){.wrapped-shelf>li:nth-child(n+4){display:none}}@media(max-width:1000px){.moments{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:700px){.moments{gap:10px}.moments a{padding:14px}.moment-art{height:112px}.moment-art img[src^="/logos/"]{height:72px;width:72px}.moments strong{font-size:25px}.months{gap:4px}.months li{font-size:12.5px}.months strong{font-size:12px}.wrapped-stats{gap:20px;grid-template-columns:repeat(2,minmax(0,1fr))}.wrapped-stats .count{font-size:40px}.wrapped-row{gap:10px;grid-template-columns:96px minmax(0,1fr) 66px 36px}.wrapped-row-simple{grid-template-columns:104px minmax(0,1fr) 66px}}`;
  return shell(`${ownerName} · ${summary.year} Wrapped`, `${intro}${nothing || `${opening}${headline}${monthChart}${favourites}${mergedTime ? timeSection(mergedTime) : ''}${agents ? agentSection(agents) : ''}${counted}`}`, 'profile', styles, { path: `/wrapped/${summary.year}` });
}

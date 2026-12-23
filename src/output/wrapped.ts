import type { AgentPeriod } from '../computai/store.js';
import { agentName } from '../computai/types.js';
import type { WrappedSummary, YearTime } from '../data/database.js';
import { html, info, platformPath, shell, sourceLabel, timeAmount } from './pages.js';
import { kindLabel } from './log.js';
import { dateFormat, taipeiDay } from '../data/time.js';
import { platformColors } from './rhythm.js';

export interface WrappedExtras {
  time?: YearTime | null;
  ingested?: unknown;
  agents?: AgentPeriod | null;
  // Years with any recorded activity, for the year switcher.
  years?: number[];
}

const compact = (value: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
const number = (value: number) => new Intl.NumberFormat('en').format(value);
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
  return `<section class="content-section"><div class="section-heading"><div><h2>Where the year went</h2></div><span>${hours(time.total)} across ${time.sources.length} ${time.sources.length === 1 ? 'platform' : 'platforms'}${time.sources.length > 1 ? ', overlaps counted for each' : ''}</span></div>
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
  const headline = `<div class="wrapped-stats">
    ${stat('Activities', number(summary.totalActivities), summary.firstActivityAt ? `since ${monthDay.format(new Date(summary.firstActivityAt))}` : '', 'Dated public entries this year: every stats.fm stream and YouTube watch is one; Health adds each sleep, workout and day of steps, Dayflow each recorded day, and ComputAI each AI agent work block.')}
    ${time ? stat('Recorded time', hours(time.total + (agents?.seconds ?? 0)), `${time.sources.length + (agents?.seconds ? 1 : 0)} ${time.sources.length + (agents?.seconds ? 1 : 0) === 1 ? 'platform' : 'platforms'}`, 'Time per platform added up, so overlapping activity on two platforms counts twice.') : ''}
    ${agents?.seconds ? stat('AI agent time', hours(agents.seconds), `${compact(agents.tokens)} tokens`) : ''}
    ${stat('Average rating', summary.averageRating == null ? '—' : String(summary.averageRating), 'out of 10, across rated entries')}
  </div>`;
  const mergedTime = time && agents?.seconds
    ? { ...time, sources: [...time.sources, { source: 'computai', method: 'measured' as const, seconds: agents.seconds }].sort((a, b) => b.seconds - a.seconds), total: time.total + agents.seconds }
    : time;
  const maxKind = Math.max(1, ...Object.values(summary.byKind));
  const kinds = Object.entries(summary.byKind).map(([kind, count]) => `<div class="wrapped-row wrapped-row-simple"><span>${html(kindLabel(kind))}</span><div class="bar"><span style="width:${Math.max(1, Math.round(count / maxKind * 100))}%"></span></div><strong>${number(count)}</strong></div>`).join('');
  const media = `<section class="content-section"><div class="section-heading"><div><h2>Across media</h2></div></div>${kinds ? `<div class="wrapped-panel">${kinds}</div>` : `<div class="empty-state"><strong>Nothing from ${summary.year}</strong><p>No dated activity has been collected for this year${running ? ' yet' : ''}.</p></div>`}</section>`;
  // A ranking needs a difference to rank by: a year of one-offs is a plain list.
  const repeated = (summary.topTitles[0]?.count ?? 0) > 1;
  const titles = summary.topTitles.map((item, index) => `<li${repeated ? '' : ' class="unranked"'}>${repeated ? `<span class="wrapped-rank">${index + 1}</span>` : ''}<span class="wrapped-title"><a href="/search?q=${encodeURIComponent(item.title)}">${html(item.title)}</a><small>${html(kindLabel(item.kind))}</small></span>${repeated ? `<strong>${number(item.count)}×</strong>` : ''}</li>`).join('');
  const top = `<section class="content-section"><div class="section-heading"><div><h2>${repeated ? 'Most active titles' : 'Titles from the year'}</h2></div>${repeated ? '<span>Entries per title</span>' : ''}</div>${titles ? `<ol class="wrapped-titles">${titles}</ol>` : '<p class="muted">No titles to list yet.</p>'}</section>`;
  const styles = `.wrapped-row{align-items:center;border-top:1px solid var(--line);display:grid;font-size:15.5px;gap:14px;grid-template-columns:150px minmax(0,1fr) 78px 44px;min-height:46px}
.wrapped-row:first-child{border-top:0}.wrapped-row-simple{grid-template-columns:150px minmax(0,1fr) 78px}.wrapped-row>span:first-child,.wrapped-row>a{color:var(--text);font-weight:600;overflow:hidden;text-decoration:none;text-overflow:ellipsis;white-space:nowrap}.wrapped-row>a:hover{color:var(--accent);text-decoration:underline}
.wrapped-row strong,.wrapped-share{font-variant-numeric:tabular-nums;text-align:right}.wrapped-share{color:var(--quiet);font-size:14px}.wrapped-panel-title{font-size:17px;font-weight:700;margin:22px 0 4px}
.wrapped-stats{display:grid;gap:26px 40px;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin-top:32px}.wrapped-stats .metric-card{background:none;border:0;border-top:2px solid var(--text);border-radius:0;box-shadow:none;gap:2px;padding:12px 0 0}.wrapped-stats .count{font-family:var(--display);font-size:52px;font-weight:400;letter-spacing:-.02em;line-height:1.05}.wrapped-stats .pill{color:var(--muted);font-size:15px}.wrapped-note{font-size:14px}
.wrapped-titles{columns:2;column-gap:48px;list-style:none;margin:0;padding:0}.wrapped-titles li{align-items:center;border-top:1px solid var(--line);break-inside:avoid;display:grid;gap:14px;grid-template-columns:30px minmax(0,1fr) auto;padding:10px 0}.wrapped-titles li.unranked{grid-template-columns:minmax(0,1fr)}.wrapped-rank{color:var(--quiet);font-family:var(--display);font-size:24px;line-height:1;text-align:center}.wrapped-title a{align-items:center;color:var(--text);display:inline-flex;font-size:16px;font-weight:700;min-height:28px;text-decoration:none}.wrapped-title a:hover{color:var(--accent);text-decoration:underline}.wrapped-title small{color:var(--muted);display:block;font-size:14px}.wrapped-titles strong{font-variant-numeric:tabular-nums}
@media(max-width:700px){.wrapped-titles{columns:1}.wrapped-stats{gap:20px;grid-template-columns:repeat(2,minmax(0,1fr))}.wrapped-stats .count{font-size:40px}.wrapped-row{gap:10px;grid-template-columns:96px minmax(0,1fr) 66px 36px}.wrapped-row-simple{grid-template-columns:104px minmax(0,1fr) 66px}}`;
  return shell(`${ownerName} · ${summary.year} Wrapped`, intro + headline + (mergedTime ? timeSection(mergedTime) : '') + (agents ? agentSection(agents) : '') + media + top, 'profile', styles, { path: `/wrapped/${summary.year}` });
}

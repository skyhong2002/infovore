import type { PublicChart } from '../sources/taiko.js';
import { taikoCourse } from './activity-meta.js';
import { html } from './pages.js';
import { inlineScript, TAIKO_FILTER } from './scripts.js';

export function taikoArchive(charts: PublicChart[]): string {
  if (!charts.length) return '';
  const unknown = charts.filter(chart => !chart.day);
  const section = (title: string, rows: PublicChart[]) => {
    if (!rows.length) return '';
    return `<div data-chart-group><h3>${title} <small>${rows.length}</small></h3>
      <ul class="log-list">${rows.sort((a, b) => a.title.localeCompare(b.title, 'ja')).map(row =>
        `<li class="log-row" data-course="${row.difficulty}">
          <div class="log-copy"><h4>${html(row.title)}</h4><div class="entry-meta">${taikoCourse(row.difficulty, row.stars)} · 良 ${row.good} · 可 ${row.ok} · 不可 ${row.bad}</div></div>
          <div class="rank-value"><strong>${row.score.toLocaleString('en')}</strong> pts${row.day ? `<br><time datetime="${row.day}">${row.day}</time>` : ''}</div>
        </li>`).join('')}</ul></div>`;
  };
  const courses = ['easy', 'normal', 'hard', 'oni', 'ura'].filter(course => charts.some(row => row.difficulty === course));
  return `<section id="taiko-charts"><div class="platform-section-heading"><h2>Chart archive</h2><span aria-live="polite">${charts.length} charts</span></div>
    <p class="platform-note">One score per regular chart. Dan Dojo songs appear in the dated log with individual judgements and a shared course score.</p>
    <div class="taiko-filter" hidden><input type="search" placeholder="Find a song" aria-label="Find a song"><select aria-label="Difficulty"><option value="">All difficulties</option>
    ${courses.map(course => `<option value="${course}">${taikoCourse(course)}</option>`).join('')}</select></div>
    ${section('Confirmed dates', charts.filter(chart => chart.day))}${section('Date unknown', unknown)}
    ${inlineScript(TAIKO_FILTER)}</section>`;
}

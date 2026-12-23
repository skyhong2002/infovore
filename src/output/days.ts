import { dateFormat } from '../data/time.js';
import { html } from './pages.js';

// One row per recorded day: date, a bar, the headline amount, then the rest.
// Health, Dayflow, PocketLog, ComputAI and Places all share it.
const short = dateFormat('en', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });

export function dayRow(day: string, bar: string, amount: string, detail = ''): string {
  return `<article class="health-day"><time datetime="${html(day)}">${html(short.format(new Date(`${day}T00:00:00Z`)))}</time>
    <div class="health-step-track" aria-hidden="true">${bar}</div><strong>${html(amount)}</strong>${detail ? `<p>${detail}</p>` : ''}</article>`;
}

export function foldedDays(rows: string[], limit = 7): string {
  if (rows.length <= limit + 2) return `<div class="health-days">${rows.join('')}</div>`;
  return `<div class="health-days">${rows.slice(0, limit).join('')}</div><details class="fold"><summary>Show ${rows.length - limit} earlier days</summary><div class="health-days">${rows.slice(limit).join('')}</div></details>`;
}

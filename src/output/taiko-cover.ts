import { html } from './pages.js';

// A stable, title-specific festival print sits behind the jacket. It also
// works offline or when the remote image has expired.
const palettes = [
  ['#af354a', '#ed7552'], ['#285670', '#54b7b0'], ['#583e82', '#c373aa'],
  ['#26504d', '#68aa7e'], ['#89442c', '#eea638'], ['#354984', '#7189df'],
] as const;

export function taikoCover(title: string, image?: string): string {
  let hash = 0;
  for (const char of title) hash = (Math.imul(hash, 31) + char.codePointAt(0)!) >>> 0;
  const [base, ink] = palettes[hash % palettes.length]!;
  const initial = title.match(/[\p{L}\p{N}]/u)?.[0] ?? '音';
  return `<span class="taiko-cover print-${(hash >> 5) & 3}" style="--base:${base};--ink:${ink}" aria-hidden="true"><b>${html(initial)}</b>${image ? `<img src="${html(image)}" loading="lazy" alt="" referrerpolicy="no-referrer">` : ''}</span>`;
}

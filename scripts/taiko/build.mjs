import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';

// ABTH's core is a private workspace. Bundle only the pinned TypeScript
// modules we use, without running the project's build or install scripts.
const ref = 'caf4e090988daa712a3f82226fd495a7e4748ebc';
const repo = resolve('.abth');
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
if (!existsSync(repo)) {
  mkdirSync(repo);
  git('init', '--quiet');
}
if (git('log', '-1', '--format=%H', '--all') !== ref) {
  git('fetch', '--depth=1', 'https://github.com/HicirTech/A-Better-Taiko-Hiroba.git', ref);
  git('checkout', '--quiet', '--detach', ref);
}
await build({
  entryPoints: ['worker.js'], bundle: true, outfile: 'dist/worker.js', platform: 'browser',
  target: 'chrome120', alias: { abth: resolve(repo, 'core/src') }, legalComments: 'eof',
});
copyFileSync('manifest.json', 'dist/manifest.json');
copyFileSync(resolve(repo, 'LICENSE'), 'dist/ABTH-LICENSE.txt');
await build({
  entryPoints: ['server.js'], bundle: true, outfile: 'dist/server.mjs', platform: 'node',
  format: 'esm', target: 'node22', external: ['playwright-core', 'node-html-parser'],
  alias: { abth: resolve(repo, 'core/src') }, legalComments: 'eof',
});

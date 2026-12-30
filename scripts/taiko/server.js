// One check per timer activation. Only the Hiroba API session is needed.
// No browser process, desktop or Bandai password is used by the worker.
import { request } from 'playwright-core';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { infovoreOrigin, request as publicRequest, synchronize } from './sync.js';
import { syncArtwork } from './artwork.js';

const origin = 'https://donderhiroba.jp';
const home = join(homedir(), '.local/state/infovore-taiko');
const file = join(home, 'state.json');
process.umask(0o077);
async function storage() {
  let state;
  try {
    state = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    state = {};
  }
  return {
    get: () => state,
    async set(update) {
      Object.assign(state, update);
      await writeFile(file + '.tmp', JSON.stringify(state), { mode: 0o600 });
      await rename(file + '.tmp', file);
    },
  };
}
async function run() {
  await mkdir(home, { recursive: true, mode: 0o700 });
  const config = JSON.parse(await readFile(join(home, 'config.json'), 'utf8'));
  const local = await storage();
  const session = join(home, 'session.json');
  const api = await request.newContext({
    storageState: session,
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
  });
  let ok;
  try {
    // Never pass session data to the catalogue, upload endpoint or a redirect.
    const hiroba = async (path, options) => {
      const url = new URL(path, origin);
      if (url.origin !== origin) throw Error();
      const response = await api.fetch(url.href, {
        method: options?.method ?? 'GET', maxRedirects: 0, timeout: 20000,
        headers: {
          ...(options ? { Origin: origin, Referer: origin + '/mypage_top.php', ...options.headers } : {}),
        },
        form: options ? Object.fromEntries(options.body) : undefined,
      });
      try {
        if (!response.ok()) throw Error();
        return await response.text();
      } finally {
        await response.dispose();
      }
    };
    const badge = async code => {
      if (code === 'OK' || code === 'Zz' || /^[A-Z]+$/.test(code)) console.log('Taiko:', code);
    };
    ok = await synchronize({ config, local, hiroba, badge });
    if (ok === false) process.exitCode = 1;
  } finally {
    const { cookies } = await api.storageState();
    await api.dispose();
    const updated = cookies.filter(cookie => cookie.name === '_token_v2'
      && cookie.domain.replace(/^\./, '') === 'donderhiroba.jp');
    if (updated.length === 1) {
      await writeFile(session + '.tmp', JSON.stringify({ cookies: updated, origins: [] }), { mode: 0o600 });
      await rename(session + '.tmp', session);
    }
  }
  if (ok && config.artwork === true) {
    try {
      await syncArtwork(local, config.token, publicRequest, infovoreOrigin);
    } catch {
      console.warn('Taiko: artwork unavailable, will retry');
    }
  }
}

run().catch(() => {
  console.error('Taiko service unavailable. Check the private state directory and login.');
  process.exitCode = 1;
});

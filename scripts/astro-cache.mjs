// Integrity of the Astro incremental build cache (D-J44). Astro restores a cached page by copying <cacheDir>/dist/<page> into the
// output without checking its content, so a truncated or altered cache entry would be published. `seal` (after a successful
// astro build) writes a manifest INSIDE the cache directory: the sha256 of incremental-build.json and of every file under dist/.
// `verify` (before astro build) checks the cache against it; a missing or unreadable manifest, or a missing, extra, mismatched or
// non-regular file, deletes the whole cache directory (fail closed: the build renders every page) with a one-line warning.
// A failed or interrupted build leaves the previous manifest behind, so its partial cache is discarded by the next verify.
//   node scripts/astro-cache.mjs verify|seal      (cache directory: ALIRE_ASTRO_CACHE_DIR, default node_modules/.astro)
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MANIFEST = 'alire-cache-manifest.json';
const STATE = 'incremental-build.json';

/** relative path -> sha256 of the cache files Astro restores from (STATE and dist/**); a non-regular file maps to null. */
export function hashCache(dir) {
  const out = {};
  const walk = (rel) => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(r);
      else out[r] = e.isFile() ? createHash('sha256').update(readFileSync(join(dir, r))).digest('hex') : null;
    }
  };
  if (existsSync(join(dir, STATE))) out[STATE] = lstatSync(join(dir, STATE)).isFile() ? createHash('sha256').update(readFileSync(join(dir, STATE))).digest('hex') : null;
  if (existsSync(join(dir, 'dist'))) walk('dist');
  return out;
}

/** Writes the manifest of `dir` (a non-regular file is recorded as null: verify rejects it); returns the number of files recorded. */
export function sealCache(dir) {
  const files = hashCache(dir);
  writeFileSync(join(dir, MANIFEST), JSON.stringify({ version: 1, files }) + '\n');
  return Object.keys(files).length;
}

/** null when the cache may be used (verified, or nothing to restore from), else the reason it was deleted. */
export function verifyCache(dir) {
  if (!existsSync(dir)) return null;
  const actual = hashCache(dir);
  let reason = null;
  let expected;
  try {
    expected = JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8')).files;
    if (!expected || typeof expected !== 'object') throw new Error('no "files" object');
  } catch (e) {
    if (Object.keys(actual).length === 0 && !existsSync(join(dir, MANIFEST))) return null; // no cached page: nothing is restored
    reason = `manifest ${existsSync(join(dir, MANIFEST)) ? 'unreadable' : 'missing'} (${e.code ?? e.message})`;
  }
  if (!reason) {
    const missing = Object.keys(expected).find((f) => !(f in actual));
    const extra = Object.keys(actual).find((f) => !(f in expected));
    const changed = Object.keys(expected).find((f) => f in actual && actual[f] !== expected[f]);
    const special = Object.keys(actual).find((f) => actual[f] === null);
    reason = missing ? `${missing} missing` : extra ? `unexpected ${extra}` : changed ? `${changed} does not match the manifest` : special ? `${special} is not a regular file` : null;
  }
  if (reason) rmSync(dir, { recursive: true, force: true });
  return reason;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const dir = resolve(root, process.env.ALIRE_ASTRO_CACHE_DIR || 'node_modules/.astro');
  try {
    if (process.argv[2] === 'verify') {
      const reason = verifyCache(dir);
      if (reason) console.log(`[astro-cache] WARNING: cache discarded, every page is rendered: ${reason} (${dir})`);
    } else if (process.argv[2] === 'seal') {
      console.log(`[astro-cache] manifest of ${sealCache(dir)} cached file(s) written`);
    } else throw new Error('usage: node scripts/astro-cache.mjs verify|seal');
  } catch (e) {
    console.error(`[astro-cache] ${e.message}`);
    process.exitCode = 1;
  }
}

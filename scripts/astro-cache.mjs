// Integrity of the Astro incremental build cache (D-J44). Astro restores a cached page by copying <cacheDir>/dist/<page> into the
// output without checking its content, so a truncated or altered cache entry would be published. `seal` (after a successful
// astro build) writes a manifest INSIDE the cache directory: the sha256 of incremental-build.json and of every file under dist/.
// `verify` (before astro build) checks the cache against it; a missing or unreadable manifest, a missing, extra or mismatched file,
// or a symlink or other non-regular entry (never followed) discards the cache with a one-line warning (fail closed: the build
// renders every page). Discarding removes ONLY Astro's entries (dist/, incremental-build.json) and the manifest, never the
// directory itself. A failed or interrupted build leaves the previous manifest behind, so its partial cache is discarded next time.
// Accidental corruption only: whoever can write the cache can write its manifest too (RUNBOOK 7d).
// Refused (exit 1, nothing deleted): a cache directory that is a symlink, the filesystem root, the home directory, or that equals
// or contains the project root, dist/ or public/, or lies inside dist/ or public/. A cache directory that does not exist is fine.
//   node scripts/astro-cache.mjs verify|seal      (cache directory: ALIRE_ASTRO_CACHE_DIR, default node_modules/.astro)
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MANIFEST = 'alire-cache-manifest.json';
const STATE = 'incremental-build.json';
/** The entries of the cache directory this script reads and may remove, with the type each must have. */
const ENTRIES = [['dist', 'dir'], [STATE, 'file'], [MANIFEST, 'file']];

/** 'dir' | 'file' | 'link' | 'other', or null when absent; never follows a symlink. */
function kind(p) {
  let s;
  try { s = lstatSync(p); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  return s.isSymbolicLink() ? 'link' : s.isDirectory() ? 'dir' : s.isFile() ? 'file' : 'other';
}

const real = (p) => (existsSync(p) ? realpathSync(p) : resolve(p));
const within = (parent, child) => { const r = relative(parent, child); return r === '' || (r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r)); };

/** Why `dir` must not be used as the cache directory of the project at `root`, or null. Reads nothing but paths and lstat. */
export function cacheDirProblem(dir, root, home = homedir()) {
  if (kind(dir) === 'link') return `${dir} is a symlink`;
  const d = real(dir);
  if (d === parse(d).root) return `${d} is the filesystem root`;
  if (d === real(home)) return `${d} is the home directory`;
  for (const p of [root, join(root, 'dist'), join(root, 'public')]) if (within(d, real(p))) return `${d} contains ${real(p)}`;
  for (const p of [join(root, 'dist'), join(root, 'public')]) if (within(real(p), d)) return `${d} is inside ${real(p)}`;
  return null;
}

function guard(dir, root) {
  const problem = cacheDirProblem(dir, root);
  if (problem) throw new Error(`refusing to use ${dir} as the Astro cache directory: ${problem}`);
}

/** relative path -> sha256 of the cache files Astro restores from (STATE and dist/**); a symlink or non-regular file maps to null. */
export function hashCache(dir) {
  const out = {};
  const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
  const walk = (rel) => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(r);
      else out[r] = e.isFile() ? sha(join(dir, r)) : null;
    }
  };
  const state = kind(join(dir, STATE));
  if (state) out[STATE] = state === 'file' ? sha(join(dir, STATE)) : null;
  const dist = kind(join(dir, 'dist'));
  if (dist === 'dir') walk('dist');
  else if (dist) out.dist = null;
  return out;
}

/** Removes Astro's cache entries and the manifest from `dir` (a symlink is unlinked, never followed); nothing else. */
function discard(dir) {
  for (const [name] of ENTRIES) {
    const p = join(dir, name);
    const k = kind(p);
    if (k === 'dir') rmSync(p, { recursive: true, force: true });
    else if (k) unlinkSync(p);
  }
}

/** Writes the manifest of `dir` (a non-regular entry is recorded as null: verify rejects it); returns the number of files recorded. */
export function sealCache(dir, root) {
  guard(dir, root);
  const files = hashCache(dir);
  if (kind(join(dir, MANIFEST)) === 'link') unlinkSync(join(dir, MANIFEST));
  writeFileSync(join(dir, MANIFEST), JSON.stringify({ version: 1, files }) + '\n');
  return Object.keys(files).length;
}

/** null when the cache may be used (verified, or nothing to restore from), else the reason it was discarded. Throws when refused. */
export function verifyCache(dir, root) {
  if (kind(dir) === null) return null;
  guard(dir, root);
  const odd = ENTRIES.find(([name, want]) => { const k = kind(join(dir, name)); return k !== null && k !== want; });
  let reason = odd ? `${odd[0]} is a ${kind(join(dir, odd[0]))}, not a ${odd[1]}` : null;
  if (!reason) {
    const actual = hashCache(dir);
    let expected;
    try {
      expected = JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8')).files;
      if (!expected || typeof expected !== 'object') throw new Error('no "files" object');
    } catch (e) {
      if (Object.keys(actual).length === 0 && kind(join(dir, MANIFEST)) === null) return null; // no cached page: nothing is restored
      reason = `manifest ${kind(join(dir, MANIFEST)) ? 'unreadable' : 'missing'} (${e.code ?? e.message})`;
    }
    if (!reason) {
      const missing = Object.keys(expected).find((f) => !(f in actual));
      const extra = Object.keys(actual).find((f) => !(f in expected));
      const changed = Object.keys(expected).find((f) => f in actual && actual[f] !== expected[f]);
      const special = Object.keys(actual).find((f) => actual[f] === null);
      reason = missing ? `${missing} missing` : extra ? `unexpected ${extra}` : changed ? `${changed} does not match the manifest` : special ? `${special} is not a regular file` : null;
    }
  }
  if (reason) discard(dir);
  return reason;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const dir = resolve(root, process.env.ALIRE_ASTRO_CACHE_DIR || 'node_modules/.astro');
  try {
    if (process.argv[2] === 'verify') {
      const reason = verifyCache(dir, root);
      if (reason) console.log(`[astro-cache] WARNING: cache discarded, every page is rendered: ${reason} (${dir})`);
    } else if (process.argv[2] === 'seal') {
      console.log(`[astro-cache] manifest of ${sealCache(dir, root)} cached file(s) written`);
    } else throw new Error('usage: node scripts/astro-cache.mjs verify|seal');
  } catch (e) {
    console.error(`[astro-cache] ${e.message}`);
    process.exitCode = 1;
  }
}

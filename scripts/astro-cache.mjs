// Integrity of the Astro incremental build cache (D-J44). Astro restores a cached page by copying <cacheDir>/dist/<page> into the
// output without checking its content, so a truncated or altered cache entry would be published. `seal` (after a successful
// astro build) writes a manifest INSIDE the cache directory: the sha256 of incremental-build.json and of every file under dist/.
// `verify` (before astro build) checks the cache against it; a missing or unreadable manifest, a missing, extra or mismatched file,
// or a symlink or other non-regular entry (never followed) discards the cache with a one-line warning (fail closed: the build
// renders every page). Discarding removes ONLY Astro's entries (dist/, incremental-build.json) and the manifest, never the
// directory itself. A failed or interrupted build leaves the previous manifest behind, so its partial cache is discarded next time.
// Accidental corruption only: whoever can write the cache can write its manifest too (RUNBOOK 7d).
// The manifest also records the palette-preview flag of the build that sealed it (PUBLIC_PALETTE_PREVIEW=1, "preview"): `verify`
// discards a cache sealed with the other flag value, or with no recorded flag (a manifest of format version 1, written before the
// flag was part of the cache identity, when a preview build shared the unflagged directory): preview pages are never restored into
// a production build, whatever directory they sit in (scripts/lib/astro-cache-dir.mjs gives a preview build its own one).
// It records the public URL too (SITE_URL normalized by siteBase, src/lib/badges.ts; null when unset, "site"): it decides the badge
// images and which absolute links are external (target, rel, new-tab hint: src/lib/external-link.ts) on every page, and is in no
// page cacheKey, so `verify` discards a cache sealed with another SITE_URL, or with none recorded (format version 2 and before).
// Ownership (like the scratch marker of scripts/check-determinism.mjs): this script writes or deletes only in a directory holding
// the CACHE_MARKER file (regular file, exact content). A new or empty directory is created / adopted by writing the marker first;
// so is <project>/node_modules/.astro, Astro's own default. Any other existing directory without a valid marker is refused.
// Refused (exit 1, nothing written or deleted), checked first, on the real path the directory has or would have once created: a
// symlink, the filesystem root, the home directory, a directory that equals or contains the project root, dist/ or public/, or one
// inside dist/ or public/.
//   node scripts/astro-cache.mjs verify|seal      (cache directory: ALIRE_ASTRO_CACHE_DIR, default node_modules/.astro)
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prospectiveRealPath } from './lib/real-path.mjs';
import { astroCacheDir, previewEnabled } from './lib/astro-cache-dir.mjs';
import { siteBase } from '../src/lib/badges.ts';

export const MANIFEST = 'alire-cache-manifest.json';
/** Manifest format version; 2 = with the "preview" flag, 3 = with the "site" (SITE_URL). The CI cache key carries it (astro-v3,
 * .github/workflows/build.yml). */
export const MANIFEST_VERSION = 3;
/** The SITE_URL identity of a build: siteBase's normalized URL, null when unset (an invalid value throws, as the build would). */
export const siteIdentity = (env = process.env) => siteBase(env.SITE_URL);
export const CACHE_MARKER = '.alire-astro-cache';
export const CACHE_MARKER_CONTENT = 'dedicated Astro incremental build cache of the Alire site (scripts/astro-cache.mjs); safe to delete\n';
const STATE = 'incremental-build.json';
/** The entries of the cache directory this script reads and may remove, with the type each must have (not the marker). */
const ENTRIES = [['dist', 'dir'], [STATE, 'file'], [MANIFEST, 'file']];

/** 'dir' | 'file' | 'link' | 'other', or null when absent; never follows a symlink. */
function kind(p) {
  let s;
  try { s = lstatSync(p); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  return s.isSymbolicLink() ? 'link' : s.isDirectory() ? 'dir' : s.isFile() ? 'file' : 'other';
}

const within = (parent, child) => { const r = relative(parent, child); return r === '' || (r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r)); };

/** Why `dir` (existing or not) must not be the cache directory of the project at `root`, or null. Reads only paths and lstat. */
export function cacheDirProblem(dir, root, home = homedir()) {
  if (kind(dir) === 'link') return `${dir} is a symlink`;
  let d;
  try { d = prospectiveRealPath(dir); } catch (e) { return `${dir} cannot be resolved (${e.code ?? e.message})`; }
  if (d === parse(d).root) return `${d} is the filesystem root`;
  if (d === prospectiveRealPath(home)) return `${d} is the home directory`;
  const inProject = [root, join(root, 'dist'), join(root, 'public')].map(prospectiveRealPath);
  for (const p of inProject) if (within(d, p)) return `${d} contains ${p}`;
  for (const p of inProject.slice(1)) if (within(p, d)) return `${d} is inside ${p}`;
  return null;
}

/** Path rules (cacheDirProblem), then ownership: returns once `dir` exists and holds a valid marker, else throws (nothing deleted). */
function claim(dir, root) {
  const problem = cacheDirProblem(dir, root);
  if (problem) throw new Error(`refusing to use ${dir} as the Astro cache directory: ${problem}`);
  const marker = join(dir, CACHE_MARKER);
  const k = kind(dir);
  if (k === null) mkdirSync(dir, { recursive: true });
  else if (k !== 'dir') throw new Error(`refusing to use ${dir} as the Astro cache directory: not a directory`);
  const m = kind(marker);
  if (m === 'file' && readFileSync(marker, 'utf8') === CACHE_MARKER_CONTENT) return;
  if (m !== null) throw new Error(`refusing to use ${dir} as the Astro cache directory: ${marker} is not a regular file with the expected content`);
  const ownDefault = prospectiveRealPath(dir) === prospectiveRealPath(join(root, 'node_modules/.astro'));
  if (readdirSync(dir).length > 0 && !ownDefault) {
    throw new Error(`refusing to use ${dir} as the Astro cache directory: it is not empty and has no ${CACHE_MARKER} marker (not a cache of this build); point ALIRE_ASTRO_CACHE_DIR at an empty or new directory`);
  }
  writeFileSync(marker, CACHE_MARKER_CONTENT);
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

/** Removes Astro's cache entries and the manifest from `dir` (a symlink is unlinked, never followed); the marker and the rest stay. */
function discard(dir) {
  for (const [name] of ENTRIES) {
    const p = join(dir, name);
    const k = kind(p);
    if (k === 'dir') rmSync(p, { recursive: true, force: true });
    else if (k) unlinkSync(p);
  }
}

/** Writes the manifest of `dir` (a non-regular entry is recorded as null: verify rejects it) with the palette-preview flag of the
 * build (`preview`) and its SITE_URL identity (`site`); returns the number of files recorded. */
export function sealCache(dir, root, preview = previewEnabled(), site = siteIdentity()) {
  claim(dir, root);
  const files = hashCache(dir);
  if (kind(join(dir, MANIFEST)) === 'link') unlinkSync(join(dir, MANIFEST));
  writeFileSync(join(dir, MANIFEST), JSON.stringify({ version: MANIFEST_VERSION, preview: Boolean(preview), site: site ?? null, files }) + '\n');
  return Object.keys(files).length;
}

/** null when the cache may be used (verified, or nothing to restore from), else the reason it was discarded. Throws when refused.
 * `preview`: the palette-preview flag of the coming build; a cache sealed with another flag, or with none recorded, is discarded.
 * `site`: the SITE_URL identity of the coming build (siteIdentity); likewise, another or none recorded discards the cache. */
export function verifyCache(dir, root, preview = previewEnabled(), site = siteIdentity()) {
  claim(dir, root);
  const odd = ENTRIES.find(([name, want]) => { const k = kind(join(dir, name)); return k !== null && k !== want; });
  let reason = odd ? `${odd[0]} is a ${kind(join(dir, odd[0]))}, not a ${odd[1]}` : null;
  if (!reason) {
    const actual = hashCache(dir);
    let expected;
    try {
      const manifest = JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8'));
      expected = manifest?.files;
      if (!expected || typeof expected !== 'object') throw new Error('no "files" object');
      if (typeof manifest.preview !== 'boolean') reason = `manifest records no palette-preview flag (format version ${manifest.version}, before ${MANIFEST_VERSION})`;
      else if (manifest.preview !== Boolean(preview)) reason = `sealed by a build with PUBLIC_PALETTE_PREVIEW ${manifest.preview ? '' : 'un'}set, this build has it ${preview ? '' : 'un'}set`;
      else if (!(typeof manifest.site === 'string' || manifest.site === null)) reason = `manifest records no SITE_URL (format version ${manifest.version}, before ${MANIFEST_VERSION})`;
      else if (manifest.site !== (site ?? null)) reason = `sealed by a build with SITE_URL ${manifest.site ?? 'unset'}, this build has SITE_URL ${site ?? 'unset'}`;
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
  const dir = astroCacheDir(root); // a PUBLIC_PALETTE_PREVIEW=1 build has its own sibling directory (scripts/lib/astro-cache-dir.mjs)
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

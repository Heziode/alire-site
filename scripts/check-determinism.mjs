// Determinism check (D15), `npm run test:determinism`: two full builds of the SAME commit with two different build
// clocks (BUILT_AT) and two different index sync clocks (INDEX_SYNCED_AT, fixture mode only) must be byte-identical in
// all of dist/ except (a) api/v1/meta.json, where only the values of the single "built_at":"<ISO>" and the single
// "index_synced_at":"<ISO>" members may differ (byte comparison after replacing those values with placeholders, see
// normalizeMeta), and (b) in HTML, the footer's <time data-volatile="synced|built"> elements, normalized strictly by
// tests/support/volatile.mjs (which also rejects any malformed or misplaced volatile marker on every page).
// Declared INPUT timestamps (INPUT_TIMESTAMPS; D15 exception in BUILD-NOTES): times the build READS from upstream
// rather than produces, e.g. the pending snapshot's fetch time. Each is injected into BOTH builds through the
// environment, like BUILT_AT but with the SAME value in A and B, and must appear verbatim, exactly once, where it is
// declared (checkInputTimestamps); everything else is still compared byte for byte, so no build clock can hide in them.
//
// Isolation: nothing in the working checkout is written (not dist/, public/, src/generated/ nor node_modules/).
// Both builds run in a scratch clone at a path that is FIXED per checkout, ${TMPDIR:-/tmp}/alire-site-determinism-<h>/site
// (<h> = first 12 hex of sha256 of the checkout's real path, so two checkouts on one machine do not collide), because
// Astro's island uid hashes the component's absolute source path (both builds share it, so it cancels out).
// Scratch guard (resolveScratch): the checkout and the scratch parent are compared by REAL path, computed BEFORE any
// directory is created (a TMPDIR symlinked into the checkout, or a not-yet-existing TMPDIR inside it, is refused and
// nothing is created), the scratch directory must not be a symlink, and an existing scratch directory is deleted and
// recreated ONLY if it carries the marker file .alire-determinism-scratch as a regular file (not a symlink) with the
// exact expected content (anything else => refuse, exit 2). Deletion (removeScratch) first renames the validated
// directory to a unique sibling name (atomic), validates it AGAIN under that name and only then deletes it, so a
// swap between validation and deletion cannot redirect the deletion. It is left in place afterwards for
// inspection (<scratch>/dist-a = build A, <scratch>/site/dist = build B). Build A is moved OUT of the clone, not to
// site/dist-a: Tailwind's automatic source detection scans every non-gitignored file of the project, so an HTML tree
// left inside the clone would feed extra class candidates into build B's CSS.
//
//   node scripts/check-determinism.mjs                 clean working tree required (exit 2 otherwise)
//   node scripts/check-determinism.mjs --allow-dirty   also replays uncommitted changes into the clone: tracked
//                                                      changes (`git diff --binary HEAD`, staged or not) and
//                                                      untracked non-ignored files; ignored files never are
//   node scripts/check-determinism.mjs --compare-only  re-run only the comparison on the existing scratch builds
//
// Each build gets its own empty Astro cache directory (ALIRE_ASTRO_CACHE_DIR under the scratch dir): two FULL renders, never a page of
// build B restored from build A (D-J44 incremental build; scripts/check-incremental.mjs checks the cache).
// Helpers shared with scripts/check-incremental.mjs: resolveScratch, cloneCheckout, fixtureEnv, files, firstDifference.
// Dependencies: `npm ci --prefer-offline` inside the clone (its own node_modules; a symlink to the checkout's would
// let Vite/Astro write caches into the checkout). ALIRE_INDEX_DIR (default ../.cache/alire-index, resolved against
// the checkout) is passed to the clone as an absolute path and only read.
// Exit: 0 identical modulo the two allowances; 1 differences (summary on stderr); 2 any usage, environment or
// operational error (refused scratch, git/npm failure, filesystem error, missing build output, ...).
import { createHash, randomBytes } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isIsoUtc, normalizeVolatile } from '../tests/support/volatile.mjs';

export const MARKER = '.alire-determinism-scratch';
export const SCRATCH_NAME = 'alire-site-determinism';
export const META = 'api/v1/meta.json';
export const META_PLACEHOLDER = '"built_at":"<BUILT_AT>"';
export const SYNC_PLACEHOLDER = '"index_synced_at":"<INDEX_SYNCED_AT>"';
export const PENDING_JSON = 'api/v1/pending.json';
export const PENDING_PAGE = 'publish/pending.html';
/**
 * Named input timestamps (env name -> pinned value, identical in both builds). PENDING_FETCHED_AT = the instant the
 * pending PR data is fetched (snapshot_at, base of the age bands); it differs from the fixture's own FETCHED_AT so the
 * check also proves the injection reaches the output. Fixture PRs are created 2026-01-01T08:00:00Z => "> 30 d" here.
 */
export const INPUT_TIMESTAMPS = Object.freeze({ PENDING_FETCHED_AT: '2026-02-15T00:00:00Z' });

/**
 * Where PENDING_FETCHED_AT must appear in one build: api/v1/pending.json "snapshot_at" (exactly one member, that value)
 * and the pending page's <time id="pending-snapshot" datetime="..."> (exactly one, that value). `read(rel)` returns
 * the file text or null. Returns a list of problems (empty = OK).
 */
export function checkInputTimestamps(read, value = INPUT_TIMESTAMPS.PENDING_FETCHED_AT, label = '') {
  const problems = [];
  const json = read(PENDING_JSON);
  if (json === null) problems.push(`${label}${PENDING_JSON}: missing`);
  else {
    const keys = json.split('"snapshot_at"').length - 1;
    let root;
    let parsed = false;
    try { root = JSON.parse(json); parsed = true; } catch (e) { problems.push(`${label}${PENDING_JSON}: invalid JSON (${e.message})`); }
    // the ROOT member must exist and carry the injected value (a nested snapshot_at alone does not count)
    const isObj = root !== null && typeof root === 'object' && !Array.isArray(root);
    const hasRoot = isObj && Object.hasOwn(root, 'snapshot_at');
    const at = hasRoot ? root.snapshot_at : undefined;
    if (parsed && (keys !== 1 || !hasRoot || at !== value)) {
      problems.push(`${label}${PENDING_JSON}: expected exactly one "snapshot_at" = PENDING_FETCHED_AT ${value} at the root, found ${keys} key(s), root ${hasRoot ? `value ${JSON.stringify(at)}` : 'member missing'}`);
    }
  }
  const html = read(PENDING_PAGE);
  if (html === null) problems.push(`${label}${PENDING_PAGE}: missing`);
  else {
    const found = [...html.matchAll(/<time id="pending-snapshot" datetime="([^"]*)"(?: title="[^"]*")?(?: data-relative)?>/g)].map((m) => m[1]);
    if (found.length !== 1 || found[0] !== value || html.split('pending-snapshot').length - 1 !== 1) {
      problems.push(`${label}${PENDING_PAGE}: expected exactly one <time id="pending-snapshot" datetime="${value}">, found ${JSON.stringify(found)}`);
    }
  }
  return problems;
}

/** Operational / environment error: always exit 2 (never confused with "builds differ", exit 1). */
export class OperationalError extends Error {}
const fail = (msg) => {
  throw new OperationalError(msg);
};
const log = (m) => console.log(`[determinism] ${m}`);
const git = (cwd, a, opts = {}) => execFileSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, ...opts });

export function isInside(parent, child) {
  const r = relative(parent, child);
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
}

export const markerContent = (realRoot) => `scratch directory of ${join(realRoot, 'scripts/check-determinism.mjs')}; safe to delete\n`;

/** Scratch directory name for a checkout: fixed per checkout, distinct between checkouts (sha256 of the real path). */
export const scratchName = (realRoot) => `${SCRATCH_NAME}-${createHash('sha256').update(realRoot).digest('hex').slice(0, 12)}`;

/** Real path `p` would have once created: realpath of its nearest existing ancestor + the missing components. Creates nothing. */
function prospectiveRealPath(p) {
  const rest = [];
  let cur = resolve(p);
  for (;;) {
    try {
      lstatSync(cur);
      break;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      const up = dirname(cur);
      if (up === cur) throw e;
      rest.unshift(basename(cur));
      cur = up;
    }
  }
  return join(realpathSync(cur), ...rest);
}

/** Refuses unless `dir` is a plain directory holding the marker as a regular file with the exact expected content. */
export function assertMarker(dir, realRoot) {
  const st0 = lstatSync(dir);
  if (st0.isSymbolicLink() || !st0.isDirectory()) fail(`${dir} is not a plain directory (symlink or other): refusing to delete it`);
  const marker = join(dir, MARKER);
  let st;
  try {
    st = lstatSync(marker);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    fail(`${dir} exists but has no ${MARKER} marker: not created by this script, refusing to delete it`);
  }
  if (st.isSymbolicLink() || !st.isFile()) fail(`${marker} is not a regular file (symlink or other): refusing to delete ${dir}`);
  if (readFileSync(marker, 'utf8') !== markerContent(realRoot)) fail(`${marker} does not have the expected content: refusing to delete ${dir}`);
}

/**
 * Deletes a scratch directory already validated by resolveScratch, closing the validation-to-deletion window: it is
 * renamed to a unique sibling (atomic; a symlink swapped in meanwhile is renamed itself, never followed), validated
 * again under the new name, and only then removed. If the second validation fails the directory is renamed back and
 * nothing is deleted.
 */
export function removeScratch(scratch, realRoot) {
  const moved = `${scratch}.deleting-${process.pid}-${randomBytes(4).toString('hex')}`;
  renameSync(scratch, moved);
  try {
    assertMarker(moved, realRoot);
  } catch (e) {
    try {
      renameSync(moved, scratch);
    } catch (e2) {
      fail(`${e.message}; it could not be renamed back from ${moved} (${e2.message}), left as is`);
    }
    throw e;
  }
  rmSync(moved, { recursive: true, force: true });
}

/**
 * Scratch guard; never deletes anything and creates nothing before the checks pass. The overlap check first uses the
 * PROSPECTIVE real path of the scratch parent (nearest existing ancestor resolved, missing components appended), so a
 * not-yet-existing TMPDIR inside the checkout is refused without being created; only then is the parent created and
 * the check repeated on its real path. Refuses if the checkout and the parent (or the scratch dir) contain one
 * another, if any existing component of the scratch path below the parent is a symlink or not a directory, or if an
 * existing scratch dir lacks a valid marker. Returns { root, scratch, exists } with real paths.
 */
export function resolveScratch(root, tmpdir, name) {
  const realRoot = realpathSync(root);
  name ??= scratchName(realRoot);
  const overlap = (parent) => {
    if (isInside(realRoot, parent) || isInside(parent, realRoot)) {
      fail(`scratch parent ${tmpdir} (real path ${parent}) overlaps the checkout ${realRoot}`);
    }
  };
  overlap(prospectiveRealPath(tmpdir));
  mkdirSync(tmpdir, { recursive: true });
  const parent = realpathSync(tmpdir);
  overlap(parent);
  const parts = name.split(/[\\/]+/).filter(Boolean);
  if (parts.length === 0 || parts.some((p) => p === '.' || p === '..')) fail(`invalid scratch name ${JSON.stringify(name)}`);
  let cur = parent;
  let exists = true;
  for (const p of parts) {
    cur = join(cur, p);
    let st;
    try {
      st = lstatSync(cur);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      exists = false;
      break;
    }
    if (st.isSymbolicLink()) fail(`${cur} is a symlink: refusing to use it as (part of) the scratch directory`);
    if (!st.isDirectory()) fail(`${cur} exists and is not a directory: refusing to use it as (part of) the scratch directory`);
  }
  const scratch = join(parent, ...parts);
  if (isInside(realRoot, scratch) || isInside(scratch, realRoot)) fail(`scratch ${scratch} overlaps the checkout ${realRoot}`);
  if (exists) assertMarker(scratch, realRoot);
  return { root: realRoot, scratch, exists };
}

/**
 * Replaces the single `"<key>":"YYYY-MM-DDTHH:MM:SSZ"` member (real UTC instant) by `placeholder`; no other "<key>" text is
 * allowed except the exact substring `also`, which must then appear exactly once (not counted).
 */
function pinMember(text, key, placeholder, also = null) {
  const keyCount = (also ? text.split(also).join('') : text).split(`"${key}"`).length - 1;
  const matches = [...text.matchAll(new RegExp(`"${key}":"(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z)"`, 'g'))];
  if (keyCount !== 1 || matches.length !== 1) {
    throw new Error(`expected exactly one "${key}":"<ISO>" member, found ${matches.length} (and ${keyCount} "${key}" key(s)${also ? ` besides ${also}` : ''})`);
  }
  if (!isIsoUtc(matches[0][1])) throw new Error(`${key} ${matches[0][1]} is not a real UTC instant`);
  const alsoCount = also ? text.split(also).length - 1 : 1;
  if (alsoCount !== 1) throw new Error(`expected exactly one ${also}, found ${alsoCount}`);
  return { text: text.replace(matches[0][0], () => placeholder), at: matches[0][1] };
}

/**
 * meta.json normalizer: requires exactly one `"built_at":"YYYY-MM-DDTHH:MM:SSZ"` and exactly one
 * `"index_synced_at":"YYYY-MM-DDTHH:MM:SSZ"` (compact JSON, real UTC instants; both builds pin the sync, so null is an
 * error here) and no other text with those keys, except `"methods":{"index_synced_at":"marker"` (the pinned sync is
 * always reported as "marker"; any other method is an error); returns the file text with only those two values replaced
 * by placeholders. Throws otherwise.
 */
export const SYNC_METHOD = '"methods":{"index_synced_at":"marker"';
export function normalizeMeta(text) {
  const built = pinMember(text, 'built_at', META_PLACEHOLDER);
  const synced = pinMember(built.text, 'index_synced_at', SYNC_PLACEHOLDER, SYNC_METHOD);
  return { text: synced.text, builtAt: built.at, indexSyncedAt: synced.at };
}

/**
 * Byte-level meta.json comparison modulo the built_at and index_synced_at values; returns a list of problems (empty = OK). Buffers are
 * decoded as latin1 (1 byte = 1 char, lossless), so distinct invalid-UTF-8 bytes never compare equal.
 */
export function compareMeta(a, b) {
  const text = (v) => (Buffer.isBuffer(v) ? v.toString('latin1') : v);
  let na;
  let nb;
  try {
    na = normalizeMeta(text(a));
    nb = normalizeMeta(text(b));
  } catch (e) {
    return [`${META}: ${e.message}`];
  }
  const problems = [];
  if (na.builtAt === nb.builtAt) problems.push(`${META}: built_at is the same in both builds (${na.builtAt}); the clocks did not reach the build`);
  if (na.indexSyncedAt === nb.indexSyncedAt) problems.push(`${META}: index_synced_at is the same in both builds (${na.indexSyncedAt}); the sync clocks did not reach the build`);
  if (na.text !== nb.text) problems.push(`${META}: differs outside the built_at and index_synced_at values; ${firstDifference(na.text, nb.text)}`);
  return problems;
}

export function cloneCheckout(ctx) {
  const { root, scratch, clone, args } = ctx;
  const head = git(root, ['rev-parse', 'HEAD']).trim();
  const dirty = git(root, ['--no-optional-locks', 'status', '--porcelain', '--untracked-files=all']).trim();
  if (dirty && !args.has('--allow-dirty')) {
    fail(`working tree is dirty; commit first, or pass --allow-dirty (npm run test:determinism -- --allow-dirty):\n${dirty}`);
  }
  if (ctx.exists) removeScratch(scratch, root);
  mkdirSync(scratch);
  writeFileSync(join(scratch, MARKER), markerContent(root));
  log(`cloning ${root} @ ${head.slice(0, 12)} into ${clone}`);
  git(scratch, ['clone', '--quiet', '--no-hardlinks', '--no-checkout', root, clone]);
  git(clone, ['checkout', '--quiet', '--detach', head]);
  if (dirty) {
    const patch = git(root, ['diff', '--binary', 'HEAD']);
    if (patch) git(clone, ['apply', '--whitespace=nowarn'], { input: patch });
    const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean);
    for (const f of untracked) {
      mkdirSync(dirname(join(clone, f)), { recursive: true });
      cpSync(join(root, f), join(clone, f));
    }
    log(`--allow-dirty: replayed ${patch ? 'tracked changes' : 'no tracked change'} + ${untracked.length} untracked file(s)`);
  }
}

export function isoPlus(ms) {
  return new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(/\.000Z$/, 'Z');
}

/** The environment of a fixture build of the scratch clone (no network: fixture routes; the index, docs and CI trees read only). */
export function fixtureEnv(root) {
  const indexDir = resolve(root, process.env.ALIRE_INDEX_DIR ?? '../.cache/alire-index');
  if (!existsSync(indexDir)) fail(`ALIRE_INDEX_DIR ${indexDir} does not exist`);
  const docsDir = resolve(root, process.env.ALIRE_DOCS_DIR ?? '../.cache/alire-docs');
  if (!existsSync(docsDir)) fail(`ALIRE_DOCS_DIR ${docsDir} does not exist`);
  // Crate-CI results (read only). Absent is fine (the site degrades to "no CI data" the same way in both builds), but the path is absolute so the scratch clone reads the checkout's copy.
  // CRATE_CI_SYNC=success: both builds read whatever tree is there (no cache is read or written in fixture mode); the check is that they agree.
  const ciDir = resolve(root, process.env.ALIRE_CRATES_CI_DIR ?? '../.cache/alire-crates-ci');
  return { ...INPUT_TIMESTAMPS, ALIRE_INDEX_DIR: indexDir, ALIRE_FETCH_FIXTURE: 'tests/fixtures/external/routes.mts', ALIRE_DOCS_DIR: docsDir, ALIRE_CRATES_CI_DIR: ciDir, CRATE_CI_SYNC: 'success' };
}

function buildBoth(ctx) {
  const { root, clone, scratch, distA, distB } = ctx;
  const run = (cmd, cmdArgs, env = {}) =>
    execFileSync(cmd, cmdArgs, { cwd: clone, env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'inherit'] });
  const env = fixtureEnv(root);
  log('npm ci --prefer-offline');
  run('npm', ['ci', '--prefer-offline', '--no-audit', '--no-fund']);
  // two clocks that differ in every field (day, hour, minute, second); each sync clock is 2 h 2 min 2 s before its build
  // clock (the sync precedes the build), so the two sync clocks also differ in every field. Any page or JSON that carries
  // index_synced_at outside meta.json and the footer then differs between A and B, as built_at does.
  const now = Date.now();
  const clocks = [isoPlus(now), isoPlus(now + ((25 * 60 + 1) * 60 + 1) * 1000)];
  const syncs = clocks.map((c) => isoPlus(Date.parse(c) - ((2 * 60 + 2) * 60 + 2) * 1000));
  const all = [...clocks, ...syncs, ...Object.values(INPUT_TIMESTAMPS)];
  if (new Set(all).size !== all.length) fail(`clocks and input timestamps must all differ: ${all.join(' ')}`);
  for (const [i, clock] of clocks.entries()) {
    log(`build ${'AB'[i]} with BUILT_AT=${clock} INDEX_SYNCED_AT=${syncs[i]}`);
    run('npm', ['run', 'build'], { ...env, BUILT_AT: clock, INDEX_SYNCED_AT: syncs[i], ALIRE_ASTRO_CACHE_DIR: join(scratch, `astro-cache-${'ab'[i]}`) });
    if (i === 0) renameSync(distB, distA);
  }
}

export function files(dir) {
  const acc = [];
  const walk = (d) => {
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) walk(p);
      else acc.push(relative(dir, p));
    }
  };
  walk(dir);
  return acc.sort();
}

export function firstDifference(x, y) {
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  const ctx = (s) => JSON.stringify(s.slice(Math.max(0, i - 60), i + 60));
  return `first difference at char ${i}:\n      A: ${ctx(x)}\n      B: ${ctx(y)}`;
}

/** Compares the two builds; returns the list of differences (empty = OK). Throws OperationalError on missing output. */
function compare({ distA, distB }) {
  for (const d of [distA, distB]) if (!existsSync(join(d, META))) fail(`missing ${join(d, META)} (run without --compare-only first)`);
  const problems = [];
  const fa = files(distA);
  const fb = files(distB);
  const setA = new Set(fa);
  const setB = new Set(fb);
  for (const f of fa) if (!setB.has(f)) problems.push(`${f}: only in build A`);
  for (const f of fb) if (!setA.has(f)) problems.push(`${f}: only in build B`);
  for (const [name, dist] of [['A', distA], ['B', distB]]) {
    const read = (rel) => (existsSync(join(dist, rel)) ? readFileSync(join(dist, rel), 'utf8') : null);
    problems.push(...checkInputTimestamps(read, INPUT_TIMESTAMPS.PENDING_FETCHED_AT, `build ${name}: `));
  }

  let html = 0;
  let footers = 0;
  let volatileDiffs = 0;
  for (const f of fa.filter((x) => setB.has(x))) {
    const x = readFileSync(join(distA, f));
    const y = readFileSync(join(distB, f));
    if (f === META) {
      problems.push(...compareMeta(x, y));
      continue;
    }
    if (f.endsWith('.html')) {
      html++;
      let na;
      let nb;
      try {
        na = normalizeVolatile(x.toString('utf8'));
        nb = normalizeVolatile(y.toString('utf8'));
      } catch (e) {
        problems.push(`${f}: ${e.message}`);
        continue;
      }
      if (na.footer) footers++;
      if (!x.equals(y)) volatileDiffs++;
      if (na.html !== nb.html) problems.push(`${f}: differs outside the footer volatile <time> elements; ${firstDifference(na.html, nb.html)}`);
      continue;
    }
    if (!x.equals(y)) {
      problems.push(`${f}: bytes differ (${x.length} vs ${y.length} bytes); ${firstDifference(x.toString('latin1'), y.toString('latin1'))}`);
    }
  }
  if (footers === 0) problems.push('no HTML page with a footer: the check proves nothing');
  else if (volatileDiffs === 0) problems.push('no HTML page differs at all between the two clocks: the footer times do not carry the build clock, the check proves nothing');

  log(`${fa.length} files in A, ${fb.length} in B; ${html} HTML pages (${footers} with a footer, ${volatileDiffs} differing only in their volatile footer times)`);
  return problems;
}

/** Runs the check; returns the exit code (0 identical, 1 differences, 2 operational error). */
export function main(argv = process.argv.slice(2)) {
  try {
    const args = new Set(argv);
    for (const a of args) if (!['--allow-dirty', '--compare-only'].includes(a)) fail(`unknown argument ${a}`);
    const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const { root, scratch, exists } = resolveScratch(here, process.env.TMPDIR || '/tmp');
    const clone = join(scratch, 'site');
    const ctx = { root, scratch, exists, clone, args, distA: join(scratch, 'dist-a'), distB: join(clone, 'dist') };
    if (!args.has('--compare-only')) {
      cloneCheckout(ctx);
      buildBoth(ctx);
    } else if (!exists) fail(`no scratch build at ${scratch}`);
    const problems = compare(ctx);
    if (problems.length) {
      console.error(`\n[determinism] FAIL: ${problems.length} difference(s) outside ${META} built_at / index_synced_at and the footer volatile <time> elements:`);
      for (const p of problems.slice(0, 20)) console.error(`  - ${p}`);
      if (problems.length > 20) console.error(`  ... and ${problems.length - 20} more`);
      console.error(`  builds kept for inspection: A=${ctx.distA} B=${ctx.distB}`);
      return 1;
    }
    log(`OK: identical except ${META} built_at / index_synced_at and the footer volatile <time> elements; declared input timestamps in place (${Object.keys(INPUT_TIMESTAMPS).join(', ')})`);
    return 0;
  } catch (e) {
    const kind = e instanceof OperationalError ? 'refused' : 'operational error';
    console.error(`check-determinism: ${kind} (exit 2): ${e?.message ?? e}`);
    return 2;
  }
}

const invoked = process.argv[1] && (() => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (invoked) process.exitCode = main();

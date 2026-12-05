// Determinism check (D15), `npm run test:determinism`: two full builds of the SAME commit with two different build
// clocks must be byte-identical in all of dist/ except (a) api/v1/meta.json, where only built_at may differ, and
// (b) in HTML, the footer's <time data-volatile="synced|built"> elements, normalized strictly by
// tests/support/volatile.mjs (which also rejects any malformed or misplaced volatile marker on every page).
//
// Isolation: nothing in the working checkout is written (not dist/, public/, src/generated/ nor node_modules/).
// Both builds run in a scratch clone at a FIXED absolute path, ${TMPDIR:-/tmp}/alire-site-determinism/site, because
// Astro's island uid hashes the component's absolute source path (both builds share it, so it cancels out).
// The scratch directory carries the marker file .alire-determinism-scratch; it is deleted and recreated at the start
// of a run ONLY if that marker is present (any other existing path there => refuse, exit 2). It is left in place
// afterwards for inspection (<scratch>/dist-a = build A, <scratch>/site/dist = build B). Build A is moved OUT of the
// clone, not to site/dist-a: Tailwind's automatic source detection scans every non-gitignored file of the project,
// so an HTML tree left inside the clone would feed extra class candidates into build B's CSS.
//
//   node scripts/check-determinism.mjs                 clean working tree required (exit 2 otherwise)
//   node scripts/check-determinism.mjs --allow-dirty   also replays uncommitted changes into the clone: tracked
//                                                      changes (`git diff --binary HEAD`, staged or not) and
//                                                      untracked non-ignored files; ignored files never are
//   node scripts/check-determinism.mjs --compare-only  re-run only the comparison on the existing scratch builds
//
// Dependencies: `npm ci --prefer-offline` inside the clone (its own node_modules; a symlink to the checkout's would
// let Vite/Astro write caches into the checkout). ALIRE_INDEX_DIR (default ../.cache/alire-index, resolved against
// the checkout) is passed to the clone as an absolute path and only read.
// Exit: 0 identical modulo the two allowances; 1 differences (summary on stderr); 2 usage/environment error.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeVolatile } from '../tests/support/volatile.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scratch = resolve(process.env.TMPDIR || '/tmp', 'alire-site-determinism');
const MARKER = '.alire-determinism-scratch';
const clone = join(scratch, 'site');
const distA = join(scratch, 'dist-a');
const distB = join(clone, 'dist');
const META = 'api/v1/meta.json';

const args = new Set(process.argv.slice(2));
for (const a of args) if (!['--allow-dirty', '--compare-only'].includes(a)) usage(`unknown argument ${a}`);

function usage(msg) {
  console.error(`check-determinism: ${msg}`);
  process.exit(2);
}
const log = (m) => console.log(`[determinism] ${m}`);
const git = (cwd, a, opts = {}) => execFileSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, ...opts });

function isInside(parent, child) {
  const r = relative(parent, child);
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
}

function prepareScratch() {
  if (isInside(root, scratch) || isInside(scratch, root)) usage(`scratch ${scratch} overlaps the checkout ${root}`);
  if (existsSync(scratch)) {
    if (!existsSync(join(scratch, MARKER))) usage(`${scratch} exists but has no ${MARKER} marker: not created by this script, refusing to delete it`);
    rmSync(scratch, { recursive: true, force: true });
  }
  mkdirSync(scratch, { recursive: true });
  writeFileSync(join(scratch, MARKER), `scratch directory of ${join(root, 'scripts/check-determinism.mjs')}; safe to delete\n`);
}

function cloneCheckout() {
  const head = git(root, ['rev-parse', 'HEAD']).trim();
  const dirty = git(root, ['--no-optional-locks', 'status', '--porcelain', '--untracked-files=all']).trim();
  if (dirty && !args.has('--allow-dirty')) {
    usage(`working tree is dirty; commit first, or pass --allow-dirty (npm run test:determinism -- --allow-dirty):\n${dirty}`);
  }
  prepareScratch();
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

function run(cmd, cmdArgs, env = {}) {
  execFileSync(cmd, cmdArgs, { cwd: clone, env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'inherit'] });
}

function isoPlus(ms) {
  return new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(/\.000Z$/, 'Z');
}

function buildBoth() {
  const indexDir = resolve(root, process.env.ALIRE_INDEX_DIR ?? '../.cache/alire-index');
  if (!existsSync(indexDir)) usage(`ALIRE_INDEX_DIR ${indexDir} does not exist`);
  log('npm ci --prefer-offline');
  run('npm', ['ci', '--prefer-offline', '--no-audit', '--no-fund']);
  // two clocks that differ in every field (day, hour, minute, second)
  const now = Date.now();
  const clocks = [isoPlus(now), isoPlus(now + ((25 * 60 + 1) * 60 + 1) * 1000)];
  for (const [i, clock] of clocks.entries()) {
    log(`build ${'AB'[i]} with BUILT_AT=${clock}`);
    run('npm', ['run', 'build'], { BUILT_AT: clock, ALIRE_INDEX_DIR: indexDir });
    if (i === 0) renameSync(distB, distA);
  }
}

function files(dir) {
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

function firstDifference(x, y) {
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  const ctx = (s) => JSON.stringify(s.slice(Math.max(0, i - 60), i + 60));
  return `first difference at char ${i}:\n      A: ${ctx(x)}\n      B: ${ctx(y)}`;
}

function compare() {
  for (const d of [distA, distB]) if (!existsSync(join(d, META))) usage(`missing ${join(d, META)} (run without --compare-only first)`);
  const problems = [];
  const fa = files(distA);
  const fb = files(distB);
  const setA = new Set(fa);
  const setB = new Set(fb);
  for (const f of fa) if (!setB.has(f)) problems.push(`${f}: only in build A`);
  for (const f of fb) if (!setA.has(f)) problems.push(`${f}: only in build B`);

  let html = 0;
  let footers = 0;
  let volatileDiffs = 0;
  for (const f of fa.filter((x) => setB.has(x))) {
    const x = readFileSync(join(distA, f));
    const y = readFileSync(join(distB, f));
    if (f === META) {
      const [ma, mb] = [JSON.parse(x.toString('utf8')), JSON.parse(y.toString('utf8'))];
      if (ma.built_at === mb.built_at) problems.push(`${META}: built_at is the same in both builds (${ma.built_at}); the clocks did not reach the build`);
      const keys = [...new Set([...Object.keys(ma), ...Object.keys(mb)])].filter((k) => k !== 'built_at');
      for (const k of keys) {
        if (JSON.stringify(ma[k]) !== JSON.stringify(mb[k])) problems.push(`${META}: "${k}" differs: ${JSON.stringify(ma[k])} vs ${JSON.stringify(mb[k])}`);
      }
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
  if (problems.length) {
    console.error(`\n[determinism] FAIL: ${problems.length} difference(s) outside ${META} built_at and the footer volatile <time> elements:`);
    for (const p of problems.slice(0, 20)) console.error(`  - ${p}`);
    if (problems.length > 20) console.error(`  ... and ${problems.length - 20} more`);
    console.error(`  builds kept for inspection: A=${distA} B=${distB}`);
    process.exit(1);
  }
  log(`OK: identical except ${META} built_at and the footer volatile <time> elements`);
}

if (!args.has('--compare-only')) {
  cloneCheckout();
  buildBoth();
} else if (!existsSync(join(scratch, MARKER))) usage(`no scratch build at ${scratch}`);
compare();

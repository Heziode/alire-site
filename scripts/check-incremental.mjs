// Incremental build equivalence gate (D-J44), `npm run test:incremental`: a build that restores pages from the Astro incremental
// cache must publish exactly what a clean full build publishes. Fixture mode, in a scratch clone, like scripts/check-determinism.mjs
// (whose scratch guard, clone, fixture environment and helpers it reuses). One Astro cache directory (<scratch>/astro-cache) is kept
// across the incremental builds; every clean build gets a new empty one (no manifest = every page rendered, as `astro build --force`).
//   (a) clean build, empty cache                                   -> dist0
//   (b) incremental build, no input change, other clocks            == dist0 except status.html's two volatile times and meta.json
//       built_at / index_synced_at (D15, D-J45); byte for byte, ONLY those two files may differ (listed); pages must be restored (the
//       cache is used) and status.html must carry (b)'s clocks; the cached copies must be the pre-hook output (no CSP tag): hooks and
//       post-build steps run once per build
//   (f) same inputs except the per-run ones (the pending fetch instant PENDING_FETCHED_AT and the clocks): incremental == clean, and the
//       pending page, status page, pending.json and meta.json show the new values (they are never restored from the cache)
//   (c) one crate's data changes (a fixture manifest)               incremental == clean, byte for byte; that crate's pages re-render,
//       few other keyed pages do
//   (d) global data change: one crate removed, one added that depends on another crate (counts, lists, Used by)   incremental == clean
//   (e) template change (a component of the crate page)            incremental == clean
//   (g) per-crate external inputs, in one build pair: one crate's CI result, one crate's README text, another crate's README gone
//       (rendered -> not found), a new tombstone, the docs degradation notice on        incremental == clean; the affected pages re-render
//   (h) SITE_URL set (badges, which links are external): part of the cache identity   incremental == clean; the whole cache is
//       discarded (nothing restored stale), then a second build with the same SITE_URL restores every keyed page and equals clean
//   (i) one cached page corrupted after (b): the cache guard (scripts/astro-cache.mjs) discards the whole cache (warning in the log,
//       nothing restored) and the output equals the clean build (a)
//   (j) the palette-preview flag is part of the cache identity: unflagged, flagged, unflagged builds sharing ONE cache directory;
//       no preview markup or asset in either unflagged dist, none of its pages restored by the flagged build, the production cache
//       still used afterwards
//   (k) upgrade path of (j): a preview cache left by the code BEFORE the flag was part of the cache identity (unflagged directory,
//       manifest without the flag, preview pages) is discarded by the next unflagged build: no preview markup or asset, nothing
//       restored (`--only-palette` runs (j) and (k) alone)
// Crate-CI results and the docs come from copies in the scratch directory (synthetic CI tree of tests/fixtures/crates-ci/make.mjs for
// zzqa_* crates; the docs cache copied), so (g) can change them; the shared caches are only read.
// Prints the restored / rendered page counts of every build. Exit 0 = all equal, 1 = a difference or a broken expectation,
// 2 = operational error.
//   node scripts/check-incremental.mjs [--allow-dirty]       (clean working tree required otherwise)
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OperationalError, cloneCheckout, files, firstDifference, fixtureEnv, isoPlus, normalizeMeta, resolveScratch, META } from './check-determinism.mjs';
import { STATUS_PAGE, normalizeVolatile } from '../tests/support/volatile.mjs';
import { writeCiFixture, writeResult } from '../tests/fixtures/crates-ci/make.mjs';
import { FIXTURE_SITE_URL } from '../tests/fixtures/external/routes.mts';
import { MANIFEST } from './astro-cache.mjs';
import { astroCacheDir } from './lib/astro-cache-dir.mjs';
import { factsProbe } from './lib/theme-probe.mjs';

const log = (m) => console.log(`[incremental] ${m}`);
const fail = (m) => { throw new OperationalError(m); };
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');
/** Pages of the routes that return a cacheKey (the others always render). */
export const KEYED = /^\/(?:crates\/[^/]+\.html|crates\/[^/]+\/[^/]+\.html|tags\/[^/]+\.html|docs\/.+\.html)$/;

/** Astro's per-page log lines -> { rendered: [path], restored: [path] }. */
export function pageLog(stdout) {
  const rendered = [];
  const restored = [];
  for (const line of strip(stdout).split('\n')) {
    const m = /├─ (\/\S+)\s+\((restored|cached|\+[^)]*)\)/.exec(line);
    if (!m) continue;
    (m[2] === 'restored' || m[2] === 'cached' ? restored : rendered).push(m[1]);
  }
  return { rendered, restored };
}

/** The files that differ byte for byte between two dist trees with the same file list. */
export function changedFiles(a, b) {
  return files(a).filter((f) => existsSync(join(b, f)) && !readFileSync(join(a, f)).equals(readFileSync(join(b, f))));
}
/** Per-run outputs of a build with unchanged inputs (D15, D-J45): everything else must be byte-identical. */
export const PER_RUN = [META, STATUS_PAGE];

/** Differences between two dist trees; `volatile` = compare status.html modulo its two clocks and meta.json modulo its two clocks
 * (every other page byte for byte; normalizeVolatile also rejects a volatile element on any other page). */
export function compareDist(a, b, { volatile = false } = {}) {
  const problems = [];
  const fa = files(a);
  const fb = files(b);
  const sb = new Set(fb);
  const sa = new Set(fa);
  for (const f of fa) if (!sb.has(f)) problems.push(`${f}: only in ${a}`);
  for (const f of fb) if (!sa.has(f)) problems.push(`${f}: only in ${b}`);
  for (const f of fa.filter((x) => sb.has(x))) {
    const x = readFileSync(join(a, f));
    const y = readFileSync(join(b, f));
    if (x.equals(y)) continue;
    if (volatile && f === META) {
      const [na, nb] = [normalizeMeta(x.toString('utf8')), normalizeMeta(y.toString('utf8'))];
      if (na.text !== nb.text) problems.push(`${f}: differs outside built_at / index_synced_at; ${firstDifference(na.text, nb.text)}`);
      continue;
    }
    if (volatile && f.endsWith('.html')) {
      const opts = { status: f === STATUS_PAGE };
      const [na, nb] = [normalizeVolatile(x.toString('utf8'), opts).html, normalizeVolatile(y.toString('utf8'), opts).html];
      if (na !== nb) problems.push(`${f}: differs ${opts.status ? 'outside its two volatile times' : 'byte for byte'}; ${firstDifference(na, nb)}`);
      continue;
    }
    problems.push(`${f}: bytes differ; ${firstDifference(x.toString('latin1'), y.toString('latin1'))}`);
  }
  return problems;
}

/** status.html carries exactly these clocks (it is never restored: a cached copy would have an older build's values). */
function statusClocks(dist, built, synced) {
  const html = readFileSync(join(dist, STATUS_PAGE), 'utf8');
  if (html.includes(`<time datetime="${built}" data-volatile="built">${built}</time>`) && html.includes(`<time datetime="${synced}" data-volatile="synced">${synced}</time>`)) return [];
  return [`${STATUS_PAGE} does not carry this build's clocks ${built} / ${synced}`];
}

/** The cached copies are what the page rendered, before any astro:build:done hook or post-build step. */
function preHookCache(cacheDir) {
  const dir = join(cacheDir, 'dist');
  if (!existsSync(dir)) return { count: 0, problems: [`no cached page under ${dir}`] };
  const html = files(dir).filter((f) => f.endsWith('.html'));
  const problems = [];
  for (const f of html) {
    const t = readFileSync(join(dir, f), 'utf8');
    if (t.includes('data-alire-csp')) problems.push(`cache ${f}: not the pre-hook output (CSP tag present)`);
  }
  if (html.length === 0) problems.push(`no cached page under ${dir}`);
  return { count: html.length, problems };
}

/** Text edit of a file of the scratch clone; the `from` text (a string, or a global RegExp) must occur exactly once (a stale
 *  scenario must fail loudly). */
export function editText(s, rel, from, to) {
  const count = from instanceof RegExp ? (s.match(from) ?? []).length : s.split(from).length - 1;
  if (count !== 1) fail(`scenario edit: ${rel} does not contain exactly one ${from instanceof RegExp ? String(from) : JSON.stringify(from)} (found ${count})`);
  return s.replace(from, () => to);
}
function editClone(clone, rel, from, to) {
  const p = join(clone, rel);
  writeFileSync(p, editText(readFileSync(p, 'utf8'), rel, from, to));
}

export const FIXTURE = 'tests/fixtures/external/routes.mts';
/** The scenario edits (fixture data of the synthetic zzqa_* crates; one crate page component). */
export const EDITS = {
  // (c) one crate's description (zzqa_delta, i = 3). No class-like word in these strings: Tailwind scans this file (not gitignored).
  crate: [FIXTURE, '`Synthetic autocomplete crate ${i}`', '`${i === 3 ? \'Changed autocomplete crate\' : \'Synthetic autocomplete crate\'} ${i}`'],
  // (d) zzqa_kappa removed, zzqa_lambda added (same index i = 9) with a dependency on zzqa_alpha: crate count, lists, tag pages,
  // pagination, the Used by section of zzqa_alpha
  removeAdd: [FIXTURE, "'iota', 'kappa']", "'iota', 'lambda']"],
  depends: [FIXTURE, 'hashes = ["sha512:${\'ab\'.repeat(64)}"]\\n`, SEARCH_PREFIX.slice(0, 2))', 'hashes = ["sha512:${\'ab\'.repeat(64)}"]\\n${name.endsWith(\'lambda\') ? \'[[depends-on]]\\nzzqa_alpha = "*"\\n\' : \'\'}`, SEARCH_PREFIX.slice(0, 2))'],
  // (e) a component of the crate page route only
  // The anchor is the bare `data-facts` attribute (not data-facts-grid), wherever it sits in the tag: the edit adds an attribute
  // next to it, so it does not depend on the tag's other attributes (T2 put data-req after it, which broke a `data-facts>` anchor).
  template: ['src/components/crate/FactsCard.astro', /\bdata-facts(?=[\s>])/g, 'data-facts data-fixture-edit'], // on every crate tab
  // (g) README text of fixture_readme_benign; README of fixture_readme_relative_images no longer served (rendered -> not found)
  readme: [FIXTURE, 'benign: (u) => ({ [u[0]!]: { body: BENIGN_MD } }),', 'benign: (u) => ({ [u[0]!]: { body: `${BENIGN_MD}\\n\\nRevised by the incremental gate.\\n` } }),'],
  readmeGone: [FIXTURE, 'relative_images: (u) => ({ [u[0]!]: { body: RELATIVE_IMAGES_MD } }),', 'relative_images: () => ({}),'],
};
/** (g) crate-CI picks (zzqa_* releases) and the result that changes: zzqa_gamma's only result, stale and failing -> recent success. */
const CI_PICKS = { recent: { name: 'zzqa_beta', version: '1.1.0' }, staleOnly: { name: 'zzqa_gamma', version: '1.2.0' }, none: { name: 'zzqa_epsilon', version: '1.4.0' }, untestedOnly: { name: 'zzqa_zeta', version: '1.5.0' } };
const CI_CHANGE = { crate: 'zzqa_gamma', version: '1.2.0', platform: 'linux', distro: 'ubuntu-24.04', gnat: '14.2.1', status: 'success', lastAttempt: '2026-01-04 10:00:00.123456+00:00' };
const TOMBSTONE = '\n[[tombstone]]\nname = "zzqa_withdrawn"\nremoved_on = 2025-06-01\nreason = "Withdrawn for the incremental gate"\n';

export function main(argv = process.argv.slice(2)) {
  try {
    const args = new Set(argv);
    for (const a of args) if (a !== '--allow-dirty' && a !== '--only-palette') fail(`unknown argument ${a}`);
    const onlyPalette = args.has('--only-palette'); // scenarios (j) and (k) alone (the palette-preview cache identity); the full gate runs everything
    const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const name = `alire-site-incremental-${createHash('sha256').update(realpathSync(here)).digest('hex').slice(0, 12)}`;
    const { root, scratch, exists } = resolveScratch(here, process.env.TMPDIR || '/tmp', name);
    const clone = join(scratch, 'site');
    cloneCheckout({ root, scratch, exists, clone, args });
    const ciDir = join(scratch, 'crates-ci');
    const docsDir = join(scratch, 'docs');
    writeCiFixture(ciDir, CI_PICKS);
    const env = { ...fixtureEnv(root), ALIRE_CRATES_CI_DIR: ciDir, ALIRE_DOCS_DIR: docsDir };
    cpSync(fixtureEnv(root).ALIRE_DOCS_DIR, docsDir, { recursive: true });
    log('npm ci --prefer-offline');
    execFileSync('npm', ['ci', '--prefer-offline', '--no-audit', '--no-fund'], { cwd: clone, stdio: ['ignore', 'ignore', 'inherit'] });

    const cache = join(scratch, 'astro-cache');
    let cleanCaches = 0;
    const base = Date.now();
    const table = [];
    const problems = [];
    // clean = a new empty cache directory; (a) is clean too but fills the shared cache that the incremental builds then use
    // The environment of a build that uses cache directory `cacheDir`: the object the build gets, and the one its cache directory is computed from
    const buildEnvOf = (cacheDir, extra = {}) => ({ ...process.env, PUBLIC_PALETTE_PREVIEW: undefined, ...env, ...extra, ALIRE_ASTRO_CACHE_DIR: cacheDir });
    const build = (label, { clean, clock, extraEnv = {}, seed = false, cacheOf = null }) => {
      const at = isoPlus(base + clock * ((25 * 60 + 1) * 60 + 1) * 1000);
      const synced = isoPlus(Date.parse(at) - ((2 * 60 + 2) * 60 + 2) * 1000);
      if (seed && existsSync(cache)) fail(`${cache} exists before the first build`);
      const cacheDir = cacheOf ?? (clean && !seed ? join(scratch, `astro-cache-clean-${++cleanCaches}`) : cache);
      log(`build ${label}: ${clean ? 'clean (empty cache)' : 'incremental'}, BUILT_AT=${at}`);
      const buildEnv = buildEnvOf(cacheDir, { ...extraEnv, BUILT_AT: at, INDEX_SYNCED_AT: synced });
      const out = execFileSync('npm', ['run', 'build'], { cwd: clone, encoding: 'utf8', maxBuffer: 1 << 28, env: buildEnv, stdio: ['ignore', 'pipe', 'inherit'] });
      const cacheResolved = astroCacheDir(clone, buildEnv); // the directory this build used: the helper astro.config.mjs and astro-cache.mjs use, never a hand-made path
      const pl = pageLog(out);
      const keyed = pl.rendered.filter((p) => KEYED.test(p));
      table.push({ build: label, restored: pl.restored.length, rendered: pl.rendered.length, 'rendered keyed': keyed.length });
      log(`  ${pl.restored.length} restored, ${pl.rendered.length} rendered (${keyed.length} of them keyed: ${keyed.slice(0, 8).join(' ')}${keyed.length > 8 ? ' ...' : ''})`);
      const warning = /\[astro-cache\] WARNING: cache discarded[^\n]*/.exec(out)?.[0];
      if (warning) log(`  ${warning}`);
      if (!/^(?:[ik]-|h-incremental$)/.test(label) && warning) problems.push(`${label}: the cache guard discarded the cache`);
      if (clean && pl.restored.length > 0) problems.push(`${label}: a clean build restored ${pl.restored.length} page(s)`);
      if (pl.rendered.length + pl.restored.length === 0) fail(`${label}: no page line in the astro log (log format changed?)`);
      const dist = join(scratch, `dist-${label}`);
      renameSync(join(clone, 'dist'), dist); // out of the clone: Tailwind must not scan a built tree in the next build
      return { dist, at, synced, cacheDir: cacheResolved, ...pl, keyed, discarded: Boolean(warning) };
    };
    const expect = (cond, msg) => { if (!cond) problems.push(msg); };
    const same = (label, a, b, opts) => { const d = compareDist(a, b, opts); for (const p of d.slice(0, 15)) problems.push(`${label}: ${p}`); if (d.length > 15) problems.push(`${label}: ... and ${d.length - 15} more`); return d.length === 0; };

    // (j) the palette-preview flag (PUBLIC_PALETTE_PREVIEW=1) is part of the cache identity: an unflagged build, a flagged build and an
    // unflagged build again, all sharing ONE ALIRE_ASTRO_CACHE_DIR, must never leak preview markup into a production build, and the
    // production cache must stay usable (scripts/lib/astro-cache-dir.mjs: a preview build has its own sibling cache directory).
    const MARK = /data-palette-select|assets\/palettes\.css|assets\/palette-preview\.js/;
    const withMark = (dist) => files(dist).filter((f) => f.endsWith('.html') && MARK.test(readFileSync(join(dist, f), 'utf8')));
    const preview = { PUBLIC_PALETTE_PREVIEW: '1' };
    const noPreview = (tag, label, d) => {
      const bad = withMark(d.dist);
      expect(bad.length === 0, `${tag} ${label} (same cache dir): preview markup in ${bad.length} page(s), e.g. ${bad.slice(0, 3).join(' ')}`);
      expect(!existsSync(join(d.dist, 'assets/palettes.css')) && !existsSync(join(d.dist, 'assets/palette-preview.js')), `${tag} ${label} ships preview assets`);
    };
    const scenarioJ = () => {
      const pcache = join(scratch, 'astro-cache-palette');
      // the order of the review finding: flagged first (fills the cache), then unflagged, same cache directory
      const jp = build('j-preview', { clean: true, clock: 9, cacheOf: pcache, extraEnv: preview });
      const j1 = build('j-prod', { clean: false, clock: 10, cacheOf: pcache });
      const j2 = build('j-prod-again', { clean: false, clock: 11, cacheOf: pcache });
      const jq = build('j-preview-again', { clean: false, clock: 12, cacheOf: pcache, extraEnv: preview });
      expect(withMark(jp.dist).length > 0 && existsSync(join(jp.dist, 'assets/palettes.css')), '(j) the flagged build carries no preview markup (the scenario proves nothing)');
      noPreview('(j)', 'unflagged build after a flagged one', j1);
      noPreview('(j)', 'second unflagged build', j2);
      expect(j1.restored.length === 0, `(j) the unflagged build restored ${j1.restored.length} page(s) cached by the flagged build`);
      expect(j2.restored.length > 0 && j2.keyed.length === 0, `(j) the production cache is not used by the next unflagged build: ${j2.restored.length} restored, ${j2.keyed.length} keyed rendered`);
      same('(j) unflagged, twice', j1.dist, j2.dist, { volatile: true });
      expect(jq.restored.length > 0 && withMark(jq.dist).length > 0, `(j) the preview cache is not used by the next flagged build, or its pages lost the markup: ${jq.restored.length} restored, ${withMark(jq.dist).length} with markup`);
    };
    // (k) the upgrade path of (j): a cache filled by a flagged build of the code BEFORE the flag was part of the cache identity sat in
    // the unflagged directory, sealed by a manifest that does not record the flag. Simulated: a flagged build, then its cache
    // directory moved to the unflagged name and its manifest rewritten in the old format (version 1, files only; same hashes, so the
    // integrity check alone passes). The next unflagged build must discard it (scripts/astro-cache.mjs: no recorded flag).
    const scenarioK = () => {
      const kcache = join(scratch, 'astro-cache-upgrade');
      const kp = build('k-preview', { clean: true, clock: 13, cacheOf: kcache, extraEnv: preview });
      expect(withMark(kp.dist).length > 0, '(k) the flagged build carries no preview markup (the scenario proves nothing)');
      // the directory k-prod reads: astroCacheDir with k-prod's own environment (a theme or demo suffix included)
      const kUnflagged = astroCacheDir(clone, buildEnvOf(kcache));
      const written = kp.cacheDir; // where the flagged build sealed its cache
      if (!existsSync(join(written, MANIFEST))) fail(`(k) no sealed cache after the flagged build (${written})`);
      if (written !== kUnflagged) { if (existsSync(kUnflagged)) fail(`(k) ${kUnflagged} exists`); renameSync(written, kUnflagged); }
      const { files: sealed } = JSON.parse(readFileSync(join(kUnflagged, MANIFEST), 'utf8'));
      writeFileSync(join(kUnflagged, MANIFEST), JSON.stringify({ version: 1, files: sealed }) + '\n');
      if (withMark(join(kUnflagged, 'dist')).length === 0) fail('(k) the simulated pre-fix cache holds no preview page');
      const k1 = build('k-prod', { clean: false, clock: 14, cacheOf: kcache });
      noPreview('(k)', 'unflagged build on a pre-fix preview cache', k1);
      expect(k1.restored.length === 0, `(k) the unflagged build restored ${k1.restored.length} page(s) from a pre-fix preview cache`);
      expect(k1.discarded, '(k) the log does not show the pre-fix preview cache was discarded');
    };
    const finish = () => {
      console.table(table);
      if (problems.length) {
        console.error(`\n[incremental] FAIL: ${problems.length} problem(s):`);
        for (const p of problems) console.error(`  - ${p}`);
        console.error(`  builds kept for inspection under ${scratch}`);
        return 1;
      }
      log('OK: every incremental build equals the clean build of the same input');
      return 0;
    };
    if (onlyPalette) { scenarioJ(); scenarioK(); return finish(); } // fast red/green for (j) and (k) alone: --only-palette

    // (a), (b)
    const a = build('a', { clean: true, clock: 0, seed: true });
    const b = build('b', { clean: false, clock: 1 });
    expect(b.restored.length > 0 && b.keyed.length === 0, `(b) no change: expected every keyed page restored, got ${b.restored.length} restored and ${b.keyed.length} keyed rendered`);
    same('(b) vs (a)', a.dist, b.dist, { volatile: true });
    const changed = changedFiles(a.dist, b.dist);
    log(`  files that differ from (a): ${changed.join(' ') || 'none'}`);
    for (const f of changed) expect(PER_RUN.includes(f), `(b) ${f} differs from (a) although no input changed (only ${PER_RUN.join(', ')} may)`);
    for (const f of PER_RUN) expect(changed.includes(f), `(b) ${f} does not differ from (a): it does not carry the build clock`);
    problems.push(...statusClocks(b.dist, b.at, b.synced).map((p) => `(b) ${p}`));
    const hook = preHookCache(b.cacheDir);
    problems.push(...hook.problems.slice(0, 5));
    log(`  cache: ${hook.count} cached page(s), all pre-hook: ${hook.problems.length === 0}`);

    // (i) a corrupted cache entry is never published: truncate one cached page, rebuild the same input with the cache
    const victim = join(b.cacheDir, 'dist/crates/zzqa_alpha.html');
    if (!existsSync(victim)) fail(`(i) no cached copy ${victim}`);
    writeFileSync(victim, readFileSync(victim, 'utf8').slice(0, 200));
    const i = build('i-corrupted', { clean: false, clock: 6 });
    expect(i.discarded, '(i) the log does not show the cache was discarded');
    expect(i.restored.length === 0, `(i) ${i.restored.length} page(s) restored from a corrupted cache`);
    same('(i) vs (a)', a.dist, i.dist, { volatile: true });

    // (f) per-run inputs only: a scheduled run on unchanged data
    const fetched = '2026-02-16T03:04:05Z';
    if (fetched === env.PENDING_FETCHED_AT) fail('(f) needs a fetch instant other than the fixture default');
    const f = build('f-incremental', { clean: false, clock: 5, extraEnv: { PENDING_FETCHED_AT: fetched } });
    const fc = build('f-clean', { clean: true, clock: 5, extraEnv: { PENDING_FETCHED_AT: fetched } });
    same('(f) incremental vs clean', f.dist, fc.dist);
    const text = (rel) => readFileSync(join(f.dist, rel), 'utf8');
    expect(text('publish/pending.html').includes(`id="pending-snapshot" datetime="${fetched}"`), '(f) publish/pending.html does not show the new fetch instant');
    expect(text('status.html').includes(`datetime="${fetched}"`), '(f) status.html does not show the new fetch instant');
    expect(JSON.parse(text('api/v1/pending.json')).snapshot_at === fetched, '(f) api/v1/pending.json snapshot_at is not the new fetch instant');
    expect(JSON.parse(text('api/v1/meta.json')).built_at === f.at, '(f) api/v1/meta.json built_at is not this build\'s');
    for (const p of ['/publish/pending.html', '/status.html', '/index.html', '/install.html']) expect(f.rendered.includes(p), `(f) ${p} was not re-rendered`);
    problems.push(...statusClocks(f.dist, f.at, f.synced).map((p) => `(f) ${p}`));

    // (c)
    editClone(clone, ...EDITS.crate);
    const c = build('c-incremental', { clean: false, clock: 2 });
    const cc = build('c-clean', { clean: true, clock: 2 });
    same('(c) incremental vs clean', c.dist, cc.dist);
    for (const p of ['/crates/zzqa_delta.html', '/crates/zzqa_delta/1.3.0.html', ...['versions', 'dependencies', 'dependents'].map((t) => `/crates/zzqa_delta/${t}.html`)]) expect(c.rendered.includes(p), `(c) ${p} was not re-rendered`);
    // the other crates' tab pages are restored, except a Dependencies tab that prints zzqa_delta's description (src/lib/crate-view.ts)
    const otherTabs = c.keyed.filter((p) => /^\/crates\/[^/]+\/(versions|dependents)\.html$/.test(p) && !p.startsWith('/crates/zzqa_delta/'));
    expect(otherTabs.length === 0, `(c) tab pages of other crates re-rendered: ${otherTabs.join(' ')}`);
    log(`  (c) keyed pages re-rendered: ${c.keyed.join(' ')}`);
    expect(c.keyed.length <= 25, `(c) one crate changed but ${c.keyed.length} keyed pages re-rendered (generated data in the route hash again?)`);

    // (d)
    editClone(clone, ...EDITS.removeAdd);
    editClone(clone, ...EDITS.depends);
    const d = build('d-incremental', { clean: false, clock: 3 });
    const dc = build('d-clean', { clean: true, clock: 3 });
    same('(d) incremental vs clean', d.dist, dc.dist);
    expect(!existsSync(join(d.dist, 'crates/zzqa_kappa.html')) && existsSync(join(d.dist, 'crates/zzqa_lambda.html')), '(d) zzqa_kappa not removed or zzqa_lambda not added');
    expect(d.rendered.includes('/crates/zzqa_alpha.html'), '(d) zzqa_alpha (new dependent) was not re-rendered');
    // a change in ANOTHER crate (zzqa_lambda now depends on zzqa_alpha) reaches zzqa_alpha's Dependents tab and every tab's count
    for (const t of ['dependents', 'versions', 'dependencies']) expect(d.rendered.includes(`/crates/zzqa_alpha/${t}.html`), `(d) /crates/zzqa_alpha/${t}.html (new dependent) was not re-rendered`);
    expect(readFileSync(join(d.dist, 'crates/zzqa_alpha/dependents.html'), 'utf8').includes('zzqa_lambda.html'), '(d) zzqa_lambda is not listed on zzqa_alpha\'s Dependents tab');
    log(`  (d) keyed pages re-rendered: ${d.keyed.length}`);

    // (g)
    const docsPages = a.rendered.filter((p) => /^\/docs\/.+\.html$/.test(p));
    if (docsPages.length === 0) fail('(g) no docs page in build (a)');
    writeResult(ciDir, CI_CHANGE);
    editClone(clone, ...EDITS.readme);
    editClone(clone, ...EDITS.readmeGone);
    appendFileSync(join(clone, 'config/tombstones.toml'), TOMBSTONE);
    writeFileSync(join(docsDir, 'degraded.json'), JSON.stringify({ at: '2026-01-03T00:00:00Z', reason: 'refresh failed in the incremental gate' }));
    const g = build('g-incremental', { clean: false, clock: 7 });
    const gc = build('g-clean', { clean: true, clock: 7 });
    same('(g) incremental vs clean', g.dist, gc.dist);
    for (const p of ['/crates/zzqa_gamma.html', '/crates/zzqa_gamma/1.2.0.html', '/crates/fixture_readme_benign.html', '/crates/fixture_readme_relative_images.html', '/crates/zzqa_withdrawn.html', ...docsPages]) expect(g.rendered.includes(p), `(g) ${p} was not re-rendered`);
    const gtext = (rel) => readFileSync(join(g.dist, rel), 'utf8');
    expect(gtext('crates/fixture_readme_benign.html').includes('Revised by the incremental gate.'), '(g) the README change did not reach fixture_readme_benign');
    const gone = 'crates/fixture_readme_relative_images.html';
    expect(gtext(gone) !== readFileSync(join(a.dist, gone), 'utf8'), `(g) ${gone} did not change (its README was not rendered before?)`);
    expect(gtext(docsPages[0].slice(1)).includes('refresh failed in the incremental gate'), `(g) the docs degradation notice is not on ${docsPages[0]}`);
    expect(g.keyed.length <= docsPages.length + 25, `(g) ${g.keyed.length} keyed pages re-rendered for a few crates and the docs`);

    // (e)
    // The template is the one the SELECTED theme renders its crate facts with (theme.ts `probe.facts`; the socle's FactsCard by default).
    // The assertion below is what proves it: the edit must reach the built crate pages, so a template no page renders fails here.
    const probe = factsProbe(clone, process.env.ALIRE_THEME || '00-base');
    log(`  (e) probe template: ${probe}`);
    const [, probeFrom, probeTo] = EDITS.template;
    editClone(clone, probe, probeFrom, probeTo);
    const e = build('e-incremental', { clean: false, clock: 4 });
    const ec = build('e-clean', { clean: true, clock: 4 });
    same('(e) incremental vs clean', e.dist, ec.dist);
    for (const f of ['crates/zzqa_alpha.html', 'crates/zzqa_alpha/dependents.html']) expect(e.rendered.includes(`/${f}`) && readFileSync(join(e.dist, f), 'utf8').includes('data-fixture-edit'), `(e) the template change did not reach ${f}`);

    // (h) the public URL is part of the cache identity (scripts/astro-cache.mjs; it decides the badges and which absolute links are
    // external on every page, and is in no page cacheKey): unset -> set discards the whole cache, nothing is restored stale; the
    // next build with the same SITE_URL uses the cache again (404.html is never cached)
    const h = build('h-incremental', { clean: false, clock: 8, extraEnv: { SITE_URL: FIXTURE_SITE_URL } });
    const hc = build('h-clean', { clean: true, clock: 8, extraEnv: { SITE_URL: FIXTURE_SITE_URL } });
    same('(h) incremental vs clean', h.dist, hc.dist);
    expect(h.rendered.includes('/crates/zzqa_alpha.html') && readFileSync(join(h.dist, 'crates/zzqa_alpha.html'), 'utf8').includes(encodeURIComponent(FIXTURE_SITE_URL)), '(h) the badges of SITE_URL did not reach zzqa_alpha');
    expect(h.restored.length === 0 && h.discarded, `(h) a SITE_URL change restored ${h.restored.length} page(s) (cache discarded: ${h.discarded})`);
    const h2 = build('h-again', { clean: false, clock: 8, extraEnv: { SITE_URL: FIXTURE_SITE_URL } });
    expect(h2.restored.length > 0 && h2.keyed.length === 0 && !h2.discarded, `(h) the cache is not used by the next build with the same SITE_URL: ${h2.restored.length} restored, ${h2.keyed.length} keyed rendered`);
    same('(h) same SITE_URL again vs clean', h2.dist, hc.dist);

    scenarioJ();
    scenarioK();
    return finish();
  } catch (e) {
    const kind = e instanceof OperationalError ? 'refused' : 'operational error';
    console.error(`check-incremental: ${kind} (exit 2): ${e?.stack ?? e}`);
    return 2;
  }
}

const invoked = process.argv[1] && (() => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
})();
if (invoked) process.exitCode = main();

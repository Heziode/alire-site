// Data pipeline: alire-index TOML -> src/generated/*.json + public/api/v1/** + public/badges/**.
// Astro pages import only src/generated JSON.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readIndex } from './lib/manifest.mts';
import { applyReleaseDates, buildCrates } from './lib/model.mts';
import { crateFreshness, git as runGit, indexSyncOverride, readIndexGit, readIndexSync } from './lib/git.mts';
import { readHistory } from './lib/history.mts';
import { buildReleases, releasesFeed, releasesJson } from './lib/releases.mts';
import { buildLicenseGraph } from './lib/license-tree.mts';
import { buildTombstones, readTombstoneOverrides } from './lib/tombstones.mts';
import { buildOutputs, toJson } from './lib/emit.mts';
import { homeFacts, parseCollections, type Collection } from './lib/home.mts';
import { exploreData } from './lib/explore.mts';
import { EXPLORE_TOPICS } from '../src/lib/explore-config.ts';
import { loadExternal, pendingFetchClock } from './lib/external.mts';
import { httpFetcher, fixtureFetcher, type Fetcher } from './lib/fetch.mts';
import { ReadmeCache, fixtureRawFetcher, httpRawFetcher, type RawFetcher } from './lib/readme.mts';
import { createHash } from 'node:crypto';
import { maskAttr } from './lib/diff-view.mts';
import { emailHits } from './lib/emails.mts';
import { buildReadmes, loadReadmeConfig, readmeCandidates } from './lib/readme-build.mts';
import { RenderPool } from './lib/readme-render.mts';
import { CACHE_FILE, SYNC_OUTCOME_ENV, ciOutputs, loadCrateCi } from './lib/crate-ci.mts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cloneDir = resolve(root, process.env.ALIRE_INDEX_DIR ?? '../.cache/alire-index');

// Build time. BUILT_AT (RFC 3339) pins it for reproducible runs and tests. Like every wall-clock value
// (index_synced_at too, pinned by INDEX_SYNCED_AT in fixture builds only) it is written to api/v1/meta.json and to src/generated/freshness.json,
// which only /status.html reads, for its two <time data-volatile> elements (D15, D-J45). Other pages, JSON, badges, CSS and JS never carry it.
const builtAt = process.env.BUILT_AT ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(builtAt) || Number.isNaN(Date.parse(builtAt))) {
  throw new Error(`BUILT_AT must be RFC 3339 UTC with seconds (YYYY-MM-DDTHH:MM:SSZ), got ${JSON.stringify(builtAt)}`);
}

// ALIRE_FETCH_FIXTURE=<module with a default route table> replaces the network (tests, determinism, fixture site).
const fixture = process.env.ALIRE_FETCH_FIXTURE;
const fixtureMod = fixture ? await import(pathToFileURL(resolve(root, fixture)).href) : null;
// Fixture builds add the synthetic crates of the README scenarios, of the search autocomplete tests and of the license display tests and of the layout overflow test (a fixed set, independent of what the live index holds).
const manifests = [...readIndex(join(cloneDir, 'index')), ...(fixtureMod?.readmeManifests?.() ?? []), ...(fixtureMod?.searchManifests?.() ?? []), ...(fixtureMod?.licenseManifests?.() ?? []), ...(fixtureMod?.layoutManifests?.() ?? [])];
const crates = buildCrates(manifests);

const git = readIndexGit(cloneDir);
const prefixOf = new Map(manifests.map((m) => [m.crate, m.prefix]));
for (const c of crates) {
  const f = crateFreshness(cloneDir, git, c.name, prefixOf.get(c.name)!);
  c.last_modified = f.last_modified;
  c.freshness = f.freshness;
}

const history = readHistory(cloneDir, git.shallow);
applyReleaseDates(crates, history.adds);
const tombstones = buildTombstones(history, new Set(crates.map((c) => c.name)), readTombstoneOverrides(join(root, 'config/tombstones.toml')));

// Home page: generated facts + the editable curated collections (data/collections.toml). A bad entry is a warning and is
// skipped (scripts/lib/home.mts parseCollections); a missing file means no collections section.
const collectionsFile = resolve(root, process.env.ALIRE_COLLECTIONS_FILE ?? 'data/collections.toml');
let collections: Collection[] = [];
if (existsSync(collectionsFile)) {
  const parsed = parseCollections(readFileSync(collectionsFile, 'utf8'), new Map(crates.map((c) => [c.name, c.description])));
  for (const w of parsed.warnings) console.warn(`build-data: collections: ${w}`);
  collections = parsed.collections;
} else {
  console.warn(`build-data: collections: ${collectionsFile} not found, no collections shown`);
}
const home = homeFacts(crates, git, collections);
// Lot F4: the Explore pages (SPARK, Embedded), computed from the same records; "recent" counts back from the index commit, not the build.
const explore = exploreData(crates, git, EXPLORE_TOPICS);

// INDEX_SYNCED_AT pins it in fixture builds only (determinism A/B); see indexSyncOverride.
const sync = indexSyncOverride({ fixture: fixtureMod !== null, env: process.env.INDEX_SYNCED_AT }) ?? readIndexSync(cloneDir);
let generatorCommit: string | null = null;
try { generatorCommit = runGit(root, ['rev-parse', 'HEAD']); } catch { /* not a git checkout: unknown, never invented */ }
// External data (alr releases, pending PRs). Fetched BEFORE the output wipe below; the cache lives outside every output
// dir. ALIRE_FETCH_FIXTURE=<module with a default route table> replaces the network (tests, determinism, fixture
// site) and disables the cache. GH_TOKEN is optional (rate limit only); the build works unauthenticated.
const fetcher: Fetcher = fixtureMod ? fixtureFetcher(fixtureMod.default) : httpFetcher;
const cacheDir = fixture ? null : resolve(root, process.env.ALIRE_CACHE_DIR ?? '../.cache/external');
// The pending fetch instant is an INPUT (snapshot_at, age bands): wall clock when live, pinned in fixture mode.
const fetchClock = pendingFetchClock({ fixture: fixtureMod !== null, env: process.env.PENDING_FETCHED_AT, fixtureFetchedAt: fixtureMod?.FETCHED_AT });
// Crate-CI results: the synced results branch (scripts/sync-crates-ci.sh) -> else the last good copy -> else none. Never fails the
// build: every skipped entry is a warning (the first CI_WARN_LIMIT are printed, the rest counted), every degradation is published.
// The tree is used only when CRATE_CI_SYNC=success (the outcome of this build's sync step, set by build.yml); unset = cache or none.
const ciDir = resolve(root, process.env.ALIRE_CRATES_CI_DIR ?? '../.cache/alire-crates-ci');
const ciWarnings: string[] = [];
const ciLoad = loadCrateCi({ dir: ciDir, syncOutcome: process.env[SYNC_OUTCOME_ENV], cachePath: cacheDir && join(cacheDir, CACHE_FILE), warn: (m) => ciWarnings.push(m) });
const CI_WARN_LIMIT = 20;
for (const m of ciWarnings.slice(0, CI_WARN_LIMIT)) console.warn(`build-data: ${m}`);
if (ciWarnings.length > CI_WARN_LIMIT) console.warn(`build-data: crate-ci: ... and ${ciWarnings.length - CI_WARN_LIMIT} more warning(s) (${ciLoad.skipped} entries skipped in total)`);
const ext = await loadExternal({ fetcher, token: process.env.GH_TOKEN || undefined, cacheDir, fetchClock, crateCi: { source: ciLoad.source, reason: ciLoad.reason, snapshotAt: ciLoad.snapshot?.snapshot_at ?? null } });

// README at the pinned commit (increment 4). Runs in this step (no separate job yet), with no token and no secret: public raw files,
// read-only. Live builds fetch only the entries missing from the cache (../.cache/external/readme/<crate>/<commit>, raw bytes +
// sha256), at most README_FETCH_MAX crates per build (default 300), one request per README_FETCH_DELAY_MS (default 1000); every
// build re-sanitizes everything it holds. Fixture builds never touch the network: the fixture module supplies the responses.
const readmeConfig = loadReadmeConfig(join(root, 'config/thresholds.toml'));
const intEnv = (name: string, dflt: number): number => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return dflt;
  if (!/^\d+$/.test(raw)) throw new Error(`${name} must be a non-negative integer, got ${JSON.stringify(raw)}`);
  return Number(raw);
};
let readmeRaw = fixtureRawFetcher({});
let readmeScenarios: Record<string, string> | null = null;
if (fixtureMod?.readmeFixture) {
  const fx = fixtureMod.readmeFixture(readmeCandidates(crates));
  readmeRaw = fixtureRawFetcher(fx.routes);
  readmeScenarios = fx.scenarios;
}
// "Copy as Markdown" (P5): the raw README of each markdown entry is published as public/readme-md/<crate>/<commit>.md (see below).
// Bodies that were fetched in this build are remembered by sha256; the ones served from the cache are read back from it.
const fetchedBodies = new Map<string, Uint8Array>();
const baseRaw: RawFetcher = fixtureMod ? readmeRaw : httpRawFetcher;
const recordingRaw: RawFetcher = async (url, cap) => {
  const r = await baseRaw(url, cap);
  if (r.status === 200) fetchedBodies.set(createHash('sha256').update(r.body).digest('hex'), r.body);
  return r;
};
const readmeWarnings: string[] = [];
const readmePool = new RenderPool();
let readme;
try {
  readme = await buildReadmes({
    crates, config: readmeConfig, cache: cacheDir ? new ReadmeCache(cacheDir) : null,
    rawFetch: recordingRaw,
    maxFetch: fixtureMod ? Number.MAX_SAFE_INTEGER : intEnv('README_FETCH_MAX', 300),
    delayMs: fixtureMod ? 0 : intEnv('README_FETCH_DELAY_MS', 1000),
    pool: readmePool, warn: (m) => readmeWarnings.push(m),
  });
} finally {
  await readmePool.close();
}
const README_WARN_LIMIT = 30;
for (const m of readmeWarnings.slice(0, README_WARN_LIMIT)) console.warn(`build-data: readme: ${m}`);
if (readmeWarnings.length > README_WARN_LIMIT) console.warn(`build-data: readme: ... and ${readmeWarnings.length - README_WARN_LIMIT} more warning(s)`);

const out = buildOutputs(crates, git, {
  tombstones,
  meta: { builtAt, indexSyncedAt: sync.at, indexSyncedMethod: sync.method, generatorCommit, lastMatchingCheckAt: null, degraded: ext.degraded },
});

// Releases: pages (src/generated/releases.json), /api/v1/releases.json and /feeds/releases.xml, all from the same records.
const releases = buildReleases(manifests, history.adds);
out.api.set('releases.json', releasesJson(releases));
const ci = ciOutputs(ciLoad, crates, toJson);
for (const [k, v] of ci.api) out.api.set(k, v);
if (ci.dropped > 0) console.warn(`build-data: crate-ci: ${ci.dropped} result(s) belong to releases that are not in the index and are not published`);
// Lot F3: the declared-licence graph (one resolved edge per dependency of every release), expanded into trees by the pages.
const licenseT0 = performance.now();
const licenseGraph = buildLicenseGraph(manifests, new Set(tombstones.map((t) => t.name)));
console.log(`build-data: license graph: ${Object.keys(licenseGraph.releases).length} releases resolved in ${Math.round(performance.now() - licenseT0)} ms`);
const feed = releasesFeed(releases);
if (feed.skippedUndated > 0) console.warn(`build-data: ${feed.skippedUndated} release(s) without a known date are not in feeds/releases.xml (older than the index history window)`);

const gen = join(root, 'src/generated');
// Transition (D-J28): builds before it published README image copies under public/readme-assets/, which is git-ignored no more. A copy
// left in a working tree or a CI cache would be deployed WITHOUT the headers that used to sandbox it (those rules are gone), so it is
// removed here, and lint:dist refuses a dist that still has one. Safe to delete this line once no checkout predates D-J28.
rmSync(join(root, 'public/readme-assets'), { recursive: true, force: true });
for (const d of [gen, join(root, 'public/api'), join(root, 'public/badges'), join(root, 'public/feeds'), join(root, 'public/readme-md')]) rmSync(d, { recursive: true, force: true });

function write(base: string, files: Map<string, string>) {
  for (const [rel, content] of files) {
    const p = join(base, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content);
  }
}
write(join(root, 'public/api/v1'), out.api);
write(join(root, 'public/badges'), out.badges);
write(join(root, 'public/badges'), out.stateBadges);
write(join(root, 'public/feeds'), new Map([['releases.xml', feed.xml]]));
if (ext.pending.raw !== null) write(join(root, 'public/api/v1'), new Map([['pending.json', ext.pending.raw]]));
mkdirSync(gen, { recursive: true });
writeFileSync(join(gen, 'index.json'), toJson(out.indexJson));
writeFileSync(join(gen, 'stats.json'), toJson(out.statsJson));
writeFileSync(join(gen, 'home.json'), toJson(home));
writeFileSync(join(gen, 'explore.json'), toJson(explore));
writeFileSync(join(gen, 'crates.json'), toJson(crates));
writeFileSync(join(gen, 'dependents.json'), toJson(out.dependentsJson));
writeFileSync(join(gen, 'releases.json'), toJson(releases));
writeFileSync(join(gen, 'license-graph.json'), toJson(licenseGraph));
writeFileSync(join(gen, 'tombstones.json'), toJson(out.tombstonesJson));
writeFileSync(join(gen, 'ci.json'), toJson(ci.pages));
writeFileSync(join(gen, 'ci-meta.json'), toJson(ci.meta));
writeFileSync(join(gen, 'freshness.json'), toJson({ built_at: builtAt, index_synced_at: sync.at }));
writeFileSync(join(gen, 'install.json'), toJson(ext.install));
writeFileSync(join(gen, 'pending.json'), toJson({ snapshot: ext.pending.snapshot, status: ext.pending.status, checked_at: ext.pending.checked_at, stale: ext.pending.stale }));
// README: one file per crate (src/generated/readme/<crate>.json: commit -> rendered entry), and the per-crate status for the
// pages and for the ops summary. No wall-clock value in either (the cache's fetched_at stays in the cache).
for (const [crate, entries] of readme.pages) {
  mkdirSync(join(gen, 'readme'), { recursive: true });
  writeFileSync(join(gen, 'readme', `${crate}.json`), toJson(entries));
}
// Raw README copies, only for entries whose bytes we can prove are the rendered ones (sha256 of the entry). Every address is
// masked with the shared detector (same rule as <title>/<meta>): the copied text must not leak what the page obfuscates.
const readmeMd: Record<string, string[]> = {};
{
  const rawCache = cacheDir ? new ReadmeCache(cacheDir) : null;
  for (const [crate, entries] of readme.pages) {
    for (const [commit, e] of Object.entries(entries)) {
      if (e.kind !== 'markdown') continue;
      let raw: Uint8Array | undefined = fetchedBodies.get(e.sha256);
      if (!raw && rawCache) { const r = rawCache.read(crate, commit); if (r.state === 'ok' && r.raw) raw = r.raw; }
      if (!raw || createHash('sha256').update(raw).digest('hex') !== e.sha256) continue;
      const text = maskAttr(new TextDecoder('utf-8').decode(raw).replace(/^\uFEFF/, ''));
      // Fail closed: the dist gate's detector (emailHits: inline tags stripped, entities decoded) must find nothing left, else no copy at all.
      const left = emailHits(text);
      if (left.length > 0) { console.warn(`build-data: readme: ${crate}@${commit.slice(0, 12)}: raw Markdown copy not published (an address survives masking)`); continue; }
      write(join(root, 'public/readme-md', crate), new Map([[`${commit}.md`, text]]));
      (readmeMd[crate] ??= []).push(commit);
    }
  }
  for (const k of Object.keys(readmeMd)) readmeMd[k]!.sort();
}
writeFileSync(join(gen, 'readme-md.json'), toJson(readmeMd));
writeFileSync(join(gen, 'readme-status.json'), toJson({
  render: readmeConfig.render, link_only: readmeConfig.linkOnly, counts: readme.counts, unknown_languages: readme.unknownLanguages, crates: readme.status,
  ...(readmeScenarios ? { fixture_scenarios: readmeScenarios } : {}),
}));
// degraded.json: for the ops alert job (reads it after the build). Not under public/: `since` may carry the build time.
writeFileSync(join(gen, 'degraded.json'), toJson({ degraded: ext.degraded }));
for (const d of ext.degraded) console.warn(`build-data: DEGRADED ${d.feature}: ${d.reason} (since ${d.since})`);
console.log(`build-data: crate-ci ${ci.meta.source} snapshot ${ci.meta.snapshot_at ?? 'none'}, ${Object.keys(ci.pages.crates).length} crates with results`);
console.log(`build-data: readme ${readme.counts.rendered} rendered, ${Object.entries(readme.counts).filter(([k, n]) => k !== 'rendered' && n > 0).map(([k, n]) => `${n} ${k}`).join(', ') || 'no other status'}; ${readme.requests} request(s), ${readme.purged.length} cache entr${readme.purged.length === 1 ? 'y' : 'ies'} deleted`);
const unknownLangs = Object.entries(readme.unknownLanguages);
console.log(`build-data: readme code languages without grammar (blocks left plain; also in src/generated/readme-status.json): ${unknownLangs.map(([id, n]) => `${id}=${n}`).join(' ') || 'none'}`);
console.log(`build-data: ${crates.length} crates, ${tombstones.length} tombstones, ${manifests.length} manifests, index ${git.commit.slice(0, 8)} (${git.branch}), built_at ${builtAt}, index_synced_at ${sync.at} (${sync.method})`);

// Crate-CI results: parser and loader for the `results` branch of alire-project/alire-crates-ci (format: docs/data-model.md
// "Crate-CI results"). Read-only. Tolerant by construction: an entry that is unknown, malformed or impossible is SKIPPED with
// a warning (never a crash, never silently); a missing or unusable tree degrades to the last good copy, then to "none".
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isIsoSeconds } from '../../src/lib/dates.ts';
import { CI_CAVEAT, CI_MENTION, isCiStatus, isStale, STALE_AFTER_DAYS, type CiCell, type CiStatus } from '../../src/lib/ci.ts';
import { validRunUrl } from '../../src/lib/ci-links.ts';

/** One test result: a (crate, version, GNAT, OS, distro) combination. `at` is null only for `untested`. */
/** `runUrl` (H-B, option b): the `run_url` key of the result file when it is a run page of alire-crates-ci (validRunUrl), else absent. */
export interface CiRecord { crate: string; version: string; gnat: string; platform: string; distro: string; status: CiStatus; at: string | null; runUrl?: string }
export interface CiSnapshot { snapshot_at: string; records: CiRecord[] }
export type CiSource = 'sync' | 'cache' | 'none';

/**
 * `<dir>/.alire-ci-snapshot-at`: line 1 = committer date of the results branch head (RFC 3339 UTC seconds), line 2 (optional) = that head's
 * commit id. scripts/sync-crates-ci.sh removes it before syncing and writes it last. It DATES the tree; it does not say whether the sync of
 * THIS build succeeded (a marker that could not be removed survives a failed sync): that is SYNC_OUTCOME_ENV.
 */
export const SNAPSHOT_MARKER = '.alire-ci-snapshot-at';
export const CACHE_FILE = 'crate-ci.json';

/**
 * The outcome of the sync step of THIS build, passed explicitly to the build: `.github/workflows/build.yml` sets it to the sync step's
 * `steps.<id>.outcome` (success | failure | cancelled | skipped). Only `success` lets the tree be used; unset (a build with no sync step,
 * e.g. a local `npm run build`) or anything else = the last good copy, else none.
 */
export const SYNC_OUTCOME_ENV = 'CRATE_CI_SYNC';

/** null when the reported outcome lets the tree be used; else why not. The value is echoed only when it is a plain word (it ends up in published reasons). */
export function syncOutcomeProblem(outcome: string | undefined): string | null {
  if (outcome === 'success') return null;
  if (outcome === undefined || outcome === '') return `no sync outcome for this build (${SYNC_OUTCOME_ENV} is not set: no sync step ran before it)`;
  return /^[a-z]{1,20}$/.test(outcome) ? `the sync step of this build did not succeed (${SYNC_OUTCOME_ENV}=${outcome})` : `${SYNC_OUTCOME_ENV} is not a sync outcome`;
}

/**
 * Top-level `key: scalar` lines of a result file. Log lines live inside list items (`- '...'`) and are indented, so only a
 * line starting in column 0 with `key:` counts; the first occurrence of a key wins; one level of quotes is removed.
 */
export function parseFields(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*):(?: (.*))?$/.exec(line);
    if (!m || Object.hasOwn(out, m[1]!)) continue;
    let v = (m[2] ?? '').trimEnd();
    if (v.length >= 2 && (v[0] === "'" || v[0] === '"') && v.endsWith(v[0])) v = v.slice(1, -1);
    out[m[1]!] = v;
  }
  return out;
}

/** `2026-03-09 01:18:55.961164+00:00` -> `2026-03-09T01:18:55Z` (fraction dropped); null for anything else, impossible dates and non-UTC offsets included. */
export function parseAttemptDate(v: string | undefined): string | null {
  const m = v === undefined ? null : /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?:\.\d+)?\+00:00$/.exec(v);
  if (!m) return null;
  const iso = `${m[1]}T${m[2]}Z`;
  return isIsoSeconds(iso) ? iso : null;
}

export type ParsedEntry = { record: CiRecord } | { skip: string };

/**
 * `rel` = path under status/ split on '/': [prefix, crate, version, platform, distro, gnat=<v>, <crate>-<version>.yaml].
 * The path is the key; the file must agree with it. `snapshotAt` rejects results dated after the snapshot itself.
 */
export function parseEntry(rel: readonly string[], text: string, snapshotAt: string): ParsedEntry {
  const where = rel.join('/');
  if (rel.length !== 7) return { skip: `${where}: unexpected path depth ${rel.length} (expected 7)` };
  const [, crate, version, platform, distro, gnatDir, file] = rel as [string, string, string, string, string, string, string];
  if (!gnatDir.startsWith('gnat=') || gnatDir.length === 5) return { skip: `${where}: directory "${gnatDir}" is not gnat=<version>` };
  const gnat = gnatDir.slice(5);
  if (file !== `${crate}-${version}.yaml`) return { skip: `${where}: file name is not ${crate}-${version}.yaml` };
  const f = parseFields(text);
  for (const [key, want] of [['crate', crate], ['version', version], ['platform', platform], ['distro', distro], ['gnat', gnat]] as const) {
    if (f[key] !== want) return { skip: `${where}: ${key} "${f[key] ?? '(missing)'}" disagrees with the path ("${want}")` };
  }
  const status = f.status;
  if (!isCiStatus(status)) return { skip: `${where}: unknown status ${JSON.stringify(status ?? null)}` };
  const runUrl = validRunUrl(f.run_url);
  if (status === 'untested') return { record: { crate, version, gnat, platform, distro, status, at: null, ...(runUrl ? { runUrl } : {}) } };
  const at = parseAttemptDate(f.last_attempt);
  if (at === null) return { skip: `${where}: last_attempt ${JSON.stringify(f.last_attempt ?? null)} is missing or not a valid UTC date` };
  if (at > snapshotAt) return { skip: `${where}: last_attempt ${at} is after the snapshot ${snapshotAt}` };
  return { record: { crate, version, gnat, platform, distro, status, at, ...(runUrl ? { runUrl } : {}) } };
}

function walk(dir: string, prefix: string[], out: string[][], warn: (m: string) => void) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch (e) {
    warn(`crate-ci: cannot read directory ${prefix.join('/') || '.'}: ${(e as Error).message}`);
    return;
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const e of entries) {
    if (e.isDirectory()) walk(join(dir, e.name), [...prefix, e.name], out, warn);
    else if (e.isFile() && e.name.endsWith('.yaml')) out.push([...prefix, e.name]);
    else if (e.isFile() && e.name.endsWith('.yaml.log')) continue; // the raw log of a result: deliberately not read (large, may hold addresses)
    else warn(`crate-ci: skipped ${[...prefix, e.name].join('/')}: not a result file`);
  }
}

/** Reads every result under `<dir>/status`. Returns the records plus the number of skipped entries; each skip is reported through `warn`. */
export function readResults(dir: string, snapshotAt: string, warn: (m: string) => void): { records: CiRecord[]; skipped: number } {
  const files: string[][] = [];
  const warnings: string[] = [];
  walk(join(dir, 'status'), [], files, (m) => warnings.push(m));
  const records: CiRecord[] = [];
  let skipped = warnings.length;
  for (const m of warnings) warn(m);
  const seen = new Set<string>();
  for (const rel of files) {
    let text: string;
    try { text = readFileSync(join(dir, 'status', ...rel), 'utf8'); } catch (e) {
      skipped++; warn(`crate-ci: skipped ${rel.join('/')}: unreadable (${(e as Error).message})`); continue;
    }
    const p = parseEntry(rel, text, snapshotAt);
    if ('skip' in p) { skipped++; warn(`crate-ci: skipped ${p.skip}`); continue; }
    const r = p.record;
    const key = [r.crate, r.version, r.gnat, r.platform, r.distro].join('\u0000');
    if (seen.has(key)) { skipped++; warn(`crate-ci: skipped duplicate ${rel.join('/')}`); continue; }
    seen.add(key);
    records.push(r);
  }
  return { records, skipped };
}

// ---- last-good cache (compact; under the shared external cache dir, outside every output dir) ----
/** The optional 8th element is the run URL (H-B), present only when the record has one. */
type CacheRow = [string, string, string, string, string, CiStatus, string | null] | [string, string, string, string, string, CiStatus, string | null, string];

export function serializeCache(s: CiSnapshot): string {
  const rows: CacheRow[] = s.records.map((r) => (r.runUrl
    ? [r.crate, r.version, r.gnat, r.platform, r.distro, r.status, r.at, r.runUrl]
    : [r.crate, r.version, r.gnat, r.platform, r.distro, r.status, r.at]));
  return JSON.stringify({ snapshot_at: s.snapshot_at, rows }) + '\n';
}

/** Total: null on anything that is not exactly the shape serializeCache writes (a bad row invalidates the whole copy: it is a cache, not data). */
export function parseCache(raw: string): CiSnapshot | null {
  try {
    const j: unknown = JSON.parse(raw);
    if (j === null || typeof j !== 'object' || Array.isArray(j)) return null;
    const { snapshot_at, rows } = j as { snapshot_at?: unknown; rows?: unknown };
    if (!isIsoSeconds(snapshot_at) || !Array.isArray(rows)) return null;
    const records: CiRecord[] = [];
    for (const row of rows) {
      if (!Array.isArray(row) || (row.length !== 7 && row.length !== 8)) return null;
      const [crate, version, gnat, platform, distro, status, at, runUrl] = row as unknown[];
      if (![crate, version, gnat, platform, distro].every((x) => typeof x === 'string' && x !== '') || !isCiStatus(status)) return null;
      if (status === 'untested' ? at !== null : !isIsoSeconds(at) || at > snapshot_at) return null;
      if (row.length === 8 && validRunUrl(runUrl) === null) return null;
      records.push({ crate, version, gnat, platform, distro, status, at, ...(row.length === 8 ? { runUrl: runUrl as string } : {}) } as CiRecord);
    }
    return { snapshot_at, records };
  } catch { return null; }
}

function writeAtomic(p: string, text: string) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(`${p}.tmp`, text);
  renameSync(`${p}.tmp`, p);
}

/** null when the tree is at the commit the marker names; else why it is not (the marker and the tree describe different commits). */
export function treeMismatch(dir: string, sha: string): string | null {
  if (!/^[0-9a-f]{40,64}$/.test(sha)) return `snapshot marker ${SNAPSHOT_MARKER} names an invalid commit id`;
  let head: string;
  try { head = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch {
    return `snapshot marker ${SNAPSHOT_MARKER} names a commit but the tree is not a readable git checkout`;
  }
  return head === sha ? null : `snapshot marker ${SNAPSHOT_MARKER} names commit ${sha.slice(0, 12)} but the tree is at ${head.slice(0, 12)}`;
}

export interface CiLoad {
  snapshot: CiSnapshot | null;
  source: CiSource;
  /** why the live tree was not used (null when source = sync) */
  reason: string | null;
  skipped: number;
}

/**
 * Policy (like install / pending): the synced tree -> else the last good cached copy (dated: its snapshot_at) -> else none.
 * The tree is used ONLY when the sync of this build reported success (`syncOutcome` = the value of SYNC_OUTCOME_ENV, checked first,
 * before the tree is even looked at). It is also unusable when it is absent, has no valid snapshot marker, has a marker naming another
 * commit than its HEAD, has no status/ directory, or yields no record while entries were skipped (a format change must not look like
 * "no results"). Never throws: any failure is a reason + warnings.
 * `dir` null = no synced tree (tests); `cachePath` null = no cache read or write (fixture builds).
 */
export function loadCrateCi(o: { dir: string | null; syncOutcome: string | undefined; cachePath: string | null; warn?: (m: string) => void }): CiLoad {
  const warn = o.warn ?? (() => {});
  let reason: string | null;
  let skipped = 0;
  try {
    reason = syncOutcomeProblem(o.syncOutcome);
    if (reason !== null) { /* not synced by this build: never read the tree */ }
    else if (o.dir === null || !existsSync(o.dir)) reason = 'no synced results tree';
    else if (!existsSync(join(o.dir, 'status'))) reason = 'the synced tree has no status/ directory';
    else {
      const [marker = null, sha] = existsSync(join(o.dir, SNAPSHOT_MARKER)) ? readFileSync(join(o.dir, SNAPSHOT_MARKER), 'utf8').split('\n').map((l) => l.trim()) : [];
      const mismatch = isIsoSeconds(marker) && sha ? treeMismatch(o.dir, sha) : null;
      if (!isIsoSeconds(marker)) reason = `snapshot date marker ${SNAPSHOT_MARKER} is missing or not an RFC 3339 UTC instant (a sync that failed or was interrupted leaves none)`;
      else if (mismatch) reason = mismatch;
      else {
        const { records, skipped: n } = readResults(o.dir, marker, warn);
        skipped = n;
        if (records.length === 0 && n > 0) reason = `none of the ${n} entries could be parsed`;
        else {
          const snapshot: CiSnapshot = { snapshot_at: marker, records };
          if (o.cachePath) {
            try { writeAtomic(o.cachePath, serializeCache(snapshot)); } catch (e) { warn(`crate-ci: WARNING last-good copy could NOT be written (${(e as Error).message})`); }
          }
          return { snapshot, source: 'sync', reason: null, skipped };
        }
      }
    }
  } catch (e) {
    reason = `unexpected error reading the results tree: ${(e as Error).message}`;
  }
  if (o.cachePath && existsSync(o.cachePath)) {
    let cached: CiSnapshot | null = null;
    try { cached = parseCache(readFileSync(o.cachePath, 'utf8')); } catch { cached = null; }
    if (cached) return { snapshot: cached, source: 'cache', reason, skipped };
    reason += '; the last-good copy is unreadable or invalid';
  }
  return { snapshot: null, source: 'none', reason, skipped };
}

// ---- model for pages and JSON ----
export interface CiIndexed {
  /** crate -> version -> cells (sorted GNAT asc, OS, distro) */
  crates: Map<string, Map<string, CiCell[]>>;
  /** records of releases that are not in the index at build time (dropped, counted) */
  dropped: number;
}

/** Keeps only releases present in the index (`live`: crate -> versions) and groups them. */
export function indexRecords(records: readonly CiRecord[], live: ReadonlyMap<string, ReadonlySet<string>>): CiIndexed {
  const crates = new Map<string, Map<string, CiCell[]>>();
  let dropped = 0;
  for (const r of records) {
    if (!live.get(r.crate)?.has(r.version)) { dropped++; continue; }
    let byVer = crates.get(r.crate);
    if (!byVer) crates.set(r.crate, (byVer = new Map()));
    let cells = byVer.get(r.version);
    if (!cells) byVer.set(r.version, (cells = []));
    cells.push(r.runUrl ? [r.gnat, r.platform, r.distro, r.status, r.at, r.runUrl] : [r.gnat, r.platform, r.distro, r.status, r.at]);
  }
  const key = (c: CiCell) => `${c[1]}\u0000${c[2]}\u0000${c[0]}`;
  for (const byVer of crates.values()) for (const cells of byVer.values()) cells.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return { crates, dropped };
}

// ---- outputs ----
export const CI_SCHEMA_VERSION = '1.0';
export const CI_NOTICE = `${CI_MENTION} ${CI_CAVEAT}`;

export interface CiOutputs {
  /** path under api/v1/ -> content (ci.json, ci/<crate>.json) */
  api: Map<string, string>;
  /** src/generated/ci.json: crate -> version -> compact cells (the pages' input) */
  pages: { snapshot_at: string | null; crates: Record<string, Record<string, CiCell[]>> };
  /** src/generated/ci-meta.json: small, read by /status.html */
  meta: { snapshot_at: string | null; source: CiSource };
  dropped: number;
}

/** JSON first: every file is a pure function of (snapshot, index); nothing here reads a clock. */
export function ciOutputs(load: CiLoad, crates: readonly { name: string; versions: readonly { version: string }[] }[], toJson: (v: unknown) => string): CiOutputs {
  const snap = load.snapshot;
  const live = new Map(crates.map((c) => [c.name, new Set(c.versions.map((v) => v.version))]));
  const idx = snap ? indexRecords(snap.records, live) : { crates: new Map<string, Map<string, CiCell[]>>(), dropped: 0 };
  const api = new Map<string, string>();
  const pages: CiOutputs['pages']['crates'] = {};
  let releases = 0;
  let results = 0;
  for (const c of crates) {
    const byVer = idx.crates.get(c.name);
    if (!byVer || !snap) continue;
    const rels = c.versions.filter((v) => byVer.has(v.version)).map((v) => ({
      version: v.version,
      results: byVer.get(v.version)!.map((x) => ({ gnat: x[0], os: x[1], distro: x[2], status: x[3], tested_at: x[4], stale: isStale(x[4], snap.snapshot_at) })),
    }));
    pages[c.name] = Object.fromEntries(rels.map((r) => [r.version, byVer.get(r.version)!]));
    releases += rels.length;
    results += rels.reduce((n, r) => n + r.results.length, 0);
    api.set(`ci/${c.name}.json`, toJson({ schema_version: CI_SCHEMA_VERSION, crate: c.name, snapshot_at: snap.snapshot_at, stale_after_days: STALE_AFTER_DAYS, notice: CI_NOTICE, releases: rels }));
  }
  const snapshot_at = snap ? snap.snapshot_at : null;
  api.set('ci.json', toJson({
    schema_version: CI_SCHEMA_VERSION, source: load.source, snapshot_at, stale_after_days: STALE_AFTER_DAYS, notice: CI_NOTICE,
    crates_with_results: Object.keys(pages).length, releases_with_results: releases, results,
  }));
  return { api, pages: { snapshot_at, crates: pages }, meta: { snapshot_at, source: load.source }, dropped: idx.dropped };
}

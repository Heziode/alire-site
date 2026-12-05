// External build-time data: alr releases (install page) and the pending-PR snapshot. Policy (doc 11 S6): live fetch ->
// else last good cached copy (dated, under the shared cache dir, outside every output dir) -> else an explicit
// "unavailable" state. Every degradation is recorded in degraded.json (feature, reason, since) for the ops alert job.
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { join } from 'node:path';
import type { Fetcher } from './fetch.mts';
import { loadInstall, type InstallData } from './install.mts';
import { isoSeconds, refreshPending, type PendingSource, type Snapshot } from './pending.mts';
import { staleAt } from '../../src/lib/pending.ts';
import { isIsoSeconds } from '../../src/lib/dates.ts';

export interface Degraded { feature: 'install' | 'pending' | 'crate-ci' | 'degraded-state'; reason: string; since: string }
/** What the crate-CI loader (scripts/lib/crate-ci.mts loadCrateCi) reported: anything but 'sync' is a degradation. */
export interface CrateCiState { source: 'sync' | 'cache' | 'none'; reason: string | null; snapshotAt: string | null }

/** The degradation entry for a crate-CI state, or null when the data is the synced tree. */
export function crateCiDegradation(s: CrateCiState): { reason: string } | null {
  if (s.source === 'sync') return null;
  const why = s.reason ?? 'unknown reason';
  return { reason: s.source === 'cache' ? `results branch unavailable (${why}); showing the last good copy from ${s.snapshotAt}` : `results branch unavailable (${why}); no earlier copy, pages show no CI data` };
}
export interface PendingData {
  snapshot: Snapshot | null;
  raw: string | null;
  status: { ok: boolean; source: PendingSource };
  /** fetch-attempt instant (an input, like snapshot_at; = snapshot_at for a live snapshot) */
  checked_at: string;
  /** snapshot older than 6 h at the fetch attempt (only possible for a cached / deployed fallback) */
  stale: boolean;
}
export interface External {
  install: InstallData;
  pending: PendingData;
  degraded: Degraded[];
}

const readOpt = (p: string): string | null => (existsSync(p) ? readFileSync(p, 'utf8') : null);
function writeAtomic(p: string, text: string) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(`${p}.tmp`, text);
  renameSync(`${p}.tmp`, p);
}

/** The one shared instant check (src/lib/dates.ts), re-exported for the existing callers and tests. */
export { isIsoSeconds };

/**
 * degraded-state.json: a plain object whose every value is a real RFC 3339 UTC instant with seconds; anything else = null.
 * Total: any exception while validating is "corrupt" too, so no malformed input can escape the recovery path.
 */
export function parseState(raw: string): Record<string, string> | null {
  try {
    const j: unknown = JSON.parse(raw);
    if (j === null || typeof j !== 'object' || Array.isArray(j)) return null;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(j)) {
      if (!isIsoSeconds(v)) return null;
      out[k] = v;
    }
    return out;
  } catch { return null; }
}

/** The filesystem operations on degraded-state.json and its backups (injectable to test their failure). */
export interface StateFs {
  /** create `p` with `data`; must fail with code EEXIST if `p` exists (never overwrites) */
  createExclusive(p: string, data: Buffer): void;
  unlink(p: string): void;
  /** replace `p` with `text` atomically */
  writeAtomic(p: string, text: string): void;
  read(p: string): Buffer;
}
const realStateFs: StateFs = {
  createExclusive: (p, data) => writeFileSync(p, data, { flag: 'wx' }),
  unlink: (p) => unlinkSync(p),
  writeAtomic,
  read: (p) => readFileSync(p),
};

/**
 * Moves a corrupt file aside WITHOUT ever overwriting an earlier backup: the bytes go to the first free name among
 * `<base>`, `<base>-2`, `<base>-3`, ... (exclusive create, so a race cannot clobber), then the original is removed.
 * Returns the backup path, or an error message if the move did not complete: no backup could be made, or the original
 * could not be removed (the backup then stays as an extra copy). On error the original is left in place, untouched.
 */
export function moveAside(path: string, base: string, bytes: Buffer, fs: Pick<StateFs, 'createExclusive' | 'unlink'> = realStateFs): { aside: string } | { error: string } {
  for (let n = 1; n <= 1000; n++) {
    const aside = n === 1 ? base : `${base}-${n}`;
    try {
      fs.createExclusive(aside, bytes);
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code === 'EEXIST') continue;
      // A partial backup (e.g. ENOSPC mid-write) is left as is: deleting by name could remove someone else's file.
      return { error: `cannot create ${aside}: ${(e as Error)?.message ?? String(e)}` };
    }
    try { fs.unlink(path); } catch (e) {
      return { error: `copied to ${aside} but cannot remove the original: ${(e as Error)?.message ?? String(e)}` };
    }
    return { aside };
  }
  return { error: `no free backup name for ${base} (1000 taken)` };
}

/**
 * The clock source of the pending fetch. Live builds: the wall clock (the real fetch instant). Fixture builds
 * (ALIRE_FETCH_FIXTURE): pinned, because the responses are canned: PENDING_FETCHED_AT if set (check-determinism
 * declares it, like BUILT_AT), else the fixture module's FETCHED_AT. Pinning a live fetch is refused (it would publish
 * a fetch time that is not one); a fixture without a pinned instant, or a malformed one, is refused too.
 */
export function pendingFetchClock(o: { fixture: boolean; env: string | undefined; fixtureFetchedAt: unknown }): () => Date {
  if (!o.fixture) {
    if (o.env !== undefined) throw new Error('PENDING_FETCHED_AT is only accepted with ALIRE_FETCH_FIXTURE (a live fetch is dated by the wall clock)');
    return () => new Date();
  }
  const pinned = o.env ?? o.fixtureFetchedAt;
  if (!isIsoSeconds(pinned)) {
    throw new Error(`fixture fetch instant must be RFC 3339 UTC with seconds (PENDING_FETCHED_AT or the fixture's FETCHED_AT), got ${JSON.stringify(pinned)}`);
  }
  return () => new Date(Date.parse(pinned));
}

/**
 * cacheDir null = no cache read or write (fixture builds). `fetchClock` is the injectable clock source of the pending
 * fetch: it is read ONCE, before the first upstream fetch, and that instant is an input of the build (snapshot_at of a live
 * snapshot, the base of every age band, the "checked" time, the cache's `fetched_at`). The build clock is not an input here: no
 * cache file, `since` or `as_of` carries it; fixture / determinism builds pin fetchClock. `since` of a degradation = when it
 * STARTED: the fetch instant of the first build that saw it, kept in degraded-state.json (cache dir) while it persists and
 * forgotten by the first build that no longer sees it. Without a cache dir (fixture builds) it is the fetch instant.
 */
export async function loadExternal(o: { fetcher: Fetcher; token?: string; cacheDir: string | null; fetchClock: () => Date; stateFs?: Partial<StateFs>; crateCi?: CrateCiState }): Promise<External> {
  const { fetcher, token, cacheDir, fetchClock } = o;
  const degraded: Degraded[] = [];
  const sfs: StateFs = { ...realStateFs, ...o.stateFs };
  const fetchedAt = fetchClock();
  const observedAt = isoSeconds(fetchedAt);
  const iPath = cacheDir && join(cacheDir, 'alr-releases.json');
  const pPath = cacheDir && join(cacheDir, 'pending.json');
  const sPath = cacheDir && join(cacheDir, 'degraded-state.json');
  let prev: Record<string, string> = {};
  /** false when the state file could not be read, or was corrupt and could not be moved aside: it is kept in place (never lost) and not rewritten this build */
  let writeState = true;
  let sbytes: Buffer | null = null;
  if (sPath && existsSync(sPath)) {
    try { sbytes = sfs.read(sPath); } catch (e) {
      // Unreadable (permissions, a directory, ...): it cannot be validated nor backed up, so it is left alone.
      writeState = false;
      console.warn(`external: WARNING degradation state file could NOT be read (${(e as Error)?.message ?? String(e)}); left in place at ${sPath}, not rewritten; "since" values restart at ${observedAt}`);
      degraded.push({ feature: 'degraded-state', reason: 'degradation state file was unreadable; since values restarted', since: observedAt });
    }
  }
  if (sPath && sbytes !== null) {
    // All-or-nothing: a state file that is not exactly {key: RFC 3339 UTC seconds, ...} is corrupt. It is moved aside (kept for
    // inspection, never overwriting an earlier backup), the build goes on (a corrupt cache must not block the site) and the
    // loss is published as a degradation. If it cannot be moved aside, it stays where it is, untouched.
    const parsed = parseState(sbytes.toString('utf8'));
    if (parsed) prev = parsed;
    else {
      const moved = moveAside(sPath, `${sPath}.corrupt-${observedAt}`, sbytes, sfs);
      if ('aside' in moved) {
        console.warn(`external: WARNING degradation state file was corrupt; moved to ${moved.aside}; "since" values restart at ${observedAt}`);
      } else {
        writeState = false;
        console.warn(`external: WARNING degradation state file was corrupt and could NOT be moved aside (${moved.error}); left in place at ${sPath}, not rewritten; "since" values restart at ${observedAt}`);
      }
      degraded.push({ feature: 'degraded-state', reason: 'degradation state file was corrupt; since values restarted', since: observedAt });
    }
  }
  const seen: Record<string, string> = {};
  const since = (key: string) => (seen[key] = prev[key] ?? observedAt);

  let icache = null;
  const iraw = iPath ? readOpt(iPath) : null;
  if (iraw !== null) { try { icache = JSON.parse(iraw); } catch { icache = null; } }
  const inst = await loadInstall({ fetcher, token, fetchedAt: observedAt, cache: icache });
  if (inst.slim && iPath) writeAtomic(iPath, JSON.stringify({ fetched_at: observedAt, releases: inst.slim }) + '\n');
  if (inst.reason) degraded.push({ feature: 'install', reason: `releases API unavailable: ${inst.reason}; state ${inst.data.status}`, since: since('install:outage') });
  for (const d of inst.dropped) degraded.push({ feature: 'install', reason: `dropped ${d.release}/${d.asset}: ${d.reason}`, since: since(`install:dropped:${d.release}/${d.asset}`) });

  const res = await refreshPending({ fetcher, token, fetchedAt, cachedRaw: pPath ? readOpt(pPath) : null });
  if (res.source === 'api' && pPath) writeAtomic(pPath, res.raw!);
  if (res.reason) degraded.push({ feature: 'pending', reason: `${res.reason}; source ${res.source}`, since: since('pending:outage') });
  const ci = o.crateCi ? crateCiDegradation(o.crateCi) : null;
  if (ci) degraded.push({ feature: 'crate-ci', reason: ci.reason, since: since('crate-ci:outage') });
  if (sPath && writeState) {
    // Non-fatal: no I/O on the state file may stop the build. A failed write only means the next build cannot keep the
    // current since values; that is warned about and published, like a corrupt file.
    try {
      sfs.writeAtomic(sPath, JSON.stringify(Object.fromEntries(Object.entries(seen).sort(([a], [b]) => (a < b ? -1 : 1)))) + '\n');
    } catch (e) {
      const msg = (e as Error)?.message ?? String(e);
      console.warn(`external: WARNING degradation state file could NOT be written (${msg}); the next build restarts "since" values`);
      degraded.push({ feature: 'degraded-state', reason: `degradation state file could not be written: ${msg}; since values will restart`, since: observedAt });
    }
  }
  const stale = res.snapshot !== null && staleAt(res.snapshot.snapshot_at, res.checkedAt);
  return {
    install: inst.data,
    pending: { snapshot: res.snapshot, raw: res.raw, status: { ok: res.source === 'api', source: res.source }, checked_at: res.checkedAt, stale },
    degraded,
  };
}

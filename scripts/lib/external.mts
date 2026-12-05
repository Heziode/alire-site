// External build-time data: alr releases (install page) and the pending-PR snapshot. Policy (doc 11 S6): live fetch ->
// else last good cached copy (dated, under the shared cache dir, outside every output dir) -> else an explicit
// "unavailable" state. Every degradation is recorded in degraded.json (feature, reason, since) for the ops alert job.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { join } from 'node:path';
import type { Fetcher } from './fetch.mts';
import { loadInstall, type InstallData } from './install.mts';
import { isoSeconds, refreshPending, type PendingSource, type Snapshot } from './pending.mts';
import { staleAt } from '../../src/lib/pending.ts';

export interface Degraded { feature: 'install' | 'pending' | 'degraded-state'; reason: string; since: string }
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

const ISO_SECONDS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/** degraded-state.json: a plain object whose every value is a real RFC 3339 UTC instant with seconds; anything else = null. */
function parseState(raw: string): Record<string, string> | null {
  let j: unknown;
  try { j = JSON.parse(raw); } catch { return null; }
  if (j === null || typeof j !== 'object' || Array.isArray(j)) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(j)) {
    if (typeof v !== 'string' || !ISO_SECONDS.test(v) || new Date(Date.parse(v)).toISOString().replace('.000Z', 'Z') !== v) return null;
    out[k] = v;
  }
  return out;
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
  if (typeof pinned !== 'string' || !ISO_SECONDS.test(pinned) || new Date(Date.parse(pinned)).toISOString().replace('.000Z', 'Z') !== pinned) {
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
export async function loadExternal(o: { fetcher: Fetcher; token?: string; cacheDir: string | null; fetchClock: () => Date }): Promise<External> {
  const { fetcher, token, cacheDir, fetchClock } = o;
  const degraded: Degraded[] = [];
  const fetchedAt = fetchClock();
  const observedAt = isoSeconds(fetchedAt);
  const iPath = cacheDir && join(cacheDir, 'alr-releases.json');
  const pPath = cacheDir && join(cacheDir, 'pending.json');
  const sPath = cacheDir && join(cacheDir, 'degraded-state.json');
  let prev: Record<string, string> = {};
  const sraw = sPath ? readOpt(sPath) : null;
  if (sPath && sraw !== null) {
    // All-or-nothing: a state file that is not exactly {key: RFC 3339 UTC seconds, ...} is corrupt. It is moved aside (kept for
    // inspection), the build goes on (a corrupt cache must not block the site) and the loss is published as a degradation.
    const parsed = parseState(sraw);
    if (parsed) prev = parsed;
    else {
      const aside = `${sPath}.corrupt-${observedAt}`;
      renameSync(sPath, aside);
      console.warn(`external: WARNING degradation state file was corrupt; moved to ${aside}; "since" values restart at ${observedAt}`);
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
  if (sPath) writeAtomic(sPath, JSON.stringify(Object.fromEntries(Object.entries(seen).sort(([a], [b]) => (a < b ? -1 : 1)))) + '\n');
  const stale = res.snapshot !== null && staleAt(res.snapshot.snapshot_at, res.checkedAt);
  return {
    install: inst.data,
    pending: { snapshot: res.snapshot, raw: res.raw, status: { ok: res.source === 'api', source: res.source }, checked_at: res.checkedAt, stale },
    degraded,
  };
}

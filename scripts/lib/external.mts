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

export interface Degraded { feature: 'install' | 'pending'; reason: string; since: string }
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
 * snapshot, the base of every age band, the "checked" time, and the `since` of a degradation first seen by this build, which
 * meta.json now publishes). The build clock (builtAt) never reaches the pending data nor a degradation's `since`; fixture /
 * determinism builds pin fetchClock.
 */
export async function loadExternal(o: { fetcher: Fetcher; token?: string; builtAt: string; cacheDir: string | null; fetchClock: () => Date }): Promise<External> {
  const { fetcher, token, builtAt, cacheDir, fetchClock } = o;
  const degraded: Degraded[] = [];
  const fetchedAt = fetchClock();
  const observedAt = isoSeconds(fetchedAt);
  const iPath = cacheDir && join(cacheDir, 'alr-releases.json');
  const pPath = cacheDir && join(cacheDir, 'pending.json');

  let icache = null;
  const iraw = iPath ? readOpt(iPath) : null;
  if (iraw !== null) { try { icache = JSON.parse(iraw); } catch { icache = null; } }
  const inst = await loadInstall({ fetcher, token, builtAt, cache: icache });
  if (inst.slim && iPath) writeAtomic(iPath, JSON.stringify({ fetched_at: builtAt, releases: inst.slim }) + '\n');
  if (inst.reason) degraded.push({ feature: 'install', reason: `releases API unavailable: ${inst.reason}; state ${inst.data.status}`, since: inst.cachedAt ?? observedAt });
  for (const d of inst.dropped) degraded.push({ feature: 'install', reason: `dropped ${d.release}/${d.asset}: ${d.reason}`, since: observedAt });

  const res = await refreshPending({ fetcher, token, fetchedAt, cachedRaw: pPath ? readOpt(pPath) : null });
  if (res.source === 'api' && pPath) writeAtomic(pPath, res.raw!);
  if (res.reason) degraded.push({ feature: 'pending', reason: `${res.reason}; source ${res.source}`, since: res.snapshot?.snapshot_at ?? res.checkedAt });
  const stale = res.snapshot !== null && staleAt(res.snapshot.snapshot_at, res.checkedAt);
  return {
    install: inst.data,
    pending: { snapshot: res.snapshot, raw: res.raw, status: { ok: res.source === 'api', source: res.source }, checked_at: res.checkedAt, stale },
    degraded,
  };
}

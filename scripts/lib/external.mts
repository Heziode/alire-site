// External build-time data: alr releases (install page) and the pending-PR snapshot. Policy (doc 11 S6): live fetch ->
// else last good cached copy (dated, under the shared cache dir, outside every output dir) -> else an explicit
// "unavailable" state. Every degradation is recorded in degraded.json (feature, reason, since) for the ops alert job.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { join } from 'node:path';
import type { Fetcher } from './fetch.mts';
import { loadInstall, type InstallData } from './install.mts';
import { refreshPending, type PendingSource, type Snapshot } from './pending.mts';

export interface Degraded { feature: 'install' | 'pending'; reason: string; since: string }
export interface External {
  install: InstallData;
  pending: { snapshot: Snapshot | null; raw: string | null; status: { ok: boolean; source: PendingSource }; as_of: string };
  degraded: Degraded[];
}

const readOpt = (p: string): string | null => (existsSync(p) ? readFileSync(p, 'utf8') : null);
function writeAtomic(p: string, text: string) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(`${p}.tmp`, text);
  renameSync(`${p}.tmp`, p);
}

/** cacheDir null = no cache read or write (fixture builds). */
export async function loadExternal(o: { fetcher: Fetcher; token?: string; builtAt: string; cacheDir: string | null; now?: string }): Promise<External> {
  const { fetcher, token, builtAt, cacheDir } = o;
  // Snapshot clock: the real time of the fetch (it is upstream data, like a release date), NOT the build clock: the
  // build time must stay confined to meta.json and the footer (D15). Fixtures pin it.
  const now = o.now ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const degraded: Degraded[] = [];
  const iPath = cacheDir && join(cacheDir, 'alr-releases.json');
  const pPath = cacheDir && join(cacheDir, 'pending.json');

  let icache = null;
  const iraw = iPath ? readOpt(iPath) : null;
  if (iraw !== null) { try { icache = JSON.parse(iraw); } catch { icache = null; } }
  const inst = await loadInstall({ fetcher, token, builtAt, cache: icache });
  if (inst.slim && iPath) writeAtomic(iPath, JSON.stringify({ fetched_at: builtAt, releases: inst.slim }) + '\n');
  if (inst.reason) degraded.push({ feature: 'install', reason: `releases API unavailable: ${inst.reason}; state ${inst.data.status}`, since: inst.cachedAt ?? builtAt });
  for (const d of inst.dropped) degraded.push({ feature: 'install', reason: `dropped ${d.release}/${d.asset}: ${d.reason}`, since: builtAt });

  const res = await refreshPending({ fetcher, token, now: new Date(now), cachedRaw: pPath ? readOpt(pPath) : null });
  if (res.source === 'api' && pPath) writeAtomic(pPath, res.raw!);
  if (res.reason) degraded.push({ feature: 'pending', reason: `${res.reason}; source ${res.source}`, since: res.snapshot?.snapshot_at ?? builtAt });
  return {
    install: inst.data,
    pending: { snapshot: res.snapshot, raw: res.raw, status: { ok: res.source === 'api', source: res.source }, as_of: res.snapshot?.snapshot_at ?? builtAt.slice(0, 10) },
    degraded,
  };
}

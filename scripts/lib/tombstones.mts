// Tombstones: crates removed from the index. Sources: (1) deletions seen in the clone's git history,
// (2) config/tombstones.toml for deletions older than the clone window. See docs/data-model.md.
import { parse } from 'smol-toml';
import { readFileSync, existsSync } from 'node:fs';
import type { IndexHistory } from './history.mts';
import { safeUrl } from './url.mts';

export interface Tombstone {
  name: string;
  /** RFC 3339 (git source) or the date given in the override file. */
  removed_on: string;
  removed_commit: string | null;
  /** Release versions whose manifests were deleted (git source only; [] for overrides). */
  removed_versions: string[];
  source: 'git' | 'config';
  reason: string | null;
  /** Specific incident link (override only); the generic INCIDENTS.md link lives at the tombstones.json top level. */
  incident_url: string | null;
}

export interface TombstoneOverride {
  name: string;
  removed_on: string;
  reason: string | null;
  incident_url: string | null;
}

const NAME = /^[a-z0-9_]+$/;

/** Parses config/tombstones.toml ([[tombstone]] name, removed_on, reason?, incident_url?). Invalid entries throw. */
export function parseTombstoneOverrides(text: string, file = 'config/tombstones.toml'): TombstoneOverride[] {
  let data: Record<string, any>;
  try { data = parse(text); } catch (e) { throw new Error(`${file}: invalid TOML: ${(e as Error).message}`); }
  const list = data.tombstone ?? [];
  if (!Array.isArray(list)) throw new Error(`${file}: "tombstone" must be an array of tables ([[tombstone]])`);
  const seen = new Set<string>();
  return list.map((t: any, i: number) => {
    const at = `${file}: [[tombstone]] #${i + 1}`;
    if (typeof t?.name !== 'string' || !NAME.test(t.name)) throw new Error(`${at}: "name" must match ${NAME}`);
    if (seen.has(t.name)) throw new Error(`${at}: duplicate name ${t.name}`);
    seen.add(t.name);
    const removedOn = t.removed_on instanceof Date ? t.removed_on.toISOString() : t.removed_on?.toISOString?.() ?? t.removed_on;
    if (typeof removedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(removedOn)) throw new Error(`${at} (${t.name}): "removed_on" must be a date (YYYY-MM-DD)`);
    if (t.reason !== undefined && typeof t.reason !== 'string') throw new Error(`${at} (${t.name}): "reason" must be a string`);
    let incident: string | null = null;
    if (t.incident_url !== undefined) {
      incident = safeUrl(t.incident_url);
      if (incident === null) throw new Error(`${at} (${t.name}): "incident_url" is not a safe http(s) URL`);
    }
    return { name: t.name, removed_on: removedOn, reason: t.reason ?? null, incident_url: incident };
  });
}

export function readTombstoneOverrides(file: string): TombstoneOverride[] {
  return existsSync(file) ? parseTombstoneOverrides(readFileSync(file, 'utf8'), file) : [];
}

/**
 * A crate is tombstoned when git history shows a deletion of its manifests AND no manifest of it is in the index now
 * (a deleted release of a live crate is not a crate tombstone), or when the override file lists it.
 * An override naming a LIVE crate is a configuration error and throws (never silently ignored).
 */
export function buildTombstones(history: IndexHistory, liveNames: Set<string>, overrides: TombstoneOverride[]): Tombstone[] {
  const out = new Map<string, Tombstone>();
  for (const [name, d] of history.deletions) {
    if (liveNames.has(name)) continue;
    out.set(name, { name, removed_on: d.date, removed_commit: d.commit, removed_versions: d.versions, source: 'git', reason: null, incident_url: null });
  }
  for (const o of overrides) {
    if (liveNames.has(o.name)) {
      throw new Error(`config/tombstones.toml: "${o.name}" is listed as removed but is present in the index; delete the stale override`);
    }
    const g = out.get(o.name);
    out.set(o.name, {
      name: o.name,
      removed_on: o.removed_on,
      removed_commit: g?.removed_commit ?? null,
      removed_versions: g?.removed_versions ?? [],
      source: 'config',
      reason: o.reason,
      incident_url: o.incident_url,
    });
  }
  return [...out.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** Link to INCIDENTS.md in the index repo for the branch being built. */
export function incidentsUrl(branch: string): string {
  const b = /^[A-Za-z0-9._/-]+$/.test(branch) && branch !== 'HEAD' ? branch : 'master';
  return `https://github.com/alire-project/alire-index/blob/${b}/INCIDENTS.md`;
}

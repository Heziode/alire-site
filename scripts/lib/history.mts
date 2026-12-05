// One `git log --name-status` pass over the index clone -> release add dates and deleted manifests.
// Degrades to "unknown" (nothing in the maps) outside the clone window; never calls the network.
import { git } from './git.mts';

export interface HistoryEntry {
  commit: string;
  date: string;
  status: string;
  /** Repo-relative path, e.g. index/ha/hal/hal-1.0.0.toml */
  path: string;
}

const MANIFEST = /^index\/[^/]+\/([a-z0-9_]+)\/\1-(.+)\.toml$/;

/** `<crate>@<version>` for releases, `<crate>@external` for the externals manifest; null for any other path. */
export function manifestKey(path: string): { crate: string; key: string; external: boolean; version: string | null } | null {
  const m = MANIFEST.exec(path);
  if (!m) return null;
  const external = m[2] === 'external';
  return { crate: m[1]!, key: `${m[1]}@${m[2]}`, external, version: external ? null : m[2]! };
}

/** Parses `git log --no-renames --name-status --format=@@%H<TAB>%cI` output (newest commit first). */
export function parseNameStatus(out: string): HistoryEntry[] {
  const entries: HistoryEntry[] = [];
  let commit = '';
  let date = '';
  for (const line of out.split('\n')) {
    if (line.startsWith('@@')) {
      [commit, date] = line.slice(2).split('\t') as [string, string];
    } else if (line !== '') {
      const [status, path] = line.split('\t');
      if (commit && status && path) entries.push({ commit, date, status: status[0]!, path });
    }
  }
  return entries;
}

export interface Deletion {
  /** Date/sha of the NEWEST commit that deleted a manifest of this crate. */
  date: string;
  commit: string;
  /** Release versions whose manifests were deleted (sorted); externals manifest not included. */
  versions: string[];
}

export interface IndexHistory {
  /** `<crate>@<version>` -> date of the FIRST commit that added the manifest (boundary commits ignored). */
  adds: Map<string, string>;
  /** crate -> newest deletion of any of its manifests. Callers decide whether the crate is really gone. */
  deletions: Map<string, Deletion>;
}

/**
 * Pure fold over the parsed log. Entries must be newest first (git log order).
 * - adds: last assignment wins, i.e. the earliest add ("first-add", not "last commit touching the file").
 * - shallow-boundary commits list every file as added: skipped, so releases that predate the window stay null.
 */
export function foldHistory(entries: HistoryEntry[], shallow: Set<string>): IndexHistory {
  const adds = new Map<string, string>();
  const deleted = new Map<string, Deletion>();
  for (const e of entries) {
    const k = manifestKey(e.path);
    if (!k) continue;
    if (e.status === 'A') {
      if (!shallow.has(e.commit)) adds.set(k.key, e.date);
    } else if (e.status === 'D') {
      const d = deleted.get(k.crate) ?? { date: e.date, commit: e.commit, versions: [] };
      if (k.version) d.versions.push(k.version);
      deleted.set(k.crate, d);
    }
  }
  for (const d of deleted.values()) d.versions.sort();
  return { adds, deletions: deleted };
}

export function readHistory(cloneDir: string, shallow: Set<string>): IndexHistory {
  const out = git(cloneDir, ['log', '--no-renames', '--name-status', '--format=@@%H%x09%cI', '--', 'index']);
  return foldHistory(parseNameStatus(out), shallow);
}

import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

export function git(cwd: string, args: string[]): string {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 512 * 1024 * 1024 }).trim();
  } catch (e) {
    throw new Error(`git ${args.join(' ')} failed in ${cwd}: ${((e as any).stderr ?? (e as Error).message).toString().trim()}`);
  }
}

export interface IndexGitInfo {
  commit: string;
  committed_at: string;
  branch: string;
  shallow: Set<string>;
}

export function readIndexGit(cloneDir: string): IndexGitInfo {
  const [commit, committedLocal] = git(cloneDir, ['log', '-1', '--format=%H %cI']).split(' ') as [string, string];
  // The site shows and validates dates as UTC "…Z" (status page, isIsoSeconds): %cI keeps the committer's offset.
  const committed_at = new Date(committedLocal).toISOString().replace('.000Z', 'Z');
  const branch = git(cloneDir, ['rev-parse', '--abbrev-ref', 'HEAD']);
  let gitPath = git(cloneDir, ['rev-parse', '--git-path', 'shallow']);
  if (!isAbsolute(gitPath)) gitPath = join(cloneDir, gitPath);
  const shallow = new Set(existsSync(gitPath) ? readFileSync(gitPath, 'utf8').split('\n').filter(Boolean) : []);
  return { commit, committed_at, branch, shallow };
}

/** Marker written by scripts/sync-index.sh after a successful clone/fetch: one RFC 3339 UTC timestamp. */
export const SYNC_MARKER = '.alire-synced-at';
export type SyncMethod = 'marker' | 'fetch-head-mtime' | 'unknown';
const RFC3339_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/**
 * When the clone was last synced with its remote (meta.json index_synced_at; NOT the index commit date, which
 * stays old while nothing is merged). Evidence only (D15), first that applies:
 *   1. `<clone>/.alire-synced-at` (scripts/sync-index.sh writes it after a successful clone/fetch) -> "marker";
 *   2. mtime of the clone's FETCH_HEAD (every `git fetch` / `git pull` writes it, even an empty one) -> "fetch-head-mtime";
 *   3. no evidence -> at null, "unknown". Never the reflog or the build clock: neither proves a sync happened.
 * A marker that is not RFC 3339 UTC seconds is an error, not "no evidence".
 */
export function readIndexSync(cloneDir: string): { at: string | null; method: SyncMethod } {
  const marker = join(cloneDir, SYNC_MARKER);
  if (existsSync(marker)) {
    const at = readFileSync(marker, 'utf8').trim();
    if (!RFC3339_UTC.test(at) || Number.isNaN(Date.parse(at))) {
      throw new Error(`${marker} must hold one RFC 3339 UTC timestamp (YYYY-MM-DDTHH:MM:SSZ), got ${JSON.stringify(at.slice(0, 64))}`);
    }
    return { at, method: 'marker' };
  }
  let fetchHead = git(cloneDir, ['rev-parse', '--git-path', 'FETCH_HEAD']);
  if (!isAbsolute(fetchHead)) fetchHead = join(cloneDir, fetchHead);
  if (existsSync(fetchHead)) {
    return { at: new Date(statSync(fetchHead).mtimeMs).toISOString().replace(/\.\d{3}Z$/, 'Z'), method: 'fetch-head-mtime' };
  }
  return { at: null, method: 'unknown' };
}

/**
 * INDEX_SYNCED_AT pins index_synced_at like BUILT_AT pins built_at, so scripts/check-determinism.mjs can give builds A and B
 * distinct sync clocks (any leak of the value then makes A and B differ). Fixture builds only (ALIRE_FETCH_FIXTURE): a real
 * build dates the sync by evidence (readIndexSync), so the variable outside fixture mode is an error, never silently ignored.
 * Method "marker": the harness supplies the marker evidence (no extra SyncMethod value, no schema change). null = not set.
 */
export function indexSyncOverride(o: { fixture: boolean; env: string | undefined }): { at: string; method: SyncMethod } | null {
  if (o.env === undefined) return null;
  if (!o.fixture) throw new Error('INDEX_SYNCED_AT is only accepted with ALIRE_FETCH_FIXTURE (a real build dates the index sync by evidence)');
  if (!RFC3339_UTC.test(o.env) || Number.isNaN(Date.parse(o.env))) {
    throw new Error(`INDEX_SYNCED_AT must be RFC 3339 UTC with seconds (YYYY-MM-DDTHH:MM:SSZ), got ${JSON.stringify(o.env)}`);
  }
  return { at: o.env, method: 'marker' };
}

export interface Freshness {
  last_modified: string | null;
  freshness: 'in-window' | 'outside-window' | 'untracked';
}

/** Pure classification of the `git log -1 --format="%H %cI" -- <crate dir>` output. */
export function classifyFreshness(logOutput: string, shallow: Set<string>): Freshness {
  if (!logOutput) return { last_modified: null, freshness: 'untracked' };
  const [hash, date] = logOutput.split(' ') as [string, string];
  // In a shallow clone the boundary commit shows every file as added: a hit there means "no commit in window".
  if (shallow.has(hash)) return { last_modified: null, freshness: 'outside-window' };
  return { last_modified: date, freshness: 'in-window' };
}

export function crateFreshness(cloneDir: string, info: IndexGitInfo, crate: string, prefix: string): Freshness {
  return classifyFreshness(git(cloneDir, ['log', '-1', '--format=%H %cI', '--', `index/${prefix}/${crate}`]), info.shallow);
}

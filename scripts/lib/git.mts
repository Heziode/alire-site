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
  const [commit, committed_at] = git(cloneDir, ['log', '-1', '--format=%H %cI']).split(' ') as [string, string];
  const branch = git(cloneDir, ['rev-parse', '--abbrev-ref', 'HEAD']);
  let gitPath = git(cloneDir, ['rev-parse', '--git-path', 'shallow']);
  if (!isAbsolute(gitPath)) gitPath = join(cloneDir, gitPath);
  const shallow = new Set(existsSync(gitPath) ? readFileSync(gitPath, 'utf8').split('\n').filter(Boolean) : []);
  return { commit, committed_at, branch, shallow };
}

/**
 * When the clone was last synced with its remote (meta.json index_synced_at; NOT the index commit date, which
 * stays old while nothing is merged). Rule, first that applies:
 *   1. mtime of FETCH_HEAD (written by every `git fetch` / `git pull`, even one that brings nothing new);
 *   2. timestamp of the newest HEAD reflog entry (a fresh `git clone` writes "clone: from ..." and no FETCH_HEAD);
 *   3. `fallbackIso` = the data step's own wall clock (no git metadata: the data was read now).
 */
export function readIndexSync(cloneDir: string, fallbackIso: string): { at: string; method: 'fetch-head-mtime' | 'head-reflog' | 'build-clock' } {
  const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const gitPath = (p: string) => { const r = git(cloneDir, ['rev-parse', '--git-path', p]); return isAbsolute(r) ? r : join(cloneDir, r); };
  const fetchHead = gitPath('FETCH_HEAD');
  if (existsSync(fetchHead)) return { at: iso(statSync(fetchHead).mtimeMs), method: 'fetch-head-mtime' };
  const reflog = gitPath('logs/HEAD');
  if (existsSync(reflog)) {
    const last = readFileSync(reflog, 'utf8').trimEnd().split('\n').pop() ?? '';
    // "<old> <new> <name> <<email>> <unix seconds> <tz>\t<message>"
    const ts = /> (\d+) [+-]\d{4}\t/.exec(last)?.[1];
    if (ts) return { at: iso(Number(ts) * 1000), method: 'head-reflog' };
  }
  return { at: fallbackIso, method: 'build-clock' };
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

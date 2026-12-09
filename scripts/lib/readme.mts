// README at the release's pinned commit (increment 4): URL construction, the capped fetch, and the raw-bytes cache.
// Nothing here renders anything: the cache holds RAW BYTES + sha256 + a status, never HTML (every build re-sanitizes).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rawImageBase } from '../../src/lib/readme-forges.ts';

/** 512 KB of DECODED bytes, counted while streaming (a gzip bomb is cut when it grows past this, not after). */
export const README_MAX_BYTES = 512 * 1024;
/** Same-host redirects followed at most this many times. */
export const MAX_REDIRECTS = 2;
/** The only file names ever requested (an allow-list: the name is never taken from the manifest). */
export const README_FILES = ['README.md', 'README.markdown', 'README.rst', 'README.txt', 'README'] as const;
/** A body shorter than this that is just a path ("docs/README.md": a symlink served as its target text) is `not_found`. */
export const PATH_LIKE_MAX = 256;

export interface Forge {
  rawUrl(owner: string, repo: string, commit: string, file: string): string;
  /** URL prefix (ending with "/") under which a relative link of the README is resolved: the pinned commit's tree. */
  blobBase(owner: string, repo: string, commit: string): string;
  /** The forge's file-tree view of the repository at the commit. */
  treeUrl(owner: string, repo: string, commit: string): string;
}
/** The trusted-host list (GR-08), keyed by the EXACT hostname of the origin repository. Anything else is link-only. */
export const TRUSTED_HOSTS: Readonly<Record<string, Forge>> = {
  'github.com': {
    rawUrl: (o, r, c, f) => `https://raw.githubusercontent.com/${o}/${r}/${c}/${f}`,
    blobBase: (o, r, c) => `https://github.com/${o}/${r}/blob/${c}/`,
    treeUrl: (o, r, c) => `https://github.com/${o}/${r}/tree/${c}`,
  },
  'gitlab.com': {
    rawUrl: (o, r, c, f) => `https://gitlab.com/${o}/${r}/-/raw/${c}/${f}`,
    blobBase: (o, r, c) => `https://gitlab.com/${o}/${r}/-/blob/${c}/`,
    treeUrl: (o, r, c) => `https://gitlab.com/${o}/${r}/-/tree/${c}`,
  },
};

const SEGMENT = /^[A-Za-z0-9_.-]+$/;
export const COMMIT = /^[0-9a-f]{40}$/;
export const CRATE_NAME = /^[a-z0-9_]+$/;

export interface Repo { host: string; owner: string; repo: string }

/**
 * Parses an origin repository URL into trusted components, or null. https only, no userinfo / port / query / fragment, the
 * hostname EXACTLY in the allow-list (so `https://github.com@evil.tld/o/r` and `https://github.com.evil.tld/o/r` are null),
 * path = /owner/repo with each segment `^[A-Za-z0-9_.-]+$` (and not made of dots only).
 */
export function parseRepository(repository: string | null | undefined): Repo | null {
  if (typeof repository !== 'string') return null;
  let u: URL;
  try { u = new URL(repository); } catch { return null; }
  if (u.protocol !== 'https:' || u.username !== '' || u.password !== '' || u.port !== '' || u.search !== '' || u.hash !== '') return null;
  if (!Object.hasOwn(TRUSTED_HOSTS, u.hostname)) return null;
  const m = /^\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(u.pathname);
  if (!m) return null;
  const [, owner, repo] = m as unknown as [string, string, string];
  for (const s of [owner, repo]) if (!SEGMENT.test(s) || /^\.+$/.test(s)) return null;
  return { host: u.hostname, owner, repo };
}

/** The raw-file URL, built from parsed components only; null for an invalid commit or a file name outside README_FILES. */
export function buildReadmeUrl(repo: Repo, commit: string, file: string): string | null {
  if (!COMMIT.test(commit) || !(README_FILES as readonly string[]).includes(file)) return null;
  return TRUSTED_HOSTS[repo.host]!.rawUrl(repo.owner, repo.repo, commit, file);
}
export const blobBase = (repo: Repo, commit: string): string => TRUSTED_HOSTS[repo.host]!.blobBase(repo.owner, repo.repo, commit);
/** The forge's raw-file prefix at the pinned commit (relative README images are rewritten under it, D-J28), or null. */
export const imageBase = (repo: Repo, commit: string): string | null => rawImageBase(repo.host, repo.owner, repo.repo, commit);

/**
 * Links of the README provenance strip (owner feedback 2026-12-09 #7): `label` "owner/repo", `tree` the forge's tree view at the pinned
 * commit, `blob` the README file there (only for a file name of README_FILES), all built from parsed components; null when the
 * repository is not on a trusted forge or the commit is not a full SHA (the strip then shows plain text).
 */
export function provenanceLinks(repository: string | null | undefined, commit: string | null | undefined, file: string | null | undefined): { label: string; tree: string; blob: string | null } | null {
  const repo = parseRepository(repository);
  if (!repo || typeof commit !== 'string' || !COMMIT.test(commit)) return null;
  const f = typeof file === 'string' && (README_FILES as readonly string[]).includes(file) ? file : null;
  return { label: `${repo.owner}/${repo.repo}`, tree: TRUSTED_HOSTS[repo.host]!.treeUrl(repo.owner, repo.repo, commit), blob: f ? `${blobBase(repo, commit)}${f}` : null };
}

/** The pinned-commit bases of a release's git origin on a trusted forge (long-description links and images), or null (no such origin). */
export function pinnedBases(origin: { kind?: string; repository?: string | null; commit?: string | null } | null | undefined): { base: string; imageBase: string | null } | null {
  if (!origin || origin.kind !== 'git' || typeof origin.commit !== 'string' || !COMMIT.test(origin.commit)) return null;
  const repo = parseRepository(origin.repository);
  return repo ? { base: blobBase(repo, origin.commit), imageBase: imageBase(repo, origin.commit) } : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------------------------------------------------
export interface RawResponse { status: number; headers: Record<string, string>; body: Uint8Array }
/** ONE request, no redirect followed, body capped at `cap` bytes (default README_MAX_BYTES; throws ReadmeFetchError('too_large')). Transport failures throw ReadmeFetchError('failed'). */
export type RawFetcher = (url: string, cap?: number) => Promise<RawResponse>;

export class ReadmeFetchError extends Error {
  readonly kind: 'too_large' | 'failed';
  constructor(kind: 'too_large' | 'failed', message: string) { super(message); this.name = 'ReadmeFetchError'; this.kind = kind; }
}

/** Reads a body stream, counting the bytes AS RECEIVED (after content decoding) and stopping as soon as the cap is passed. */
export async function readCapped(stream: ReadableStream<Uint8Array> | null, cap: number = README_MAX_BYTES): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (stream) {
    const reader = stream.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > cap) { await reader.cancel(); throw new ReadmeFetchError('too_large', `decoded body over ${cap} bytes`); }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks);
}

export const httpRawFetcher: RawFetcher = async (url, cap = README_MAX_BYTES) => {
  try {
    const res = await fetch(url, {
      redirect: 'manual',
      // gzip or identity only: no brotli/deflate/zstd decoder is ever asked to inflate untrusted bytes
      headers: { 'accept-encoding': 'gzip, identity', accept: 'text/plain, text/markdown, */*;q=0.1', 'user-agent': 'alire-site-build (static registry site)' },
      signal: AbortSignal.timeout(15000),
    });
    const headers = Object.fromEntries(res.headers);
    if (res.status !== 200) {
      await res.body?.cancel();
      return { status: res.status, headers, body: new Uint8Array() };
    }
    const enc = (headers['content-encoding'] ?? 'identity').toLowerCase();
    if (enc !== 'gzip' && enc !== 'identity') { await res.body?.cancel(); throw new ReadmeFetchError('failed', `unsupported content-encoding ${enc}`); }
    return { status: 200, headers, body: await readCapped(res.body, cap) };
  } catch (e) {
    throw e instanceof ReadmeFetchError ? e : new ReadmeFetchError('failed', `request failed: ${(e as Error).message}`);
  }
};

export interface FixtureReadmeRoute { status?: number; headers?: Record<string, string>; body?: string | Uint8Array; error?: string }
/** Route table keyed by exact URL; an unknown URL answers 404. No network. The cap is applied like the real fetcher does. */
export function fixtureRawFetcher(routes: Record<string, FixtureReadmeRoute>): RawFetcher {
  return async (url, cap = README_MAX_BYTES) => {
    const r = Object.hasOwn(routes, url) ? routes[url]! : undefined;
    if (!r) return { status: 404, headers: {}, body: new Uint8Array() };
    if (r.error) throw new ReadmeFetchError('failed', r.error);
    const body = typeof r.body === 'string' ? Buffer.from(r.body, 'utf8') : (r.body ?? new Uint8Array());
    if (body.length > cap) throw new ReadmeFetchError('too_large', `decoded body over ${cap} bytes`);
    return { status: r.status ?? 200, headers: r.headers ?? {}, body };
  };
}

export type FileOutcome =
  | { kind: 'ok'; bytes: Uint8Array }
  | { kind: 'not_found'; reason: string }
  | { kind: 'too_large'; reason: string }
  | { kind: 'failed'; reason: string; transport: boolean };

/** A body that is only a path (a symlink README served as the text of its target). */
export function isPathLike(bytes: Uint8Array): boolean {
  return bytes.length < PATH_LIKE_MAX && /^[\w@.\/-]+\s*$/.test(Buffer.from(bytes).toString('latin1'));
}

/** One file: same-host https redirects only (at most MAX_REDIRECTS), 404/410 = not_found, any other non-200 = failed. Body capped at `cap`. */
export async function fetchRawFile(url: string, rawFetch: RawFetcher, cap: number): Promise<FileOutcome> {
  let cur = url;
  for (let hops = 0; ; hops++) {
    let res: RawResponse;
    try { res = await rawFetch(cur, cap); } catch (e) {
      if (e instanceof ReadmeFetchError && e.kind === 'too_large') return { kind: 'too_large', reason: e.message };
      return { kind: 'failed', reason: (e as Error).message, transport: true };
    }
    if (res.status === 200) {
      if (res.body.length > cap) return { kind: 'too_large', reason: `body of ${res.body.length} bytes` };
      if (isPathLike(res.body)) return { kind: 'not_found', reason: 'the body is a path, not a file (symlink)' };
      return { kind: 'ok', bytes: res.body };
    }
    if (res.status === 404 || res.status === 410) return { kind: 'not_found', reason: `HTTP ${res.status}` };
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers['location'];
      let next: URL;
      try { next = new URL(loc ?? '', cur); } catch { return { kind: 'failed', reason: `HTTP ${res.status} with an unusable Location`, transport: false }; }
      if (next.protocol !== 'https:' || next.hostname !== new URL(cur).hostname || next.username !== '' || next.password !== '') {
        return { kind: 'failed', reason: `redirect to ${next.protocol}//${next.hostname} refused (same host only)`, transport: false };
      }
      if (hops >= MAX_REDIRECTS) return { kind: 'failed', reason: `more than ${MAX_REDIRECTS} redirects`, transport: false };
      cur = next.href;
      continue;
    }
    return { kind: 'failed', reason: `HTTP ${res.status}`, transport: res.status === 0 };
  }
}

export const fetchReadmeFile = (url: string, rawFetch: RawFetcher): Promise<FileOutcome> => fetchRawFile(url, rawFetch, README_MAX_BYTES);

// ---------------------------------------------------------------------------------------------------------------------
// Cache: <dir>/readme/<crate>/<commit>/{meta.json, raw}
// ---------------------------------------------------------------------------------------------------------------------
export type CacheStatus = 'ok' | 'not_found' | 'too_large' | 'fetch_failed';
export interface CacheMeta {
  status: CacheStatus;
  /** the README file name that was fetched (status ok only) */
  file: string | null;
  sha256: string | null;
  bytes: number;
  /** when the entry was written: only used to space the retries of fetch_failed, never published */
  fetched_at: string;
  reason: string | null;
}
export type CacheRead = { state: 'absent' } | { state: 'corrupt'; why: string } | { state: 'ok'; meta: CacheMeta; raw: Buffer | null };

const sha256 = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const STATUSES: readonly string[] = ['ok', 'not_found', 'too_large', 'fetch_failed'];

function writeAtomic(p: string, data: string | Uint8Array) {
  writeFileSync(`${p}.tmp`, data);
  renameSync(`${p}.tmp`, p);
}

export class ReadmeCache {
  readonly root: string;
  constructor(dir: string) { this.root = join(dir, 'readme'); }

  private entry(crate: string, commit: string): string {
    if (!CRATE_NAME.test(crate) || !COMMIT.test(commit)) throw new Error(`readme cache: refusing the key ${JSON.stringify(crate)}/${JSON.stringify(commit)}`);
    return join(this.root, crate, commit);
  }

  /** Reads and VERIFIES an entry (sha256 of the raw bytes); a damaged entry is removed and reported as corrupt. */
  read(crate: string, commit: string): CacheRead {
    const dir = this.entry(crate, commit);
    if (!existsSync(dir)) return { state: 'absent' };
    // a damaged entry that cannot be removed is still reported as corrupt (never thrown): the caller fetches again and warns
    const bad = (why: string): CacheRead => {
      try { rmSync(dir, { recursive: true, force: true }); } catch (e) { why += `; and it could not be deleted (${(e as Error).message})`; }
      return { state: 'corrupt', why };
    };
    const instant = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v;
    let meta: CacheMeta;
    try {
      const j = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')) as Record<string, unknown>;
      if (typeof j.status !== 'string' || !STATUSES.includes(j.status) || !instant(j.fetched_at) || typeof j.bytes !== 'number') return bad('meta.json is not a valid entry');
      meta = { status: j.status as CacheStatus, file: typeof j.file === 'string' ? j.file : null, sha256: typeof j.sha256 === 'string' ? j.sha256 : null, bytes: j.bytes, fetched_at: j.fetched_at, reason: typeof j.reason === 'string' ? j.reason : null };
    } catch (e) { return bad(`meta.json unreadable (${(e as Error).message})`); }
    if (meta.status !== 'ok') return { state: 'ok', meta, raw: null };
    try {
      const raw = readFileSync(join(dir, 'raw'));
      if (meta.file === null || !(README_FILES as readonly string[]).includes(meta.file)) return bad('unknown file name');
      if (sha256(raw) !== meta.sha256 || raw.length !== meta.bytes) return bad('the raw bytes do not match their sha256');
      return { state: 'ok', meta, raw };
    } catch (e) { return bad(`raw unreadable (${(e as Error).message})`); }
  }

  /** raw first, meta last: an interrupted write leaves an entry without meta, which reads as corrupt and is refetched. */
  write(crate: string, commit: string, meta: Omit<CacheMeta, 'sha256' | 'bytes'>, raw?: Uint8Array): void {
    const dir = this.entry(crate, commit);
    mkdirSync(dir, { recursive: true });
    if (raw) writeAtomic(join(dir, 'raw'), raw);
    writeAtomic(join(dir, 'meta.json'), JSON.stringify({ ...meta, sha256: raw ? sha256(raw) : null, bytes: raw ? raw.length : 0 }) + '\n');
  }

  /** Deletes every entry that is not in `wanted` (crate -> its commits): removed crates, removed releases, link-only crates, junk. */
  purge(wanted: ReadonlyMap<string, ReadonlySet<string>>): string[] {
    const removed: string[] = [];
    if (!existsSync(this.root)) return removed;
    for (const crate of readdirSync(this.root).sort()) {
      const cdir = join(this.root, crate);
      const keep = wanted.get(crate);
      if (!keep || !statSync(cdir).isDirectory()) { rmSync(cdir, { recursive: true, force: true }); removed.push(crate); continue; }
      for (const commit of readdirSync(cdir).sort()) {
        if (keep.has(commit)) continue;
        rmSync(join(cdir, commit), { recursive: true, force: true });
        removed.push(`${crate}/${commit}`);
      }
    }
    return removed;
  }
}

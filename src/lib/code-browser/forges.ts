// Lot F2: the three forge adapters of the Code page, behind one interface (listTree, readFile). Called by src/lib/code-browser/mount.ts in
// the browser; unit-tested on recorded responses (tests/unit/code-browser.test.mts). `fetch` is injected. Every failure is a ForgeError
// with a kind the page turns into a message (rate limit with its reset time, not found, offline, other HTTP status): nothing is swallowed.
// Endpoints (CORS `*`, probed 2026-12-17; jsDelivr 2026-12-18):
//   GitHub   tree  https://api.github.com/repos/<o>/<r>/git/trees/<ref>?recursive=1  FIRST (60 requests/hour per IP without a token; one per tree)
//                  then, when it fails, the jsDelivr mirror (G2b: no quota; files only, no submodule; 403 above 50 MB), within
//                  JSDELIVR_TIMEOUT_MS: https://data.jsdelivr.com/v1/packages/gh/<o>/<r>@<ref>?structure=tree
//            file  https://raw.githubusercontent.com/<o>/<r>/<ref>/<path>            (outside the API quota)
//   GitLab   tree  https://gitlab.com/api/v4/projects/<path>/repository/tree?ref=&recursive=true&per_page=100&page=N  (X-Next-Page)
//            file  https://gitlab.com/api/v4/projects/<path>/repository/files/<file>/raw?ref=  (500 requests/minute per IP)
//   Codeberg tree  https://codeberg.org/api/v1/repos/<o>/<r>/git/trees/<ref>?recursive=true&per_page=…&page=N  (total_count, truncated)
//            file  https://codeberg.org/api/v1/repos/<o>/<r>/raw/<path>?ref=
import type { CodeSource } from './source';

/** Files above this size are not shown (a link to the raw file instead). */
export const MAX_FILE_BYTES = 1024 * 1024;
/** Upper bound of the pages read for one tree (GitLab: 100 entries a page, Codeberg: the server's page size): beyond, the tree is
 * shown as truncated. */
export const MAX_TREE_PAGES = 100;

export interface TreeEntry {
  /** From the repository root, no leading `/`. */
  path: string;
  type: 'file' | 'dir' | 'submodule';
  /** Bytes, when the forge gives it in the tree (GitHub, Codeberg); null on GitLab. */
  size: number | null;
}
/** `via`: who sent the list (GitHub: the jsDelivr mirror or the GitHub API, G2b); absent = the forge itself. */
export interface TreeResult { entries: TreeEntry[]; truncated: boolean; via?: 'jsdelivr' | 'github' }
export type FileResult =
  | { kind: 'text'; text: string; size: number }
  | { kind: 'binary'; size: number }
  | { kind: 'too-large'; size: number | null };

export type ForgeErrorKind = 'rate-limit' | 'not-found' | 'offline' | 'network' | 'http' | 'bad-response';

export class ForgeError extends Error {
  readonly kind: ForgeErrorKind;
  readonly status: number | null;
  /** When the forge says the quota resets (rate limit only), null when it does not say it in a header the page can read. */
  readonly retryAt: Date | null;
  constructor(kind: ForgeErrorKind, message: string, status: number | null = null, retryAt: Date | null = null) {
    super(message);
    this.kind = kind;
    this.status = status;
    this.retryAt = retryAt;
  }
}

export interface ForgeAdapter {
  listTree(): Promise<TreeResult>;
  /** `path` from the repository root; `size` from the tree when known (a file above MAX_FILE_BYTES is not fetched). */
  readFile(path: string, size: number | null): Promise<FileResult>;
  /** The raw file URL (the link offered for a binary or a too-large file). */
  rawUrl(path: string): string;
}

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** The reset instant of a rate-limited answer, from the headers the page can read: Retry-After (seconds or HTTP date), then
 * X-RateLimit-Reset / RateLimit-Reset (epoch seconds). Null when none is readable (GitLab does not expose them to other origins). */
export function retryAtOf(headers: Headers, now: number): Date | null {
  const ra = headers.get('retry-after');
  if (ra) {
    if (/^\d+$/.test(ra.trim())) return new Date(now + Number(ra.trim()) * 1000);
    const d = Date.parse(ra);
    if (!Number.isNaN(d)) return new Date(d);
  }
  const reset = headers.get('x-ratelimit-reset') ?? headers.get('ratelimit-reset');
  if (reset && /^\d+$/.test(reset.trim())) return new Date(Number(reset.trim()) * 1000);
  return null;
}

/** 403 or 429 caused by the quota: 429 always; 403 when the quota headers say none is left or a Retry-After is sent. */
function isRateLimited(res: Response): boolean {
  if (res.status === 429) return true;
  if (res.status !== 403) return false;
  return res.headers.get('x-ratelimit-remaining') === '0' || res.headers.get('ratelimit-remaining') === '0' || res.headers.has('retry-after');
}

/** Who answers: a forge, or the jsDelivr mirror of GitHub (G2b: the GitHub file list only). */
type Who = CodeSource['forge'] | 'jsdelivr';
const LABEL: Record<Who, string> = { github: 'GitHub', gitlab: 'GitLab', codeberg: 'Codeberg', jsdelivr: 'jsDelivr' };

async function get(fetchImpl: Fetch, url: string, forge: Who, what: string, now: () => number, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  const init: RequestInit = { credentials: 'omit', referrerPolicy: 'no-referrer' };
  try {
    res = await fetchImpl(url, signal ? { ...init, signal } : init);
  } catch (e) {
    if (signal?.aborted) throw new ForgeError('network', `${LABEL[forge]} did not answer ${what} in time.`);
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    throw offline
      ? new ForgeError('offline', `You are offline: ${what} could not be loaded from ${LABEL[forge]}.`)
      : new ForgeError('network', `${LABEL[forge]} could not be reached for ${what} (${e instanceof Error ? e.message : String(e)}).`);
  }
  if (res.ok) return res;
  if (isRateLimited(res)) {
    throw new ForgeError('rate-limit', `${LABEL[forge]} rate limit reached while loading ${what}.`, res.status, retryAtOf(res.headers, now()));
  }
  if (res.status === 404) throw new ForgeError('not-found', `${LABEL[forge]} answered 404 for ${what}.`, 404);
  throw new ForgeError('http', `${LABEL[forge]} answered HTTP ${res.status} for ${what}.`, res.status);
}

async function json(res: Response, forge: Who, what: string): Promise<any> {
  try { return await res.json(); } catch { throw new ForgeError('bad-response', `${LABEL[forge]} sent an unreadable answer for ${what}.`, res.status); }
}

const TYPE: Record<string, TreeEntry['type'] | undefined> = { blob: 'file', tree: 'dir', commit: 'submodule' };

function entriesOf(list: unknown, forge: Who): TreeEntry[] {
  if (!Array.isArray(list)) throw new ForgeError('bad-response', `${LABEL[forge]} sent a file list in an unknown format.`);
  return list.flatMap((e: any) => {
    const type = TYPE[e?.type];
    if (!type || typeof e.path !== 'string') return [];
    return [{ path: e.path, type, size: typeof e.size === 'number' && type === 'file' ? e.size : null }];
  });
}

/** Reads a file body: too large (Content-Length or the bytes), binary (a NUL byte in the first 8 KiB), else UTF-8 text. */
async function fileBody(res: Response, forge: CodeSource['forge'], what: string): Promise<FileResult> {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_FILE_BYTES) {
    await res.body?.cancel().catch(() => undefined);
    return { kind: 'too-large', size: declared };
  }
  let buf: Uint8Array;
  try { buf = new Uint8Array(await res.arrayBuffer()); } catch (e) {
    throw new ForgeError('network', `${LABEL[forge]}: ${what} stopped loading (${e instanceof Error ? e.message : String(e)}).`);
  }
  if (buf.byteLength > MAX_FILE_BYTES) return { kind: 'too-large', size: buf.byteLength };
  if (buf.subarray(0, 8192).includes(0)) return { kind: 'binary', size: buf.byteLength };
  return { kind: 'text', text: new TextDecoder('utf-8').decode(buf), size: buf.byteLength };
}

const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

/** G2b: the jsDelivr tree of a GitHub repository at a ref (nested directories, `?structure=tree`) as the flat list of the forges: a
 * directory gives a `dir` entry then its content. jsDelivr lists files only: no submodule entry (GitHub's own list has them).
 * Strict (review G2 r1, F2): an entry that cannot be read (no usable name, unknown type, a folder without its content, a file without its
 * size, a value that is not an object) is a `bad-response` for the whole list, never a silent gap: the page then says so, with the links. */
export function jsdelivrEntries(files: unknown, prefix = ''): TreeEntry[] {
  const bad = (what: string) => new ForgeError('bad-response', `jsDelivr sent ${what}.`);
  const where = prefix || 'the root of the repository';
  if (!Array.isArray(files)) throw bad('a file list in an unknown format');
  return files.flatMap((f: unknown): TreeEntry[] => {
    if (typeof f !== 'object' || f === null) throw bad(`an entry that is not an object under ${where}`);
    const e = f as Record<string, unknown>;
    if (typeof e.name !== 'string' || e.name === '' || e.name.includes('/')) throw bad(`an entry without a usable name under ${where}`);
    const path = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.type === 'directory') {
      if (!Array.isArray(e.files)) throw bad(`the folder ${path} without its content`);
      return [{ path, type: 'dir', size: null }, ...jsdelivrEntries(e.files, path)];
    }
    if (e.type === 'file') {
      if (typeof e.size !== 'number') throw bad(`the file ${path} without its size`);
      return [{ path, type: 'file', size: e.size }];
    }
    throw bad(`an entry of unknown type ${String(e.type)} at ${path}`);
  });
}

/** G2b: how long the page waits for the jsDelivr mirror when the GitHub API has failed (its first access of a ref measured 2026-12-18:
 * 2.8 to 6.6 s; its next accesses 9 to 98 ms). */
export const JSDELIVR_TIMEOUT_MS = 8000;

export function adapterFor(src: CodeSource, fetchImpl: Fetch, now: () => number = Date.now, opts: { jsdelivrTimeoutMs?: number } = {}): ForgeAdapter {
  const ref = encodeURIComponent(src.ref);
  const read = async (url: string, path: string, size: number | null): Promise<FileResult> => {
    if (size !== null && size > MAX_FILE_BYTES) return { kind: 'too-large', size };
    return fileBody(await get(fetchImpl, url, src.forge, path, now), src.forge, path);
  };
  switch (src.forge) {
    case 'github': {
      const rawUrl = (path: string) => `https://raw.githubusercontent.com/${src.projectPath}/${enc(src.ref)}/${enc(path)}`;
      return {
        async listTree() {
          // G2b, order decided on the measures of 2026-12-18 (5 repositories, 20 requests): the GitHub API first (first access 0.28 to
          // 0.35 s; 60 requests an hour per IP without an account); the jsDelivr mirror when it fails (quota spent, network, unreadable
          // answer). jsDelivr is exact (the same files on 5 of 5) but a first access of a ref took 2.8 to 6.6 s, so it is never first.
          // Bounded in time. When both fail, the error is the GitHub one and it names the jsDelivr one.
          let first: ForgeError;
          try {
            const res = await get(fetchImpl, `https://api.github.com/repos/${src.projectPath}/git/trees/${ref}?recursive=1`, 'github', 'the file list', now);
            const body = await json(res, 'github', 'the file list');
            return { entries: entriesOf(body?.tree, 'github'), truncated: body?.truncated === true, via: 'github' };
          } catch (e) {
            first = e instanceof ForgeError ? e : new ForgeError('bad-response', `GitHub: ${e instanceof Error ? e.message : String(e)}`);
          }
          // the mirror helps when GitHub is out of quota or cannot be reached; a missing repository or an offline browser is said as it is
          if (first.kind !== 'rate-limit' && first.kind !== 'network') throw first;
          const ctl = new AbortController();
          const timer = setTimeout(() => ctl.abort(), opts.jsdelivrTimeoutMs ?? JSDELIVR_TIMEOUT_MS);
          try {
            const res = await get(fetchImpl, `https://data.jsdelivr.com/v1/packages/gh/${src.projectPath}@${ref}?structure=tree`, 'jsdelivr', 'the file list', now, ctl.signal);
            const body = await json(res, 'jsdelivr', 'the file list');
            return { entries: jsdelivrEntries(body?.files), truncated: false, via: 'jsdelivr' };
          } catch (e) {
            const second = e instanceof ForgeError ? e : new ForgeError('bad-response', `jsDelivr: ${e instanceof Error ? e.message : String(e)}`);
            throw new ForgeError(first.kind, `${first.message} Then jsDelivr: ${second.message}`, first.status, first.retryAt);
          } finally {
            clearTimeout(timer);
          }
        },
        readFile: (path, size) => read(rawUrl(path), path, size),
        rawUrl,
      };
    }
    case 'gitlab': {
      const api = `https://gitlab.com/api/v4/projects/${encodeURIComponent(src.projectPath)}/repository`;
      const rawUrl = (path: string) => `${api}/files/${encodeURIComponent(path)}/raw?ref=${ref}`;
      return {
        async listTree() {
          const entries: TreeEntry[] = [];
          for (let page = 1; page <= MAX_TREE_PAGES; page++) {
            const res = await get(fetchImpl, `${api}/tree?ref=${ref}&recursive=true&per_page=100&page=${page}`, 'gitlab', 'the file list', now);
            const list = await json(res, 'gitlab', 'the file list');
            entries.push(...entriesOf(list, 'gitlab'));
            // X-Next-Page is exposed to other origins: empty on the last page. Without it, a short page is the last one.
            const next = res.headers.get('x-next-page');
            const last = next !== null ? next.trim() === '' : list.length < 100;
            if (last) return { entries, truncated: false };
          }
          return { entries, truncated: true };
        },
        readFile: (path, size) => read(rawUrl(path), path, size),
        rawUrl,
      };
    }
    case 'codeberg': {
      const api = `https://codeberg.org/api/v1/repos/${src.projectPath}`;
      const rawUrl = (path: string) => `${api}/raw/${enc(path)}?ref=${ref}`;
      return {
        async listTree() {
          const entries: TreeEntry[] = [];
          for (let page = 1; page <= MAX_TREE_PAGES; page++) {
            const res = await get(fetchImpl, `${api}/git/trees/${ref}?recursive=true&per_page=1000&page=${page}`, 'codeberg', 'the file list', now);
            const body = await json(res, 'codeberg', 'the file list');
            const list = entriesOf(body?.tree, 'codeberg');
            entries.push(...list);
            // `truncated` = more pages follow; total_count = every entry of the tree
            const total = typeof body?.total_count === 'number' ? body.total_count : null;
            if (body?.truncated !== true || list.length === 0 || (total !== null && entries.length >= total)) return { entries, truncated: false };
          }
          return { entries, truncated: true };
        },
        readFile: (path, size) => read(rawUrl(path), path, size),
        rawUrl,
      };
    }
  }
}

/** "retry after 14:05" in the reader's local time, or a plain sentence when the forge gave no readable reset time. */
export function retryText(retryAt: Date | null): string {
  if (!retryAt || Number.isNaN(retryAt.getTime())) return 'retry in a few minutes';
  const hh = String(retryAt.getHours()).padStart(2, '0');
  const mm = String(retryAt.getMinutes()).padStart(2, '0');
  return `retry after ${hh}:${mm}`;
}

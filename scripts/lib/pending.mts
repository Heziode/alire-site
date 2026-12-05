// Pending-submissions snapshot. Port of increment-0 P4 (_scripts/pending.py) to Node/TS; behaviour kept 1:1.
// Reads the public GitHub API of alire-project/alire-index (open PRs, files, check runs, reviews, base manifests).
// Every request URL is built HERE (paginated with per_page/page); URLs supplied by the server are never followed.
// Only fields that pass strict patterns reach the output (crate, version, enums, PR number, github.com URLs of fixed
// shape); titles, bodies, branches, labels, logins and file paths never do.
import { parse as parseToml } from 'smol-toml';
import { FetchError, type Fetcher } from './fetch.mts';

export const REPO = 'alire-project/alire-index';
export const API = `https://api.github.com/repos/${REPO}`;
export const WEB = `https://github.com/${REPO}`;
export const PREVIOUS = 'https://alire.ada.dev/api/v1/pending.json';
const PATH = /^index\/([a-z0-9_]{2})\/([a-z0-9_]+)\/([a-z0-9_]+)-([0-9A-Za-z.+-]+)\.toml$/;
const SHA = /^[a-f0-9]{40}$/;
const WEBRE = WEB.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const JOB = new RegExp(`^${WEBRE}/actions/runs/[1-9][0-9]*/job/[1-9][0-9]*$`);
const CHECK = new RegExp(`^${WEBRE}/(?:actions/runs/[1-9][0-9]*/job|runs)/[1-9][0-9]*$`);
const TIMESTAMP = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/;
export const BANDS = ['< 1 d', '1–7 d', '7–30 d', '> 30 d'] as const;
const KINDS = new Set(['new-crate', 'new-version', 'modification']);
export const ACTORS: Record<string, string> = {
  draft: 'Author', running: 'Bot', failed: 'Author', cooling: 'Bot', 'auto-merge-pending': 'Bot',
  review: 'A reviewer', 'changes-requested': 'Author', unknown: 'A reviewer',
};
const LABELS: Record<string, string> = {
  'auto-merge: cooling': 'cooling', 'auto-merge: pending': 'auto-merge-pending',
  'auto-merge: manual': 'review', 'auto-merge: veto': 'changes-requested',
};
const RUNNERS: Record<string, string> = {
  'native / ubuntu-latest': 'Linux', 'native / ubuntu-24.04-arm': 'Linux', 'native / macos-15-intel': 'macOS',
  'native / macos-15': 'macOS', 'native / windows-latest': 'Windows',
};
const PLATFORMS = ['Linux', 'macOS', 'Windows'];
const FAILURES = new Set(['failure', 'timed_out', 'action_required', 'startup_failure']);
const MAX_REQUESTS = 750;
const DEADLINE_MS = 120_000;

/** An incomplete or unavailable upstream response (P4 InputError). */
export class InputError extends Error { constructor(m: string) { super(m); this.name = 'InputError'; } }
/** Malformed data inside one PR / snapshot (P4 ValueError): that PR is counted under other_open_count. */
export class DataError extends Error { constructor(m: string) { super(m); this.name = 'DataError'; } }

export interface Row {
  crate: string; version: string; kind: string; age_band: string; state: string; who_acts: string;
  failing_platforms: string[]; failing_job_url: string | null; pr_number: number; pr_url: string;
}
export interface Snapshot { schema_version: 1; snapshot_at: string; rows: Row[]; other_open_count: number }

export function decode(raw: string): any {
  try { return JSON.parse(raw); } catch { throw new InputError('invalid JSON'); }
}

export interface Reply { raw: string; headers: Record<string, string> }

export class GitHub {
  private gets = 0;
  private readonly deadline = performance.now() + DEADLINE_MS;
  private readonly headers: Record<string, string>;
  private readonly fetcher: Fetcher;
  constructor(fetcher: Fetcher, token?: string) {
    this.fetcher = fetcher;
    this.headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (token) this.headers.Authorization = `Bearer ${token}`;
  }
  async get(endpoint: string): Promise<Reply> {
    this.gets++;
    const remaining = this.deadline - performance.now();
    if (remaining <= 0 || this.gets > MAX_REQUESTS) throw new InputError('request budget reached');
    const res = await this.fetcher(API + endpoint, { headers: this.headers, timeoutMs: Math.min(8000, remaining) });
    return { raw: res.body, headers: Object.fromEntries(Object.entries(res.headers).map(([k, v]) => [k.toLowerCase(), v])) };
  }
  async *pages(endpoint: string, key: string | null = null, maxPages = 30): AsyncGenerator<any> {
    const sep = endpoint.includes('?') ? '&' : '?';
    for (let page = 1; page <= maxPages; page++) {
      const { raw, headers } = await this.get(`${endpoint}${sep}per_page=100&page=${page}`);
      let data = decode(raw);
      if (key !== null) data = data !== null && typeof data === 'object' && !Array.isArray(data) ? data[key] : null;
      if (!Array.isArray(data)) throw new InputError('invalid page');
      yield* data;
      // Use only the pagination relation. Construct every request locally.
      if (!/;\s*rel="next"/.test(headers.link ?? '')) return;
    }
    throw new InputError('incomplete pagination');
  }
}

export function timestamp(value: unknown): number {
  if (typeof value !== 'string' || !TIMESTAMP.test(value)) throw new DataError('invalid timestamp');
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().replace('.000Z', 'Z') !== value) throw new DataError('invalid timestamp');
  return ms;
}

export function ageBand(createdAt: unknown, now: Date): string {
  const days = (now.getTime() - timestamp(createdAt)) / 86_400_000;
  if (days < 0) throw new DataError('future creation date');
  if (days < 1) return BANDS[0];
  if (days < 7) return BANDS[1];
  if (days <= 30) return BANDS[2];
  return BANDS[3];
}

export function pathParts(filename: unknown): [string, string] | null {
  const m = typeof filename === 'string' && filename.length <= 255 ? PATH.exec(filename) : null;
  if (!m) return null;
  const [, prefix, crate, stem, version] = m as unknown as [string, string, string, string, string];
  if (crate !== stem || prefix !== crate.slice(0, 2)) return null;
  return [crate, version];
}

type Ident = [0, number] | [1, string];
interface Sem { major: number; minor: number; patch: number; release: boolean; ids: Ident[] }

export function semver(version: string): Sem {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(version);
  if (!m) throw new DataError('invalid base version');
  const pre = m[4];
  const ids = (pre ?? '').split('.').map((p): Ident => (/^\d+$/.test(p) ? [0, Number(p)] : [1, p]));
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), release: pre === undefined, ids };
}
const c = <T extends number | string | boolean>(a: T, b: T) => (a < b ? -1 : a > b ? 1 : 0);
function cmpSem(a: Sem, b: Sem): number {
  const head = c(a.major, b.major) || c(a.minor, b.minor) || c(a.patch, b.patch) || c(a.release, b.release);
  if (head) return head;
  for (let i = 0; i < Math.min(a.ids.length, b.ids.length); i++) {
    const r = c(a.ids[i]![0], b.ids[i]![0]) || c(a.ids[i]![1] as never, b.ids[i]![1] as never);
    if (r) return r;
  }
  return c(a.ids.length, b.ids.length);
}

async function releaseKind(api: GitHub, filename: string, crate: string, status: string, base: string, login: unknown): Promise<string | null> {
  const directory = filename.slice(0, filename.lastIndexOf('/'));
  let raw: string;
  try {
    raw = (await api.get(`/contents/${directory}?ref=${base}`)).raw;
  } catch (e) {
    if (e instanceof FetchError && e.status === 404 && status === 'added') return 'new-crate';
    throw e;
  }
  const entries = decode(raw);
  if (!Array.isArray(entries)) throw new InputError('invalid base directory');
  if (entries.length >= 1000) throw new InputError('incomplete base directory');
  const releases: { sem: Sem; path: string }[] = [];
  for (const entry of entries) {
    const path = entry !== null && typeof entry === 'object' ? entry.path : null;
    const parts = pathParts(path);
    if (parts && path.startsWith(directory + '/') && parts[0] === crate && entry.type === 'file') releases.push({ sem: semver(parts[1]), path });
  }
  if (releases.length === 0 || typeof login !== 'string') return null;
  const latest = releases.reduce((a, b) => (cmpSem(a.sem, b.sem) || c(a.path, b.path)) >= 0 ? a : b).path;
  const entry = decode((await api.get(`/contents/${encodeURI(latest)}?ref=${base}`)).raw);
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry) || entry.encoding !== 'base64') throw new InputError('invalid base manifest response');
  const content = entry.content;
  if (typeof content !== 'string' || content.length > 1024 * 1024) throw new DataError('invalid base manifest');
  const b64 = content.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 !== 0) throw new DataError('invalid base manifest');
  let manifest: Record<string, unknown>;
  try { manifest = parseToml(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(b64, 'base64'))); } catch { throw new DataError('invalid base manifest'); }
  const maintainers = manifest['maintainers-logins'];
  if (!Array.isArray(maintainers) || !maintainers.some((m) => typeof m === 'string' && m.toLowerCase() === login.toLowerCase())) return null;
  const existing = releases.some((r) => r.path === filename);
  if (status === 'added' && !existing) return 'new-version';
  if (status === 'modified' && existing) return 'modification';
  return null;
}

async function checkStatus(api: GitHub, head: string): Promise<[boolean, string[], string | null]> {
  let running = false;
  const failed = new Set<string>();
  const urls: string[] = [];
  for await (const check of api.pages(`/commits/${head}/check-runs?filter=latest`, 'check_runs')) {
    if (check === null || typeof check !== 'object' || check.app === null || typeof check.app !== 'object') continue;
    if (check.app.slug !== 'github-actions' || check.head_sha !== head) continue;
    const htmlUrl = check.html_url;
    if (typeof htmlUrl !== 'string' || !CHECK.test(htmlUrl)) continue;
    const name = check.name;
    const platform = typeof name === 'string' && Object.hasOwn(RUNNERS, name) ? RUNNERS[name] : undefined;
    if (platform === undefined) continue;
    const status = check.status;
    const conclusion = check.conclusion;
    running ||= ['queued', 'in_progress', 'requested', 'waiting', 'pending'].includes(status);
    if (status === 'completed' && typeof conclusion === 'string' && FAILURES.has(conclusion)) {
      failed.add(platform);
      const url = check.details_url;
      if (typeof url === 'string' && JOB.test(url)) urls.push(url);
    }
  }
  return [running, PLATFORMS.filter((p) => failed.has(p)), urls.length ? urls.reduce((a, b) => (b < a ? b : a)) : null];
}

async function changesRequested(api: GitHub, number: number): Promise<boolean> {
  const reviews = new Map<number, string>();
  for await (const review of api.pages(`/pulls/${number}/reviews`)) {
    if (review === null || typeof review !== 'object' || review.user === null || typeof review.user !== 'object') continue;
    const user = review.user.id;
    const state = review.state;
    if (Number.isInteger(user) && ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(state)) reviews.set(user, state);
  }
  return [...reviews.values()].includes('CHANGES_REQUESTED');
}

export async function normalizePr(api: GitHub, pr: any, now: Date): Promise<Row | null> {
  const number = pr.number;
  if (!Number.isInteger(number) || number <= 0) return null;
  const files: any[] = [];
  for await (const f of api.pages(`/pulls/${number}/files`)) files.push(f);
  if (files.length >= 3000 || files.some((f) => f === null || typeof f !== 'object' || Array.isArray(f))) return null;
  const matches = files.filter((f) => typeof f.filename === 'string' && PATH.test(f.filename));
  if (matches.length !== 1) return null;
  const entry = matches[0];
  const filename: string = entry.filename;
  const parts = pathParts(filename);
  const status = entry.status;
  if (parts === null || (status !== 'added' && status !== 'modified')) return null;
  const [crate, version] = parts;
  const base = pr.base.sha;
  const head = pr.head.sha;
  if (![base, head].every((v) => typeof v === 'string' && SHA.test(v))) return null;
  const age = ageBand(pr.created_at, now);
  const draft = pr.draft;
  if (typeof draft !== 'boolean') return null;
  const kind = await releaseKind(api, filename, crate, status, base, pr.user.login);
  if (kind === null) return null;
  let platforms: string[] = [];
  let url: string | null = null;
  let state: string;
  if (draft) {
    state = 'draft';
  } else {
    const [running, failed, jobUrl] = await checkStatus(api, head);
    const labels = new Set<string>();
    for (const l of pr.labels) if (l !== null && typeof l === 'object' && typeof l.name === 'string' && Object.hasOwn(LABELS, l.name)) labels.add(LABELS[l.name]!);
    if (running) state = 'running';
    else if (failed.length) { state = 'failed'; platforms = failed; url = jobUrl; }
    else if (labels.has('cooling')) state = 'cooling';
    else if (labels.has('auto-merge-pending')) state = 'auto-merge-pending';
    else if (labels.has('review') || kind === 'new-crate') state = 'review';
    else if (labels.has('changes-requested') || (await changesRequested(api, number))) state = 'changes-requested';
    else state = 'unknown';
  }
  return {
    crate, version, kind, age_band: age, state, who_acts: ACTORS[state]!, failing_platforms: platforms,
    failing_job_url: url, pr_number: number, pr_url: `${WEB}/pull/${number}`,
  };
}

/** RFC 3339 UTC with whole seconds (the only timestamp shape the snapshot carries). */
export const isoSeconds = (d: Date) => {
  const ms = d.getTime();
  if (!Number.isFinite(ms)) throw new RangeError('invalid fetch instant');
  return new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z');
};

/**
 * P4 build_snapshot: snapshot_at = `fetchedAt`, the instant the PR data is fetched. It is an INPUT of the build (the
 * caller injects the clock; fixture and determinism builds pin it), not the build time. Every age band is computed
 * against that same instant, so identical responses + identical fetchedAt => identical bytes, whatever BUILT_AT is.
 */
export async function buildSnapshot(api: GitHub, fetchedAt: Date): Promise<Snapshot> {
  const snapshotAt = isoSeconds(fetchedAt);
  const at = new Date(Date.parse(snapshotAt));
  const rows: Row[] = [];
  let other = 0;
  const seen = new Set<number>();
  for await (const pr of api.pages('/pulls?state=open&sort=created&direction=asc')) {
    let row: Row | null;
    try {
      const number = pr.number;
      if (Number.isInteger(number) && seen.has(number)) continue;
      if (Number.isInteger(number)) seen.add(number);
      row = await normalizePr(api, pr, at);
    } catch (e) {
      // P4: ValueError/AttributeError/KeyError/TypeError => this PR is "other". Transport/budget errors propagate.
      if (e instanceof DataError || e instanceof TypeError) row = null;
      else throw e;
    }
    if (row === null) other++;
    else rows.push(row);
  }
  return { schema_version: 1, snapshot_at: snapshotAt, rows, other_open_count: other };
}

const ROW_KEYS = ['crate', 'version', 'kind', 'age_band', 'state', 'who_acts', 'failing_platforms', 'failing_job_url', 'pr_number', 'pr_url'].sort();
const sameKeys = (o: object, keys: string[]) => { const k = Object.keys(o).sort(); return k.length === keys.length && k.every((x, i) => x === keys[i]); };
const isPlain = (v: unknown): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v);

export function validSnapshot(snapshot: unknown, now: Date): snapshot is Snapshot {
  try {
    if (!isPlain(snapshot) || !sameKeys(snapshot, ['schema_version', 'snapshot_at', 'rows', 'other_open_count'].sort())) return false;
    if (snapshot.schema_version !== 1) return false;
    if (timestamp(snapshot.snapshot_at) > now.getTime()) return false;
    const { rows, other_open_count: other } = snapshot;
    if (!Array.isArray(rows) || !Number.isInteger(other) || !(other >= 0 && other <= 3000)) return false;
    if (rows.length + other > 3000) return false;
    const numbers = new Set<number>();
    for (const row of rows) {
      if (!isPlain(row) || !sameKeys(row, ROW_KEYS)) return false;
      const { crate, version } = row;
      if (typeof crate !== 'string' || typeof version !== 'string') return false;
      const p = pathParts(`index/${crate.slice(0, 2)}/${crate}/${crate}-${version}.toml`);
      if (!p || p[0] !== crate || p[1] !== version) return false;
      const state = row.state;
      if (typeof state !== 'string' || !Object.hasOwn(ACTORS, state)) return false;
      if (!KINDS.has(row.kind) || !(BANDS as readonly string[]).includes(row.age_band) || ACTORS[state] !== row.who_acts) return false;
      const number = row.pr_number;
      if (!Number.isInteger(number) || number <= 0 || numbers.has(number) || row.pr_url !== `${WEB}/pull/${number}`) return false;
      numbers.add(number);
      const { failing_platforms: platforms, failing_job_url: url } = row;
      if (!Array.isArray(platforms) || JSON.stringify(platforms) !== JSON.stringify(PLATFORMS.filter((p) => platforms.includes(p)))) return false;
      if ((platforms.length > 0) !== (state === 'failed')) return false;
      if (url !== null && (state !== 'failed' || typeof url !== 'string' || !JOB.test(url))) return false;
    }
  } catch (e) {
    if (e instanceof DataError) return false;
    throw e;
  }
  return true;
}

export const serialize = (s: Snapshot) => JSON.stringify(s, null, 2) + '\n';

export type PendingSource = 'api' | 'cache' | 'previous' | 'none';
export interface PendingResult {
  /** exact bytes to publish as api/v1/pending.json, null when no snapshot exists */
  raw: string | null;
  snapshot: Snapshot | null;
  source: PendingSource;
  /** why the live refresh was not used (null when source = api) */
  reason: string | null;
  /** the fetch-attempt instant (RFC 3339, seconds): snapshot_at of a live snapshot; the "checked" time otherwise */
  checkedAt: string;
}

/**
 * Refresh policy (P4 + doc 11 S6): live API -> else the last good snapshot kept in the cache (re-validated) -> else the
 * snapshot deployed at PREVIOUS (validated) -> else none. Only FetchError / InputError select a fallback; anything else
 * is a bug and propagates. `fetchedAt` (P4 `now`) is the fetch instant: snapshot_at of a live snapshot, and the bound a
 * fallback snapshot must not be in the future of. A fallback snapshot keeps its OWN snapshot_at (P4).
 */
export async function refreshPending(opts: { fetcher: Fetcher; token?: string; fetchedAt: Date; cachedRaw: string | null }): Promise<PendingResult> {
  const { fetcher, token, cachedRaw } = opts;
  const checkedAt = isoSeconds(opts.fetchedAt);
  const now = new Date(Date.parse(checkedAt));
  let reason: string;
  try {
    const snapshot = await buildSnapshot(new GitHub(fetcher, token), now);
    return { raw: serialize(snapshot), snapshot, source: 'api', reason: null, checkedAt };
  } catch (e) {
    if (!(e instanceof InputError || e instanceof FetchError)) throw e;
    reason = `refresh unavailable: ${e.message}`;
  }
  const usable = (raw: string): Snapshot | null => {
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { return null; }
    return validSnapshot(parsed, now) ? parsed : null;
  };
  if (cachedRaw !== null) {
    const snapshot = usable(cachedRaw);
    if (snapshot) return { raw: cachedRaw, snapshot, source: 'cache', reason, checkedAt };
    reason += '; cached snapshot invalid';
  }
  try {
    const raw = (await fetcher(PREVIOUS, { timeoutMs: 8000 })).body;
    const snapshot = usable(raw);
    if (snapshot) return { raw, snapshot, source: 'previous', reason, checkedAt };
    reason += '; deployed snapshot invalid';
  } catch (e) {
    if (!(e instanceof FetchError)) throw e;
    reason += `; deployed snapshot unavailable: ${e.message}`;
  }
  return { raw: null, snapshot: null, source: 'none', reason, checkedAt };
}

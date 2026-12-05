// alr install facts from the GitHub releases API (doc 11:54, 11:103, M25). A download URL is kept ONLY when it matches
// the allowlist (^https://github\.com/alire-project/alire/releases/download/ plus a strict tail); anything else is
// dropped and reported in `dropped` (the caller records it as degraded). Nothing here trusts API strings: names are
// pattern-checked, the checksum must be sha256:<64 hex>, the date must be RFC 3339 UTC.
import { FetchError, type Fetcher } from './fetch.mts';
import { compareVersions } from './semver.mts';

export const RELEASES_URL = 'https://api.github.com/repos/alire-project/alire/releases?per_page=30';
export const DOWNLOAD_PREFIX = 'https://github.com/alire-project/alire/releases/download/';
/** Prefix allowlist AND a tail of safe path segments (no query, fragment, userinfo, "." / ".." segments, whitespace). */
const ALLOWED = /^https:\/\/github\.com\/alire-project\/alire\/releases\/download\/(?:[A-Za-z0-9._~%+-]+\/)*[A-Za-z0-9._~%+-]+$/;
/**
 * Allowlist. Beyond the prefix + safe-character tail: no percent-encoded dot/slash/backslash (browsers normalize
 * "%2e%2e" to ".." and would climb out of /releases/download/), no dot segments, and the URL must survive WHATWG
 * parsing unchanged with its pathname still under the download prefix.
 */
export const isAllowedDownloadUrl = (u: unknown): u is string => {
  if (typeof u !== 'string' || !ALLOWED.test(u) || /%(2e|2f|5c)/i.test(u)) return false;
  if (u.slice(DOWNLOAD_PREFIX.length).split('/').some((s) => s === '.' || s === '..')) return false;
  try {
    const p = new URL(u);
    return p.href === u && p.pathname.startsWith(new URL(DOWNLOAD_PREFIX).pathname);
  } catch { return false; }
};

const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const TAG = /^v?(\d+\.\d+\.\d+)$/; // stable tags only: no prerelease suffix, not "nightly"
const NAME = /^[A-Za-z0-9._+-]{1,120}$/;
const SHA256 = /^sha256:([0-9a-f]{64})$/;

export interface Asset { name: string; url: string; kind: string; size: number | null; sha256: string | null }
export interface Release { version: string; tag: string; published_at: string; assets: Asset[] }
export interface Dropped { release: string; asset: string; reason: string }

/** Human label of a release file, from the asset name; null label => "Other". */
export function classify(name: string): string {
  const m = /-bin-(aarch64|x86_64|universal)-(linux|macos|windows)\.zip$/.exec(name);
  if (m) return `${{ linux: 'Linux', macos: 'macOS', windows: 'Windows' }[m[2] as 'linux']} ${m[1]} (zip)`;
  if (/-installer-x86_64-windows\.exe$/.test(name)) return 'Windows x86_64 (installer)';
  if (/\.AppImage$/.test(name)) return 'Linux x86_64 (AppImage)';
  if (/-full-sources\.zip$/.test(name)) return 'Full sources (zip)';
  return 'Other';
}

export function normalizeReleases(raw: unknown, max = 3): { releases: Release[]; dropped: Dropped[] } {
  const dropped: Dropped[] = [];
  const out: Release[] = [];
  if (!Array.isArray(raw)) return { releases: [], dropped };
  for (const r of raw) {
    if (r === null || typeof r !== 'object') continue;
    if (r.draft !== false || r.prerelease !== false) continue;
    const tag = typeof r.tag_name === 'string' ? TAG.exec(r.tag_name) : null;
    if (!tag || typeof r.published_at !== 'string' || !RFC3339.test(r.published_at) || Number.isNaN(Date.parse(r.published_at))) continue;
    const assets: Asset[] = [];
    for (const a of Array.isArray(r.assets) ? r.assets : []) {
      const name = a?.name;
      if (typeof name !== 'string' || !NAME.test(name)) { dropped.push({ release: r.tag_name, asset: String(name).slice(0, 60), reason: 'invalid asset name' }); continue; }
      if (!isAllowedDownloadUrl(a.browser_download_url)) { dropped.push({ release: r.tag_name, asset: name, reason: 'download URL outside the allowlist' }); continue; }
      const sum = typeof a.digest === 'string' ? SHA256.exec(a.digest) : null;
      assets.push({ name, url: a.browser_download_url, kind: classify(name), size: Number.isInteger(a.size) && a.size >= 0 ? a.size : null, sha256: sum ? sum[1]! : null });
    }
    assets.sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
    out.push({ version: tag[1]!, tag: r.tag_name, published_at: r.published_at, assets });
  }
  out.sort((a, b) => compareVersions(b.version, a.version));
  return { releases: out.slice(0, max), dropped };
}

/** The fields worth caching (the API body also carries release notes etc.). */
export const slimReleases = (raw: any[]) => raw.map((r) => ({
  tag_name: r?.tag_name, draft: r?.draft, prerelease: r?.prerelease, published_at: r?.published_at,
  assets: Array.isArray(r?.assets) ? r.assets.map((a: any) => ({ name: a?.name, browser_download_url: a?.browser_download_url, size: a?.size, digest: a?.digest })) : [],
}));

export interface InstallData {
  status: 'ok' | 'cached' | 'unavailable';
  /** cache time (RFC 3339) when status = cached; build DATE (YYYY-MM-DD, never the full build time: D15) when unavailable; null when ok */
  as_of: string | null;
  releases: Release[];
}
export interface InstallResult { data: InstallData; dropped: Dropped[]; slim: any[] | null; reason: string | null; cachedAt: string | null }

/** cache = { fetched_at, releases: slim[] } (as written by the caller after a successful run). */
export async function loadInstall(opts: { fetcher: Fetcher; token?: string; fetchedAt: string; cache: { fetched_at: string; releases: any[] } | null }): Promise<InstallResult> {
  const { fetcher, token, fetchedAt, cache } = opts;
  let reason: string;
  try {
    const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetcher(RELEASES_URL, { headers, timeoutMs: 8000 });
    let parsed: unknown;
    try { parsed = JSON.parse(res.body); } catch { throw new FetchError('invalid JSON'); }
    if (!Array.isArray(parsed)) throw new FetchError('unexpected response shape');
    const { releases, dropped } = normalizeReleases(parsed);
    if (releases.length === 0) throw new FetchError('no stable release found');
    return { data: { status: 'ok', as_of: null, releases }, dropped, slim: slimReleases(parsed), reason: null, cachedAt: null };
  } catch (e) {
    if (!(e instanceof FetchError)) throw e;
    reason = e.message;
  }
  // The cache date must be a real instant (round-trips) and not after this fetch: anything else is not a dated last-good copy.
  const dated = (v: unknown) => typeof v === 'string' && RFC3339.test(v) && Number.isFinite(Date.parse(v)) && new Date(Date.parse(v)).toISOString().replace('.000Z', 'Z') === v && Date.parse(v) <= Date.parse(fetchedAt);
  if (cache && dated(cache.fetched_at) && Array.isArray(cache.releases)) {
    const { releases, dropped } = normalizeReleases(cache.releases);
    if (releases.length > 0) return { data: { status: 'cached', as_of: cache.fetched_at, releases }, dropped, slim: null, reason, cachedAt: cache.fetched_at };
    reason += '; cached data unusable';
  } else if (cache) reason += '; cached copy rejected (invalid or future date, or bad shape)';
  return { data: { status: 'unavailable', as_of: fetchedAt.slice(0, 10), releases: [] }, dropped: [], slim: null, reason, cachedAt: null };
}

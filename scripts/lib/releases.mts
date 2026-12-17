// Per-release records (pages, /api/v1/releases.json, /feeds/releases.xml). Built from manifests + the add dates of
// scripts/lib/history.mts. Pure and deterministic: no clock, no network.
import { createHash } from 'node:crypto';
import type { Manifest } from './manifest.mts';
import { compareVersions, isPrerelease } from './semver.mts';
import { normalizeDependencies, normalizeOrigin, type Origin } from './deps.mts';
import { parseMaintainer, type Maintainer } from './obfuscate.mts';
import { safeUrl } from './url.mts';
import { canonicalJson, diffManifests } from './manifest-diff.mts';
import { maskAttr, toParts, toView, type DiffView, type Part } from './diff-view.mts';
import { constraintText } from './manifest-diff.mts';
import { atomXml, type AtomEntry } from './atom.mts';

export const SCHEMA_VERSION = '1.0';
/** Entries in /feeds/releases.xml (newest first). */
export const FEED_LIMIT = 100;
/** Version strings allowed in a URL path segment (every version in the index matches; anything else fails the build). */
const URL_SAFE_VERSION = /^[A-Za-z0-9._+-]+$/;
/** Tag URI authority/date: a stable namespace for feed ids, independent of the host serving the site. */
const TAG_PREFIX = 'tag:alire.ada.dev,2020-09-01:';

/**
 * Everything a release page shows. The manifest facts depend on this release alone; `prev`, `next`, `latest` and `diff` are
 * relative to the releases of the crate PRESENT IN THE INDEX AT BUILD TIME  (a newer or backfilled release changes them).
 */
export interface ReleaseRecord {
  crate: string;
  version: string;
  prerelease: boolean;
  /** false only when the manifest says `available = false` literally. */
  available: boolean;
  /** Date the manifest was first added to the index (RFC 3339 as written by git), null when it predates the history window. */
  date: string | null;
  /** sha256 (hex) of the canonical JSON of the manifest table: changes iff the manifest content changes. */
  cacheKey: string;
  /** Previous release of the crate in version order (prereleases and withdrawn included), null for the first. */
  prev: string | null;
  /** Next release in version order, null for the newest. */
  next: string | null;
  /** Newest release of the crate in version order (what the crate page calls the latest version). */
  latest: string;
  /** Diff vs `prev` in display form (every shown text e-mail-safe, see diff-view.mts); null exactly when `prev` is null. */
  diff: DiffView | null;
  description: string | null;
  licenses: string | null;
  /** The manifest's own entries (a TOML list element each, a scalar one entry): page data only, not in the API JSON. */
  licenses_list: string[];
  tags: string[];
  maintainers: Maintainer[];
  maintainers_logins: string[];
  authors: Maintainer[];
  website: string | null;
  website_href: string | null;
  executables: string[];
  project_files: string[];
  /** Shown form: constraint text (non-string constraints as canonical JSON) with addresses hidden. */
  dependencies: { name: string; constraint: Part[]; condition: { on: string; is: string }[] }[];
  /** `raw` (per-platform origin tables) is dropped: the page does not show it. */
  origin: Origin | null;
  /** Manifest keys not modelled above (build-switches, actions, ...), sorted, names only. */
  other_keys: string[];
}

const MODELLED = new Set([
  'name', 'version', 'description', 'long-description', 'licenses', 'maintainers', 'maintainers-logins', 'authors', 'website',
  'tags', 'depends-on', 'origin', 'executables', 'project-files', 'available',
]);
/** Manifest keys holding people ("Name <address>"). Their values are obfuscated BEFORE diffing: a diff must never carry a plaintext address. */
export const PEOPLE_KEYS = ['maintainers', 'authors'] as const;
const redactPeople = (d: Record<string, any>, warn: (m: string) => void): Record<string, any> => {
  const o = { ...d };
  for (const k of PEOPLE_KEYS) if (k in o) o[k] = strs(o[k]).map((x) => parseMaintainer(x, warn));
  return o;
};
const dropRaw = (o: Origin | null): Origin | null => { if (o === null) return null; const { raw: _raw, ...rest } = o; return rest; };
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? [v] : []);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const releaseUrl = (crate: string, version: string): string => {
  // `index` would be crates/<crate>/index.html, the meta-refresh stub of write-stubs.mjs (no real version is named so; checked by a test on the index).
  if (version === 'index') throw new Error(`${crate} ${version}: version "index" collides with the stub crates/${crate}/index.html`);
  if (!URL_SAFE_VERSION.test(version)) throw new Error(`${crate} ${version}: version is not safe in a URL path`);
  return `crates/${crate}/${version}.html`;
};

/** Release records of every non-external manifest, sorted by crate then version ASCENDING. `dates` keys: `<crate>@<version>`. */
export function buildReleases(manifests: Manifest[], dates: Map<string, string>, warn: (m: string) => void = console.warn): ReleaseRecord[] {
  const byCrate = new Map<string, Manifest[]>();
  for (const m of manifests) {
    if (m.external) continue; // the externals manifest is not a release: no page, no feed entry
    const l = byCrate.get(m.crate) ?? [];
    l.push(m);
    byCrate.set(m.crate, l);
  }
  const out: ReleaseRecord[] = [];
  for (const crate of [...byCrate.keys()].sort(cmp)) {
    const ms = byCrate.get(crate)!.sort((a, b) => compareVersions(a.version!, b.version!));
    ms.forEach((m, i) => {
      const d = m.data;
      const prev = i > 0 ? ms[i - 1]! : null;
      const lic = d.licenses;
      out.push({
        crate,
        version: m.version!,
        prerelease: isPrerelease(m.version!),
        available: d.available !== false,
        date: dates.get(`${crate}@${m.version}`) ?? null,
        cacheKey: createHash('sha256').update(canonicalJson(d)).digest('hex'),
        prev: prev ? prev.version! : null,
        next: i + 1 < ms.length ? ms[i + 1]!.version! : null,
        latest: ms[ms.length - 1]!.version!,
        diff: prev
          ? toView(diffManifests(redactPeople(prev.data, warn), redactPeople(d, warn)), PEOPLE_KEYS,
            { version: prev.version!, prerelease: isPrerelease(prev.version!), withdrawn: prev.data.available === false })
          : null,
        description: str(d.description),
        licenses: Array.isArray(lic) ? lic.join(', ') : lic ? String(lic) : null,
        licenses_list: Array.isArray(lic) ? lic.map(String) : lic ? [String(lic)] : [],
        tags: strs(d.tags),
        maintainers: strs(d.maintainers).map((x) => parseMaintainer(x, warn)),
        maintainers_logins: strs(d['maintainers-logins']),
        authors: strs(d.authors).map((x) => parseMaintainer(x, warn)),
        website: str(d.website),
        website_href: safeUrl(d.website),
        executables: strs(d.executables),
        project_files: strs(d['project-files']),
        dependencies: normalizeDependencies(d['depends-on']).map((x) => ({ name: x.name, constraint: toParts(constraintText(x)), condition: x.condition ?? [] })),
        origin: dropRaw(normalizeOrigin(d.origin)),
        other_keys: Object.keys(d).filter((k) => !MODELLED.has(k)).sort(cmp),
      });
    });
  }
  return out;
}

/**
 * Newest first by INSTANT (git writes committer offsets, so string order is wrong); undated releases last;
 * ties: crate ascending (code point), then version descending (semver order).
 */
export function sortNewestFirst<T extends { crate: string; version: string; date: string | null }>(rs: T[]): T[] {
  const t = (r: T) => (r.date === null ? null : Date.parse(r.date));
  for (const r of rs) if (r.date !== null && Number.isNaN(t(r))) throw new Error(`${r.crate} ${r.version}: date is not RFC 3339: ${JSON.stringify(r.date)}`);
  return [...rs].sort((a, b) => {
    const x = t(a), y = t(b);
    if (x !== y) return x === null ? 1 : y === null ? -1 : y - x;
    return cmp(a.crate, b.crate) || compareVersions(b.version, a.version);
  });
}

/**
 * /api/v1/releases.json. `url` is relative to THIS file (api/v1/), so it resolves under any site prefix.
 * `date: null` = release older than the indexed history window (never replaced by a build time).
 */
export function releasesJson(rs: ReleaseRecord[]): string {
  const sorted = sortNewestFirst(rs);
  return JSON.stringify({
    schema_version: SCHEMA_VERSION,
    count: sorted.length,
    releases: sorted.map((r) => ({
      crate: r.crate, version: r.version, date: r.date, cacheKey: r.cacheKey, url: `../../${releaseUrl(r.crate, r.version)}`,
    })),
  }) + '\n';
}

/**
 * /feeds/releases.xml: the FEED_LIMIT newest DATED releases. Undated releases are not in the feed (an Atom entry needs
 * an `updated` and the build time would be a lie); `skippedUndated` reports how many were left out. `updated` = date of
 * the newest entry. Ids are tag: URIs, so they never change with host or build; links are relative to the feed URL.
 */
export function releasesFeed(rs: ReleaseRecord[]): { xml: string; entries: number; skippedUndated: number } {
  const dated = sortNewestFirst(rs).filter((r): r is ReleaseRecord & { date: string } => r.date !== null);
  const top = dated.slice(0, FEED_LIMIT);
  if (top.length === 0) throw new Error('releases feed: no release has a known date, cannot compute <updated> (index history missing?)');
  const entries: AtomEntry[] = top.map((r) => ({
    id: `${TAG_PREFIX}release/${r.crate}/${r.version}`,
    title: `${r.crate} ${r.version}`,
    updated: r.date,
    href: `../${releaseUrl(r.crate, r.version)}`,
    summary: r.description === null ? null : maskAttr(r.description),
    categories: r.tags,
  }));
  const xml = atomXml({
    id: `${TAG_PREFIX}feeds/releases`,
    title: 'Alire releases',
    subtitle: `The ${FEED_LIMIT} most recent crate releases added to the Alire index`,
    selfHref: 'releases.xml',
    alternateHref: '../crates.html',
    authorName: 'Alire index',
    updated: top[0]!.date,
    entries,
  });
  return { xml, entries: entries.length, skippedUndated: rs.length - dated.length };
}

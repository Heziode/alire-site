import type { Manifest } from './manifest.mts';
import { compareVersions, isPrerelease } from './semver.mts';
import { parseMaintainer, type Maintainer } from './obfuscate.mts';
import { safeUrl } from './url.mts';
import { normalizeDependencies, normalizeOrigin, type Dependency, type Origin } from './deps.mts';
import { buildDependents, buildViaProvides } from './dependents.mts';
import { availableOs, providedNames, providedPairs, systemPackages, toolchainInfo, type SystemPackageSet, type ToolchainInfo } from './variants.mts';

const KNOWN = new Set([
  'name', 'version', 'description', 'long-description', 'licenses', 'maintainers', 'maintainers-logins',
  'authors', 'website', 'tags', 'depends-on', 'origin', 'provides', 'forbids', 'available', 'external',
]);

export interface VersionRecord {
  version: string;
  prerelease: boolean;
  /** false only when the manifest says `available = false` literally. */
  available: boolean;
  /** Date the manifest file was first added to the index (RFC 3339), or null when it predates the clone window. Set by applyReleaseDates(). */
  added_on: string | null;
  origin: Origin | null;
  /** Every manifest key not modelled above (build-switches, gpr-externals, actions, ...), raw. */
  extra: Record<string, unknown>;
}

export interface CrateRecord {
  name: string;
  version: string | null;
  versions: VersionRecord[];
  description: string | null;
  long_description: string | null;
  licenses: unknown;
  tags: string[];
  maintainers: Maintainer[];
  maintainers_logins: string[];
  authors: Maintainer[];
  website: string | null;
  /** safeUrl(website): render links from this, never from `website`. */
  website_href: string | null;
  dependencies: Dependency[];
  dependents: string[];
  external: boolean;
  externals: unknown[];
  provides: unknown;
  forbids: unknown;
  last_modified: string | null;
  freshness: string | null;
  docs_url: string;
  source_link: string | null;
  /** Page variant: 'toolchain' | 'system' (no release, external only) | 'source'. Tombstones are separate records. */
  variant: 'source' | 'system' | 'toolchain';
  /** `executables` of the latest release ([] = library); drives the install block. */
  executables: string[];
  /** OSes the latest release declares itself available on (case(os) only, see availableOs); [] = any / unknown. */
  os_available: string[];
  /** max(#maintainers, #maintainers-logins) of the latest release. */
  maintainer_count: number;
  /** Distro package names from `[[external]] kind = "system"` (empty for non-external crates). */
  system_packages: SystemPackageSet[];
  /** Non-null for toolchains (see variants.mts toolchainInfo for the detection rule). */
  toolchain: ToolchainInfo | null;
  /** Toolchains only: sorted crates (latest releases) depending on this crate or on a virtual crate it provides = direct dependents
   *  + via provides (met or unchecked) + unmet constraint, derived from dependents.mts (lot F6); [] for the other crates. */
  provided_to: string[];
  /** Lot F6: the virtual names this crate provides (same rule as src/lib/providers.ts providersOf: the latest release's
   *  `provides`, plus, for a toolchain, what its externals provide) with, per name, every version a release of the crate
   *  declares for it (`name=version` in any release's `provides`), newest first; [] = no release declares a version
   *  (gnat_external: the version is detected on the user's system). Sorted by name. */
  provided: { name: string; versions: string[] }[];
  /** Earliest release date, only when EVERY release has a known date (else null: history window too short). */
  indexed_since: string | null;
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? [v] : []);
/** Tags are normalized once, here (dette/008): trimmed, lowercased, empty ones dropped, duplicates removed (first occurrence
 *  kept), so facets.json, the tag pages and tagSlug() all see one key per tag. */
export const normalizeTags = (v: unknown): string[] => [...new Set(strs(v).map((t) => t.trim().toLowerCase()).filter((t) => t !== ''))];

function versionRecord(m: Manifest): VersionRecord {
  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(m.data)) if (!KNOWN.has(k)) extra[k] = v;
  return {
    version: m.version!,
    prerelease: isPrerelease(m.version!),
    available: m.data.available !== false,
    added_on: null,
    origin: normalizeOrigin(m.data.origin),
    extra,
  };
}

function providedOf(latestProvides: unknown, toolchain: ToolchainInfo | null, releases: Manifest[]): CrateRecord['provided'] {
  const names = new Set([...providedNames(latestProvides), ...(toolchain?.provides ?? [])]);
  return [...names].sort().map((name) => {
    const vs = new Set<string>();
    for (const m of releases) for (const [n, v] of providedPairs(m.data.provides)) if (n === name && v !== null) vs.add(v);
    return { name, versions: [...vs].sort((a, b) => compareVersions(b, a)) };
  });
}

export function buildCrates(manifests: Manifest[]): CrateRecord[] {
  const byCrate = new Map<string, Manifest[]>();
  for (const m of manifests) {
    const l = byCrate.get(m.crate) ?? [];
    l.push(m);
    byCrate.set(m.crate, l);
  }
  const crates: CrateRecord[] = [];
  for (const name of [...byCrate.keys()].sort()) {
    const ms = byCrate.get(name)!;
    const releases = ms.filter((m) => !m.external).sort((a, b) => compareVersions(b.version!, a.version!));
    const ext = ms.find((m) => m.external);
    const latest = releases[0];
    const d = (latest ?? ext!).data;
    const versions = releases.map(versionRecord);
    const externals = ext && Array.isArray(ext.data.external) ? ext.data.external : [];
    const toolchain = toolchainInfo(name, latest?.data, externals);
    const tags = normalizeTags(d.tags);
    const maintainers = strs(d.maintainers).map((x) => parseMaintainer(x));
    const logins = strs(d['maintainers-logins']);
    crates.push({
      name,
      version: latest ? latest.version : null,
      versions,
      description: str(d.description),
      long_description: str(d['long-description']),
      licenses: d.licenses ?? null,
      tags,
      maintainers,
      maintainers_logins: logins,
      authors: strs(d.authors).map((x) => parseMaintainer(x)),
      website: str(d.website),
      website_href: safeUrl(d.website),
      dependencies: normalizeDependencies(d['depends-on']),
      dependents: [],
      external: !!ext,
      externals,
      provides: d.provides ?? null,
      forbids: d.forbids ?? null,
      last_modified: null,
      freshness: null,
      docs_url: `https://docs.ada.dev/${name}/`,
      source_link: versions[0]?.origin?.source_link ?? null,
      variant: toolchain ? 'toolchain' : latest ? 'source' : 'system',
      executables: strs(latest?.data.executables),
      os_available: availableOs(latest?.data.available),
      maintainer_count: Math.max(maintainers.length, logins.length),
      system_packages: systemPackages(externals),
      toolchain,
      provided_to: [],
      provided: providedOf(d.provides, toolchain, releases),
      indexed_since: null,
    });
  }
  // Reverse index over latest releases (conditional dependencies included).
  const rev = new Map<string, Set<string>>();
  for (const c of crates) {
    for (const dep of c.dependencies) {
      const s = rev.get(dep.name) ?? new Set<string>();
      s.add(c.name);
      rev.set(dep.name, s);
    }
  }
  for (const c of crates) c.dependents = [...(rev.get(c.name) ?? [])].sort();
  // Toolchains: provided_to is DERIVED from the Dependents data (lot F6, one source of truth): the direct dependents (dependents.json
  // `crates`) plus, per provided name, the crates via provides and those with an unmet constraint (`via_provides`). Never itself.
  const direct = buildDependents(crates);
  const via = buildViaProvides(crates, direct);
  for (const c of crates) {
    if (!c.toolchain) continue;
    const s = new Set<string>(direct.get(c.name)!.direct);
    for (const g of via.get(c.name)?.groups ?? []) {
      for (const n of g.dependents) s.add(n);
      for (const u of g.unmet) s.add(u.name);
    }
    c.provided_to = [...s].sort();
  }
  return crates;
}

/**
 * Fills versions[].added_on and indexed_since from `readReleaseDates()` (key `<crate>@<file version>`).
 * A date missing from the map stays null; indexed_since needs every release dated, otherwise an older undated
 * release would make "since <earliest known>" a false statement.
 */
export function applyReleaseDates(crates: CrateRecord[], dates: Map<string, string>): void {
  for (const c of crates) {
    for (const v of c.versions) v.added_on = dates.get(`${c.name}@${v.version}`) ?? null;
    const all = c.versions.map((v) => v.added_on);
    c.indexed_since = all.length > 0 && all.every((d): d is string => d !== null) ? all.reduce((a, b) => (a < b ? a : b)) : null;
  }
}

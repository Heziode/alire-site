import type { Manifest } from './manifest.mts';
import { compareVersions, isPrerelease } from './semver.mts';
import { parseMaintainer, type Maintainer } from './obfuscate.mts';
import { safeUrl } from './url.mts';
import { normalizeDependencies, normalizeOrigin, type Dependency, type Origin } from './deps.mts';

const KNOWN = new Set([
  'name', 'version', 'description', 'long-description', 'licenses', 'maintainers', 'maintainers-logins',
  'authors', 'website', 'tags', 'depends-on', 'origin', 'provides', 'forbids', 'available', 'external',
]);

export interface VersionRecord {
  version: string;
  prerelease: boolean;
  /** false only when the manifest says `available = false` literally. */
  available: boolean;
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
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? [v] : []);

function versionRecord(m: Manifest): VersionRecord {
  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(m.data)) if (!KNOWN.has(k)) extra[k] = v;
  return {
    version: m.version!,
    prerelease: isPrerelease(m.version!),
    available: m.data.available !== false,
    origin: normalizeOrigin(m.data.origin),
    extra,
  };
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
    crates.push({
      name,
      version: latest ? latest.version : null,
      versions,
      description: str(d.description),
      long_description: str(d['long-description']),
      licenses: d.licenses ?? null,
      tags: strs(d.tags),
      maintainers: strs(d.maintainers).map((x) => parseMaintainer(x)),
      maintainers_logins: strs(d['maintainers-logins']),
      authors: strs(d.authors).map((x) => parseMaintainer(x)),
      website: str(d.website),
      website_href: safeUrl(d.website),
      dependencies: normalizeDependencies(d['depends-on']),
      dependents: [],
      external: !!ext,
      externals: ext && Array.isArray(ext.data.external) ? ext.data.external : [],
      provides: d.provides ?? null,
      forbids: d.forbids ?? null,
      last_modified: null,
      freshness: null,
      docs_url: `https://docs.ada.dev/${name}/`,
      source_link: versions[0]?.origin?.source_link ?? null,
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
  return crates;
}

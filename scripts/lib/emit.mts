import type { CrateRecord } from './model.mts';
import type { IndexGitInfo, SyncMethod } from './git.mts';
import { badgeJson, removedBadgeJson, stateBadgeJson } from './badge.mts';
import { incidentsUrl, type Tombstone } from './tombstones.mts';
import { deriveSearchDoc } from '../../src/lib/search/derive.ts';
import { createIndex } from '../../src/lib/search/grammar.ts';
import { computeFacets } from '../../src/lib/search/facets.ts';
import { buildDependents, buildViaProvides, DEPENDENTS_METHOD, VIA_PROVIDES_METHOD } from './dependents.mts';

export const SCHEMA_VERSION = '1.0';
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Minified JSON + trailing newline. Key order = insertion order (set explicitly below). */
export const toJson = (v: unknown): string => JSON.stringify(v) + '\n';

/** meta.json lifetime: a page whose meta is older than this must not present CI results as current (criterion 21). */
export const META_TTL_HOURS = 48;

export interface Outputs {
  /** path relative to the output root -> content */
  api: Map<string, string>;
  badges: Map<string, string>;
  /** `<crate>/state.json` -> content; written under badges/ next to the legacy `<crate>.json` files. */
  stateBadges: Map<string, string>;
  indexJson: object;
  statsJson: object;
  tombstonesJson: object;
  dependentsJson: object;
}

/** How index_synced_at was obtained (scripts/lib/git.mts readIndexSync; docs/data-model.md "Other endpoints"). */
export type { SyncMethod } from './git.mts';

/** Wall-clock / provenance inputs of meta.json. Besides meta.json, built_at and index_synced_at appear only in the two
 * `<time data-volatile>` elements of /status.html (D15, D-J45: no-JS absolute times), never in another page, other JSON,
 * badges, CSS or JS. */
export interface MetaInput {
  /** Build time, RFC 3339 UTC seconds. */
  builtAt: string;
  /** When the index clone was last synced with its remote (RFC 3339 UTC seconds); null without evidence. See SyncMethod.
   * Env INDEX_SYNCED_AT pins it in fixture builds only, like BUILT_AT pins builtAt (git.mts indexSyncOverride). */
  indexSyncedAt: string | null;
  indexSyncedMethod: SyncMethod;
  /** HEAD of the generator (site) repository, null when not determinable. */
  generatorCommit: string | null;
  /** Last crate-CI check matching the served revision. 1a has no CI evidence: always null (doc 11:231, 11:386). */
  lastMatchingCheckAt?: string | null;
  /** Features running on a last-good copy or a fallback ({feature, reason, since}); default none. Written to meta.json `degraded`. */
  degraded?: { feature: string; reason: string; since: string }[];
}

export interface EmitOptions {
  tombstones?: Tombstone[];
  /** Without it meta.json is not emitted (never a made-up clock value). */
  meta?: MetaInput;
}

export type Eligibility = 'current' | 'expired' | 'unverified';

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/**
 * Snapshot eligibility (doc 11:231-232, criterion 21 at 11:386-387): expires_at = last matching check + 48 h;
 * no matching check -> expires_at null and eligibility "unverified" (never derived from the build time);
 * otherwise "current" while `at` (the build time) is before expires_at, else "expired".
 */
export function snapshotEligibility(lastMatchingCheckAt: string | null, at: string): { expires_at: string | null; eligibility: Eligibility } {
  if (lastMatchingCheckAt === null) return { expires_at: null, eligibility: 'unverified' };
  const check = Date.parse(lastMatchingCheckAt);
  if (Number.isNaN(check)) throw new Error(`last_matching_check_at is not a date: ${JSON.stringify(lastMatchingCheckAt)}`);
  const expires = check + META_TTL_HOURS * 3600_000;
  return { expires_at: iso(expires), eligibility: Date.parse(at) < expires ? 'current' : 'expired' };
}

export function buildOutputs(
  crates: CrateRecord[],
  git: Pick<IndexGitInfo, 'commit' | 'committed_at' | 'branch'>,
  opts: EmitOptions = {},
): Outputs {
  const api = new Map<string, string>();
  const badges = new Map<string, string>();
  const stateBadges = new Map<string, string>();

  const indexJson = {
    schema_version: SCHEMA_VERSION,
    generated_at: git.committed_at,
    index_commit: git.commit,
    index_branch: git.branch,
    crate_count: crates.length,
    crates: crates.map((c) => ({
      name: c.name, version: c.version, description: c.description, tags: c.tags, logins: c.maintainers_logins,
    })),
  };
  api.set('index.json', toJson(indexJson));

  for (const c of crates) {
    api.set(`crates/${c.name}.json`, toJson({ schema_version: SCHEMA_VERSION, ...c }));
    badges.set(`${c.name}.json`, badgeJson(c.name, c.version));
    stateBadges.set(`${c.name}/state.json`, stateBadgeJson(c.name, 'active'));
  }

  const tagCounts = new Map<string, number>();
  const logins = new Set<string>();
  let releases = 0;
  for (const c of crates) {
    releases += c.versions.length;
    for (const t of c.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
    for (const l of c.maintainers_logins) logins.add(l);
  }
  const tags: Record<string, number> = {};
  for (const t of [...tagCounts.keys()].sort(cmp)) tags[t] = tagCounts.get(t)!;
  api.set('tags.json', toJson(tags));

  const statsJson = { schema_version: SCHEMA_VERSION, crates: crates.length, releases, maintainers: logins.size, tags: tagCounts.size };
  api.set('stats.json', toJson(statsJson));

  api.set('search-index.json', toJson({
    schema_version: SCHEMA_VERSION,
    docs: crates.map((c) => ({
      id: c.name, name: c.name, description: c.description ?? '', tags: c.tags, logins: c.maintainers_logins, version: c.version,
    })),
  }));

  // Prebuilt MiniSearch index (MiniSearch.loadJSON in the browser, same INDEX_OPTIONS) with the extended search
  // attributes as stored fields, so one file serves the page; and the global facet counts (computeFacets over all docs).
  // search-index.json above stays the plain doc list for API consumers. Live crates only (tombstones are purged).
  // Lot F1-3: each document also carries `used`, its number of DIRECT dependents (the same graph as dependents.json below and the
  // home page's "Most used crates"), the key of `sort:dependents`.
  const dependents = buildDependents(crates);
  const searchDocs = crates.map((c) => ({ ...deriveSearchDoc(c), used: dependents.get(c.name)?.direct.length ?? 0 }));
  api.set('search-minisearch.json', toJson(createIndex(searchDocs)));
  api.set('facets.json', toJson({ schema_version: SCHEMA_VERSION, total: searchDocs.length, ...computeFacets(searchDocs) }));

  // Used by: direct + transitive dependents per live crate (scripts/lib/dependents.mts defines the method; `method` is the
  // text shown on every crate page; keep it in step with docs/data-model.md).
  // Lot F6 (additive keys): dependents via provides, only for the crates that provide a name (CrateRecord.provided); `crates`
  // keeps the direct graph, unchanged, so every existing count (Used by, sort:dependents, Most used) stays the direct one.
  const dependentsJson = {
    schema_version: SCHEMA_VERSION, method: DEPENDENTS_METHOD, crates: Object.fromEntries(dependents),
    via_provides_method: VIA_PROVIDES_METHOD, via_provides: Object.fromEntries(buildViaProvides(crates, dependents)),
  };
  api.set('dependents.json', toJson(dependentsJson));

  // Tombstones: removed crates exist ONLY here, as a page (rendered from tombstonesJson) and as a "removed" badge.
  // They are absent from crates/, index.json, search-index.json, tags and dependents because `crates` holds
  // live manifests only; a tombstone sharing a live name is rejected so the two can never mix.
  const tombstones = opts.tombstones ?? [];
  const live = new Set(crates.map((c) => c.name));
  for (const t of tombstones) {
    if (live.has(t.name)) throw new Error(`tombstone "${t.name}" is also a live crate`);
    badges.set(`${t.name}.json`, removedBadgeJson(t.name));
    stateBadges.set(`${t.name}/state.json`, stateBadgeJson(t.name, 'removed'));
  }
  const tombstonesJson = { schema_version: SCHEMA_VERSION, incidents_url: incidentsUrl(git.branch), tombstones };
  api.set('tombstones.json', toJson(tombstonesJson));

  if (opts.meta) {
    const m = opts.meta;
    const check = m.lastMatchingCheckAt ?? null;
    const { expires_at, eligibility } = snapshotEligibility(check, m.builtAt);
    // BuildMeta in the field order of doc 11:228-232. Sources that do not exist in 1a are null (never invented).
    api.set('meta.json', toJson({
      schema_version: SCHEMA_VERSION,
      index_branch: git.branch,
      index_commit: git.commit,
      index_synced_at: m.indexSyncedAt,
      alr_release: null, // alr releases API not wired in 1a (D14)
      alr_release_at: null,
      docs_coverage_at: null, // no docs list in 1a (D14)
      pr_list_at: null, // no pending-PR list in 1a (D14)
      built_at: m.builtAt,
      generator_commit: m.generatorCommit,
      counts: { crates: crates.length, releases, tombstones: tombstones.length },
      degraded: m.degraded ?? [], // null above = "not wired", not "degraded"; build-docs appends the docs entry (same list as src/generated/degraded.json)
      methods: { index_synced_at: m.indexSyncedMethod, release_dates: 'index-first-add', dependents: 'latest-release-direct' },
      served_revision: git.commit,
      last_matching_check_at: check,
      expires_at,
      eligibility,
    }));
  }

  return { api, badges, stateBadges, indexJson, statsJson, tombstonesJson, dependentsJson };
}

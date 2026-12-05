import type { CrateRecord } from './model.mts';
import type { IndexGitInfo } from './git.mts';
import { badgeJson, removedBadgeJson } from './badge.mts';
import { incidentsUrl, type Tombstone } from './tombstones.mts';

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
  indexJson: object;
  statsJson: object;
  tombstonesJson: object;
}

export interface EmitOptions {
  tombstones?: Tombstone[];
  /**
   * Build time (RFC 3339, seconds). The ONLY wall-clock value of the pipeline: it appears in meta.json and in
   * nothing else under api/ or badges/ (tests/unit/output.test.mts). Without it meta.json is not emitted.
   */
  builtAt?: string;
}

export function buildOutputs(
  crates: CrateRecord[],
  git: Pick<IndexGitInfo, 'commit' | 'committed_at' | 'branch'>,
  opts: EmitOptions = {},
): Outputs {
  const api = new Map<string, string>();
  const badges = new Map<string, string>();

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

  // Tombstones: removed crates exist ONLY here, as a page (rendered from tombstonesJson) and as a "removed" badge.
  // They are absent from crates/, index.json, search-index.json, tags and dependents because `crates` holds
  // live manifests only; a tombstone sharing a live name is rejected so the two can never mix.
  const tombstones = opts.tombstones ?? [];
  const live = new Set(crates.map((c) => c.name));
  for (const t of tombstones) {
    if (live.has(t.name)) throw new Error(`tombstone "${t.name}" is also a live crate`);
    badges.set(`${t.name}.json`, removedBadgeJson(t.name));
  }
  const tombstonesJson = { schema_version: SCHEMA_VERSION, incidents_url: incidentsUrl(git.branch), tombstones };
  api.set('tombstones.json', toJson(tombstonesJson));

  if (opts.builtAt) {
    const expires = new Date(Date.parse(opts.builtAt) + META_TTL_HOURS * 3600_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    api.set('meta.json', toJson({
      schema_version: SCHEMA_VERSION,
      served_revision: git.commit,
      index_branch: git.branch,
      index_commit_date: git.committed_at,
      built_at: opts.builtAt,
      last_matching_check_at: null,
      expires_at: expires,
    }));
  }

  return { api, badges, indexJson, statsJson, tombstonesJson };
}

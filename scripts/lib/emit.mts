import type { CrateRecord } from './model.mts';
import type { IndexGitInfo } from './git.mts';
import { badgeJson } from './badge.mts';

export const SCHEMA_VERSION = '1.0';
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Minified JSON + trailing newline. Key order = insertion order (set explicitly below). */
export const toJson = (v: unknown): string => JSON.stringify(v) + '\n';

export interface Outputs {
  /** path relative to the output root -> content */
  api: Map<string, string>;
  badges: Map<string, string>;
  indexJson: object;
  statsJson: object;
}

export function buildOutputs(crates: CrateRecord[], git: Pick<IndexGitInfo, 'commit' | 'committed_at' | 'branch'>): Outputs {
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

  return { api, badges, indexJson, statsJson };
}

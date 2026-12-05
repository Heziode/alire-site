// Normalisation of `depends-on` (incl. case() blocks) and `origin`.
import { safeUrl } from './url.mts';

export interface Dependency {
  name: string;
  version: string | null;
  /** AND-chain of case() branches; absent when unconditional. */
  condition?: { on: string; is: string }[];
  /** Only present when the constraint was not a plain string. */
  raw?: unknown;
}

const CASE = /^case\((.*)\)$/;

/**
 * `depends-on` parses to an array of tables ([[depends-on]]), possibly with case()
 * sub-tables attached to the last element, or to a single table (only [depends-on.'case(..)'.x]).
 */
export function normalizeDependencies(raw: unknown, cond: { on: string; is: string }[] = []): Dependency[] {
  if (raw == null) return [];
  if (Array.isArray(raw)) return raw.flatMap((r) => normalizeDependencies(r, cond));
  if (typeof raw !== 'object') return [];
  const out: Dependency[] = [];
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const m = CASE.exec(k);
    if (m) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const [branch, sub] of Object.entries(v as Record<string, unknown>)) {
          out.push(...normalizeDependencies(sub, [...cond, { on: m[1]!, is: branch }]));
        }
      }
      continue;
    }
    const d: Dependency = { name: k, version: typeof v === 'string' ? v : null };
    if (cond.length) d.condition = cond;
    if (typeof v !== 'string') d.raw = v;
    out.push(d);
  }
  return out;
}

export interface Origin {
  kind: 'git' | 'hg' | 'svn' | 'archive' | 'platform-specific' | 'unknown';
  url: string | null;
  repository: string | null;
  commit: string | null;
  hashes: string[];
  subdir: string | null;
  archive_name: string | null;
  binary: boolean;
  source_link: string | null;
  /** safeUrl() companions: null when the raw value is not an openable http(s) URL. Render links from these. */
  repository_href: string | null;
  source_href: string | null;
  /** "README at pinned commit": <repository>/tree/<commit> for git origins on github.com/gitlab.com, else null. Link only, nothing is fetched. */
  readme_href: string | null;
  /** Only for platform-specific origins (case() inside [origin]). */
  raw?: unknown;
}

export function normalizeOrigin(raw: any): Origin | null {
  if (raw == null || typeof raw !== 'object') return null;
  const base: Origin = {
    kind: 'unknown', url: null, repository: null, commit: null, hashes: [],
    subdir: null, archive_name: null, binary: false, source_link: null,
    repository_href: null, source_href: null, readme_href: null,
  };
  if (Object.keys(raw).some((k) => CASE.test(k))) {
    return { ...base, kind: 'platform-specific', raw };
  }
  const url = typeof raw.url === 'string' ? raw.url : null;
  const o: Origin = {
    ...base,
    url,
    commit: typeof raw.commit === 'string' ? raw.commit : null,
    hashes: Array.isArray(raw.hashes) ? raw.hashes.map(String) : [],
    subdir: typeof raw.subdir === 'string' ? raw.subdir : null,
    archive_name: typeof raw['archive-name'] === 'string' ? raw['archive-name'] : null,
    binary: raw.binary === true,
  };
  if (url === null) return o;
  const vcs = /^(git|hg|svn)\+(.+)$/.exec(url);
  if (vcs) {
    o.kind = vcs[1] as 'git' | 'hg' | 'svn';
    o.repository = vcs[2]!.replace(/\.git$/, '');
    o.source_link = o.kind === 'git' && o.commit && /^https:\/\/(github\.com|gitlab\.com)\//.test(o.repository)
      ? `${o.repository}/tree/${o.commit}`
      : url;
  } else {
    o.kind = 'archive';
    o.source_link = url;
  }
  o.repository_href = safeUrl(o.repository);
  o.source_href = safeUrl(o.source_link);
  if (o.kind === 'git' && o.commit && o.repository && /^https:\/\/(github\.com|gitlab\.com)\//.test(o.repository)) {
    o.readme_href = safeUrl(`${o.repository}/tree/${o.commit}`);
  }
  return o;
}

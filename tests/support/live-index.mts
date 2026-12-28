// Live-index checks whose eligibility comes from an INDEPENDENT source: the index FILES (each manifest's parsed TOML, as
// scripts/lib/manifest.mts readIndex returns it), never the search documents, facets or pages under test. So a regression that
// drops tags or logins from the output cannot turn its own check into a skip: when the index files carry tags (logins), every
// search doc must carry exactly them and the live queries run; a check stands down only when the index itself has none.
// The view below re-derives, on its own, the one fact it needs from the model: the latest release of a crate is its highest
// version (semver.mts sortVersionsDesc, unit-tested in tests/unit/semver.test.mts), else the external manifest.
import assert from 'node:assert/strict';
import { sortVersionsDesc } from '../../scripts/lib/semver.mts';

export interface RawManifest { crate: string; version: string | null; external: boolean; data: Record<string, unknown> }
export interface RawCrate {
  name: string;
  /** Tags of the latest manifest as the index files spell them (trimmed, case-folded, de-duplicated, empty ones dropped). */
  tags: string[];
  /** maintainers-logins of the latest manifest, verbatim. */
  logins: string[];
  /** Release versions (external manifest excluded), highest first. */
  versions: string[];
  /** Parsed TOML of the latest manifest (the external one for a crate without releases). */
  data: Record<string, unknown>;
  /** Page variant by the documented rule (scripts/lib/model.mts, variants.mts toolchainInfo), re-derived from the files:
   *  provides "gnat" (latest release or any external) or named gprbuild -> toolchain; else a release -> source; else system. */
  variant: 'source' | 'system' | 'toolchain';
}
export interface Doc { name: string; tags: string[]; logins: string[] }

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : typeof v === 'string' ? [v] : []);
export const tagSet = (ts: string[]): string[] => [...new Set(ts.map((t) => t.trim().toLowerCase()).filter((t) => t !== ''))].sort();

export function rawCrates(manifests: RawManifest[]): RawCrate[] {
  const by = new Map<string, RawManifest[]>();
  for (const m of manifests) by.set(m.crate, [...(by.get(m.crate) ?? []), m]);
  return [...by.keys()].sort().map((name) => {
    const ms = by.get(name)!;
    const versions = sortVersionsDesc(ms.filter((m) => !m.external).map((m) => m.version!));
    const latest = versions.length > 0 ? ms.find((m) => !m.external && m.version === versions[0])! : ms.find((m) => m.external)!;
    const ext = ms.find((m) => m.external);
    const externals = ext && Array.isArray(ext.data.external) ? (ext.data.external as Record<string, unknown>[]) : [];
    const provides = [latest.external ? undefined : latest.data.provides, ...externals.map((e) => e?.provides)]
      .flatMap((p) => list(p)).map((p) => /^[a-z0-9_]+/i.exec(p.trim())?.[0]?.toLowerCase());
    const variant = provides.includes('gnat') || name === 'gprbuild' ? 'toolchain' : versions.length > 0 ? 'source' : 'system';
    return { name, tags: tagSet(list(latest.data.tags)), logins: list(latest.data['maintainers-logins']), versions, data: latest.data, variant };
  });
}

/** `depends-on` of a manifest as written in the index files: every [name, constraint] pair, case() branches walked (any branch). */
export function depsOf(data: Record<string, unknown>): [string, string][] {
  const out: [string, string][] = [];
  const walk = (o: unknown): void => {
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
      if (k.startsWith('case(')) { for (const b of Object.values((v ?? {}) as Record<string, unknown>)) walk(b); continue; }
      out.push([k, typeof v === 'string' ? v : typeof (v as { version?: unknown })?.version === 'string' ? (v as { version: string }).version : '*']);
    }
  };
  walk(data['depends-on']);
  return out;
}

/** Query-safe values only: a tag or login a query can name as ONE term (manifest text may hold spaces, '#', '@', ...). */
const QUERY_SAFE = /^[A-Za-z0-9][A-Za-z0-9_.+-]*$/;

/**
 * Tags of the search docs vs the index files, then live `#a` / `#a #b` queries.
 * Every doc's tag set must equal its crate's (an index with tags and docs without them FAILS here). Returns
 * 'index-has-no-tags' only when no manifest of the index carries a tag; `pair` is a common tag pair sharing a crate, chosen
 * from the index files, or undefined when the files have none (each crate carrying a single tag is a valid index).
 */
export function checkLiveTags(docs: Doc[], names: (q: string) => string[], raw: RawCrate[]): { status: 'checked' | 'index-has-no-tags'; pair?: [string, string] } {
  const byName = new Map(docs.map((d) => [d.name, d] as const));
  assert.deepEqual([...byName.keys()].sort(), raw.map((r) => r.name), 'search docs = crates of the index files');
  for (const r of raw) assert.deepEqual(tagSet(byName.get(r.name)!.tags), r.tags, `${r.name}: search-doc tags = tags of its latest manifest`);
  const count = new Map<string, number>();
  for (const r of raw) for (const t of r.tags) count.set(t, (count.get(t) ?? 0) + 1);
  if (count.size === 0) return { status: 'index-has-no-tags' };
  const owners = (t: string) => raw.filter((r) => r.tags.includes(t)).map((r) => r.name);
  const top = [...count].filter(([t]) => QUERY_SAFE.test(t)).sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1)).slice(0, 25).map(([t]) => t);
  for (const t of top.slice(0, 5)) assert.deepEqual(names(`#${t}`).sort(), owners(t), `#${t} = the crates whose latest manifest carries it`);
  let pair: [string, string] | undefined;
  for (const a of top) for (const b of top) if (!pair && a < b && owners(a).some((n) => owners(b).includes(n))) pair = [a, b];
  if (pair) {
    const B = owners(pair[1]);
    assert.deepEqual(names(`#${pair[0]} #${pair[1]}`).sort(), owners(pair[0]).filter((n) => B.includes(n)), `#${pair[0]} #${pair[1]} = intersection`);
  }
  return { status: 'checked', pair };
}

/**
 * Logins of the search docs vs the index files, then live `@login` / `@a @b` queries (case-insensitive substring, several =
 * OR). Every doc's logins must equal its crate's (an index with logins and docs without them FAILS here). Returns
 * 'index-has-no-logins' only when no manifest of the index lists a login.
 */
export function checkLiveLogins(docs: Doc[], names: (q: string) => string[], raw: RawCrate[]): { status: 'checked' | 'index-has-no-logins' } {
  const byName = new Map(docs.map((d) => [d.name, d] as const));
  assert.deepEqual([...byName.keys()].sort(), raw.map((r) => r.name), 'search docs = crates of the index files');
  for (const r of raw) assert.deepEqual(byName.get(r.name)!.logins, r.logins, `${r.name}: search-doc logins = maintainers-logins of its latest manifest`);
  const all = [...new Set(raw.flatMap((r) => r.logins))];
  if (all.length === 0) return { status: 'index-has-no-logins' };
  const oracle = (ls: string[]) => raw.filter((r) => r.logins.some((x) => ls.some((l) => x.toLowerCase().includes(l.toLowerCase())))).map((r) => r.name);
  const q = all.filter((l) => QUERY_SAFE.test(l)).sort().slice(0, 40);
  for (const l of q) assert.deepEqual(names(`@${l}`).sort(), oracle([l]), `@${l}`);
  for (let i = 0; i + 1 < q.length; i++) assert.deepEqual(names(`@${q[i]} @${q[i + 1]}`).sort(), oracle([q[i]!, q[i + 1]!]), `@${q[i]} @${q[i + 1]}`);
  return { status: 'checked' };
}

// Facet counts and query editing (pure, erasable TS). The query string is the single source of truth: a facet is
// just a grammar term (`#tag`, `is:spark`, `target:arm`, `state:stable`); clicking one edits the query (toggleTerm).
import type { CrateDoc } from './grammar.ts';
import { IS_TAG_ALIASES } from './derive.ts';

export type Facet = { value: string; count: number };
export type FacetGroup = 'tags' | 'is' | 'target' | 'state' | 'os';
export type Facets = Record<FacetGroup, Facet[]>;
/** The groups of the list page's Filters (lot F1): the groups of computeFacets plus the maintainers (`@login`, loginFacets). */
export type ListFacetGroup = FacetGroup | 'logins';

/** Grammar term for a facet value. */
export const facetTerm = (group: ListFacetGroup, value: string): string =>
  group === 'tags' ? `#${value}` : group === 'logins' ? `@${value}` : `${group}:${value}`;

/** Visible wording of a facet value. */
export const facetLabel = (group: ListFacetGroup, value: string): string => `${group === 'tags' ? '#' : group === 'logins' ? '@' : ''}${value}`;

/** The Filters of the list page for the empty query, computed at build (lot F1-7): per group, the first values and the number of values. */
export type FirstFacets = Record<ListFacetGroup, { values: Facet[]; total: number }>;
export const LIST_FACET_GROUPS: readonly ListFacetGroup[] = ['tags', 'logins', 'is', 'target', 'os', 'state'];
/** Values of a group in the first HTML: about the bounded box of a group (max-h-60 = 15 rem, eight rows of two or three chips in the
 * 16 rem column). While they stand in, a group with more values has a box of that fixed height (CrateSearch.svelte), so nothing moves when
 * the index brings the others (up to FACET_RENDER_MAX); more values would weigh on the raw HTML of /crates.html (the 500 000-byte guard of
 * tests/e2e/crates-list.spec.ts). */
export const FACET_FIRST_PAINT = 16;

/** Compact text form of FirstFacets for the island's props (`group total value:count …|…`): about 15 bytes a value instead of 60 in JSON. */
export function encodeFacets(f: FirstFacets): string {
  return LIST_FACET_GROUPS.map((g) => [g, f[g].total, ...f[g].values.map((v) => `${v.value}:${v.count}`)].join(' ')).join('|');
}
/** Inverse of encodeFacets. A malformed or empty string gives null (the island then waits for the index, as before lot F1). */
export function decodeFacets(s: string): FirstFacets | null {
  if (!s) return null;
  const out = {} as FirstFacets;
  for (const part of s.split('|')) {
    const [g, total, ...vals] = part.split(' ');
    if (!LIST_FACET_GROUPS.includes(g as ListFacetGroup) || !/^\d+$/.test(total ?? '')) return null;
    const values: Facet[] = [];
    for (const v of vals) {
      const i = v.lastIndexOf(':');
      const count = Number(v.slice(i + 1));
      if (i <= 0 || !Number.isInteger(count)) return null;
      values.push({ value: v.slice(0, i), count });
    }
    out[g as ListFacetGroup] = { values, total: Number(total) };
  }
  return LIST_FACET_GROUPS.every((g) => out[g]) ? out : null;
}

/**
 * The maintainer facet: each login of `vocab` (the logins of the whole index, lower case) with the number of `docs` that `@login` keeps.
 * The grammar matches a login as a substring (`@fab` keeps every crate with a maintainer whose login contains "fab"), so the count of a
 * login that is part of a longer one includes the crates of the longer one: the count is what a click on it shows. Zero counts are dropped.
 */
export function loginFacets(docs: CrateDoc[], vocab: string[]): Facet[] {
  const inside = new Map<string, string[]>(); // a login of a doc -> the vocabulary logins it contains
  const m = new Map<string, number>();
  for (const d of docs) {
    const hit = new Set<string>();
    for (const raw of d.logins) {
      const l = raw.toLowerCase();
      let vs = inside.get(l);
      if (!vs) inside.set(l, (vs = vocab.filter((v) => l.includes(v))));
      for (const v of vs) hit.add(v);
    }
    for (const v of hit) m.set(v, (m.get(v) ?? 0) + 1);
  }
  return [...m].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
}

function tally(values: Iterable<string>): Facet[] {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
}

/** Counts over exactly the given docs (the current result set), most frequent first, ties A-Z. Tags are lowercased like the grammar. */
export function computeFacets(docs: CrateDoc[]): Facets {
  return {
    tags: tally(docs.flatMap((d) => [...new Set(d.tags.map((t) => t.toLowerCase()))])),
    is: tally(docs.flatMap((d) => d.flags ?? [])),
    target: tally(docs.flatMap((d) => d.targets ?? [])),
    state: tally(docs.flatMap((d) => (d.state ? [d.state] : []))),
    os: tally(docs.flatMap((d) => d.os ?? [])),
  };
}

/** Case-folded term with a legacy `is:` tag alias replaced by its tag, so a typed `is:spark-declared` is the facet term `#spark`. */
const canon = (t: string): string => {
  const l = t.toLowerCase();
  const a = l.startsWith('is:') && Object.hasOwn(IS_TAG_ALIASES, l.slice(3)) ? IS_TAG_ALIASES[l.slice(3)] : undefined;
  return a ? `#${a}` : l;
};
const same = (a: string, b: string) => canon(a) === canon(b);

export const hasTerm = (q: string, term: string): boolean => q.split(' ').some((t) => same(t, term));

/** Adds `term` to the query, or removes every occurrence of it when present. Other terms (and their order) are kept. */
export function toggleTerm(q: string, term: string): string {
  if (hasTerm(q, term)) return q.split(' ').filter((t) => !same(t, term)).join(' ').trim();
  const base = q.trim();
  return base ? `${base} ${term}` : term;
}

// Facet counts and query editing (pure, erasable TS). The query string is the single source of truth: a facet is
// just a grammar term (`#tag`, `is:spark`, `target:arm`, `state:stable`); clicking one edits the query (toggleTerm).
import type { CrateDoc } from './grammar.ts';
import { IS_ALIASES } from './derive.ts';

export type Facet = { value: string; count: number };
export type FacetGroup = 'tags' | 'is' | 'target' | 'state' | 'os';
export type Facets = Record<FacetGroup, Facet[]>;

/** Grammar term for a facet value. */
export const facetTerm = (group: FacetGroup, value: string): string =>
  group === 'tags' ? `#${value}` : `${group}:${value}`;

/** Visible wording of the few facet values whose raw word would mislead: `is:spark` is what a manifest DECLARES, never proof. */
export const facetLabel = (group: FacetGroup, value: string): string =>
  group === 'is' && value === 'spark' ? 'SPARK declared' : `${group === 'tags' ? '#' : ''}${value}`;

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

/** Case-folded term with an `is:` alias replaced by its flag, so a typed `is:spark-declared` is the facet term `is:spark`. */
const canon = (t: string): string => {
  const l = t.toLowerCase();
  const a = l.startsWith('is:') && Object.hasOwn(IS_ALIASES, l.slice(3)) ? IS_ALIASES[l.slice(3)] : undefined;
  return a ? `is:${a}` : l;
};
const same = (a: string, b: string) => canon(a) === canon(b);

export const hasTerm = (q: string, term: string): boolean => q.split(' ').some((t) => same(t, term));

/** Adds `term` to the query, or removes every occurrence of it when present. Other terms (and their order) are kept. */
export function toggleTerm(q: string, term: string): string {
  if (hasTerm(q, term)) return q.split(' ').filter((t) => !same(t, term)).join(' ').trim();
  const base = q.trim();
  return base ? `${base} ${term}` : term;
}

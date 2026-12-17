// Suggestions of query terms (lot F1-5): `#sp` -> #spark, `@fab` -> maintainer logins. Pure, erasable TS (tests/unit/search-suggest.test.mts).
// The search box (CrateSearch.svelte, header, home and list page) shows them while the caret is in a `#tag`, `-#tag` or `@login` term;
// anywhere else the header and home boxes suggest crates, the list page nothing (its results are the list).
import type { CrateDoc } from './grammar.ts';
import type { Facet } from './facets.ts';

/** At most this many term suggestions. */
export const TERM_SUGGESTIONS_MAX = 8;

export type TermContext = {
  /** Offsets of the whole term in the query (what an accepted suggestion replaces). */
  start: number;
  end: number;
  sigil: '#' | '-#' | '@';
  /** What is typed after the sigil, up to the caret, lower case. */
  prefix: string;
};

/** The `#`, `-#` or `@` term the caret is in (or right after), else null. Terms are separated by one space, as in the grammar. */
export function termAt(q: string, caret: number): TermContext | null {
  if (caret < 0 || caret > q.length) return null;
  const start = q.lastIndexOf(' ', caret - 1) + 1;
  const next = q.indexOf(' ', caret);
  const end = next < 0 ? q.length : next;
  const term = q.slice(start, end);
  const sigil = term.startsWith('-#') ? '-#' : term.startsWith('#') ? '#' : term.startsWith('@') ? '@' : null;
  if (!sigil || caret < start + sigil.length) return null;
  return { start, end, sigil, prefix: q.slice(start + sigil.length, caret).toLowerCase() };
}

/** Values that start with `prefix` first, then those that contain it; each part in the order of `vocab` (most frequent first). */
export function suggestValues(vocab: Facet[], prefix: string, max = TERM_SUGGESTIONS_MAX): Facet[] {
  if (prefix === '') return vocab.slice(0, max);
  const starts: Facet[] = [];
  const inside: Facet[] = [];
  for (const f of vocab) {
    if (f.value.startsWith(prefix)) starts.push(f);
    else if (f.value.includes(prefix)) inside.push(f);
    if (starts.length >= max) break;
  }
  return [...starts, ...inside].slice(0, max);
}

/** The query with the term at `ctx` replaced by `sigil + value` and one space after it, and the caret position after that space. */
export function acceptTerm(q: string, ctx: TermContext, value: string): { query: string; caret: number } {
  const term = `${ctx.sigil}${value}`;
  const after = q.slice(ctx.end).replace(/^ /, '');
  const query = `${q.slice(0, ctx.start)}${term} ${after}`;
  return { query, caret: ctx.start + term.length + 1 };
}

const tally = (values: Iterable<string>): Facet[] => {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
};

/** Maintainer logins (lower case, as the grammar matches them) with their number of crates, most first, ties A-Z. */
export const loginVocabulary = (docs: CrateDoc[]): Facet[] => tally(docs.flatMap((d) => [...new Set(d.logins.map((l) => l.toLowerCase()))]));

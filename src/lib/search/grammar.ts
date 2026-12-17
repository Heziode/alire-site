// Search grammar for /crates.html (the one crates page; /search.html redirects to it) (port of the VitePress prototype CrateSearch.vue, SPEC-DIGEST §4; extended: docs/data-model.md "Search").
// Erasable TS only (Node 24 type stripping); consumers import with an explicit .ts extension.
//
// Deviations from the prototype (all documented in SPEC-DIGEST §4):
//  - MiniSearch `combineWith` is unspecified in the prototype; we choose 'AND' (every text term must match).
//  - Text query default order is MiniSearch relevance (prototype re-sorted by name, making dropdown != page order).
//  - Query param is ?q= (legacy site) with ?s= accepted as an alias; no double URL encoding; malformed
//    percent-encoding never throws; no minimum query length.
import MiniSearch from 'minisearch';
import { IS_FLAGS, IS_TAG_ALIASES, STATES } from './derive.ts';

export type CrateDoc = {
  id?: string;
  name: string;
  description: string;
  tags: string[];
  logins: string[];
  version: string | null;
  /** Attributes below exist in the prebuilt index (derive.ts); a doc without them simply has none. */
  depends?: string[];
  targets?: string[];
  os?: string[];
  flags?: string[];
  state?: string;
  updated?: string | null;
  /** Direct dependents of the latest release (the "Used by" count of the crate page, scripts/lib/dependents.mts); key of `sort:dependents`.
   * Absent in an index built before lot F1: the crate then counts as 0. */
  used?: number;
};
export type SortKey = 'relevance' | 'name-asc' | 'name-desc' | 'updated' | 'dependents';

/** Every sort, in the order of the sort select (the select is built from this list and SORT_LABELS). */
export const SORT_KEYS: readonly SortKey[] = ['relevance', 'name-asc', 'name-desc', 'updated', 'dependents'];
/** Visible label of each sort (the select of the list page). */
export const SORT_LABELS: Readonly<Record<SortKey, string>> = {
  relevance: 'Relevance',
  'name-asc': 'Name A–Z',
  'name-desc': 'Name Z–A',
  updated: 'Recently released',
  dependents: 'Most used (dependents)',
};
/** The two views of the list page (CDC R9): `view:cards`, `view:table`. */
export type ViewKey = 'cards' | 'table';
export const VIEW_KEYS: readonly ViewKey[] = ['cards', 'table'];

/**
 * Query grammar (docs/data-model.md "Search"). Terms are separated by one space; qualifier names and values are
 * case-insensitive; every other term is free text. A qualifier that is malformed (empty value) or whose value is not
 * in its fixed vocabulary (is:, state:, sort:) is NOT an error: the whole term degrades to free text.
 *   #tag  -#tag  @login  depends:<crate>  target:<target>  os:<os>  is:<flag>  state:<state>  sort:<key>  view:<cards|table>
 * A term that is repeated counts once (the first occurrence is kept), so `parseQueryFull(serializeQuery(p))` equals `p`.
 */
export type Filters = {
  tags: string[];
  logins: string[];
  notTags?: string[];
  depends?: string[];
  targets?: string[];
  /** `os:<os>`: crates whose manifest declares them available on that OS (derive.ts `os`). All must match. */
  os?: string[];
  is?: string[];
  states?: string[];
};
export type ParsedQuery = { text: string; tags: string[]; logins: string[] };
/** `partial`: the bare sigils `#` and `@` of the query (a term being typed: no filter), present only when there are some. */
export type FullQuery = Required<Filters> & { text: string; sort?: SortKey; view?: ViewKey; partial?: string[] };

/** `sort:` values -> SortKey. `new` and `name` are the SM:94-108 spellings. */
export const SORT_QUALIFIER: Readonly<Record<string, SortKey>> = {
  relevance: 'relevance',
  name: 'name-asc',
  'name-asc': 'name-asc',
  'name-desc': 'name-desc',
  new: 'updated',
  updated: 'updated',
  dependents: 'dependents',
};
/** Canonical `sort:` value of each key, written by serializeQuery (one spelling per key; SORT_QUALIFIER also reads the others). */
export const SORT_TOKEN: Readonly<Record<SortKey, string>> = {
  relevance: 'relevance',
  'name-asc': 'name',
  'name-desc': 'name-desc',
  updated: 'new',
  dependents: 'dependents',
};
/** `state:` aliases: a query value that stands for several doc states. */
export const STATE_ALIASES: Readonly<Record<string, readonly string[]>> = { active: ['stable', 'prerelease'] };

/** Own-property lookup: vocabularies are plain objects, and `constructor`/`__proto__`/`toString` must not resolve to inherited members. */
const own = <T>(o: Readonly<Record<string, T>>, k: string): T | undefined => (Object.hasOwn(o, k) ? o[k] : undefined);

/** Qualifier names of the grammar (`name:value`). */
export const QUALIFIER_NAMES: readonly string[] = ['depends', 'target', 'os', 'is', 'state', 'sort', 'view'];
const QUALIFIERS = new Set(QUALIFIER_NAMES);
/** Appends `v` unless already there: a repeated term counts once. */
const add = (xs: string[], v: string) => {
  if (!xs.includes(v)) xs.push(v);
};

/** Full parse. Never throws. */
export function parseQueryFull(q: string): FullQuery {
  const out: FullQuery = { text: '', tags: [], logins: [], notTags: [], depends: [], targets: [], os: [], is: [], states: [] };
  const rest: string[] = [];
  for (const term of q.split(' ')) {
    if (term === '#' || term === '@') {
      // a sigil being typed: no filter yet, but kept, so a control that rewrites the query does not erase it (review r1, F1)
      (out.partial ??= []).push(term);
    } else if (term.startsWith('#')) {
      add(out.tags, term.slice(1).toLowerCase());
    } else if (term.startsWith('@')) {
      add(out.logins, term.slice(1).toLowerCase());
    } else if (term.startsWith('-#') && term.length > 2) {
      add(out.notTags, term.slice(2).toLowerCase());
    } else if (!applyQualifier(out, term)) {
      rest.push(term);
    }
  }
  out.text = rest.join(' ').trim();
  return out;
}

/** True when `term` was a valid qualifier and has been applied to `out`. */
function applyQualifier(out: FullQuery, term: string): boolean {
  const i = term.indexOf(':');
  if (i <= 0) return false;
  const name = term.slice(0, i).toLowerCase();
  const value = term.slice(i + 1).toLowerCase();
  if (!QUALIFIERS.has(name) || value === '') return false;
  switch (name) {
    case 'depends':
      add(out.depends, value);
      return true;
    case 'target':
      add(out.targets, value);
      return true;
    case 'os':
      add(out.os, value);
      return true;
    case 'is': {
      const tag = own(IS_TAG_ALIASES, value);
      if (tag) {
        add(out.tags, tag); // legacy is:spark / is:spark-declared == #spark
        return true;
      }
      if (!IS_FLAGS.includes(value)) return false;
      add(out.is, value);
      return true;
    }
    case 'state': {
      const s = own(STATE_ALIASES, value) ?? (STATES.includes(value) ? [value] : null);
      if (!s) return false;
      for (const x of s) add(out.states, x);
      return true;
    }
    case 'view': {
      if (!(VIEW_KEYS as readonly string[]).includes(value)) return false;
      out.view = value as ViewKey; // the last valid view: wins
      return true;
    }
    default: {
      const k = own(SORT_QUALIFIER, value);
      if (!k) return false;
      out.sort = k; // the last valid sort: wins
      return true;
    }
  }
}

/**
 * The query of a state, canonical: the free text first (as typed, unknown qualifiers included), then the terms in a fixed order
 * (#tag, -#tag, @login, depends:, target:, os:, is:, state:, sort:, view:), each value once, in the order of its list, then the bare
 * sigils `#` / `@` being typed (nothing the reader typed is lost: an incomplete qualifier such as `sort:` is free text). For every state
 * produced by parseQueryFull, `parseQueryFull(serializeQuery(p))` deep-equals `p` (tests/unit/search-serialize.test.mts). The list page
 * writes its controls (filters, sort, view) back into the query with it: the query is the one source of truth (lot F1).
 */
export function serializeQuery(p: FullQuery): string {
  const parts: string[] = [];
  const text = p.text.trim();
  if (text) parts.push(text);
  for (const t of p.tags) parts.push(`#${t}`);
  for (const t of p.notTags) parts.push(`-#${t}`);
  for (const l of p.logins) parts.push(`@${l}`);
  for (const d of p.depends) parts.push(`depends:${d}`);
  for (const t of p.targets) parts.push(`target:${t}`);
  for (const o of p.os) parts.push(`os:${o}`);
  for (const f of p.is) parts.push(`is:${f}`);
  for (const s of p.states) parts.push(`state:${s}`);
  if (p.sort) parts.push(`sort:${SORT_TOKEN[p.sort]}`);
  if (p.view) parts.push(`view:${p.view}`);
  for (const s of p.partial ?? []) parts.push(s); // last: where the reader goes on typing
  return parts.join(' ');
}

/** The sort a query gets when it names none: relevance for a text query, else name A-Z (see effectiveSort). */
export const defaultSort = (p: Pick<FullQuery, 'text'>): SortKey => (p.text === '' ? 'name-asc' : 'relevance');

/** Kind of a term of the query, for its colour in the search box (lot F1-4). */
export type TermKind = 'text' | 'tag' | 'not-tag' | 'login' | 'filter' | 'order' | 'partial' | 'invalid';
export type QueryTerm = { start: number; end: number; text: string; kind: TermKind; message?: string };

const VOCABULARY: Readonly<Record<string, () => readonly string[]>> = {
  is: () => [...IS_FLAGS, ...Object.keys(IS_TAG_ALIASES)],
  state: () => [...STATES, ...Object.keys(STATE_ALIASES)],
  sort: () => Object.keys(SORT_QUALIFIER),
  view: () => VIEW_KEYS,
};

/**
 * The terms of `q` with their offsets and kind, exactly as parseQueryFull reads them (terms separated by one space). `partial`: a sigil
 * or a qualifier without its value yet (`#`, `@`, `is:`), not an error while typing. `invalid`: a qualifier whose value is outside its
 * fixed vocabulary (`is:`, `state:`, `sort:`, `view:`), or an unknown qualifier name (`foo:bar`); both are read as free text, and
 * `message` says so in words (shown under the box and tied to it by aria-describedby).
 */
export function queryTerms(q: string): QueryTerm[] {
  const out: QueryTerm[] = [];
  let at = 0;
  for (const text of q.split(' ')) {
    const start = at;
    at += text.length + 1;
    if (text === '') continue;
    const t: QueryTerm = { start, end: start + text.length, text, kind: 'text' };
    if (text.startsWith('#')) t.kind = text.length > 1 ? 'tag' : 'partial';
    else if (text.startsWith('@')) t.kind = text.length > 1 ? 'login' : 'partial';
    else if (text.startsWith('-#')) t.kind = text.length > 2 ? 'not-tag' : 'partial';
    else {
      const i = text.indexOf(':');
      const name = i > 0 ? text.slice(0, i).toLowerCase() : '';
      const value = i > 0 ? text.slice(i + 1).toLowerCase() : '';
      if (QUALIFIERS.has(name)) {
        const vocab = own(VOCABULARY, name)?.();
        if (value === '') t.kind = 'partial';
        else if (vocab && !vocab.includes(value)) {
          t.kind = 'invalid';
          t.message = `“${text}”: ${name}: takes ${vocab.join(', ')}; read as free text.`;
        } else t.kind = name === 'sort' || name === 'view' ? 'order' : 'filter';
      } else if (/^[a-z][a-z0-9_-]*$/.test(name)) {
        t.kind = 'invalid';
        t.message = `“${text}”: ${name}: is not a qualifier (${QUALIFIER_NAMES.map((n) => `${n}:`).join(' ')}); read as free text.`;
      }
    }
    out.push(t);
  }
  return out;
}

/** Legacy-shaped projection of parseQueryFull: free text plus #tag and @login. */
export function parseQuery(q: string): ParsedQuery {
  const { text, tags, logins } = parseQueryFull(q);
  return { text, tags, logins };
}

export function filterDocs<T extends CrateDoc>(docs: T[], p: Filters): T[] {
  return docs.filter((d) => {
    const dt = d.tags.map((t) => t.toLowerCase());
    if (!p.tags.every((t) => dt.includes(t))) return false;
    if (p.notTags && p.notTags.some((t) => dt.includes(t))) return false;
    if (p.depends && !p.depends.every((x) => (d.depends ?? []).includes(x))) return false;
    if (p.targets && !p.targets.every((x) => (d.targets ?? []).includes(x))) return false;
    if (p.os && !p.os.every((x) => (d.os ?? []).includes(x))) return false;
    if (p.is &&!p.is.every((x) => (d.flags ?? []).includes(x))) return false;
    if (p.states && p.states.length > 0 && !p.states.includes(d.state ?? '')) return false;
    if (p.logins.length === 0) return true;
    const dl = d.logins.map((l) => l.toLowerCase());
    return p.logins.some((l) => dl.some((x) => x.includes(l)));
  });
}

/** The ONE set of index options: createIndex (build + tests) and loadIndex (browser) must agree, or loadJSON misreads. */
export const DOC_KEYS = ['id', 'name', 'description', 'tags', 'logins', 'version', 'depends', 'targets', 'os', 'flags', 'state', 'updated', 'used'] as const;
export const INDEX_OPTIONS = {
  idField: 'id',
  fields: ['name', 'description'],
  storeFields: [...DOC_KEYS],
};
export const SEARCH_OPTIONS = { boost: { name: 2 }, fuzzy: 0.2, prefix: true, combineWith: 'AND' } as const;

export function createIndex(docs: CrateDoc[]): MiniSearch<CrateDoc> {
  const ms = new MiniSearch<CrateDoc>(INDEX_OPTIONS);
  ms.addAll(docs.map((d) => ({ ...d, id: d.id ?? d.name })));
  return ms;
}

/** Browser side of the prebuilt index (api/v1/search-minisearch.json). Throws on a malformed file (the caller shows the error state). */
export function loadIndex(json: string): MiniSearch<CrateDoc> {
  return MiniSearch.loadJSON<CrateDoc>(json, INDEX_OPTIONS);
}

/** Every document of an index, from its stored fields, A-Z. The prebuilt index carries them, so no second file is needed. */
export function allDocs(ms: MiniSearch<CrateDoc>): CrateDoc[] {
  const docs = ms.search(MiniSearch.wildcard).map((h) => {
    const d: Record<string, unknown> = {};
    for (const k of DOC_KEYS) if (h[k] !== undefined) d[k] = h[k];
    return d as unknown as CrateDoc;
  });
  return docs.sort(byName);
}

/** The order search() really applies: a query `sort:` wins over the argument; 'relevance' only exists for a text query, else A-Z. */
export function effectiveSort(q: string, sort: SortKey = 'relevance'): SortKey {
  const p = parseQueryFull(q);
  const s = p.sort ?? sort;
  return s === 'relevance' && p.text === '' ? 'name-asc' : s;
}

/** `q` without its `sort:` terms (the sort select takes over). */
export function withoutSortQualifier(q: string): string {
  return q
    .split(' ')
    .filter((t) => !(t.toLowerCase().startsWith('sort:') && parseQueryFull(t).sort))
    .join(' ');
}

const byName = (a: CrateDoc, b: CrateDoc) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
// Newest release first; crates with no known release date last; ties A-Z.
const byUpdated = (a: CrateDoc, b: CrateDoc) => {
  const x = a.updated ?? '';
  const y = b.updated ?? '';
  return x === y ? byName(a, b) : x < y ? 1 : -1;
};
// Most direct dependents first (the rule of the home page's "Most used crates", scripts/lib/home.mts); ties A-Z.
const byDependents = (a: CrateDoc, b: CrateDoc) => (b.used ?? 0) - (a.used ?? 0) || byName(a, b);

/** Relevance order, except that the crate whose name IS the free text (case-insensitive, trimmed) comes first: a short exact
 * name can score below longer names that repeat the term (boosted prefix and fuzzy matches) and must not be buried. */
export function exactNameFirst<T extends CrateDoc>(docs: T[], text: string): T[] {
  const want = text.trim().toLowerCase();
  const i = docs.findIndex((d) => d.name.toLowerCase() === want);
  return i <= 0 ? docs : [docs[i]!, ...docs.slice(0, i), ...docs.slice(i + 1)];
}

export function search(
  ms: MiniSearch<CrateDoc>,
  docs: CrateDoc[],
  q: string,
  sort?: SortKey,
): CrateDoc[] {
  const p = parseQueryFull(q);
  const s = p.sort ?? sort;
  let out: CrateDoc[];
  if (p.text) {
    // Scores equal to 9 decimals are ordered A-Z. MiniSearch breaks ties by internal term order and sums floats in that
    // order, so an index built by addAll() and the same index restored by loadJSON() can differ in the last ulp and in
    // tie order; the order shown must not depend on how the index got here (tests/unit/search-grammar.test.mts).
    const sc = (h: { score: number }) => h.score.toFixed(9);
    const hits = ms.search(p.text, SEARCH_OPTIONS).sort((x, y) => (sc(x) === sc(y) ? (String(x.id) < String(y.id) ? -1 : String(x.id) > String(y.id) ? 1 : 0) : Number(sc(y)) - Number(sc(x))));
    const docById = new Map(docs.map((d) => [d.id ?? d.name, d]));
    const found = hits.map((h) => docById.get(String(h.id))).filter((d): d is CrateDoc => !!d);
    out = filterDocs(found, p); // filter keeps relevance order
    if (s === 'name-asc') return [...out].sort(byName);
    if (s === 'name-desc') return [...out].sort(byName).reverse();
    if (s === 'dependents') return [...out].sort(byDependents);
    if (s !== 'updated') out = exactNameFirst(out, p.text);
  } else {
    out = filterDocs(docs, p);
    if (s === 'name-desc') return [...out].sort(byName).reverse();
    if (s === 'dependents') return [...out].sort(byDependents);
    if (s !== 'updated') return [...out].sort(byName);
  }
  return s === 'updated' ? [...out].sort(byUpdated) : out;
}

function toParams(url: string | URL | URLSearchParams): URLSearchParams {
  if (url instanceof URLSearchParams) return url;
  if (typeof url !== 'string') return new URLSearchParams(url.search);
  const i = url.indexOf('?');
  return new URLSearchParams(i < 0 ? '' : url.slice(i + 1).split('#')[0]);
}

/** Reads ?q= (else ?s= alias). URLSearchParams never throws on malformed percent-encoding (keeps it raw). */
export function readQueryParam(url: string | URL | URLSearchParams): string {
  try {
    const sp = toParams(url);
    return sp.get('q') ?? sp.get('s') ?? '';
  } catch {
    return '';
  }
}

export function readSortParam(url: string | URL | URLSearchParams): SortKey | undefined {
  const s = toParams(url).get('sort') ?? '';
  return (SORT_KEYS as readonly string[]).includes(s) ? (s as SortKey) : undefined;
}

/** ?page=N (1-based). Missing, non-numeric, < 1 or fractional values mean page 1; the upper bound is applied by the caller. */
export function readPageParam(url: string | URL | URLSearchParams): number {
  const raw = toParams(url).get('page') ?? '';
  return /^[1-9]\d{0,6}$/.test(raw) ? Number(raw) : 1;
}

/**
 * Returns the new search string ('' or '?...'), preserving unrelated params; drops legacy ?s=.
 * `page` is omitted when 1 (the canonical URL of page 1 has no ?page).
 */
export function writeQueryParam(currentSearch: string, q: string, sort?: SortKey, page?: number): string {
  const sp = new URLSearchParams(currentSearch);
  sp.delete('s');
  if (q) sp.set('q', q);
  else sp.delete('q');
  if (sort && sort !== 'relevance') sp.set('sort', sort);
  else sp.delete('sort');
  if (page !== undefined) {
    if (page > 1) sp.set('page', String(page));
    else sp.delete('page');
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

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
};
export type SortKey = 'relevance' | 'name-asc' | 'name-desc' | 'updated';

export const SORT_KEYS: readonly SortKey[] = ['relevance', 'name-asc', 'name-desc', 'updated'];

/**
 * Query grammar (docs/data-model.md "Search"). Terms are separated by one space; qualifier names and values are
 * case-insensitive; every other term is free text. A qualifier that is malformed (empty value) or whose value is not
 * in its fixed vocabulary (is:, state:, sort:) is NOT an error: the whole term degrades to free text.
 *   #tag  -#tag  @login  depends:<crate>  target:<target>  os:<os>  is:<flag>  state:<state>  sort:<key>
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
export type FullQuery = Required<Filters> & { text: string; sort?: SortKey };

/** `sort:` values -> SortKey. `new` and `name` are the SM:94-108 spellings. */
export const SORT_QUALIFIER: Readonly<Record<string, SortKey>> = {
  relevance: 'relevance',
  name: 'name-asc',
  'name-asc': 'name-asc',
  'name-desc': 'name-desc',
  new: 'updated',
  updated: 'updated',
};
/** `state:` aliases: a query value that stands for several doc states. */
export const STATE_ALIASES: Readonly<Record<string, readonly string[]>> = { active: ['stable', 'prerelease'] };

/** Own-property lookup: vocabularies are plain objects, and `constructor`/`__proto__`/`toString` must not resolve to inherited members. */
const own = <T>(o: Readonly<Record<string, T>>, k: string): T | undefined => (Object.hasOwn(o, k) ? o[k] : undefined);

const QUALIFIERS = new Set(['depends', 'target', 'os', 'is', 'state', 'sort']);

/** Full parse. Never throws. */
export function parseQueryFull(q: string): FullQuery {
  const out: FullQuery = { text: '', tags: [], logins: [], notTags: [], depends: [], targets: [], os: [], is: [], states: [] };
  const rest: string[] = [];
  for (const term of q.split(' ')) {
    if (term.startsWith('#')) {
      const t = term.slice(1).toLowerCase();
      if (t) out.tags.push(t);
    } else if (term.startsWith('@')) {
      const l = term.slice(1).toLowerCase();
      if (l) out.logins.push(l);
    } else if (term.startsWith('-#') && term.length > 2) {
      out.notTags.push(term.slice(2).toLowerCase());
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
      out.depends.push(value);
      return true;
    case 'target':
      out.targets.push(value);
      return true;
    case 'os':
      out.os.push(value);
      return true;
    case 'is': {
      const tag = own(IS_TAG_ALIASES, value);
      if (tag) {
        out.tags.push(tag); // legacy is:spark / is:spark-declared == #spark
        return true;
      }
      if (!IS_FLAGS.includes(value)) return false;
      out.is.push(value);
      return true;
    }
    case 'state': {
      const s = own(STATE_ALIASES, value) ?? (STATES.includes(value) ? [value] : null);
      if (!s) return false;
      out.states.push(...s);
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
export const DOC_KEYS = ['id', 'name', 'description', 'tags', 'logins', 'version', 'depends', 'targets', 'os', 'flags', 'state', 'updated'] as const;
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
export function effectiveSort(q: string, sort: SortKey): SortKey {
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
    if (s !== 'updated') out = exactNameFirst(out, p.text);
  } else {
    out = filterDocs(docs, p);
    if (s === 'name-desc') return [...out].sort(byName).reverse();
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

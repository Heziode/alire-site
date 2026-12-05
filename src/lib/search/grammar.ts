// Search grammar for /crates (port of the VitePress prototype CrateSearch.vue, SPEC-DIGEST §4).
// Erasable TS only (Node 24 type stripping); consumers import with an explicit .ts extension.
//
// Deviations from the prototype (all documented in SPEC-DIGEST §4):
//  - MiniSearch `combineWith` is unspecified in the prototype; we choose 'AND' (every text term must match).
//  - Text query default order is MiniSearch relevance (prototype re-sorted by name, making dropdown != page order).
//  - Query param is ?q= (legacy site) with ?s= accepted as an alias; no double URL encoding; malformed
//    percent-encoding never throws; no minimum query length.
import MiniSearch from 'minisearch';

export type CrateDoc = {
  id?: string;
  name: string;
  description: string;
  tags: string[];
  logins: string[];
  version: string;
};
export type ParsedQuery = { text: string; tags: string[]; logins: string[] };
export type SortKey = 'relevance' | 'name-asc' | 'name-desc';

export const SORT_KEYS: readonly SortKey[] = ['relevance', 'name-asc', 'name-desc'];

export function parseQuery(q: string): ParsedQuery {
  const tags: string[] = [];
  const logins: string[] = [];
  const rest: string[] = [];
  for (const term of q.split(' ')) {
    if (term.startsWith('#')) {
      const t = term.slice(1).toLowerCase();
      if (t) tags.push(t);
    } else if (term.startsWith('@')) {
      const l = term.slice(1).toLowerCase();
      if (l) logins.push(l);
    } else {
      rest.push(term);
    }
  }
  return { text: rest.join(' ').trim(), tags, logins };
}

export function filterDocs<T extends CrateDoc>(docs: T[], p: Pick<ParsedQuery, 'tags' | 'logins'>): T[] {
  return docs.filter((d) => {
    const dt = d.tags.map((t) => t.toLowerCase());
    if (!p.tags.every((t) => dt.includes(t))) return false;
    if (p.logins.length === 0) return true;
    const dl = d.logins.map((l) => l.toLowerCase());
    return p.logins.some((l) => dl.some((x) => x.includes(l)));
  });
}

export function createIndex(docs: CrateDoc[]): MiniSearch<CrateDoc> {
  const ms = new MiniSearch<CrateDoc>({
    idField: 'id',
    fields: ['name', 'description'],
    storeFields: ['id', 'name', 'description', 'tags', 'logins', 'version'],
  });
  ms.addAll(docs.map((d) => ({ ...d, id: d.id ?? d.name })));
  return ms;
}

/** The order search() really applies: 'relevance' only exists for a text query; otherwise it is A–Z. */
export function effectiveSort(q: string, sort: SortKey): SortKey {
  return sort === 'relevance' && parseQuery(q).text === '' ? 'name-asc' : sort;
}

const byName =(a: CrateDoc, b: CrateDoc) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

export function search(
  ms: MiniSearch<CrateDoc>,
  docs: CrateDoc[],
  q: string,
  sort?: SortKey,
): CrateDoc[] {
  const p = parseQuery(q);
  if (p.text) {
    const hits = ms.search(p.text, { boost: { name: 2 }, fuzzy: 0.2, prefix: true, combineWith: 'AND' });
    const docById = new Map(docs.map((d) => [d.id ?? d.name, d]));
    const found = hits.map((h) => docById.get(String(h.id))).filter((d): d is CrateDoc => !!d);
    const out = filterDocs(found, p); // filter keeps relevance order
    if (sort === 'name-asc') return [...out].sort(byName);
    if (sort === 'name-desc') return [...out].sort(byName).reverse();
    return out;
  }
  const out = [...filterDocs(docs, p)].sort(byName);
  return sort === 'name-desc' ? out.reverse() : out;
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

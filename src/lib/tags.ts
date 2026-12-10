/**
 * Tag pages (/tags/<slug>.html): one static page per tag of the index (D-J18).
 *
 * Alire tags are lowercase [a-z0-9-] words; the search lowercases them (src/lib/search/facets.ts), and so does this
 * module, so `Ada` and `ada` are one page. The slug IS the lowercased tag: that keeps `#<tag>` and the URL the same
 * word. A tag whose lowercased form is not a URL-safe word is never turned into a path: it is returned in `skipped`
 * (the caller warns at build time) and its link stays the search deep link.
 */
export const TAG_SLUG = /^[a-z0-9][a-z0-9-]*$/;

/** The slug of a tag, or null when the tag cannot be a URL path segment (empty, `../x`, `<script>`, unicode, ...). */
export function tagSlug(tag: string): string | null {
  const s = tag.trim().toLowerCase();
  // `index` is the legacy /tags/ meta-refresh stub (public/tags/index.html): a page of that name would shadow it.
  return TAG_SLUG.test(s) && s !== RESERVED ? s : null;
}
const RESERVED = 'index';

export interface TagCrate { name: string; description: string | null }
export interface TagGroup { slug: string; crates: TagCrate[] }
export interface TagIndex {
  /** One entry per slug, sorted by slug (code-unit order); crates sorted by name, each crate once. */
  tags: TagGroup[];
  /** Raw tags that have no page, sorted and deduplicated. */
  skipped: string[];
}

export function groupByTag(crates: { name: string; description?: string | null; tags: string[] }[]): TagIndex {
  const bySlug = new Map<string, Map<string, TagCrate>>();
  const skipped = new Set<string>();
  for (const c of crates) {
    for (const raw of c.tags) {
      const slug = tagSlug(raw);
      if (slug === null) { skipped.add(raw); continue; }
      let members = bySlug.get(slug);
      if (!members) bySlug.set(slug, (members = new Map()));
      members.set(c.name, { name: c.name, description: c.description ?? null });
    }
  }
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return {
    tags: [...bySlug].sort((a, b) => cmp(a[0], b[0])).map(([slug, m]) => ({ slug, crates: [...m.values()].sort((a, b) => cmp(a.name, b.name)) })),
    skipped: [...skipped].sort(cmp),
  };
}

/** Warns once per build, from the page that owns the tag list. Never throws: an odd tag must not block the deploy. */
export function warnSkipped(skipped: string[]): void {
  if (skipped.length) console.warn(`tags: ${skipped.length} tag(s) without a page (not URL-safe): ${skipped.map((t) => JSON.stringify(t)).join(', ')}`);
}

/** Deep link to the search page holding `#<tag>` (the "Refine this search" link). `r` is the root prefix. */
export const refineHref = (r: string, tag: string) => `${r}crates.html?q=${encodeURIComponent('#' + tag)}`;

const pageSets = new WeakMap<object, Set<string>>();
/** The slugs that HAVE a page: the single source of truth, the same groupByTag() that feeds getStaticPaths. */
export function tagPageSet(crates: { name: string; tags: string[] }[]): Set<string> {
  let s = pageSets.get(crates);
  if (!s) pageSets.set(crates, (s = new Set(groupByTag(crates).tags.map((t) => t.slug))));
  return s;
}

/** Where a tag chip goes: its page when the page exists in this build, else the search deep link (never a dead URL). */
export function chipHref(r: string, tag: string, pages: Set<string>): string {
  const s = tagSlug(tag);
  return s !== null && pages.has(s) ? `${r}tags/${s}.html` : refineHref(r, tag);
}

export interface ListItem { label: string; n: number; href: string | null }
/** The /tags.html chips. A tag without a page links to the search, except one holding an e-mail address: that one is
 *  not linked at all (href null) so no address reaches an attribute; the template prints its label through Parts. */
export function listItems(crates: { name: string; tags: string[] }[], r: string, hasEmail: (s: string) => boolean): ListItem[] {
  const { tags, skipped } = groupByTag(crates);
  return [
    ...tags.map((g) => ({ label: g.slug, n: g.crates.length, href: `${r}tags/${g.slug}.html` })),
    ...skipped.map((raw) => ({ label: raw, n: crates.filter((c) => c.tags.includes(raw)).length, href: hasEmail(raw) ? null : refineHref(r, raw) })),
  ];
}

/** The /tags.html thresholds, in one place: a tag with at least POPULAR_MIN crates is "popular"; one with at most RARE_MAX is "rare". */
export const POPULAR_MIN = 10;
export const RARE_MAX = 1;
/** Group key of every tag whose first character is not a letter a–z (digits first, in practice). */
export const OTHER_KEY = '0-9';
export const LETTER_KEYS: string[] = [...'abcdefghijklmnopqrstuvwxyz', OTHER_KEY];

export interface TagSection { key: string; common: ListItem[]; rare: ListItem[] }
export interface TagBrowse {
  total: number;
  /** n >= POPULAR_MIN, by count descending then label. */
  popular: ListItem[];
  /** One section per key of LETTER_KEYS that holds a tag (letters with none are absent); items sorted by label. */
  sections: TagSection[];
}

export const sectionKey = (label: string): string => {
  const c = label.trim().charAt(0).toLowerCase();
  return c >= 'a' && c <= 'z' ? c : OTHER_KEY;
};

/** Splits the list items for the browse layout: popular chips, then per-letter sections with the rare tags apart. */
export function browseTags(items: ListItem[]): TagBrowse {
  const cmp = (a: ListItem, b: ListItem) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0);
  const by = new Map<string, ListItem[]>();
  for (const it of items) {
    const k = sectionKey(it.label);
    by.set(k, [...(by.get(k) ?? []), it]);
  }
  return {
    total: items.length,
    popular: items.filter((i) => i.n >= POPULAR_MIN).sort((a, b) => b.n - a.n || cmp(a, b)),
    sections: LETTER_KEYS.filter((k) => by.has(k)).map((key) => {
      const sorted = by.get(key)!.sort(cmp);
      return { key, common: sorted.filter((i) => i.n > RARE_MAX), rare: sorted.filter((i) => i.n <= RARE_MAX) };
    }),
  };
}

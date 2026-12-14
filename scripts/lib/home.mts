// Home page data (src/generated/home.json): generated facts, recently updated releases, curated collections.
// Everything is computed at build time from the index and carries the index commit it came from (the page prints
// "as of <date>", never a wall-clock "now"). Pure and deterministic: no clock, no network, no randomness.
import { parse as parseToml } from 'smol-toml';
import type { CrateRecord } from './model.mts';
import { hasEmail } from './diff-view.mts';
import { buildDependents } from './dependents.mts';
import { deriveSearchDoc } from '../../src/lib/search/derive.ts';
import { computeFacets, type Facet } from '../../src/lib/search/facets.ts';
import { releaseDate } from '../../src/lib/dates.ts';

export const RECENT_LIMIT = 8;
export const COLLECTION_CRATE_LIMIT = 12;
const ID = /^[a-z0-9][a-z0-9-]*$/;

export interface CollectionCrate { name: string; description: string | null }
export interface Collection { id: string; title: string; description: string; crates: CollectionCrate[] }

/**
 * Validates the editable collections file (data/collections.toml, `[[collection]]` tables). Total: it never throws and
 * never fails the build. Every problem is a warning and drops only what is wrong:
 *  - unparseable file / no `collection` array  -> no collections;
 *  - a crate name that is not in the index, or listed twice -> that entry is skipped;
 *  - more than COLLECTION_CRATE_LIMIT crates -> the extra ones are skipped;
 *  - a bad id (not `[a-z0-9-]`), a duplicate id, a missing title, text holding an e-mail address, or no valid crate left -> the collection is dropped.
 */
export function parseCollections(text: string, byName: ReadonlyMap<string, string | null>): { collections: Collection[]; warnings: string[] } {
  const warnings: string[] = [];
  let doc: Record<string, unknown>;
  try {
    doc = parseToml(text) as Record<string, unknown>;
  } catch (e) {
    return { collections: [], warnings: [`collections file is not valid TOML, no collection shown: ${(e as Error).message.split('\n')[0]}`] };
  }
  const raw = doc.collection;
  if (raw === undefined) return { collections: [], warnings: [] };
  if (!Array.isArray(raw)) return { collections: [], warnings: ['"collection" must be an array of tables ([[collection]]), no collection shown'] };
  const out: Collection[] = [];
  const ids = new Set<string>();
  raw.forEach((c: unknown, i: number) => {
    const at = `collection #${i + 1}`;
    if (!c || typeof c !== 'object' || Array.isArray(c)) { warnings.push(`${at}: not a table, skipped`); return; }
    const { id, title, description, crates } = c as Record<string, unknown>;
    if (typeof id !== 'string' || !ID.test(id)) { warnings.push(`${at}: id must be a lowercase [a-z0-9-] word, skipped`); return; }
    if (ids.has(id)) { warnings.push(`${at} (${id}): duplicate id, skipped`); return; }
    if (typeof title !== 'string' || title.trim() === '' || title.length > 80) { warnings.push(`${at} (${id}): title must be a non-empty string of at most 80 characters, skipped`); return; }
    if (description !== undefined && (typeof description !== 'string' || description.length > 280)) { warnings.push(`${at} (${id}): description must be a string of at most 280 characters, skipped`); return; }
    if (hasEmail(title) || hasEmail(String(description ?? ''))) { warnings.push(`${at} (${id}): title/description must not contain an e-mail address, skipped`); return; }
    if (!Array.isArray(crates)) { warnings.push(`${at} (${id}): crates must be an array of crate names, skipped`); return; }
    const seen = new Set<string>();
    const members: CollectionCrate[] = [];
    for (const n of crates) {
      if (typeof n !== 'string' || !byName.has(n)) { warnings.push(`${at} (${id}): ${JSON.stringify(n)} is not a crate of the index, entry skipped`); continue; }
      if (seen.has(n)) { warnings.push(`${at} (${id}): ${n} listed twice, repeat skipped`); continue; }
      if (members.length >= COLLECTION_CRATE_LIMIT) { warnings.push(`${at} (${id}): more than ${COLLECTION_CRATE_LIMIT} crates, ${n} skipped`); continue; }
      seen.add(n);
      members.push({ name: n, description: byName.get(n) ?? null });
    }
    if (members.length === 0) { warnings.push(`${at} (${id}): no valid crate left, collection dropped`); return; }
    ids.add(id);
    out.push({ id, title: title.trim(), description: typeof description === 'string' ? description.trim() : '', crates: members });
  });
  return { collections: out, warnings };
}

export interface HomeFacts {
  schema_version: '1.0';
  /** The index commit every figure below was computed from. */
  index_commit: string;
  /** Its commit date (YYYY-MM-DD, from the commit's own timestamp). */
  as_of: string;
  crates: number;
  releases: number;
  /** Crates carrying the `spark` tag (a declaration by the maintainers, not proof). */
  spark: number;
  /** spark / crates in percent, rounded to one decimal. */
  spark_pct: number;
  embedded: number;
  spark_embedded: number;
  /** Crates declaring availability per OS (facets.json `os`), most frequent first. */
  os: Facet[];
  /** Latest release date per crate, newest first (releases with a real, post-migration date only). */
  recent: { name: string; version: string; date: string }[];
  collections: Collection[];
  /** Tags on the most crates (B2-3, block `mostUsedTags`): crates carrying the tag, most first, then by name. */
  most_used_tags: { tag: string; count: number }[];
  /** Crates with the most direct dependents (B2-3, block `mostUsedCrates`): the count of dependents.json `direct`, most first. */
  most_used_crates: { name: string; version: string | null; dependents: number }[];
}

export const MOST_USED_LIMIT = 8;

export function homeFacts(crates: CrateRecord[], git: { commit: string; committed_at: string }, collections: Collection[]): HomeFacts {
  const docs = crates.map(deriveSearchDoc);
  const facets = computeFacets(docs);
  const count = (v: string) => facets.is.find((f) => f.value === v)?.count ?? 0;
  const hasTag = (d: { tags: string[] }, t: string) => d.tags.some((x) => x.toLowerCase() === t);
  const spark = docs.filter((d) => hasTag(d, 'spark')).length;
  const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const tagCounts = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d.tags)) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  const most_used_tags = [...tagCounts]
    .map(([tag, n]) => ({ tag, count: n }))
    .sort((a, b) => b.count - a.count || byName(a.tag, b.tag))
    .slice(0, MOST_USED_LIMIT);
  const dependents = buildDependents(crates);
  const most_used_crates = crates
    .map((c) => ({ name: c.name, version: c.versions[0]?.version ?? null, dependents: dependents.get(c.name)?.direct.length ?? 0 }))
    .filter((c) => c.dependents > 0)
    .sort((a, b) => b.dependents - a.dependents || byName(a.name, b.name))
    .slice(0, MOST_USED_LIMIT);
  const recent = crates
    .flatMap((c) => {
      const v = c.versions[0];
      const d = releaseDate(v?.added_on ?? null);
      return v && d.kind === 'date' ? [{ name: c.name, version: v.version, date: d.text, at: Date.parse(d.iso) }] : [];
    })
    .sort((a, b) => b.at - a.at || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .slice(0, RECENT_LIMIT)
    .map(({ at: _at, ...r }) => r);
  return {
    schema_version: '1.0',
    index_commit: git.commit,
    as_of: git.committed_at.slice(0, 10),
    crates: crates.length,
    releases: crates.reduce((n, c) => n + c.versions.length, 0),
    spark,
    spark_pct: crates.length ? Math.round((spark / crates.length) * 1000) / 10 : 0,
    embedded: count('embedded'),
    spark_embedded: docs.filter((d) => hasTag(d, 'spark') && d.flags?.includes('embedded')).length,
    os: facets.os,
    recent,
    collections,
    most_used_tags,
    most_used_crates,
  };
}

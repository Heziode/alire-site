// Lot F4: the data of the Explore pages (src/generated/explore.json), computed at build time from the frozen index. Pure and deterministic:
// no clock ("recent" is relative to the date of the index commit, never to the build date), no network, no randomness. The hand-written
// part (topics, preset labels and terms, the target tags of Embedded) is src/lib/explore-config.ts; every count, list and order is here.
//
// Rules (the mockup's, ux-analysis/themes-r5/explore-mockup/README.md; each one is also written on the page, "How this list is built"):
//  - topic          : the crates whose manifest carries the topic tag;
//  - maintainers    : distinct maintainer logins of those crates (lower case);
//  - updated90      : crates whose latest release entered the index at most RECENT_DAYS days before the index commit;
//  - libraries      : `is:library` of the search grammar (a source crate without executables); programs = `is:executable`;
//  - presets        : the topic tag + the preset terms, serialised with serializeQuery; the count is filterDocs over the search documents,
//                     the very function the list page applies to a query without free text, so the link shows exactly that many crates;
//  - start          : the START_LIMIT crates with the most direct dependents (> 0), at most one per maintainer (a crate is skipped when one
//                     of its maintainers already has one there), ties by name;
//  - widely         : the next WIDELY_LIMIT crates by direct dependents (> 0), the `start` crates excluded (no crate twice);
//  - recent         : latest release date first (only real dates), at most RECENT_PER_MAINTAINER crates per maintainer, RECENT_LIMIT;
//  - targets        : per target tag of the config, the topic crates carrying it, most direct dependents first (TARGET_CRATES shown),
//                     rows with fewer than TARGET_MIN crates dropped, rows by count (desc), ties in the order of the config;
//  - cotags         : the other tags of the topic crates carried by at least COTAG_MIN of them, most first, ties by name; the first
//                     COTAG_LIMIT are listed, `cotagsTotal` says how many there are.
import type { CrateRecord } from './model.mts';
import { buildDependents } from './dependents.mts';
import { deriveSearchDoc } from '../../src/lib/search/derive.ts';
import { filterDocs, parseQueryFull, serializeQuery, type FullQuery } from '../../src/lib/search/grammar.ts';
import { releaseDate } from '../../src/lib/dates.ts';
import type { ExploreTopicConfig, ExploreTopicId } from '../../src/lib/explore-config.ts';

export const START_LIMIT = 4;
export const WIDELY_LIMIT = 8;
export const RECENT_LIMIT = 8;
export const RECENT_PER_MAINTAINER = 2;
export const RECENT_DAYS = 90;
export const TARGET_MIN = 2;
export const TARGET_CRATES = 4;
export const COTAG_MIN = 2;
export const COTAG_LIMIT = 24;
const DAY = 86_400_000;

export interface ExploreCrate {
  name: string;
  version: string | null;
  description: string | null;
  /** Its tags, the topic tag removed (index order). */
  tags: string[];
  logins: string[];
  /** Direct dependents of the latest release (the "Used by" count). */
  dependents: number;
  /** Date the latest release entered the index (`iso`, `text` = YYYY-MM-DD); null when unknown or before the index migration. */
  updated: { iso: string; text: string } | null;
}

export interface ExploreQuery {
  /** The query of the list page (serializeQuery). */
  query: string;
  /** Number of crates that query lists (filterDocs over the search documents). */
  count: number;
}

export interface ExplorePreset extends ExploreQuery {
  label: string;
  /** True for a preset that only orders the topic (`sort:`): the page shows no count for it (its count is the topic's). */
  sortOnly: boolean;
}

export interface ExploreTarget extends ExploreQuery {
  tag: string;
  label: string;
  detail: string;
  /** The first TARGET_CRATES crates of the row, most direct dependents first. */
  crates: { name: string; dependents: number }[];
}

export interface ExploreFacts {
  id: ExploreTopicId;
  tag: string;
  title: string;
  short: string;
  blurb: string;
  /** Crates of the index (live), and the topic's share of it in percent (one decimal). */
  indexTotal: number;
  sharePct: number;
  /** The topic itself as a query (`#tag`) and its count. */
  all: ExploreQuery;
  maintainers: number;
  updated90: number;
  /** `is:library` and `is:executable` within the topic, as queries with their counts. */
  libraries: ExploreQuery;
  programs: ExploreQuery;
  presets: ExplorePreset[];
  start: ExploreCrate[];
  widely: ExploreCrate[];
  recent: ExploreCrate[];
  /** null when the topic has no target list (SPARK); else the rows shown (possibly empty). */
  targets: ExploreTarget[] | null;
  /** Labels of the target rows not shown (fewer than TARGET_MIN crates), so the page can say so. */
  targetsHidden: string[];
  /** The first COTAG_LIMIT co-occurring tags (each as the query `#topic #tag` and its count). */
  cotags: (ExploreQuery & { tag: string })[];
  /** How many tags are carried by at least COTAG_MIN crates of the topic (cotags lists the first COTAG_LIMIT of them). */
  cotagsTotal: number;
}

export interface ExploreData {
  schema_version: '1.0';
  index_commit: string;
  /** The index commit instant (git %cI) and its day: "recent" and "90 days" count back from it. */
  index_committed_at: string;
  as_of: string;
  recent_days: number;
  topics: ExploreFacts[];
}

const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** A query of the list page: the topic tag, then the given terms, serialised by the grammar (never written by hand). */
export function topicQuery(tag: string, add: { tags?: string[]; is?: string[]; sort?: FullQuery['sort'] } = {}): string {
  const q: FullQuery = {
    text: '', tags: [tag, ...(add.tags ?? [])], logins: [], notTags: [], depends: [], targets: [], os: [], is: [...(add.is ?? [])], states: [],
  };
  if (add.sort) q.sort = add.sort;
  return serializeQuery(q);
}

export function exploreData(crates: CrateRecord[], git: { commit: string; committed_at: string }, topics: readonly ExploreTopicConfig[]): ExploreData {
  const dependents = buildDependents(crates);
  const used = (n: string) => dependents.get(n)?.direct.length ?? 0;
  const docs = crates.map((c) => ({ ...deriveSearchDoc(c), used: used(c.name) }));
  const count = (query: string) => filterDocs(docs, parseQueryFull(query)).length;
  const since = Date.parse(git.committed_at) - RECENT_DAYS * DAY;
  return {
    schema_version: '1.0',
    index_commit: git.commit,
    index_committed_at: git.committed_at,
    as_of: git.committed_at.slice(0, 10),
    recent_days: RECENT_DAYS,
    topics: topics.map((t) => topicFacts(t, crates, used, count, since)),
  };
}

function topicFacts(
  t: ExploreTopicConfig,
  all: CrateRecord[],
  used: (n: string) => number,
  count: (q: string) => number,
  since: number,
): ExploreFacts {
  const members = all.filter((c) => c.tags.includes(t.tag)).sort((a, b) => byName(a.name, b.name));
  const view = (c: CrateRecord): ExploreCrate => {
    const d = releaseDate(c.versions[0]?.added_on ?? null);
    return {
      name: c.name,
      version: c.versions[0]?.version ?? null,
      description: c.description,
      tags: c.tags.filter((x) => x !== t.tag),
      logins: c.maintainers_logins,
      dependents: used(c.name),
      updated: d.kind === 'date' ? { iso: d.iso, text: d.text } : null,
    };
  };
  const q = (add: Parameters<typeof topicQuery>[1] = {}): ExploreQuery => { const query = topicQuery(t.tag, add); return { query, count: count(query) }; };
  const logins = (c: { logins: string[] }) => c.logins.map((l) => l.toLowerCase());

  const views = members.map(view);
  const byUse = views.filter((c) => c.dependents > 0).sort((a, b) => b.dependents - a.dependents || byName(a.name, b.name));
  const start: ExploreCrate[] = [];
  const taken = new Set<string>();
  for (const c of byUse) {
    if (start.length === START_LIMIT) break;
    if (logins(c).some((l) => taken.has(l))) continue;
    start.push(c);
    for (const l of logins(c)) taken.add(l);
  }
  const widely = byUse.filter((c) => !start.includes(c)).slice(0, WIDELY_LIMIT);

  const dated = views.filter((c) => c.updated !== null).sort((a, b) => byName(b.updated!.iso, a.updated!.iso) || byName(a.name, b.name));
  const recent: ExploreCrate[] = [];
  const perLogin = new Map<string, number>();
  for (const c of dated) {
    if (recent.length === RECENT_LIMIT) break;
    if (logins(c).some((l) => (perLogin.get(l) ?? 0) >= RECENT_PER_MAINTAINER)) continue;
    recent.push(c);
    for (const l of logins(c)) perLogin.set(l, (perLogin.get(l) ?? 0) + 1);
  }

  let targets: ExploreTarget[] | null = null;
  const targetsHidden: string[] = [];
  if (t.targets) {
    const rows = t.targets.map((cfg, i) => {
      const crates = views.filter((c) => c.tags.includes(cfg.tag)).sort((a, b) => b.dependents - a.dependents || byName(a.name, b.name));
      const row: ExploreTarget = { tag: cfg.tag, label: cfg.label, detail: cfg.detail, ...q({ tags: [cfg.tag] }), crates: crates.slice(0, TARGET_CRATES).map((c) => ({ name: c.name, dependents: c.dependents })) };
      return { i, row };
    });
    for (const r of rows) if (r.row.count < TARGET_MIN) targetsHidden.push(r.row.label);
    targets = rows.filter((r) => r.row.count >= TARGET_MIN).sort((a, b) => b.row.count - a.row.count || a.i - b.i).map((r) => r.row);
  }

  const tagCounts = new Map<string, number>();
  for (const c of views) for (const x of new Set(c.tags)) tagCounts.set(x, (tagCounts.get(x) ?? 0) + 1);
  const shared = [...tagCounts].filter(([, n]) => n >= COTAG_MIN).sort((a, b) => b[1] - a[1] || byName(a[0], b[0]));
  const cotags = shared.slice(0, COTAG_LIMIT).map(([tag]) => ({ tag, ...q({ tags: [tag] }) }));

  const maintainers = new Set(views.flatMap(logins)).size;
  const updated90 = views.filter((c) => c.updated !== null && Date.parse(c.updated.iso) >= since).length;
  return {
    id: t.id,
    tag: t.tag,
    title: t.title,
    short: t.short,
    blurb: t.blurb,
    indexTotal: all.length,
    sharePct: all.length ? Math.round((members.length / all.length) * 1000) / 10 : 0,
    all: q(),
    maintainers,
    updated90,
    libraries: q({ is: ['library'] }),
    programs: q({ is: ['executable'] }),
    presets: t.presets.map((p) => {
      const sortOnly = !p.tags?.length && !p.is?.length && p.sort !== undefined;
      return { label: p.label, sortOnly, ...q({ tags: p.tags, is: p.is, sort: p.sort }) };
    }),
    start,
    widely,
    recent,
    targets,
    targetsHidden,
    cotags,
    cotagsTotal: shared.length,
  };
}

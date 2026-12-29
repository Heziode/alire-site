// The data API of the pages (docs/themes.md, "Pages de thème", lot B5-2). Each route builds ONE object per page here; the socle's own
// template and a theme's template (src/themes/<id>/pages/<Name>.astro, see theme-pages.ts) receive the same object. Nothing here is
// rendered: the objects hold the values a page shows (text, links, lists, counts, the sanitised README HTML), so a theme never has to
// read a generated file or recompute a rule. Every field is documented in docs/themes.md, section "Pages de thème". The socle template of
// each page consumes every field below; a field nobody reads is a bug.

import { renderMarkdown } from './markdown';
import { pinnedBases } from '../../scripts/lib/readme.mts';
import { hasEmail } from '../../scripts/lib/diff-view.mts';
import { pinnedReadme, readmeView, type ReadmeEntry } from './readme';
import { README_DIR, readmeFiles } from './readme-files';
import { rawReadmeHref } from './readme-raw';
import readmeMd from '../generated/readme-md.json';
import { sectionsOf } from './sections';
import { ctx, isInline, tabHref, usedByOf, viaProvidesHref, viaProvidesOf, type Tab, type ViaProvides } from './crate-view';
import { licenseList } from './license';
import { licenseSummary, licensesPart, type LicenseSummary, type LicensesPart } from './licenses';
export type { LicenseNodeView, LicenseSummary, LicensesPart } from './licenses';
import { theme } from './theme';
import { groupByTag, listItems, tagPageSet } from './tags';
import { DEMO, DEMO_NAMES, CURRENT_SITE, crateHref as demoCrateHref, releaseHref, offDemo } from './demo';
import { CI_STATUS, compareDotted, isStale, type CiCell, type CiGroup, type CiStatus } from './ci';
import { isEmptyView, isSourceOnlyView, type DiffView, type Part } from '../../scripts/lib/diff-view.mts';
import { codeSourceOf, compactOrigin, type CodeSource, type CompactOrigin } from './code-browser/source';
import { VERSION_GROUP_AT, majorOf } from './versions';
import { splitReleases } from './home-updates';
import { releaseDate } from './dates';
import { deriveSearchDoc } from './search/derive';
import { computeFacets, encodeFacets, loginFacets, FACET_FIRST_PAINT, LIST_FACET_GROUPS, type FirstFacets } from './search/facets';
import { loginVocabulary } from './search/suggest';
import { querySyntax, type SyntaxEntry } from './search/syntax';
import type { HomeFacts } from '../../scripts/lib/home.mts';
import type { Freshness } from './home-freshness';
import crates from '../generated/crates.json';
import releases from '../generated/releases.json';
import stats from '../generated/stats.json';
import home from '../generated/home.json';
import index from '../generated/index.json';
import freshnessJson from '../generated/freshness.json';
import ciMeta from '../generated/ci-meta.json';
import { peopleOf, type PersonEntry } from './people';
import { resultLinks } from './ci-links';
import ciData from '../generated/ci.json';
import tombstones from '../generated/tombstones.json';
import exploreJson from '../generated/explore.json';
import type { ExploreCrate, ExploreData as ExploreJson, ExploreFacts } from '../../scripts/lib/explore.mts';
import { COTAG_LIMIT, COTAG_MIN, RECENT_PER_MAINTAINER, START_LIMIT, TARGET_CRATES, TARGET_MIN, WIDELY_LIMIT, RECENT_LIMIT } from '../../scripts/lib/explore.mts';
import { EXPLORE_TOPICS, type ExploreTopicId } from './explore-config';

/** Demo mode (src/lib/demo.ts): links to a crate outside the demo set go to the current site. Undefined outside the demo mode. */
export interface DemoLinks { names: string[]; site: string }

/** A tab of the crate page. `count`: Versions, Dependencies and Dependents (direct) (C16); undefined on the other tabs. Lot T2: in 00-base
 * these tabs are the only place a README page prints those counts. */
export interface TabLink { id: Tab; label: string; count?: number; href: string; anchor?: string; current: boolean }

/** The README tab's part of a crate page (null on the other tabs). */
export interface ReadmePart {
  /** Which text the About block shows: the README, the long description, or nothing (its card says so). */
  view: 'readme' | 'long' | 'none';
  entry: ReadmeEntry | null;
  /** The sanitised long description (view `long`), else null. */
  longHtml: string | null;
  rawHref: string | null;
  readmeHref: string | null;
  readmeLinkable: boolean;
  /** Sections of the About text (id, heading, html), for the table of contents. */
  sections: ReturnType<typeof sectionsOf>;
  repoHref: string | null;
  repoText: string | null;
}

/** B7-4: one release of the Versions sub-page, newest first. */
export interface VersionEntry {
  version: string;
  /** Its release page (demo mode: the current site when the crate is not rendered). */
  href: string;
  /** releaseDate (src/lib/dates.ts): `date` (a real day), `migration` (before Sep 2020) or `unknown`. */
  date: { iso: string | null; text: string; kind: 'date' | 'migration' | 'unknown' };
  /** `withdrawn` (available = false) wins over `prerelease`. */
  state: 'stable' | 'prerelease' | 'withdrawn';
  /** The latest release of the crate (versions[0]). */
  latest: boolean;
  /** Its pinned source, when it is a link that holds no address. */
  sourceHref: string | null;
  /** The pinned source URL when it holds an address: shown as text with the address masked (Parts), never a link. */
  sourceMasked: string | null;
  /** The dependencies of THIS release (releases.json): name, link to the crate page when it is a crate of the build, the version
   * constraint as text parts (an address in it is a Parts button), the condition as text. */
  dependencies: { name: string; href: string | null; constraint: Part[]; when: string | null }[];
}

/** B7-4: the releases of a crate, and their groups by major version ("8.x") when there are more than VERSION_GROUP_AT. */
export interface VersionsPart {
  list: VersionEntry[];
  groups: { major: string; label: string; versions: VersionEntry[] }[] | null;
}

/** B7-5: one CI result of the Builds sub-page. Colour (status token), glyph and label, never colour alone. */
export interface BuildResult {
  gnat: string;
  /** CI_STATUS of src/lib/ci.ts */
  status: CiStatus;
  label: string;
  glyph: string;
  /** The status token group (--status-ok, --status-fail, --status-warn, --status-untested, --status-unknown): `unknown` = no recent data. */
  tone: 'ok' | 'fail' | 'warn' | 'untested' | 'unknown';
  /** Date of the run (YYYY-MM-DD) and its instant, null when never tested. */
  day: string | null;
  at: string | null;
  /** True when older than STALE_AFTER_DAYS before the snapshot ("No recent data"). */
  stale: boolean;
  /** Where it ran: OS (`linux`), its label (`Linux`), the distribution; `major` = the toolchain's major version ("16" of 16.2.0-pre0). */
  os: string;
  osLabel: string;
  distro: string;
  major: string;
  /** A short word for a matrix cell ("Pass", "Fail", "Deps", "N/A", "Error", "Not run"); `label` is the full one. */
  short: string;
  /** H-B: the result file on the alire-crates-ci `results` branch, and its build log (the `.yaml.log`, or the run page when the data
   * carries a `run_url`: `logIsRun`). Links shown as "View build log on GitHub" and "View result file on GitHub". */
  recordHref: string;
  logHref: string;
  logIsRun: boolean;
}
export type BuildsOs = { os: string; label: string; distros: { distro: string; results: BuildResult[] }[] }[];
/** One cell of the matrix: the most recent result of a (distribution, toolchain major) pair, and how many others that pair has. */
export interface BuildCell { result: BuildResult; others: BuildResult[] }
/** B7-5: the CI results of one release. */
export interface BuildRelease {
  version: string;
  href: string;
  /** Counts by tone: ok, fail, warn, untested, unknown (stale), and the total. */
  summary: Record<BuildResult['tone'], number> & { total: number };
  /** Every result, grouped by OS then distribution (newest toolchain first). */
  os: BuildsOs;
  /** The default view: the RECENT results (not stale: pass, fail, warn, never tested) as a matrix. Columns = the toolchain majors that
   * have a recent result (ascending); rows = distributions grouped by OS; a cell = the most recent result of the pair, or null. */
  matrix: { majors: string[]; groups: { os: string; label: string; rows: { distro: string; cells: (BuildCell | null)[] }[] }[] };
  /** The same recent results as a list grouped by state, fails first (the narrow-screen view): fail, warn, ok, untested. */
  byState: { tone: BuildResult['tone']; label: string; results: BuildResult[] }[];
  /** The results older than STALE_AFTER_DAYS before the snapshot, grouped by OS then distribution (folded by default). */
  staleOs: BuildsOs;
}
/** B7-5: the Builds sub-page. `latest` is the latest release (null when the crate has none); `older` the earlier releases that have results. */
export interface BuildsPart {
  snapshotAt: string | null;
  /** The crate's CI JSON when it has results, else the CI summary. */
  jsonHref: string;
  latest: BuildRelease | null;
  older: BuildRelease[];
}

export type { CodeSource, CompactOrigin };
/** F2: the Code tab of a crate whose latest release is readable from its forge (src/lib/code-browser/source.ts, codeSourceOf). */
export interface CodePart {
  /** Where the latest release is read: forge, owner, repo, projectPath, ref, subdir, sourceKind ('git' | 'archive-snapshot'), webUrl,
   * archiveUrl, archiveName, downloadUrl. */
  source: CodeSource;
  /** The Code page (`<base>crates/<name>/code.html`); another release adds `?version=<v>`. */
  href: string;
  /** Every release of the crate with an origin, newest first, in compact form ([version, kind, url, commit, subdir, archive_name]):
   * the page's script reads `?version=` against it. Code tab only (empty on the other tabs). */
  origins: CompactOrigin[];
}

/** Every crate page (the README tab and its sub-tabs) reads this object. `crate` is the crate record of crates.json. */
export interface CrateData {
  /** Root prefix of the site from this page (`../../` on a sub-tab). */
  base: string;
  tab: Tab;
  crate: any;
  /** `source` (a crate of the index), `system` (external system package), `toolchain`. */
  variant: 'source' | 'system' | 'toolchain';
  /** Type line of the header: library, executable, system package, toolchain. */
  typeLabel: string;
  /** Latest release record (versions[0]) or null when the crate has no release. */
  latest: any | null;
  executables: string[];
  licenses: ReturnType<typeof licenseList>;
  /** `<base>crates/<name>/<version>.html` of the latest version, or null. */
  versionHref: string | null;
  /** Direct and transitive dependents (the Dependents tab and the summary of the README tab). Every count of the site (Used by,
   * sort:dependents, Most used) is `direct`. Lot F6: `viaProvides` = the crates that depend on a name this crate PROVIDES
   * (`provides`), grouped by that name, kept apart and never added to `direct` (groups [] when the crate provides nothing);
   * `viaProvidesMethod` = the rule in plain words; `viaProvidesHref` = the section on the Dependents page (C42). */
  usedBy: {
    direct: string[]; transitive: string[]; method: string;
    viaProvides: ViaProvides; viaProvidesMethod: string; viaProvidesHref: string;
  };
  /** The tab bar (inline tabs are not listed). */
  tabs: TabLink[];
  /** Lists the theme shows in full on the README page (manifest inlineOnReadme). */
  inline: { versions: boolean; dependencies: boolean; dependents: boolean };
  /** Layout options of the manifest (layout.crate). */
  layout: { facts: 'right' | 'top'; install: string };
  /** Pages carrying a tag (tag chips link there when they exist). */
  tagPages: Set<string>;
  /** Document title and description, for the envelope. */
  title: string;
  description: string;
  /** Breadcrumb trail of the header. */
  crumbs: { label: string; href?: string }[];
  /** The README part; null on the other tabs. */
  readme: ReadmePart | null;
  /** B7-4: the releases (Versions tab, and the README tab when the theme inlines the versions); null elsewhere. */
  versions: VersionsPart | null;
  /** B7-5: the CI results (Builds tab); null elsewhere. */
  builds: BuildsPart | null;
  /** F3: the declared-license tree of the LATEST release (Licenses tab); null elsewhere, and null on that tab when the crate has no release
   * (a system package): the tab then says so. */
  licenseTree: LicensesPart | null;
  /** F3: the compact summary of that tree (README tab: distinct licenses, count to verify, link to the tab); null elsewhere or without release. */
  licenseSummary: LicenseSummary | null;
  /** F2: the Code tab, null when the latest release is not readable (then the tab and its page do not exist). */
  code: CodePart | null;
  /** H-B: the people of the crate, one entry per person (maintainers and authors merged on the name); the facts card shows them. */
  people: PersonEntry[];
  demo: DemoLinks | undefined;
}

export interface HomeData {
  base: string;
  /** The figures of the index (home.json): counts, SPARK share, facets, dates. */
  figures: HomeFacts;
  freshness: Freshness;
  releases: typeof releases;
  stats: typeof stats;
  /** CDC A8 (new crates) and A15 (updates): the lists of the home page. */
  newCrates: ReturnType<typeof splitReleases>['newCrates'];
  updates: ReturnType<typeof splitReleases>['updates'];
  /** `optional.latestUpdates` of the manifest. */
  latestUpdates: boolean;
  /** `layout.home` of the manifest. */
  layout: typeof theme.layout.home;
  demo: DemoLinks | undefined;
  /** The search island's index URL and form action, relative to the page. */
  search: { indexUrl: string; action: string };
}

/** B7-2 c: what a card of /crates.html may show, for every crate (the same values for every theme). */
export interface CrateCard {
  name: string;
  /** The latest version (null: no release). */
  version: string | null;
  description: string | null;
  tags: string[];
  /** Maintainers' logins (`@login` chips). */
  logins: string[];
  /** The manifest's licence expression as text, null when none. */
  license: string | null;
  /** Direct dependents of the latest release (the "Used by" count of the crate page). */
  usedBy: number;
  /** Date the latest release was published in the index (the key of the sort "Recently released"); null when unknown or no release. */
  published: { iso: string; text: string } | null;
  [k: string]: any;
}

export interface CratesIndexData {
  base: string;
  /** Every crate, sorted by name (the server-rendered list and the island rows). */
  crates: CrateCard[];
  /** `search.cardMeta` of the manifest. */
  cardMeta: string[];
  /** Direct dependents per crate, only when cardMeta asks for them (else empty). */
  dependents: Record<string, number>;
  demo: DemoLinks | undefined;
  /** Lot F1-6: the help "Query syntax", one entry per term of the grammar with a clickable example (src/lib/search/syntax.ts). */
  syntax: SyntaxEntry[];
  /** Lot F1-7: the Filters for the empty query, computed at build (per group its first values, most used first, and its number of
   * values), so the filters column is in the first HTML. `facetsProp` is the same, encoded for the search island's `initialFacets`. */
  facets: FirstFacets;
  facetsProp: string;
}

export interface ReleaseData {
  base: string;
  release: any;
  /** Tag pages of this build (tag chips link there when the tag has a page). */
  tagPages: Set<string>;
  /** Crate names of this build (dependency links point there). */
  known: Set<string>;
  /** Crate-CI of this release: the matrix cells and the snapshot date. */
  ci: { snapshotAt: string | null; cells: any[] | undefined; crateHasCi: boolean };
  /** F2: "Browse code" of this release (the crate's Code page, `?version=` for a release other than the latest), null when this
   * release is not readable or the crate has no Code page (its latest release is not readable). */
  codeHref: string | null;
  date: ReturnType<typeof releaseDate>;
  isLatest: boolean;
  /** F3: the declared-license tree of THIS release (summary + the tree, folded on the socle's page). */
  licenseTree: LicensesPart;
  /** F5: "Changes since <previous release>" (kit `ReleaseDiff`). */
  changes: ReleaseChanges;
  title: string;
  description: string;
  demo: DemoLinks | undefined;
}

/**
 * F5: what changed in the manifest since the previous release (docs/themes.md, "Release changes"). `state`:
 * `first` (no earlier release: `prev` and `diff` null), `none` (nothing but the version differs), `source` (only the pinned source
 * moved), `changes` (anything else). `diff` (scripts/lib/diff-view.mts DiffView) holds every shown text as parts (addresses hidden).
 */
export interface ReleaseChanges {
  crate: string;
  version: string;
  state: 'first' | 'none' | 'source' | 'changes';
  /** The previous release in version order (pre-releases and withdrawn releases included) and its page. */
  prev: { version: string; href: string; prerelease: boolean; withdrawn: boolean } | null;
  diff: DiffView | null;
  /** Page of each dependency named in the diff that is a crate of this build (demo mode: the current site for a crate outside the set). */
  depHrefs: Record<string, string>;
}

/** The F5 changes block of a release record (`releases.json`). `known`: crate names of this build. */
export function releaseChanges(rel: { crate: string; version: string; prev: string | null; diff: DiffView | null }, base: string, known: Set<string>): ReleaseChanges {
  const d = rel.diff;
  if (rel.prev === null || d === null) return { crate: rel.crate, version: rel.version, state: 'first', prev: null, diff: null, depHrefs: {} };
  const names = [...d.dependencies.added, ...d.dependencies.removed, ...d.dependencies.changed]
    .flatMap((x) => (x.name.length === 1 && typeof x.name[0] === 'string' ? [x.name[0]] : []));
  return {
    crate: rel.crate,
    version: rel.version,
    state: isEmptyView(d) ? 'none' : isSourceOnlyView(d) ? 'source' : 'changes',
    prev: { version: rel.prev, href: releaseHref(base, rel.crate, rel.prev), prerelease: d.against.prerelease, withdrawn: d.against.withdrawn },
    diff: d,
    depHrefs: Object.fromEntries(names.filter((n) => known.has(n)).map((n) => [n, demoCrateHref(base, n)])),
  };
}

export interface TagsData { base: string; items: ReturnType<typeof listItems> }
export interface TagData { base: string; group: ReturnType<typeof groupByTag>['tags'][number] }
export interface NotFoundData { base: string }

const demoLinks = (): DemoLinks | undefined => (DEMO ? { names: DEMO_NAMES, site: CURRENT_SITE } : undefined);

// ---- home ----

export function homeData(base: string): HomeData {
  const lists = splitReleases(releases as any);
  return {
    base,
    figures: home as HomeFacts,
    freshness: {
      builtAt: freshnessJson.built_at,
      indexSyncedAt: freshnessJson.index_synced_at ?? null,
      ciSnapshotAt: ciMeta.snapshot_at ?? null,
      ciSource: ciMeta.source as Freshness['ciSource'],
    },
    releases,
    stats,
    newCrates: lists.newCrates,
    updates: lists.updates,
    latestUpdates: theme.optional.latestUpdates,
    layout: theme.layout.home,
    demo: demoLinks(),
    search: { indexUrl: `${base}api/v1/search-minisearch.json`, action: `${base}crates.html` },
  };
}

// ---- crate ----

/**
 * The data of a crate page. `tab` selects the tab. The README part (sanitised README or long description, sections, source links) is
 * built only for the README tab: the other tabs read the header, install block and facts only.
 */
export async function crateData(opts: {
  crate: any;
  tab: Tab;
  base: string;
  tagPages?: Set<string>;
  readmeEntry?: ReadmeEntry | null;
}): Promise<CrateData> {
  const { tab, base: r } = opts;
  const c = opts.crate;
  const variant: CrateData['variant'] = c.variant ?? 'source';
  const latest = c.versions?.[0] ?? null;
  const origin = latest?.origin ?? null;
  const executables: string[] = c.executables ?? [];
  const usedBy = usedByOf(c.name);
  const LABELS: Record<Tab, string> = { readme: 'README', versions: 'Versions', dependencies: 'Dependencies', dependents: 'Dependents', builds: 'Builds', licenses: 'Licenses', code: 'Code' };
  const code = codePart(c, r, tab === 'code');
  const typeLabel = variant === 'toolchain' ? 'toolchain' : variant === 'system' ? 'system package' : executables.length > 0 ? 'executable' : 'library';
  const tabsAll: { id: Tab; count?: number; anchor?: string }[] = [
    { id: 'readme' },
    { id: 'versions', count: c.versions.length, anchor: 'versions' },
    { id: 'dependencies', count: c.dependencies.length, anchor: 'deps' },
    // Lot T2 (each fact once on the page): the tabs carry the counts of dependencies and direct dependents in 00-base; the facts card
    // no longer repeats them (FactsCard.astro).
    { id: 'dependents', count: usedBy.direct.length, anchor: 'rdeps' },
    { id: 'builds' },
    { id: 'licenses' },
    ...(code ? [{ id: 'code' as const }] : []),
  ];
  const tabs: TabLink[] = tabsAll
    .filter((t) => !isInline(t.id))
    .map((t) => ({ id: t.id, label: LABELS[t.id], count: t.count, anchor: t.anchor, href: tabHref(r, c.name, t.id), current: t.id === tab }));
  const title = tab === 'readme' ? (c.version ? `${c.name} ${c.version} — Alire` : `${c.name} — Alire`) : `${c.name}: ${LABELS[tab].toLowerCase()} — Alire`;
  const description = c.description ?? `The ${c.name} crate in the Alire index`;
  const crumbs = [
    { label: 'Crates', href: `${r}crates.html` },
    { label: c.name, href: tabHref(r, c.name, 'readme') },
    ...(tab === 'readme' ? [] : [{ label: LABELS[tab] }]),
  ];

  let readme: ReadmePart | null = null;
  if (tab === 'readme') {
    // D-J36: the view is chosen from the SOURCE long-description (non-blank), never from what survives sanitizing.
    const hasLong = typeof c.long_description === 'string' && c.long_description.trim() !== '';
    const longHtml = hasLong ? renderMarkdown(c.long_description, pinnedBases(origin)) : null;
    const entry = opts.readmeEntry !== undefined ? opts.readmeEntry : await pinnedReadme(readmeFiles, README_DIR, c.name, latest?.origin?.commit);
    const view = readmeView(entry, hasLong ? c.long_description : null);
    const readmeHref: string | null = origin?.readme_href ?? null;
    // C17 case 3: the repository is named under the "No description" message (a link only when it holds no address).
    const repoText: string | null = origin?.repository ?? origin?.url ?? null;
    readme = {
      view,
      entry: view === 'readme' ? entry : null,
      longHtml,
      rawHref: view === 'readme' && entry?.kind === 'markdown' ? rawReadmeHref(r, readmeMd as Record<string, string[]>, c.name, entry.commit) : null,
      readmeHref,
      readmeLinkable: !!readmeHref && !hasEmail(readmeHref),
      sections: view === 'readme' ? sectionsOf(entry!.html) : view === 'long' ? sectionsOf(longHtml!) : [],
      repoHref: origin?.source_href && !hasEmail(origin.source_href) && repoText && !hasEmail(repoText) ? origin.source_href : null,
      repoText,
    };
  }

  return {
    base: r,
    tab,
    crate: c,
    variant,
    typeLabel,
    latest,
    executables,
    licenses: licenseList(c.licenses),
    versionHref: c.version && latest ? `${r}crates/${encodeURIComponent(c.name)}/${c.version}.html` : null,
    usedBy: {
      direct: usedBy.direct, transitive: usedBy.transitive, method: ctx.dependents.method,
      viaProvides: viaProvidesOf(c), viaProvidesMethod: ctx.dependents.via_provides_method, viaProvidesHref: viaProvidesHref(r, c.name),
    },
    tabs,
    inline: { versions: isInline('versions'), dependencies: isInline('dependencies'), dependents: isInline('dependents') },
    layout: { facts: theme.layout.crate.facts, install: theme.layout.crate.install },
    tagPages: opts.tagPages ?? ctx.tagPages,
    title,
    description,
    crumbs,
    readme,
    versions: tab === 'versions' || (tab === 'readme' && isInline('versions')) ? versionsPart(c, r) : null,
    builds: tab === 'builds' ? buildsPart(c, r) : null,
    licenseTree: tab === 'licenses' && latest ? licensesPart(c.name, latest.version, r) : null,
    licenseSummary: tab === 'readme' && latest ? licenseSummary(c.name, latest.version, r) : null,
    code,
    people: peopleOf(c),
    demo: demoLinks(),
  };
}

// ---- code (F2) ----

/** The Code tab of a crate: its latest release must be readable (codeSourceOf), else null. `origins` (every release, compact) only when
 * `withOrigins` (the Code page itself). */
export function codePart(c: any, r: string, withOrigins: boolean): CodePart | null {
  const latest = c.versions?.[0] ?? null;
  const source = codeSourceOf(latest?.origin);
  if (!source) return null;
  return {
    source,
    href: `${r}crates/${encodeURIComponent(c.name)}/code.html`,
    // every release with an origin: one the page cannot read is kept, so `?version=` says "cannot be read here", not "no release"
    origins: withOrigins ? (c.versions as any[]).filter((v) => v.origin).map((v) => compactOrigin(v.version, v.origin)) : [],
  };
}

const crateByName = new Map((crates as any[]).map((x) => [x.name, x]));
/** F2: the "Browse code" link of a release page, see ReleaseData.codeHref. */
export function releaseCodeHref(rel: any, r: string): string | null {
  const c = crateByName.get(rel.crate);
  const page = c ? codePart(c, r, false) : null;
  if (!page || !codeSourceOf(rel.origin)) return null;
  return rel.version === c.versions[0].version ? page.href : `${page.href}?version=${encodeURIComponent(rel.version)}`;
}

// ---- versions (B7-4) ----

const releaseByKey = new Map((releases as any[]).map((x) => [`${x.crate}@${x.version}`, x]));
const knownCrates = new Set((crates as any[]).map((x) => x.name));
const condText = (c?: { on: string; is: string }[]) => (c && c.length ? c.map((x) => `${x.on} = ${x.is}`).join(' and ') : null);

export function versionsPart(c: any, r: string): VersionsPart {
  const list: VersionEntry[] = (c.versions ?? []).map((v: any, i: number) => {
    const rel = releaseByKey.get(`${c.name}@${v.version}`);
    const src: string | null = v.origin?.source_href ?? null;
    return {
      version: v.version,
      href: releaseHref(r, c.name, v.version),
      date: releaseDate(v.added_on ?? null),
      state: !v.available ? 'withdrawn' : v.prerelease ? 'prerelease' : 'stable',
      latest: i === 0,
      sourceHref: src && !hasEmail(src) ? src : null,
      sourceMasked: src && hasEmail(src) ? src : null,
      dependencies: (rel?.dependencies ?? []).map((d: any) => ({
        name: d.name,
        href: knownCrates.has(d.name) ? demoCrateHref(r, d.name) : null,
        constraint: Array.isArray(d.constraint) ? d.constraint : [],
        when: condText(d.condition),
      })),
    };
  });
  if (list.length <= VERSION_GROUP_AT) return { list, groups: null };
  const groups: NonNullable<VersionsPart['groups']> = [];
  for (const v of list) {
    const major = majorOf(v.version);
    const last = groups[groups.length - 1];
    if (last && last.major === major) last.versions.push(v);
    else groups.push({ major, label: `${major}.x`, versions: [v] });
  }
  return { list, groups };
}

// ---- builds (B7-5) ----

const TONE: Record<CiGroup, BuildResult['tone']> = { pass: 'ok', fail: 'fail', unsupported: 'warn', error: 'warn', untested: 'untested' };
const OS_LABEL: Record<string, string> = { linux: 'Linux', macos: 'macOS', windows: 'Windows', freebsd: 'FreeBSD' };

function buildRelease(c: any, r: string, version: string, cells: CiCell[], snapshotAt: string): BuildRelease {
  const summary = { ok: 0, fail: 0, warn: 0, untested: 0, unknown: 0, total: cells.length };
  const all: BuildResult[] = [];
  for (const cell of cells) {
    const [gnat, os, distro, status, at, runUrl] = cell;
    const info = CI_STATUS[status];
    const stale = isStale(at, snapshotAt);
    const tone: BuildResult['tone'] = stale ? 'unknown' : TONE[info.group];
    summary[tone]++;
    const links = resultLinks({ crate: c.name, version, os, distro, gnat, runUrl: runUrl ?? null });
    all.push({
      gnat, status, label: info.label, glyph: info.glyph, tone, at, day: at ? at.slice(0, 10) : null, stale,
      os, osLabel: OS_LABEL[os] ?? os, distro, major: gnat.split(/[.-]/)[0] || gnat, short: SHORT[status],
      recordHref: links.record, logHref: links.log, logIsRun: links.logIsRun,
    });
  }
  const recent = all.filter((x) => !x.stale);
  // newest first: a dated result before an undated one, then by instant
  const newer = (x: BuildResult, y: BuildResult) => (y.at ?? '').localeCompare(x.at ?? '') || compareDotted(y.gnat, x.gnat);
  const majors = [...new Set(recent.map((x) => x.major))].sort((a, b) => compareDotted(a, b));
  const groups = groupOs(recent).map((o) => ({
    os: o.os,
    label: o.label,
    rows: o.distros.map((d) => ({
      distro: d.distro,
      cells: majors.map((m) => {
        const pair = d.results.filter((x) => x.major === m).sort(newer);
        return pair.length === 0 ? null : { result: pair[0]!, others: pair.slice(1) };
      }),
    })),
  }));
  const STATES: [BuildResult['tone'], string][] = [['fail', 'Fail'], ['warn', 'Missing dependencies, unavailable or error'], ['ok', 'Pass'], ['untested', 'Not tested']];
  const byState = STATES.map(([tone, label]) => ({
    tone,
    label,
    results: recent.filter((x) => x.tone === tone).sort((x, y) => cmp(x.os, y.os) || cmp(x.distro, y.distro) || compareDotted(y.gnat, x.gnat)),
  })).filter((s) => s.results.length > 0);
  return {
    version, href: releaseHref(r, c.name, version), summary, os: groupOs(all),
    matrix: { majors, groups }, byState, staleOs: groupOs(all.filter((x) => x.stale)),
  };
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const SHORT: Record<CiStatus, string> = {
  success: 'Pass', failing: 'Fail', 'missing-dependencies': 'Deps', unavailable: 'N/A', 'alr-error': 'Error', 'internal-ci-error': 'Error', untested: 'Not run',
};
/** Results grouped by OS (sorted), then distribution (sorted), each newest toolchain first. */
function groupOs(results: BuildResult[]): BuildsOs {
  const byOs = new Map<string, Map<string, BuildResult[]>>();
  for (const x of results) {
    const distros = byOs.get(x.os) ?? byOs.set(x.os, new Map()).get(x.os)!;
    (distros.get(x.distro) ?? distros.set(x.distro, []).get(x.distro)!).push(x);
  }
  return [...byOs.entries()].sort(([a], [b]) => cmp(a, b)).map(([name, distros]) => ({
    os: name,
    label: OS_LABEL[name] ?? name,
    distros: [...distros.entries()].sort(([a], [b]) => cmp(a, b)).map(([distro, rs]) => ({
      distro,
      results: [...rs].sort((x, y) => compareDotted(y.gnat, x.gnat)),
    })),
  }));
}

export function buildsPart(c: any, r: string): BuildsPart {
  const ci = ciData as { snapshot_at: string | null; crates: Record<string, Record<string, CiCell[]>> };
  const mine = ci.crates[c.name];
  const jsonHref = mine ? `${r}api/v1/ci/${encodeURIComponent(c.name)}.json` : `${r}api/v1/ci.json`;
  const snap = ci.snapshot_at;
  const versions: string[] = (c.versions ?? []).map((v: any) => v.version);
  // `latest` is null ONLY for a crate without a release (BuildsView then says so). A build without crate-CI data (no snapshot: the sync
  // did not run or failed with no earlier copy) still has the crate's latest release, with no results: "No recent CI data for <crate>
  // <version>." (it used to say "<crate> has no release in the index", which was false).
  if (versions.length === 0) return { snapshotAt: snap, jsonHref, latest: null, older: [] };
  if (snap === null) return { snapshotAt: null, jsonHref, latest: buildRelease(c, r, versions[0]!, [], ''), older: [] };
  const latest = buildRelease(c, r, versions[0]!, mine?.[versions[0]!] ?? [], snap);
  const older = versions.slice(1).filter((v) => (mine?.[v] ?? []).length > 0).map((v) => buildRelease(c, r, v, mine![v]!, snap));
  return { snapshotAt: snap, jsonHref, latest, older };
}

/** Data of a removed crate (its legacy URL answers HTTP 200 + noindex, the tombstone page). */
export function tombstoneData(t: any, r: string) {
  return {
    base: r,
    tombstone: t,
    incidentsUrl: tombstones.incidents_url,
    title: `${t.name} (removed) — Alire`,
    description: `${t.name} was removed from the Alire index`,
  };
}

// ---- crates list ----

export function cratesIndexData(cardMeta: string[]): CratesIndexData {
  const byName = new Map((crates as any[]).map((c) => [c.name, c]));
  const list: CrateCard[] = [...index.crates].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)).map((c) => {
    const full = byName.get(c.name);
    // the same date as the search index's `updated` (src/lib/search/derive.ts): the first commit of the latest release
    const d = releaseDate(full?.versions?.[0]?.added_on ?? null);
    const lic = full?.licenses;
    return {
      ...c,
      license: typeof lic === 'string' && lic !== '' ? lic : Array.isArray(lic) && lic.length > 0 ? lic.join(', ') : null,
      usedBy: usedByOf(c.name).direct.length,
      published: d.kind === 'date' && d.iso ? { iso: d.iso, text: d.text } : null,
    };
  });
  // B2-6 (search.cardMeta): the direct dependents, only when the theme shows them (empty in 00-base: no attribute, no data).
  const dependents: Record<string, number> = cardMeta.includes('dependents') ? Object.fromEntries(list.map((c) => [c.name, c.usedBy])) : {};
  // F1-7: the island's facets for the empty query, from the same functions as the island (deriveSearchDoc, computeFacets, loginFacets)
  const docs = (crates as any[]).map((c) => deriveSearchDoc(c));
  const logins = loginVocabulary(docs);
  const counted = { ...computeFacets(docs), logins: loginFacets(docs, logins.map((l) => l.value)) };
  const facets = Object.fromEntries(LIST_FACET_GROUPS.map((g) => [g, { values: counted[g].slice(0, FACET_FIRST_PAINT), total: counted[g].length }])) as FirstFacets;
  const top = [...list].sort((a, b) => b.usedBy - a.usedBy || (a.name < b.name ? -1 : 1))[0];
  const syntax = querySyntax({ tag: counted.tags[0]?.value ?? 'spark', login: logins[0]?.value ?? 'alire', crate: top?.name ?? 'hal' });
  return { base: './', crates: list, cardMeta, dependents, demo: demoLinks(), syntax, facets, facetsProp: encodeFacets(facets) };
}

// ---- release ----

export function releaseData(opts: { release: any; base: string; tagPages?: Set<string> }): ReleaseData {
  const rel = opts.release;
  const ci = ciData as { snapshot_at: string | null; crates: Record<string, Record<string, any[]>> };
  const known = new Set((crates as any[]).map((c) => c.name as string));
  return {
    base: opts.base,
    release: rel,
    tagPages: opts.tagPages ?? tagPageSet(crates as any[]),
    known,
    changes: releaseChanges(rel, opts.base, known),
    ci: { snapshotAt: ci.snapshot_at, cells: ci.crates[rel.crate]?.[rel.version], crateHasCi: Boolean(ci.crates[rel.crate]) },
    codeHref: releaseCodeHref(rel, opts.base),
    date: releaseDate(rel.date),
    isLatest: rel.version === rel.latest,
    licenseTree: licensesPart(rel.crate, rel.version, opts.base),
    title: `${rel.crate} ${rel.version} — Alire`,
    description: `${rel.crate} ${rel.version}${rel.description ? `: ${rel.description}` : ''} (release page)`,
    demo: demoLinks(),
  };
}

// ---- tags ----

export function tagsData(base: string): TagsData {
  return { base, items: listItems(crates as any[], base, hasEmail) };
}

export function tagData(base: string, group: TagData['group']): TagData {
  return { base, group };
}

export function notFoundData(base: string): NotFoundData {
  return { base };
}

// ---- explore (lot F4) ----

/** A search of the list page: its query (serializeQuery, src/generated/explore.json), the number of crates it lists, its URL. */
export interface ExploreLink { query: string; count: number; href: string }
/** A crate of an Explore list: the computed record (scripts/lib/explore.mts ExploreCrate) and its page. */
export interface ExploreCrateView extends ExploreCrate {
  href: string;
  /** Demo mode: the crate is not rendered by this build, the link goes to the current site (DemoMark). */
  offDemo: boolean;
  /** The crate list's card fields (the list's CrateRow, reused by every theme on Explore): the licence expression, the latest release's date, the authors' names. */
  license: string | null;
  published: { iso: string; text: string } | null;
  authors: string[];
}

/** One Explore page (/explore/<topic>.html). Every list and count is computed from the frozen index (scripts/lib/explore.mts); the
 * labels of the presets and the target tags are src/lib/explore-config.ts. `rules` are the "How this list is built" lines of the blocks. */
export interface ExploreData {
  base: string;
  id: ExploreTopicId;
  /** The topic tag (`spark`), the h1 (`SPARK crates`), the short name (`SPARK`). */
  tag: string;
  title: string;
  short: string;
  /** Document title and description, for the envelope. */
  pageTitle: string;
  description: string;
  crumbs: { label: string; href?: string }[];
  /** The switch between the Explore pages (one `current`). */
  topics: { id: ExploreTopicId; label: string; href: string; current: boolean }[];
  /** The index the figures come from: its commit day and the first seven hex digits of the commit. */
  asOf: string;
  indexCommit: string;
  /** "Recent" counts back from the index commit, this many days. */
  recentDays: number;
  /** Crates in the index, the topic's share of it (percent, one decimal). */
  indexTotal: number;
  sharePct: number;
  /** The topic as a search (`#spark`), its maintainers, its crates updated in the last `recentDays` days. */
  all: ExploreLink;
  maintainers: number;
  updated90: number;
  /** `is:library` / `is:executable` within the topic. */
  libraries: ExploreLink;
  programs: ExploreLink;
  /** Ready-made searches. `sortOnly`: an order of the whole topic (no count shown; its count is `all.count`). */
  presets: (ExploreLink & { label: string; sortOnly: boolean })[];
  /** The most used crate of the topic (start[0]) and the most recently updated one (recent[0]); null when there is none. */
  mostUsed: ExploreCrateView | null;
  mostRecent: ExploreCrateView | null;
  /** The blocks: "Start here", "Also widely used", "Recently updated". */
  start: ExploreCrateView[];
  widely: ExploreCrateView[];
  recent: ExploreCrateView[];
  /** "By target" (Embedded; null on SPARK): rows shown, and the labels of the rows hidden for having fewer than TARGET_MIN crates. */
  targets: (ExploreLink & { tag: string; label: string; detail: string; crates: { name: string; dependents: number; href: string; offDemo: boolean }[] })[] | null;
  targetsHidden: string[];
  /** "Often tagged with": the first COTAG_LIMIT tags shared with the topic, and how many such tags there are. */
  cotags: (ExploreLink & { tag: string })[];
  cotagsTotal: number;
  /** The sort presets of the list notes ("All, by dependents", "All, newest first"). */
  byDependents: ExploreLink;
  byNewest: ExploreLink;
  rules: { figures: string; presets: string; start: string; widely: string; recent: string; targets: string; cotags: string };
  demo: DemoLinks | undefined;
}

/** The landing page /explore.html: one entry per topic. */
export interface ExploreIndexData {
  base: string;
  asOf: string;
  topics: { id: ExploreTopicId; title: string; blurb: string; tag: string; count: number; href: string }[];
}

const exploreFacts = (id: ExploreTopicId): ExploreFacts => {
  const f = (exploreJson as ExploreJson).topics.find((t) => t.id === id);
  if (!f) throw new Error(`[explore] no data for topic "${id}" in src/generated/explore.json (run npm run data)`);
  return f;
};
const exploreHref = (r: string, id: ExploreTopicId) => `${r}explore/${id}.html`;

export function exploreData(id: ExploreTopicId, base: string): ExploreData {
  const j = exploreJson as ExploreJson;
  const f = exploreFacts(id);
  const r = base;
  const link = (q: { query: string; count: number }): ExploreLink => ({ query: q.query, count: q.count, href: `${r}crates.html?q=${encodeURIComponent(q.query)}` });
  // An Explore card is the crate list's card (parts/CrateRow.astro), so it carries the same fields as the list's rows:
  // the licence, the latest release's date and the authors (the records of the build, as the list's byline).
  const full = new Map((crates as any[]).map((c) => [c.name, c]));
  const indexed = new Map(index.crates.map((c) => [c.name, c]));
  const view = (c: ExploreCrate): ExploreCrateView => {
    const f = full.get(c.name);
    const lic = f?.licenses;
    const d = releaseDate(f?.versions?.[0]?.added_on ?? null);
    // the tags and maintainers of the list's rows, the topic tag included (Explore's own ExploreCrate.tags leave it out)
    const idx = indexed.get(c.name);
    return {
      ...c,
      tags: idx?.tags ?? c.tags,
      logins: idx?.logins ?? c.logins,
      href: demoCrateHref(r, c.name),
      offDemo: offDemo(c.name),
      license: typeof lic === 'string' && lic !== '' ? lic : Array.isArray(lic) && lic.length > 0 ? lic.join(', ') : null,
      published: d.kind === 'date' && d.iso ? { iso: d.iso, text: d.text } : null,
      authors: ((f?.authors ?? []) as { name: string | null }[]).map((a) => a?.name).filter((n): n is string => !!n),
    };
  };
  const presets = f.presets.map((p) => ({ ...link(p), label: p.label, sortOnly: p.sortOnly }));
  const sortPreset = (key: string) => f.presets.find((p) => p.sortOnly && p.query.endsWith(` sort:${key}`));
  const dep = sortPreset('dependents');
  const neu = sortPreset('new');
  if (!dep || !neu) throw new Error(`[explore] topic "${id}": the presets must include sort:dependents and sort:new (src/lib/explore-config.ts)`);
  const recentDays = j.recent_days;
  return {
    base: r,
    id,
    tag: f.tag,
    title: f.title,
    short: f.short,
    pageTitle: `${f.title} — Explore — Alire`,
    description: `${f.all.count} crates of the Alire index tagged #${f.tag}: the most used, the recently updated, ready-made searches`,
    crumbs: [{ label: 'Home', href: r }, { label: 'Explore', href: `${r}explore.html` }, { label: f.short }],
    topics: EXPLORE_TOPICS.map((t) => ({ id: t.id, label: t.short, href: exploreHref(r, t.id), current: t.id === id })),
    asOf: j.as_of,
    indexCommit: j.index_commit.slice(0, 7),
    recentDays,
    indexTotal: f.indexTotal,
    sharePct: f.sharePct,
    all: link(f.all),
    maintainers: f.maintainers,
    updated90: f.updated90,
    libraries: link(f.libraries),
    programs: link(f.programs),
    presets,
    mostUsed: f.start[0] ? view(f.start[0]) : null,
    mostRecent: f.recent[0] ? view(f.recent[0]) : null,
    start: f.start.map(view),
    widely: f.widely.map(view),
    recent: f.recent.map(view),
    targets: f.targets?.map((t) => ({ ...link(t), tag: t.tag, label: t.label, detail: t.detail, crates: t.crates.map((c) => ({ ...c, href: demoCrateHref(r, c.name), offDemo: offDemo(c.name) })) })) ?? null,
    targetsHidden: f.targetsHidden,
    cotags: f.cotags.map((c) => ({ ...link(c), tag: c.tag })),
    cotagsTotal: f.cotagsTotal,
    byDependents: link(dep),
    byNewest: link(neu),
    rules: {
      figures: `Counted in the index as of ${j.as_of} (commit ${j.index_commit.slice(0, 7)}). "Updated" = the latest release entered the index at most ${recentDays} days before that commit. Libraries = crates without executables (is:library).`,
      presets: 'Each search opens the crate list with that query; the number is how many crates it lists.',
      start: `The ${START_LIMIT} crates tagged #${f.tag} that the most other crates depend on directly, one per maintainer.`,
      widely: `The next ${WIDELY_LIMIT} by direct dependents, after the crates above (ties by name).`,
      recent: `Latest release first, at most ${RECENT_PER_MAINTAINER} per maintainer (${RECENT_LIMIT} shown).`,
      targets: `One row per target tag, most crates first; in a row, the ${TARGET_CRATES} crates with the most direct dependents (the number after a name). A target with fewer than ${TARGET_MIN} crates is not shown.`,
      cotags: `Tags carried by at least ${COTAG_MIN} crates tagged #${f.tag}, most first (the first ${COTAG_LIMIT}); each opens the crates that have both.`,
    },
    demo: demoLinks(),
  };
}

export function exploreIndexData(base: string): ExploreIndexData {
  const j = exploreJson as ExploreJson;
  return {
    base,
    asOf: j.as_of,
    topics: EXPLORE_TOPICS.map((t) => {
      const f = exploreFacts(t.id);
      return { id: t.id, title: f.title, blurb: f.blurb, tag: f.tag, count: f.all.count, href: exploreHref(base, t.id) };
    }),
  };
}

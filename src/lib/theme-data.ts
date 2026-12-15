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
import { ctx, isInline, tabHref, usedByOf, type Tab } from './crate-view';
import { licenseList } from './license';
import { theme } from './theme';
import { groupByTag, listItems, tagPageSet } from './tags';
import { DEMO, DEMO_NAMES, CURRENT_SITE } from './demo';
import { splitReleases } from './home-updates';
import { releaseDate } from './dates';
import type { HomeFacts } from '../../scripts/lib/home.mts';
import type { Freshness } from './home-freshness';
import crates from '../generated/crates.json';
import releases from '../generated/releases.json';
import stats from '../generated/stats.json';
import home from '../generated/home.json';
import index from '../generated/index.json';
import freshnessJson from '../generated/freshness.json';
import ciMeta from '../generated/ci-meta.json';
import ciData from '../generated/ci.json';
import tombstones from '../generated/tombstones.json';

/** Demo mode (src/lib/demo.ts): links to a crate outside the demo set go to the current site. Undefined outside the demo mode. */
export interface DemoLinks { names: string[]; site: string }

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
  /** Direct and transitive dependents (the Dependents tab and the summary of the README tab). */
  usedBy: { direct: string[]; transitive: string[]; method: string };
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

export interface CratesIndexData {
  base: string;
  /** Every crate, sorted by name (the server-rendered list and the island rows). */
  crates: { name: string; [k: string]: any }[];
  /** `search.cardMeta` of the manifest. */
  cardMeta: string[];
  /** Direct dependents per crate, only when cardMeta asks for them (else empty). */
  dependents: Record<string, number>;
  demo: DemoLinks | undefined;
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
  date: ReturnType<typeof releaseDate>;
  isLatest: boolean;
  title: string;
  description: string;
  demo: DemoLinks | undefined;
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
  const LABELS: Record<Tab, string> = { readme: 'README', versions: 'Versions', dependencies: 'Dependencies', dependents: 'Dependents', builds: 'Builds' };
  const typeLabel = variant === 'toolchain' ? 'toolchain' : variant === 'system' ? 'system package' : executables.length > 0 ? 'executable' : 'library';
  const tabsAll: { id: Tab; count?: number; anchor?: string }[] = [
    { id: 'readme' },
    { id: 'versions', count: c.versions.length, anchor: 'versions' },
    { id: 'dependencies', count: c.dependencies.length, anchor: 'deps' },
    { id: 'dependents', count: usedBy.direct.length, anchor: 'rdeps' },
    { id: 'builds' },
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
    usedBy: { direct: usedBy.direct, transitive: usedBy.transitive, method: ctx.dependents.method },
    tabs,
    inline: { versions: isInline('versions'), dependencies: isInline('dependencies'), dependents: isInline('dependents') },
    layout: { facts: theme.layout.crate.facts, install: theme.layout.crate.install },
    tagPages: opts.tagPages ?? ctx.tagPages,
    title,
    description,
    crumbs,
    readme,
    demo: demoLinks(),
  };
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
  const list = [...index.crates].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  // B2-6 (search.cardMeta): the direct dependents, only when the theme shows them (empty in 00-base: no attribute, no data).
  const dependents: Record<string, number> = cardMeta.includes('dependents')
    ? Object.fromEntries(list.map((c) => [c.name, usedByOf(c.name).direct.length]))
    : {};
  return { base: './', crates: list as any, cardMeta, dependents, demo: demoLinks() };
}

// ---- release ----

export function releaseData(opts: { release: any; base: string; tagPages?: Set<string> }): ReleaseData {
  const rel = opts.release;
  const ci = ciData as { snapshot_at: string | null; crates: Record<string, Record<string, any[]>> };
  return {
    base: opts.base,
    release: rel,
    tagPages: opts.tagPages ?? tagPageSet(crates as any[]),
    known: new Set((crates as any[]).map((c) => c.name)),
    ci: { snapshotAt: ci.snapshot_at, cells: ci.crates[rel.crate]?.[rel.version], crateHasCi: Boolean(ci.crates[rel.crate]) },
    date: releaseDate(rel.date),
    isLatest: rel.version === rel.latest,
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

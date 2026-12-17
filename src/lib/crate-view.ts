// Shared model of the crate pages (D-UX1): the README tab /crates/<name>.html and its static sub-pages
// /crates/<name>/{versions,dependencies,dependents}.html. Every tab shows the same header, install block and facts, so they read
// the same inputs; crateKeyInputs lists them for the incremental build (D-J44, src/lib/page-key.ts) and each route adds its own.
import crates from '../generated/crates.json';
import tombstones from '../generated/tombstones.json';
import dependentsData from '../generated/dependents.json';
import ciData from '../generated/ci.json';
import { chipHref, tagPageSet } from './tags';
import { pageKey } from './page-key';
import { providersOf, viaProvidesFrom } from './providers';
import { demoPaths } from './demo';
import { theme } from './theme';
import { licenseSummary, treeOf } from './licenses';

/** `licenses` (lot F3) exists for every live crate. `code` (lot F2) exists only for a crate whose latest release is readable from its forge
 * (CrateData.code); it has its own route and is not a SUB_TABS entry. */
export type Tab = 'readme' | 'versions' | 'dependencies' | 'dependents' | 'builds' | 'licenses' | 'code';
export const SUB_TABS = ['versions', 'dependencies', 'dependents', 'builds', 'licenses'] as const;
/** The tabs the theme may show in full on the README page (manifest `inlineOnReadme`, CDC C23-C25). */
export type InlineTab = 'versions' | 'dependencies' | 'dependents';
/** In-page anchor of an inline list on the README page (also the anchor the tab links used to carry). */
const INLINE_ANCHOR: Record<InlineTab, string> = { versions: 'versions', dependencies: 'deps', dependents: 'rdeps' };

/** True when the theme shows this tab's full list on the README page: then the tab and its sub-page do not exist. */
export function isInline(tab: Tab): tab is InlineTab {
  return (tab === 'versions' || tab === 'dependencies' || tab === 'dependents') && theme.inlineOnReadme[tab];
}
export interface Used { direct: string[]; transitive: string[] }
/** Lot F6 (scripts/lib/dependents.mts buildViaProvides): dependents via a name the crate provides, grouped by that name. */
export interface ViaProvidesGroup {
  name: string; versions: string[]; dependents: string[]; unchecked: string[]; unmet: { name: string; constraint: string }[];
}
export interface ViaProvides { groups: ViaProvidesGroup[]; total: number }
export type Ci = { snapshot_at: string | null; crates: Record<string, Record<string, any[]>> };

/** Global lookups, computed once per module instance (the build imports this module once). */
export const ctx = (() => {
  const all = crates as any[];
  return {
    all,
    known: new Set(all.map((c) => c.name)),
    removed: new Set(tombstones.tombstones.map((t) => t.name)),
    providers: providersOf(all),
    tagPages: tagPageSet(all),
    ci: ciData as Ci,
    dependents: dependentsData as unknown as {
      method: string; crates: Record<string, Used>; via_provides_method: string; via_provides: Record<string, ViaProvides>;
    },
  };
})();

/** What a dependency name links to. A virtual name provided by live crates (gnat) is never labelled "removed", even when an old
 * crate of that name has a tombstone: the dependency is satisfied by its providers (the UX audit's gnat bug, 116 pages). */
export function depStatus(name: string): { kind: 'crate' | 'virtual' | 'removed' | 'unknown'; providers: string[] } {
  const providers = ctx.providers.get(name) ?? [];
  if (ctx.known.has(name)) return { kind: 'crate', providers };
  if (providers.length > 0) return { kind: 'virtual', providers };
  return { kind: ctx.removed.has(name) ? 'removed' : 'unknown', providers };
}

/** Direct + transitive dependents of a live crate. Missing = the data step and the page disagree: a build error. */
export function usedByOf(name: string): Used {
  const u = ctx.dependents.crates[name];
  if (!u) throw new Error(`dependents.json has no entry for live crate "${name}": the data step and the page disagree`);
  return u;
}

/** Lot F6: dependents via provides of a live crate. A crate that provides no name has none (groups [], total 0); one that provides
 * a name and has no entry in dependents.json means the data step and the page disagree: a build error, never an empty section. */
export function viaProvidesOf(c: { name: string; provided?: { name: string }[] }): ViaProvides {
  return viaProvidesFrom(ctx.dependents.via_provides, c); // pure rule and its error: src/lib/providers.ts (unit-tested)
}

/** Href of the "Via provides" section of a crate: on the Dependents sub-page, or on the README page when the theme inlines it. */
export function viaProvidesHref(r: string, name: string): string {
  return `${tabHref(r, name, 'dependents').replace(/#.*$/, '')}#via-provides`;
}

/** cacheKey inputs shared by every tab of a crate: the crate record, what the header, install, facts and tab counts print from
 * other data (dependency status, tag chip hrefs, dependents, latest CI cells, SITE_URL for the badges). */
export function crateKeyInputs(c: any): Record<string, unknown> {
  const latest = c.versions?.[0] ?? null;
  return {
    crate: c,
    deps: c.dependencies.map((d: any) => [d.name, depStatus(d.name)]),
    tags: c.tags.map((t: string) => chipHref('', t, ctx.tagPages)),
    usedBy: ctx.dependents.crates[c.name] ?? null, usedByMethod: ctx.dependents.method,
    viaProvides: ctx.dependents.via_provides?.[c.name] ?? null, viaProvidesMethod: ctx.dependents.via_provides_method ?? null,
    ci: [ctx.ci.snapshot_at, latest ? ctx.ci.crates[c.name]?.[latest.version] ?? null : null],
    siteUrl: process.env.SITE_URL ?? null,
    // F3: the README summary of the latest release's license tree (other crates' licenses and resolutions; the Licenses tab adds the tree)
    licenses: latest ? licenseSummary(c.name, latest.version, '') : null,
  };
}

const byName = new Map(ctx.all.map((c) => [c.name, c]));
/** What the Dependencies tab prints about ANOTHER crate (a live dependency): its description and latest version. */
export function crateSummary(name: string): { description: string | null; version: string | null } | null {
  const o = byName.get(name);
  return o ? { description: o.description ?? null, version: o.version ?? null } : null;
}

/** getStaticPaths of a sub-tab route: one page per live crate (tombstones have no tabs). Key = the shared inputs + the tab + what
 * the tab prints from OTHER crates: the Dependencies tab shows each dependency's description and version, so editing a dependency
 * re-renders its dependents' Dependencies tabs; the Dependents tab prints names only (dependents.json, already in the shared key). */
export function subTabPaths(tab: (typeof SUB_TABS)[number]) {
  if (isInline(tab)) return []; // the theme shows this list on the README page: no sub-page
  return demoPaths(ctx.all, (c) => c.name).map((c) => { // demo mode: the demo crates only (src/lib/demo.ts)
    const latest = c.versions?.[0] ?? null;
    const related = tab === 'dependencies' ? c.dependencies.map((d: any) => [d.name, crateSummary(d.name)])
      : tab === 'licenses' && latest ? treeOf(c.name, latest.version) : null;
    return { params: { name: c.name }, props: { crate: c }, cacheKey: pageKey({ tab, ...crateKeyInputs(c), related }) };
  });
}

/** Href of a crate tab, from the root prefix `r`. */
export function tabHref(r: string, name: string, tab: Tab): string {
  const n = encodeURIComponent(name);
  if (tab === 'readme') return `${r}crates/${n}.html`;
  if (isInline(tab)) return `${r}crates/${n}.html#${INLINE_ANCHOR[tab]}`;
  return `${r}crates/${n}/${tab}.html`;
}

/** Id of the README-page section that holds an inline list (CDC C23-C25 with the manifest flag on). */
export const inlineId = (tab: InlineTab): string => INLINE_ANCHOR[tab];

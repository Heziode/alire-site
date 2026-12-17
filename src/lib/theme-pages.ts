// Theme page templates (docs/themes.md, "Pages de thème", lot B5-1). A theme may provide its own page templates in
// src/themes/<id>/pages/<Name>.astro. Each route of the socle asks here for the template of its page: when the file exists, the route
// renders it with the typed data of src/lib/theme-data.ts; when it does not, the route renders the socle's own template (the same
// data, the same markup as before lot B5). The choice is made at build time (the glob below is eager): zero runtime cost.
//
// Names are fixed (PAGE_NAMES). A file with any other name in pages/ stops the build: a typo would otherwise be ignored silently.
// `Shell` is the envelope of every page of the build when the theme has one (the head, the header, the footer): it receives the same
// props as the socle's layouts/Base.astro (title, description, noindex, wide, showHeaderSearch) and a default slot.

/** The page templates a theme may provide (one file each, in src/themes/<id>/pages/). */
export const PAGE_NAMES = [
  'Shell',
  'Home',
  'Crate',
  'CrateVersions',
  'CrateDependencies',
  'CrateDependents',
  'CrateBuilds',
  'CrateLicenses',
  'CrateCode',
  'Release',
  'CratesIndex',
  'Tags',
  'Tag',
  'NotFound',
  // lot F4: /explore/<topic>.html (one template, its data says which topic) and the landing page /explore.html
  'Explore',
  'ExploreIndex',
] as const;

export type PageName = (typeof PAGE_NAMES)[number];

const pageModules = import.meta.glob<{ default: unknown }>('$theme/pages/*.astro', { eager: true });

const byName = new Map<string, unknown>();
const unknown: string[] = [];
for (const [path, mod] of Object.entries(pageModules)) {
  const name = path.replace(/^.*\/pages\/|\.astro$/g, '');
  if ((PAGE_NAMES as readonly string[]).includes(name)) byName.set(name, mod.default);
  else unknown.push(name);
}
if (unknown.length > 0) {
  throw new Error(`[theme] pages/: unknown page template(s) ${unknown.join(', ')} (allowed: ${PAGE_NAMES.join(', ')})`);
}

/** The theme's template of this page, or null: the route then renders the socle's own. */
export function themePage(name: Exclude<PageName, 'Shell'>): any {
  return byName.get(name) ?? null;
}

/** The theme's envelope (`Shell`), or null: the routes then wrap their page in the socle's layouts/Base.astro. */
export function shellComponent(): any {
  return byName.get('Shell') ?? null;
}

/** The page names the active theme replaces, for the e2e scope (tests/e2e/theme-scope.ts). */
export function replacedPages(): PageName[] {
  return PAGE_NAMES.filter((n) => byName.has(n));
}

// The top menu of every page (CDC G3): layouts/Base.astro and a theme's Shell read it, so the links are the same everywhere.
// B7-7: "Docs" links the FILE docs/index.html, not the folder docs/: with trailingSlash 'never', `astro preview` answers 404 to any folder
// URL (and a user Vite plugin cannot change that: the preview server runs Astro's plugin only), `astro dev` serves it through
// src/integrations/docs-index.mjs, and every static host serves the file under any mount path. Pure, erasable TS.

export interface NavLink { href: string; label: string; current: boolean }

/** The menu from a page: `r` its root prefix, `pathname` its URL path (Astro.url.pathname). At most one item is current. */
export function mainNav(r: string, pathname: string): NavLink[] {
  const p = pathname.replace(/\.html$/, '').replace(/(?<=.)\/index$/, '').replace(/(?<=.)\/$/, '');
  return [
    { href: docsHome(r), label: 'Docs', current: (p === '/docs' || p.startsWith('/docs/')) && p !== '/docs/publishing' },
    { href: `${r}install.html`, label: 'Install', current: p === '/install' },
    { href: `${r}crates.html`, label: 'Crates', current: p === '/crates' },
    // lot F4 (CDC C41): the Explore pages, through their landing page /explore.html (no JS, no submenu)
    { href: `${r}explore.html`, label: 'Explore', current: p === '/explore' || p.startsWith('/explore/') },
    { href: `${r}tags.html`, label: 'Tags', current: p === '/tags' },
    { href: `${r}docs/publishing.html`, label: 'Publish', current: p === '/docs/publishing' || p.startsWith('/publish/') },
  ];
}

/** The docs home (menu, footer, "All documentation"): the file, never the folder. */
export function docsHome(r: string): string {
  return `${r}docs/index.html`;
}

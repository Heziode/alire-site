/**
 * Relative-URL helper (invariant b: the site must work under any subpath, e.g. /alire/preview/v2/).
 * Every internal href is emitted relative to the current page — never starting with '/'.
 * Used by src/layouts/Base.astro and every page.
 *
 * With build.format 'file', Astro.url.pathname is e.g. '/', '/crates', '/crates/hal', '/tags', '/404'
 * (possibly with '.html'). Emitted files: index.html, crates.html, crates/hal.html, tags.html, 404.html.
 */
export function rootPrefix(pathname: string): string {
  // A directory index ('/docs/', '/docs/index.html') sits one level deeper than a page file with the same segments.
  const dirIndex = pathname.endsWith('/') || /\/index(\.html)?$/.test(pathname);
  const segs = pathname.replace(/\/index(\.html)?$/, '/').split('/').filter(Boolean);
  const depth = dirIndex ? segs.length : Math.max(0, segs.length - 1);
  return depth === 0 ? './' : '../'.repeat(depth);
}

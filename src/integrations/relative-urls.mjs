// Relative-URL rewriter (ADR-001 invariant (b): dist/ works under ANY mount path).
// Rewrites root-absolute internal URLs ('/x', not '//x') to paths relative to the containing file.
//  - HTML: parsed with parse5 (source locations); only ATTRIBUTE values and <style>/style="" CSS are
//    touched, via exact byte splices. Text nodes, <code>/<pre>, inline <script> are never modified.
//  - CSS: url(...) and @import "..." relative to the CSS file.
//  - JS chunks: handled by vite.experimental.renderBuiltUrl in astro.config.mjs ({ relative: true }).
import { parse } from 'parse5';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteBase } from '../lib/badges.ts';

const URL_ATTRS = new Set([
  'href', 'src', 'action', 'poster', 'data', 'formaction', 'xlink:href',
  // <astro-island>: resolved by the island runtime via import(); dynamic import() in a classic script
  // resolves against the document base URL, so a page-relative value is correct.
  'component-url', 'renderer-url', 'before-hydration-url',
]);
const SRCSET_ATTRS = new Set(['srcset', 'imagesrcset']);

/** '/a/b?q#f' -> path relative to directory `fromDir` ('' = site root). Anything else is returned as-is. */
export function relativize(url, fromDir) {
  if (!url.startsWith('/') || url.startsWith('//')) return url;
  const m = /^([^?#]*)([\s\S]*)$/.exec(url);
  const target = m[1];
  const tail = m[2];
  let rel = posix.relative(fromDir || '.', target.slice(1) || '.');
  if (rel === '') rel = '.';
  if (target.endsWith('/') && rel !== '.') rel += '/';
  if (rel === '.') rel = './';
  // Always './'-prefix: dynamic import() (astro-island) rejects bare specifiers like '_astro/x.js'.
  else if (!rel.startsWith('.')) rel = './' + rel;
  return rel + tail;
}

/** CSS text: rewrite url(...) and @import "..." relative to fromDir. */
export function rewriteCssText(css, fromDir) {
  return css
    .replace(/url\(\s*(["']?)([^"')]*?)\1\s*\)/g, (_all, q, u) => `url(${q}${relativize(u.trim(), fromDir)}${q})`)
    .replace(/@import\s+(["'])([^"']+)\1/g, (_all, q, u) => `@import ${q}${relativize(u, fromDir)}${q}`);
}

/** srcset / imagesrcset: every candidate URL; descriptors preserved byte for byte. */
export function rewriteSrcset(value, fromDir) {
  let out = '';
  let i = 0;
  const n = value.length;
  while (i < n) {
    while (i < n && (/\s/.test(value[i]) || value[i] === ',')) out += value[i++];
    if (i >= n) break;
    let j = i;
    while (j < n && !/\s/.test(value[j])) j++;
    let url = value.slice(i, j);
    let trailing = '';
    const tc = /,+$/.exec(url);
    if (tc) { trailing = tc[0]; url = url.slice(0, -trailing.length); }
    out += relativize(url, fromDir) + trailing;
    i = j;
    if (!trailing) { // descriptors up to the next top-level comma
      let depth = 0;
      while (i < n && !(value[i] === ',' && depth === 0)) {
        if (value[i] === '(') depth++;
        else if (value[i] === ')') depth--;
        out += value[i++];
      }
    }
  }
  return out;
}

/** `raw` is the RAW (still entity-encoded) attribute text; only its leading path is ever changed. */
function rewriteAttrValue(name, raw, fromDir) {
  if (URL_ATTRS.has(name)) return relativize(raw, fromDir);
  if (SRCSET_ATTRS.has(name)) return rewriteSrcset(raw, fromDir);
  if (name === 'style') return rewriteCssText(raw, fromDir);
  return raw;
}

// 404.html is the one page a host serves at OTHER paths, at any depth (GitHub Pages: /<repo>/crates/x). Page-relative URLs would then
// resolve too deep (no stylesheet, script or icons), and a <base> element is ruled out by the CSP (base-uri 'none'). When the build
// knows its public URL (SITE_URL, D-J37), the URLs of 404.html are made root-absolute under that URL's path instead (/ or /<repo>/).
// Without SITE_URL the mount path is unknown (invariant b): 404.html stays page-relative, right for a miss at the root level.
export const NOT_FOUND_PAGE = '404.html';
/** Data attributes of the header search form that site.js / the island use as URLs. */
const NOT_FOUND_URL_ATTRS = new Set(['data-search-index', 'data-search-base']);

/** An internal URL ('/x', './x', '../x', 'x', with ?query/#fragment) of a page in `fromDir`, made root-absolute under `absBase`
 * ('/' or '/repo/'). External and in-page URLs (scheme:, //host, #frag, ?query, empty) are returned as-is. */
export function absolutize(url, fromDir, absBase) {
  if (url === '' || url.startsWith('//') || url.startsWith('#') || url.startsWith('?') || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url)) return url;
  const m = /^([^?#]*)([\s\S]*)$/.exec(url);
  const target = m[1];
  let path = target.startsWith('/') ? posix.normalize(target) : posix.join('/', fromDir, target);
  if ((target.endsWith('/') || target === '.' || target === '' ) && !path.endsWith('/')) path += '/';
  return absBase + path.slice(1) + m[2];
}

/** The public base path of the build, from SITE_URL ('/', '/alire-site/'), or null when SITE_URL is unset. */
function siteBasePath() {
  const base = siteBase(process.env.SITE_URL);
  return base ? new URL(base).pathname : null;
}

/** Rewrite one HTML document. `relFile` is the path relative to dist/ (posix), e.g. 'crates/hal.html'. `basePath` (404.html only): see
 * NOT_FOUND_PAGE; defaults to the path of SITE_URL. */
export function rewriteHtml(html, relFile, basePath = relFile === NOT_FOUND_PAGE ? siteBasePath() : null) {
  const d = posix.dirname(relFile);
  const fromDir = d === '.' ? '' : d;
  const absBase = basePath;
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const edits = [];
  const walk = (node, user = false) => {
    // Untrusted/user-authored subtree (rendered README): its URLs are never ours to rewrite (they are absolute, or in-page fragments).
    if (!user && node.attrs?.some((a) => a.name === 'data-user-content')) { for (const c of node.childNodes ?? []) walk(c, true); return; }
    if (user) { for (const c of node.childNodes ?? []) walk(c, true); return; }
    if (node.attrs &&node.sourceCodeLocation?.attrs) {
      for (const a of node.attrs) {
        const name = a.prefix ? `${a.prefix}:${a.name}` : a.name;
        const loc = node.sourceCodeLocation.attrs[name] ?? node.sourceCodeLocation.attrs[a.name];
        if (!loc) continue;
        const seg = html.slice(loc.startOffset, loc.endOffset);
        const eq = seg.indexOf('=');
        if (eq < 0) continue;
        const lead = seg.slice(0, eq + 1);
        let val = seg.slice(eq + 1);
        let q = '';
        if (val[0] === '"' || val[0] === "'") { q = val[0]; val = val.slice(1, val.endsWith(q) ? -1 : undefined); }
        const lower = name.toLowerCase();
        const next = absBase !== null
          ? (URL_ATTRS.has(lower) || NOT_FOUND_URL_ATTRS.has(lower) ? absolutize(val, fromDir, absBase) : rewriteAttrValue(lower, val, fromDir))
          : rewriteAttrValue(lower, val, fromDir);
        if (next !== val) edits.push({ start: loc.startOffset, end: loc.endOffset, text: lead + q + next + q });
      }
    }
    if (node.nodeName === 'style') {
      for (const t of node.childNodes ?? []) {
        if (t.nodeName !== '#text' || !t.sourceCodeLocation) continue;
        const loc = t.sourceCodeLocation;
        const raw = html.slice(loc.startOffset, loc.endOffset);
        const next = rewriteCssText(raw, fromDir);
        if (next !== raw) edits.push({ start: loc.startOffset, end: loc.endOffset, text: next });
      }
    }
    for (const c of node.childNodes ?? []) walk(c, user);
    if (node.content) walk(node.content, user); // <template>
  };
  walk(doc);
  edits.sort((a, b) => b.start - a.start);
  let out = html;
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

async function* files(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = posix.join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else yield p;
  }
}

/** Rewrite every .html/.css under distDir in place. Returns counts. */
export async function rewriteDist(distDir) {
  const root = distDir.replace(/\/+$/, '');
  let html = 0;
  let css = 0;
  for await (const f of files(root)) {
    const rel = f.slice(root.length + 1);
    const d = posix.dirname(rel);
    if (f.endsWith('.html')) {
      const src = await readFile(f, 'utf8');
      const out = rewriteHtml(src, rel);
      if (out !== src) await writeFile(f, out);
      html++;
    } else if (f.endsWith('.css')) {
      const src = await readFile(f, 'utf8');
      const out = rewriteCssText(src, d === '.' ? '' : d);
      if (out !== src) await writeFile(f, out);
      css++;
    }
  }
  return { html, css };
}

export default function relativeUrls() {
  return {
    name: 'relative-urls',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const { html, css } = await rewriteDist(fileURLToPath(dir));
        logger.info(`rewrote root-absolute URLs in ${html} html + ${css} css files`);
      },
    },
  };
}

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

/** Rewrite one HTML document. `relFile` is the path relative to dist/ (posix), e.g. 'crates/hal.html'. */
export function rewriteHtml(html, relFile) {
  const d = posix.dirname(relFile);
  const fromDir = d === '.' ? '' : d;
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const edits = [];
  const walk = (node, user = false) => {
    // Untrusted/user-authored subtree (rendered README): its URLs are never ours to rewrite, with ONE exception: the src of the
    // self-hosted copy of a README image, which the data step itself wrote (<img data-readme-asset src="/readme-assets/...">; the
    // raw HTML of a README is shown as text and Markdown cannot set attributes, so an author cannot produce one).
    if (!user && node.attrs?.some((a) => a.name === 'data-user-content')) { for (const c of node.childNodes ?? []) walk(c, true); return; }
    const ours = user && node.nodeName === 'img' && node.attrs?.some((a) => a.name === 'data-readme-asset');
    if (user && !ours) { for (const c of node.childNodes ?? []) walk(c, true); return; }
    if (node.attrs &&node.sourceCodeLocation?.attrs) {
      for (const a of node.attrs) {
        if (ours && !(a.name === 'src' && a.value.startsWith('/readme-assets/'))) continue;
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
        const next = rewriteAttrValue(name.toLowerCase(), val, fromDir);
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

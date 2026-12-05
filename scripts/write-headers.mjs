// Post-build: write dist/_headers with a Content-Security-Policy whose script-src/style-src list the
// sha256 of EVERY inline <script> and <style> found in dist/**/*.html (incl. THEME_INIT).
// Also exports buildCsp() so the e2e static server can send the identical header.
import { parse } from 'parse5';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const sha = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;

async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (p.endsWith('.html')) yield p;
  }
}

/** Collect inline scripts/styles (text) and style="" attribute usage across dist. */
export async function scanInline(dist) {
  const scripts = new Map(); // hash -> {text, pages}
  const styles = new Map();
  let styleAttrs = 0;
  for await (const f of walk(dist)) {
    const doc = parse(await readFile(f, 'utf8'));
    const visit = (n) => {
      if (n.nodeName === 'script' && !n.attrs.some((a) => a.name === 'src')) {
        const type = n.attrs.find((a) => a.name === 'type')?.value;
        if (!type || type === 'module' || type === 'text/javascript') {
          const text = (n.childNodes ?? []).map((c) => c.value ?? '').join('');
          const h = sha(text);
          const e = scripts.get(h) ?? { text, pages: 0 };
          e.pages++;
          scripts.set(h, e);
        }
      } else if (n.nodeName === 'style') {
        const text = (n.childNodes ?? []).map((c) => c.value ?? '').join('');
        const h = sha(text);
        const e = styles.get(h) ?? { text, pages: 0 };
        e.pages++;
        styles.set(h, e);
      }
      if (n.attrs?.some((a) => a.name === 'style')) styleAttrs++;
      for (const c of n.childNodes ?? []) visit(c);
      if (n.content) visit(n.content);
    };
    visit(doc);
  }
  return { scripts, styles, styleAttrs };
}

export function buildCsp({ scriptHashes, styleHashes }) {
  return [
    "default-src 'self'",
    `script-src 'self' ${scriptHashes.join(' ')}`.trim(),
    `style-src 'self' ${styleHashes.join(' ')}`.trim(),
    "img-src 'self' data:", // README images are self-hosted copies (/readme-assets/): no https: image source is needed
    "font-src 'self' data:", // Vite inlines small woff/woff2 as data: URIs
    "connect-src 'self'",
    "object-src 'none'",
    // Trusted Types (require-trusted-types-for 'script') deliberately NOT set: the Svelte runtime writes
    // innerHTML/DOM sinks without a policy, so enforcing it would break hydration.
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/**
 * The ONLY rule patterns this file writes, and the only ones tests/support/serve.mjs accepts: a root-absolute path that is either exact
 * (no `*`) or ends with ONE trailing splat `/*` (prefix match). No mid-segment or repeated splat (`/a/*.png`), no `:placeholder`, no
 * scheme/host, no query, fragment or whitespace. Assumed to be the subset Cloudflare Pages and Netlify read the same way (not verified
 * against their documentation here: no local copy; see docs/data-model.md, Images).
 */
export const PORTABLE_PATTERN = /^\/(?:[A-Za-z0-9._~-]+\/)*(?:[A-Za-z0-9._~-]+|\*)?$/;
export const isPortablePattern = (p) => typeof p === 'string' && PORTABLE_PATTERN.test(p);
/** Does `pattern` (portable) match the site path `path`: exact, or `/prefix/*` = everything under `/prefix/`. */
export function patternMatches(pattern, path) {
  if (!isPortablePattern(pattern)) throw new Error(`_headers pattern ${JSON.stringify(pattern)} is outside the portable subset (exact path or one trailing /*)`);
  return pattern.endsWith('/*') ? path.startsWith(pattern.slice(0, -1)) : path === pattern;
}

/** README image copies (/readme-assets/<ext>/<sha256>.<ext>, scripts/lib/readme-images.mts): the exact type per format directory, no
 * sniffing, and a navigated copy can never run anything. Order matters to nothing: every matching rule applies. */
export const ASSET_TYPES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
export function buildHeadersFile(csp) {
  const rules = [
    ['/*', [`Content-Security-Policy: ${csp}`]],
    ['/readme-assets/*', ['X-Content-Type-Options: nosniff', 'Content-Disposition: inline', "Content-Security-Policy: default-src 'none'; sandbox"]],
    ...Object.entries(ASSET_TYPES).map(([ext, type]) => [`/readme-assets/${ext}/*`, [`Content-Type: ${type}`]]),
  ];
  for (const [p] of rules) if (!isPortablePattern(p)) throw new Error(`_headers pattern ${JSON.stringify(p)} is outside the portable subset`);
  return rules.map(([p, hs]) => [p, ...hs.map((h) => `  ${h}`)].join('\n')).join('\n\n') + '\n';
}

export async function computeCsp(dist) {
  const { scripts, styles, styleAttrs } = await scanInline(dist);
  if (styleAttrs > 0) {
    throw new Error(`${styleAttrs} element(s) carry style="" attributes: not coverable by hashes without 'unsafe-inline'`);
  }
  return {
    csp: buildCsp({ scriptHashes: [...scripts.keys()], styleHashes: [...styles.keys()] }),
    scripts,
    styles,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // output dir: argv, else dist
  const dist = resolve(root, process.argv[2] ?? 'dist');
  const { csp, scripts, styles } = await computeCsp(dist);
  await writeFile(join(dist, '_headers'), buildHeadersFile(csp));
  console.log(`[write-headers] ${scripts.size} inline script hash(es), ${styles.size} inline style hash(es):`);
  for (const [h, e] of scripts) console.log(`  script ${h} (${e.pages} pages) ${JSON.stringify(e.text.slice(0, 60))}`);
  for (const [h, e] of styles) console.log(`  style  ${h} (${e.pages} pages) ${JSON.stringify(e.text.slice(0, 60))}`);
}

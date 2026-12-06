// Post-build: write dist/_headers with a Content-Security-Policy whose script-src/style-src list the
// sha256 of EVERY inline <script> and <style> found in dist/**/*.html (incl. THEME_INIT).
// Also exports buildCsp() so the e2e static server can send the identical header.
import { parse } from 'parse5';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { imgSrcHosts } from '../src/lib/readme-forges.ts';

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
    // README images are loaded from the forge (D-J28): the hosts of src/lib/readme-forges.ts, nothing else off-origin
    `img-src 'self' data: ${imgSrcHosts().join(' ')}`,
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
 * The same policy for a <meta http-equiv="Content-Security-Policy"> (GitHub Pages cannot send _headers).
 * A meta policy cannot carry these directives (browsers ignore them there, with a console warning), so they are dropped:
 *   frame-ancestors  (clickjacking protection is lost on Pages), report-uri / report-to (reporting), sandbox.
 * Derived from buildCsp()'s own output, so the two cannot drift. On a host that also sends the header both policies are
 * enforced; being identical, the result is the same as the header alone.
 */
export const META_FORBIDDEN_DIRECTIVES = ['frame-ancestors', 'report-uri', 'report-to', 'sandbox'];
export function buildMetaCsp(csp) {
  return csp.split('; ').filter((d) => !META_FORBIDDEN_DIRECTIVES.includes(d.split(' ')[0])).join('; ');
}

/** Insert the meta tag as the first child of <head> (a meta policy only governs what follows it). Idempotent. */
export function injectMetaCsp(html, csp) {
  const content = buildMetaCsp(csp).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const tag = `<meta http-equiv="Content-Security-Policy" data-alire-csp content="${content}">`;
  // A tag we generated earlier (marker attribute) is replaced by the current policy, never kept stale.
  const old = /<meta http-equiv="Content-Security-Policy" data-alire-csp content="[^"]*">/;
  if (old.test(html)) return html.replace(old, () => tag);
  const re = /<head(\s[^>]*)?>/i;
  if (!re.test(html)) throw new Error('page has no <head>: cannot place the CSP meta tag');
  return html.replace(re, (m) => m + tag);
}

/** The _headers file: one rule, every path. (The e2e server, tests/support/serve.mjs, reads exactly this.) */
export function buildHeadersFile(csp) {
  return `/*\n  Content-Security-Policy: ${csp}\n`;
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
  // Same policy as <meta> in every page (GitHub Pages ignores _headers). Inline hashes are unaffected: the tag is not a script/style.
  let pages = 0;
  for await (const f of walk(dist)) {
    await writeFile(f, injectMetaCsp(await readFile(f, 'utf8'), csp));
    pages++;
  }
  console.log(`[write-headers] CSP <meta> written into ${pages} page(s)`);
  console.log(`[write-headers] ${scripts.size} inline script hash(es), ${styles.size} inline style hash(es):`);
  for (const [h, e] of scripts) console.log(`  script ${h} (${e.pages} pages) ${JSON.stringify(e.text.slice(0, 60))}`);
  for (const [h, e] of styles) console.log(`  style  ${h} (${e.pages} pages) ${JSON.stringify(e.text.slice(0, 60))}`);
}

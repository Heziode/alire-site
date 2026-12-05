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
    "img-src 'self' https: data:",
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
 * Cache rules, per path pattern (Cloudflare/Netlify _headers placeholders: "*" is a splat).
 * Release pages /crates/<name>/<version>.html are served immutable: a page is a function of that release's manifest
 * (and of its diff vs the previous version) and published releases are immutable in the index. If a manifest is ever
 * corrected in place, api/v1/releases.json `cacheKey` changes while the URL does not: purge that URL then.
 */
export const CACHE_RULES = [
  // ":name" matches exactly one path segment: /crates/<name>.html and /crates/page-N.html have none after /crates/.
  { pattern: '/crates/:name/:version', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' } },
  // The extension-less stub crates/<name>/index.html also matches the rule above; "! Header" detaches it again.
  { pattern: '/crates/:name/index.html', detach: ['Cache-Control'] },
];

const patternRe = (p) => new RegExp('^' + p.split('*').map((part) => part.split(/(:[A-Za-z]+)/).map((t, i) => (i % 2 ? '[^/]+' : t.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))).join('')).join('.*') + '$');

/** Headers CACHE_RULES give a path, evaluated like _headers (rules in order, matching headers added, "!" detaches). */
export function headersFor(path) {
  const out = {};
  for (const r of CACHE_RULES) {
    if (!patternRe(r.pattern).test(path)) continue;
    Object.assign(out, r.headers ?? {});
    for (const h of r.detach ?? []) delete out[h];
  }
  return out;
}

export function buildHeadersFile(csp) {
  const rules = CACHE_RULES.map((r) => `${r.pattern}\n${[...Object.entries(r.headers ?? {}).map(([k, v]) => `  ${k}: ${v}`), ...(r.detach ?? []).map((h) => `  ! ${h}`)].join('\n')}\n`);
  return [`/*\n  Content-Security-Policy: ${csp}\n`, ...rules].join('\n');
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

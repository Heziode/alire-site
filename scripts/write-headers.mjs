// Post-build: compute the Content-Security-Policy ONCE, whose script-src/style-src list the sha256 of EVERY inline <script>
// and <style> found in dist/**/*.html (incl. THEME_INIT), and inject it as <meta http-equiv="Content-Security-Policy"> into
// every page. This meta tag is the ONLY delivery of the policy: the host, GitHub Pages, cannot send custom response headers
// (a `_headers` file is ignored there, so none is written), and the e2e server (tests/support/serve.mjs) sends no CSP header
// either. The tests rebuild the expected policy from dist with computeCsp() and compare it with the tag in the pages.
import { parse } from 'parse5';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { imgSrcHosts } from '../src/lib/readme-forges.ts';
import { CODE_CONNECT_HOSTS } from '../src/lib/code-browser/source.ts';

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

/** F2: the Code page of a crate (/crates/<name>/code.html) is the only page whose script reads another origin: the forge APIs. Its policy is
 * the site's policy plus those hosts in connect-src (CODE_CONNECT_HOSTS, src/lib/code-browser/source.ts); every other page keeps
 * `connect-src 'self'`. Delivered per page, like every policy here (a <meta> per file). */
export const CODE_PAGE = /(?:^|[\\/])crates[\\/][^\\/]+[\\/]code\.html$/;

export function buildCsp({ scriptHashes, styleHashes, connectHosts = [] }) {
  return [
    "default-src 'self'",
    `script-src 'self' ${scriptHashes.join(' ')}`.trim(),
    `style-src 'self' ${styleHashes.join(' ')}`.trim(),
    // README images are loaded from the forge (D-J28): the hosts of src/lib/readme-forges.ts, nothing else off-origin
    `img-src 'self' data: ${imgSrcHosts().join(' ')}`,
    "font-src 'self' data:", // Vite inlines small woff/woff2 as data: URIs
    ["connect-src 'self'", ...connectHosts].join(' '),
    "object-src 'none'",
    // Trusted Types (require-trusted-types-for 'script') deliberately NOT set: the Svelte runtime writes
    // innerHTML/DOM sinks without a policy, so enforcing it would break hydration.
    "base-uri 'none'",
    "form-action 'self'",
    // No frame-ancestors / report-uri / report-to / sandbox: a <meta> policy cannot carry them (META_FORBIDDEN_DIRECTIVES)
    // and GitHub Pages sends no CSP header, so the page can be framed (accepted; RUNBOOK 7c).
  ].join('; ');
}

/**
 * Directives that browsers ignore (with a console warning) in a <meta http-equiv="Content-Security-Policy">:
 *   frame-ancestors (clickjacking), report-uri / report-to (reporting), sandbox. buildCsp() never emits them and
 * injectMetaCsp() refuses a policy that holds one, so the delivered tag is exactly the policy that is enforced.
 */
export const META_FORBIDDEN_DIRECTIVES = ['frame-ancestors', 'report-uri', 'report-to', 'sandbox'];

/** Insert the meta tag as the first child of <head> (a meta policy only governs what follows it). Idempotent. */
export function injectMetaCsp(html, csp) {
  const bad = csp.split('; ').map((d) => d.split(' ')[0]).filter((n) => META_FORBIDDEN_DIRECTIVES.includes(n));
  if (bad.length > 0) throw new Error(`CSP directive(s) ${bad.join(', ')} have no effect in a <meta> policy`);
  const content = csp.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const tag = `<meta http-equiv="Content-Security-Policy" data-alire-csp content="${content}">`;
  // A tag we generated earlier (marker attribute) is replaced by the current policy, never kept stale.
  const old = /<meta http-equiv="Content-Security-Policy" data-alire-csp content="[^"]*">/;
  if (old.test(html)) return html.replace(old, () => tag);
  const re = /<head(\s[^>]*)?>/i;
  if (!re.test(html)) throw new Error('page has no <head>: cannot place the CSP meta tag');
  return html.replace(re, (m) => m + tag);
}

export async function computeCsp(dist) {
  const { scripts, styles, styleAttrs } = await scanInline(dist);
  if (styleAttrs > 0) {
    throw new Error(`${styleAttrs} element(s) carry style="" attributes: not coverable by hashes without 'unsafe-inline'`);
  }
  const hashes = { scriptHashes: [...scripts.keys()], styleHashes: [...styles.keys()] };
  return {
    csp: buildCsp(hashes),
    codeCsp: buildCsp({ ...hashes, connectHosts: [...CODE_CONNECT_HOSTS] }),
    scripts,
    styles,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // output dir: argv, else dist
  const dist = resolve(root, process.argv[2] ?? 'dist');
  const { csp, codeCsp, scripts, styles } = await computeCsp(dist);
  // The policy as <meta> in every page (the Code pages: with the forge hosts in connect-src). Inline hashes are unaffected: the tag is
  // not a script/style.
  let pages = 0, codePages = 0;
  for await (const f of walk(dist)) {
    const code = CODE_PAGE.test(f);
    await writeFile(f, injectMetaCsp(await readFile(f, 'utf8'), code ? codeCsp : csp));
    pages++;
    if (code) codePages++;
  }
  console.log(`[write-headers] CSP <meta> written into ${pages} page(s), ${codePages} of them Code pages (connect-src + forge APIs)`);
  console.log(`[write-headers] ${scripts.size} inline script hash(es), ${styles.size} inline style hash(es):`);
  for (const [h, e] of scripts) console.log(`  script ${h} (${e.pages} pages) ${JSON.stringify(e.text.slice(0, 60))}`);
  for (const [h, e] of styles) console.log(`  style  ${h} (${e.pages} pages) ${JSON.stringify(e.text.slice(0, 60))}`);
}

// Runs the four dist/ linters (criterion 15) and reports all of them; exit 2 if any had an operational error, else 1 if
// any found violations, else 0.   usage: node tools/lint-dist.mjs [dist-dir] [public-dir] [src-dir]
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isMain, readText, rel, runCli, walk } from './lib/common.mjs';
import { lint as dates } from './check-dates.mjs';
import { lint as claims } from './lint-claims.mjs';
import { lint as third } from './check-third-party.mjs';
import { lint as sinks } from './lint-sinks.mjs';

/** D-J28: README images are never published by this site; a dist/readme-assets/ is a leftover of the removed pipeline (served without its old sandbox headers). */
export function noReadmeAssets([dist]) {
  return existsSync(join(dist, 'readme-assets')) ? [{ file: 'readme-assets', line: 1, rule: 'readme-assets', message: 'dist/readme-assets/ must not exist (the self-hosted README image pipeline was removed, D-J28)' }] : [];
}

/** Lot 4A: code is highlighted at build time; no shiki / TextMate / Oniguruma code or WASM may be served (zero shiki JS in the browser). */
const SHIKI_RUNTIME = /vscode-textmate|oniguruma|@shikijs|createHighlighter|createJavaScriptRegexEngine|shiki-themes/;
/** Lot G2a: the Code page (crates/<name>/code.html) is the ONLY page whose script may name shiki (the colouring of its files, syntax.ts,
 * loaded on demand by the Code page's script). A chunk that names it must be reached from Code pages and from no other page; a chunk no
 * page loads is refused (its page is unknown). Inline script of a page is checked where it is (a Code page may hold it, another may not). */
const CODE_PAGE = /(?:^|\/)crates\/[^/]+\/code\.html$/;
// static (`from"./x.js"`, `import"./x.js"`) and dynamic imports, quoted or in a template literal (Vite emits `import(`./x.js`)`)
const IMPORTED = /\b(?:from|import)\s*\(?\s*["'`]([^"'`]+)["'`]/g;
const SCRIPT_SRC = /<script\b[^>]*\bsrc=["']([^"']+)["']/gi;
export function noShikiRuntime([dist]) {
  const out = walk(dist, /\.wasm$/).map((f) => ({ file: rel(dist, f), line: 1, rule: 'no-shiki-runtime', message: 'no .wasm file may be published (Oniguruma / shiki run at build time only)' }));
  const named = new Map(); // a chunk file → the marker it names
  for (const f of walk(dist, /\.(m?js|html)$/)) {
    const t = readText(f);
    const isHtml = f.endsWith('.html');
    const m = SHIKI_RUNTIME.exec(isHtml ? [...t.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((x) => x[1]).join('\n') : t);
    if (!m) continue;
    if (!isHtml) named.set(f, m[0]);
    else if (!CODE_PAGE.test(rel(dist, f))) out.push({ file: rel(dist, f), line: 1, rule: 'no-shiki-runtime', message: `script code mentions "${m[0]}": shiki must not ship to the browser` });
  }
  if (named.size) out.push(...shikiChunkViolations(dist, named));
  return out;
}

const PRELOAD = /<link\b[^>]*\bhref=["']([^"']+)["']/gi;
const INLINE_SCRIPT = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
/** The chunks a page starts from: its module scripts, its preloads, and the imports written in its inline scripts (review G2 r1, F1:
 * an ordinary page that imports a chunk inline reaches it like a script src does). */
function pageRoots(text) {
  const inline = [...text.matchAll(INLINE_SCRIPT)].map((x) => x[1]).join('\n');
  return [...text.matchAll(SCRIPT_SRC), ...text.matchAll(PRELOAD)].map((x) => x[1]).concat([...inline.matchAll(IMPORTED)].map((x) => x[1]));
}

/** The named chunks that a page other than a Code page loads (or that no page loads): one violation each. */
function shikiChunkViolations(dist, named) {
  const deps = new Map();
  const existing = (f) => f !== null && existsSync(f);
  const depsOf = (f) => {
    if (!deps.has(f)) {
      const t = readText(f);
      deps.set(f, [...t.matchAll(IMPORTED)].map((x) => resolveRef(f, x[1])).filter(existing));
    }
    return deps.get(f);
  };
  // a reference as a chunk file: its query and fragment go first (`/_astro/syn.js?v=1` is syn.js), then the extension is tested; null otherwise
  const resolveRef = (from, ref) => {
    const clean = ref.replace(/[?#].*$/, '');
    if (!/\.m?js$/.test(clean)) return null;
    return clean.startsWith('/') ? join(dist, clean) : join(dirname(from), clean);
  };
  const reachedBy = new Map(); // chunk → Set of 'code' | 'other'
  for (const p of walk(dist, /\.html$/)) {
    const kind = CODE_PAGE.test(rel(dist, p)) ? 'code' : 'other';
    const seen = new Set();
    const stack = pageRoots(readText(p)).map((r) => resolveRef(p, r)).filter(existing);
    while (stack.length) {
      const f = stack.pop();
      if (seen.has(f)) continue;
      seen.add(f);
      stack.push(...depsOf(f));
    }
    for (const f of seen) if (named.has(f)) (reachedBy.get(f) ?? reachedBy.set(f, new Set()).get(f)).add(kind);
  }
  const out = [];
  for (const [f, marker] of named) {
    const kinds = reachedBy.get(f) ?? new Set();
    if (kinds.has('other')) out.push({ file: rel(dist, f), line: 1, rule: 'no-shiki-runtime', message: `script code mentions "${marker}": shiki must not ship to the browser (a page other than the Code page loads it)` });
    else if (kinds.size === 0) out.push({ file: rel(dist, f), line: 1, rule: 'no-shiki-runtime', message: `script code mentions "${marker}": shiki must not ship to the browser (no page loads it)` });
  }
  return out;
}

/** Themes (docs/themes.md, ARCHITECTURE-THEMES §3): crate pages ship no framework JS, whatever the theme; a free zone is static by contract.
 * Any <astro-island> in dist/crates/**.html (README tab, sub-tabs, release pages) is a violation. */
export function noCrateIslands([dist]) {
  const dir = join(dist, 'crates');
  if (!existsSync(dir)) return [];
  return walk(dir, /\.html$/).filter((f) => readText(f).includes('<astro-island'))
    .map((f) => ({ file: rel(dist, f), line: 1, rule: 'no-crate-islands', message: 'a crate page must not contain an island (<astro-island>): crate pages and free zones are static' }));
}

export function lintDist(dist = 'dist', pub = 'public', src = 'src', io = {}) {
  const codes = [
    runCli('check-dates', dates, [dist], io),
    runCli('lint-claims', claims, [dist], io),
    runCli('check-third-party', third, [dist], io),
    runCli('lint-sinks', sinks, [dist, pub, src], io),
    runCli('no-readme-assets', noReadmeAssets, [dist], io),
    runCli('no-shiki-runtime', noShikiRuntime, [dist], io),
    runCli('no-crate-islands', noCrateIslands, [dist], io),
  ];
  return codes.includes(2) ? 2 : codes.includes(1) ? 1 : 0;
}

if (isMain(import.meta.url)) process.exit(lintDist(process.argv[2], process.argv[3], process.argv[4]));

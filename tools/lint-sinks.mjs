// DOM/code-injection sinks in shipped JavaScript (doc 11:283-287): innerHTML, outerHTML, insertAdjacentHTML,
// document.write(ln), eval, new Function, setTimeout/setInterval with a string argument.
// Scanned: every .js/.mjs under the given roots (default dist and public) and inline <script> bodies of HTML there.
// Scope (doc 11 targets site-authored JS): NOT scanned are (a) compiled framework bundles in any `_astro/` directory
// (Astro/Svelte runtime, ratified by ADR-002) and (b) the Astro island runtime that Astro itself inlines in pages with a
// hydrated island (recognised by `customElements.define("astro-island"`; its source is
// node_modules/@astrojs/runtime/dist/internal/server/astro-island.prebuilt.js and it uses innerHTML internally).
// Everything else, in particular public/**/*.js and every other inline script, is checked.
// The scan is textual and conservative: a sink named inside a comment or string is reported too (fix the code, do not
// weaken the rule).
//   usage: node tools/lint-sinks.mjs [dir ...]   (default: dist public)
import { OperationalError, attr, isMain, line, parseHtml, readText, rel, runCli, visitNodes, walk } from './lib/common.mjs';

export const FRAMEWORK_ISLAND = /customElements\s*\.\s*define\(\s*[`'"]astro-island[`'"]/;
const inFramework = (abs) => abs.split(/[\\/]/).includes('_astro');

export const SINKS = [
  ['innerHTML', /\binnerHTML\b/],
  ['outerHTML', /\bouterHTML\b/],
  ['insertAdjacentHTML', /\binsertAdjacentHTML\b/],
  ['document.write', /\bdocument\s*\.\s*write(?:ln)?\s*\(/],
  ['eval', /(?<![.\w$])eval\s*\(|\.\s*eval\s*\(|\bwindow\s*\[\s*['"]eval['"]\s*\]/],
  ['new Function', /\bnew\s+Function\b|(?<![.\w$])Function\s*\(/],
  ['string setTimeout/setInterval', /\bset(?:Timeout|Interval)\s*\(\s*(?:['"`]|String\s*\()/],
];

function scan(text, baseLine, file, out) {
  text.split('\n').forEach((l, i) => {
    for (const [name, re] of SINKS) if (re.test(l)) out.push({ file, line: baseLine + i, rule: 'sink', message: `${name} in shipped JS` });
  });
}

export function lint(roots) {
  const violations = [];
  let scanned = 0;
  for (const root of roots) {
    for (const abs of walk(root, /\.m?js$/i)) { if (inFramework(abs)) continue; scanned++; scan(readText(abs), 1, `${root}/${rel(root, abs)}`, violations); }
    for (const abs of walk(root, /\.html?$/i)) {
      visitNodes(parseHtml(abs), (n) => {
        if (n.tagName !== 'script' || attr(n, 'src') || /json|importmap/i.test(attr(n, 'type') ?? '')) return;
        for (const c of n.childNodes) if (c.value && !FRAMEWORK_ISLAND.test(c.value)) { scanned++; scan(c.value, line(c), `${root}/${rel(root, abs)}`, violations); }
      });
    }
  }
  if (scanned === 0) throw new OperationalError(`no JavaScript found under ${roots.join(', ')}`);
  return violations;
}

if (isMain(import.meta.url)) {
  const roots = process.argv.length > 2 ? process.argv.slice(2) : ['dist', 'public'];
  process.exit(runCli('lint-sinks', lint, roots));
}

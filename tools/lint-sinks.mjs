// DOM/code-injection sinks in shipped JavaScript (doc 11:283-287): innerHTML, outerHTML, insertAdjacentHTML,
// document.write(ln), eval, new Function, setTimeout/setInterval with a string argument.
// Scanned: every .js/.mjs under the given roots (default dist and public) and inline <script> bodies of HTML there.
// Scope (doc 11 targets site-authored JS): NOT scanned are (a) compiled framework bundles in any `_astro/` directory
// (Astro/Svelte runtime, ratified by ADR-002) and (b) the Astro island runtime that Astro itself inlines in pages with a
// hydrated island (recognised by `customElements.define("astro-island"`; its source is
// node_modules/@astrojs/runtime/dist/internal/server/astro-island.prebuilt.js and it uses innerHTML internally).
// Everything else, in particular public/**/*.js and every other inline script, is checked.
// Site-authored SOURCES are checked too (compiled site components live inside _astro/ and would otherwise escape):
// .js/.mjs/.ts/.mts/.svelte/.astro under the given roots (default includes src). The same banned sinks apply to the
// whole file text, plus the template sinks Svelte `{@html ...}` and Astro `set:html=`. A template sink is accepted only
// with its own `lint-sinks-allow: <reason>` marker (reason mandatory) on the same line, or on the previous line when that
// line holds no sink; one marker exempts exactly one sink occurrence (see scan()): that is how sanitizer
// output produced in the same build (doc 11:270-272) and build-time constants are audited in place.
// The scan is textual and conservative: a sink named inside a comment or string is reported too (fix the code, do not
// weaken the rule).
//   usage: node tools/lint-sinks.mjs [dir ...]   (default: dist public src)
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

const TEMPLATE_SINKS = [['{@html}', /\{\s*@html\b/g], ['set:html', /\bset:html\s*=/g]];
const ALLOW = /lint-sinks-allow:\s*(?!\*\/|-->)\S/g;

/** Template sink occurrences of one line, in column order. */
const templateSinks = (l) => TEMPLATE_SINKS.flatMap(([name, re]) => [...l.matchAll(re)].map((m) => ({ name, at: m.index }))).sort((a, b) => a.at - b.at);
const markers = (l) => [...l.matchAll(ALLOW)].length;

// One marker exempts exactly ONE template sink occurrence: markers on a line with template sinks cover that line's
// sinks in column order (first marker -> first sink, ...); markers on a line without any sink cover, in order, the sinks
// of the NEXT line only. Every further sink on that line needs its own marker. JS sinks are never exemptible.
function scan(text, baseLine, file, out, { template = false } = {}) {
  const lines = text.split('\n');
  lines.forEach((l, i) => {
    for (const [name, re] of SINKS) if (re.test(l)) out.push({ file, line: baseLine + i, rule: 'sink', message: `${name} in shipped JS` });
    if (!template) return;
    const found = templateSinks(l);
    if (!found.length) return;
    const prev = i > 0 ? lines[i - 1] : '';
    const carried = templateSinks(prev).length === 0 && !SINKS.some(([, re]) => re.test(prev)) ? markers(prev) : 0;
    const budget = markers(l) + carried;
    found.slice(budget).forEach(({ name }) => {
      out.push({ file, line: baseLine + i, rule: 'sink', message: `${name} without its own "lint-sinks-allow: <reason>" audit marker (one marker exempts one sink)` });
    });
  });
}

export function lint(roots) {
  const violations = [];
  let scanned = 0;
  for (const root of roots) {
    for (const abs of walk(root, /\.(?:m?js|m?ts|svelte|astro)$/i)) {
      if (inFramework(abs)) continue;
      scanned++;
      scan(readText(abs), 1, `${root}/${rel(root, abs)}`, violations, { template: /\.(?:svelte|astro)$/i.test(abs) });
    }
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
  const roots = process.argv.length > 2 ? process.argv.slice(2) : ['dist', 'public', 'src'];
  process.exit(runCli('lint-sinks', lint, roots));
}

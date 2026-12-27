#!/usr/bin/env node
// B6-5 (g): static lint of a theme's own files. A theme changes its look through its tokens (src/themes/<id>/tokens.css) and the socle's
// tokens (src/styles/tokens.css); everywhere else in src/themes/<id>/ there is no literal colour (#hex, rgb(), hsl(), oklch()..., and a
// CSS named colour in a CSS declaration value) and no length in px other than 0, 1px or 2px (borders; -1px/-2px too). A line (or the line
// just above it) whose COMMENT carries `token-exempt: <reason>` is exempt; the exemptions are counted in the report. Comments are not
// scanned: they are found by a lexer of the file's language (CSS, JS/TS, markup), string- and url()-aware, not by a pattern.
//
//   node tools/lint-theme-values.mjs [<theme id> ...]     (default: every theme of src/themes)   exit 1 on any violation
//
// Used by the contract (tests/e2e/theme-visual.spec.ts, check g) and by `npm run lint:theme`; the scanner is unit-tested in
// tests/unit/lint-theme-values.test.mts.
//
// A theme may DECLARE, in its manifest (src/themes/<id>/theme.ts, key `lint`, validated in src/lib/theme-schema.ts):
//   - tokenSources: the files (named one by one, .ts or .css) that ARE the token definitions: a daisyUI theme's definitions
//     `alire/NN-*.ts`, `themes.ts`, the generated `baked.css`. In such a file a literal is allowed ONLY inside the VALUE of a
//     custom-property declaration (review R8b r2 P1: the boundary is the declaration, not the line):
//       CSS (a .css source, and the CSS a .ts source holds in a string or template literal): the value of `--name: <value>` up to the `;`
//         or `}` that ends it (brackets, strings, url() and comments taken into account; multi-line values included);
//       TS: the string literal that is the whole value of an object entry `{ …, "--name": "<value>", … }` (key a quoted `--name`, after
//         `{` or `,`, value a single string / template literal followed by `,` or `}`).
//     Any other literal of a token source (a helper, another key, a selector, a media query, a second declaration on the same line) is a
//     violation.
//   - devOnly: the folders that are not part of the look (the lab, `lab`). They are not linted. A linted file that imports one must bind
//     it and use every binding only inside a `{LAB && …}` expression, LAB imported from the theme's lab-env module (the opt-in flag).
// Without a declaration only tokens.css may hold values (the default of every theme, 00-base included).
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, extname, sep, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const THEMES = join(ROOT, 'src/themes');
const SCANNED = new Set(['.astro', '.css', '.svelte', '.ts', '.mts', '.js', '.mjs', '.html', '.svg']);
const JS_EXT = new Set(['.ts', '.mts', '.js', '.mjs']);
const MARKUP_EXT = new Set(['.astro', '.svelte', '.html', '.svg']);
/** Files a theme may hold values in without a declaration: its tokens (the one place for colours and lengths). */
const TOKEN_FILES = new Set(['tokens.css']);
/** The declaration of a theme without a `lint` key (the default). */
export const NO_DECLARATION = { tokenSources: [], devOnly: [] };

/** The `lint` declaration of a theme (its manifest's key), NO_DECLARATION when it has none. */
export async function themeDeclaration(id) {
  const f = join(THEMES, id, 'theme.ts');
  if (!existsSync(f)) return NO_DECLARATION;
  const manifest = (await import(pathToFileURL(f).href)).default;
  if (manifest?.lint === undefined) return NO_DECLARATION;
  // The declaration is validated here too, not only by the astro build (review R8b): an over-broad one stops the lint.
  const { lintDeclarationErrors } = await import(pathToFileURL(join(ROOT, 'src/lib/theme-schema.ts')).href);
  const errors = lintDeclarationErrors(manifest.lint);
  if (errors.length > 0) throw new Error(`[lint:theme] ${id}: invalid lint declaration in theme.ts:\n  - ${errors.join('\n  - ')}`);
  return manifest.lint;
}

/** The files a token-source entry names. Explicit files only (review R8b P1: a glob exempted every helper of a folder): throws when one
 * is missing or is not a file. The schema (theme-schema.ts, lintDeclarationErrors) refuses globs, folders and paths outside the theme. */
function sourceFiles(dir, entries) {
  return entries.map((e) => {
    const p = join(dir, e);
    if (!existsSync(p) || !statSync(p).isFile()) throw new Error(`[lint:theme] token source "${e}" is not a file of ${relative(ROOT, dir)}`);
    if (!/\.(?:ts|css)$/.test(p)) throw new Error(`[lint:theme] token source "${e}": only a .ts or .css file can be a token source`);
    return p;
  });
}

const HEX = /(?<![\w&/#-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;
const FN = /\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|color)\(/g;
// A negative length counts too (lot R8b review P2: `outline-offset: -3px` was not seen). The sign is not part of the rule: -1px and -2px
// are the 1px and 2px of the rule (borders and hairline offsets); any other magnitude is a token.
const PX = /(?<![\w.#-])(-?\d*\.?\d+)px\b/g;
const ALLOWED_PX = new Set([0, 1, 2]);
// The CSS named colours (CSS Color 4), looked for in CSS declaration values only (review R8b r2 P2: they escaped the rule). `transparent`
// and `currentColor` are not in the list: they carry no colour of their own (transparent = the zero alpha, as 0 is the zero length).
const NAMED_COLOURS = 'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen';
const NAMED = new RegExp(`(?<![\\w-])(?:${NAMED_COLOURS.split(' ').join('|')})(?![\\w-])`, 'gi');

// ---- lexers: they fill a context { src, m (the masked text, one entry per UTF-16 unit: comments blanked, line breaks kept), comments,
// strings, css }. strings: the JS string / template literals { a, b (the literal, quotes included), ca, cb (its content), interps:
// [[a, b]] (`${…}`), closed }. css: the ranges of the text that is CSS (a .css file, a <style> body, a style="" value, a CSS string of a
// .ts token source), [a, b, text?].

const isIdent = (c) => c !== undefined && /[\w-]/.test(c);
function blank(m, a, b) { for (let k = a; k < b; k++) if (m[k] !== '\n') m[k] = ' '; }
function comment(ctx, a, b) { ctx.comments.push([a, b]); blank(ctx.m, a, b); }

/** End (exclusive) of the CSS string opened at i (an unescaped newline ends a bad string, as in CSS). */
function cssStringEnd(s, i, b) {
  const q = s[i];
  for (let j = i + 1; j < b; j++) {
    if (s[j] === '\\') { j++; continue; }
    if (s[j] === q) return j + 1;
    if (s[j] === '\n') return j;
  }
  return b;
}
/** Index of the `)` closing the url( whose argument starts at i (b when unclosed). */
function urlEnd(s, i, b) {
  let j = i;
  while (j < b && /\s/.test(s[j])) j++;
  if (s[j] === '"' || s[j] === "'") j = cssStringEnd(s, j, b);
  for (; j < b; j++) { if (s[j] === '\\') { j++; continue; } if (s[j] === ')') return j; }
  return b;
}
const isUrlAt = (s, i) => (s[i] === 'u' || s[i] === 'U') && /^url\($/i.test(s.slice(i, i + 4)) && !isIdent(s[i - 1]);

/** The CSS comments of text[a, b) (string- and url()-aware; `//` and `<!--` are not CSS comments) into ctx (comments, m). */
function lexCss(ctx, a, b, text = ctx.src) {
  for (let i = a; i < b; i++) {
    const c = text[i];
    if (c === '\\') { i++; continue; }
    if (c === '"' || c === "'") { i = cssStringEnd(text, i, b) - 1; continue; }
    if (isUrlAt(text, i)) { i = urlEnd(text, i + 4, b); continue; }
    if (c === '/' && text[i + 1] === '*') {
      const e = text.indexOf('*/', i + 2);
      const end = e < 0 || e + 2 > b ? b : e + 2;
      comment(ctx, i, end);
      i = end - 1;
    }
  }
}

const REGEX_BEFORE = new Set([...'(,=:[!&|?{};+-*%<>~^']);
const REGEX_WORDS = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'void', 'yield', 'await', 'delete', 'throw', 'new', 'instanceof']);
function jsStringEnd(s, i, b) {
  const q = s[i];
  for (let j = i + 1; j < b; j++) {
    if (s[j] === '\\') { j++; continue; }
    if (s[j] === q) return j + 1;
    if (s[j] === '\n') return j;
  }
  return b;
}
function regexAllowed(s, i) {
  let j = i - 1;
  while (j >= 0 && /\s/.test(s[j])) j--;
  if (j < 0) return true;
  if (REGEX_BEFORE.has(s[j])) return true;
  let k = j;
  while (k >= 0 && /[\w$]/.test(s[k])) k--;
  return REGEX_WORDS.has(s.slice(k + 1, j + 1));
}
function regexEnd(s, i, b) {
  let cls = false;
  for (let j = i + 1; j < b; j++) {
    const c = s[j];
    if (c === '\\') { j++; continue; }
    if (c === '\n') return j;
    if (cls) { if (c === ']') cls = false; continue; }
    if (c === '[') cls = true;
    else if (c === '/') { j++; while (j < b && /[a-z]/i.test(s[j])) j++; return j; }
  }
  return b;
}
/** JS/TS from i to b (or, with stopAtBrace, to the `}` that closes the expression: its index is returned). jsx (a markup expression):
 * an element in an expression position (`{c && <p>Don't</p>}`) is read as markup up to that `}`, so its text opens no JS string. */
function lexJs(ctx, i, b, stopAtBrace = false, jsx = false) {
  const s = ctx.src;
  let depth = 0;
  while (i < b) {
    const c = s[i];
    if (jsx && c === '<' && /[A-Za-z]/.test(s[i + 1] ?? '') && regexAllowed(s, i)) { i = markup(ctx, i, b, true); continue; }
    if (c === '/' && s[i + 1] === '/') { let e = s.indexOf('\n', i); if (e < 0 || e > b) e = b; comment(ctx, i, e); i = e; continue; }
    if (c === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i + 2); const end = e < 0 || e + 2 > b ? b : e + 2; comment(ctx, i, end); i = end; continue; }
    if (c === '"' || c === "'") {
      const e = jsStringEnd(s, i, b);
      const closed = s[e - 1] === c && e - 1 > i;
      ctx.strings.push({ a: i, b: e, ca: i + 1, cb: closed ? e - 1 : e, interps: [], closed });
      i = e;
      continue;
    }
    if (c === '`') { i = lexTemplate(ctx, i, b); continue; }
    if (c === '/' && regexAllowed(s, i)) { i = regexEnd(s, i, b); continue; }
    if (c === '{') depth++;
    else if (c === '}') { if (depth === 0 && stopAtBrace) return i; depth--; }
    i++;
  }
  return i;
}
function lexTemplate(ctx, i, b) {
  const s = ctx.src;
  const interps = [];
  let j = i + 1;
  let closed = false;
  while (j < b) {
    if (s[j] === '\\') { j += 2; continue; }
    if (s[j] === '`') { j++; closed = true; break; }
    if (s[j] === '$' && s[j + 1] === '{') { const e = lexJs(ctx, j + 2, b, true); interps.push([j, Math.min(e + 1, b)]); j = e + 1; continue; }
    j++;
  }
  ctx.strings.push({ a: i, b: j, ca: i + 1, cb: closed ? j - 1 : j, interps, closed, template: true });
  return j;
}

/** Markup (.astro, .svelte, .html, .svg): HTML comments; the astro frontmatter, <script> bodies and `{…}` expressions as JS; <style>
 * bodies and style="" values as CSS. Quoted attribute values are opaque text. */
function lexMarkup(ctx, ext) {
  const s = ctx.src;
  let i = 0;
  if (ext === '.astro') {
    const m = /^\s*---[^\S\n]*\n/.exec(s);
    if (m) {
      const close = s.indexOf('\n---', m[0].length - 1);
      const e = close < 0 ? s.length : close;
      lexJs(ctx, m[0].length, e);
      i = close < 0 ? s.length : close + 4;
    }
  }
  markup(ctx, i, s.length, false);
}
/** Markup from i to b; with stopAtBrace (markup inside an expression), up to the `}` that closes the expression (its index). */
function markup(ctx, i, b, stopAtBrace) {
  const s = ctx.src;
  const expression = (k) => {
    // `{#if …}`, `{/if}`, `{:else}`, `{@html …}` (svelte block tags): up to the next `}`.
    let j = k + 1;
    while (j < b && /\s/.test(s[j])) j++;
    if ('#/:@'.includes(s[j])) { const e = s.indexOf('}', j); return e < 0 ? b : e + 1; }
    return Math.min(lexJs(ctx, k + 1, b, true, true) + 1, b);
  };
  while (i < b) {
    if (stopAtBrace && s[i] === '}') return i;
    if (s.startsWith('<!--', i)) { const e = s.indexOf('-->', i + 4); const end = e < 0 ? b : e + 3; comment(ctx, i, end); i = end; continue; }
    if (s[i] === '{') { i = expression(i); continue; }
    if (s[i] === '<' && /[A-Za-z]/.test(s[i + 1] ?? '')) {
      const name = /^[A-Za-z][\w:.-]*/.exec(s.slice(i + 1, i + 80))[0].toLowerCase();
      let j = i + 1 + name.length;
      let selfClosing = false;
      while (j < b && s[j] !== '>') {
        if (s[j] === '{') { j = expression(j); continue; }
        if (s[j] === '"' || s[j] === "'") {
          const e = s.indexOf(s[j], j + 1);
          const end = e < 0 ? b : e;
          if (/(?<![\w:-])style\s*=\s*$/i.test(s.slice(Math.max(i, j - 12), j))) ctx.css.push([j + 1, end]);
          j = end + 1;
          continue;
        }
        if (s[j] === '/' && s[j + 1] === '>') selfClosing = true;
        j++;
      }
      j++;
      if (!selfClosing && (name === 'script' || name === 'style')) {
        const close = s.toLowerCase().indexOf(`</${name}`, j);
        const end = close < 0 ? b : close;
        if (name === 'script') lexJs(ctx, j, end);
        else { lexCss(ctx, j, end); ctx.css.push([j, end]); }
        j = end;
      }
      i = j;
      continue;
    }
    i++;
  }
  return b;
}

/** The declarations of the CSS text[a, b) (a declaration list, or a stylesheet: preludes ended by `{` are not declarations):
 * { decls: [{ prop, custom, a, b (its value) }], urls: [[a, b]] (url() arguments), strs: [[a, b]] }. The value of `--name:` runs to the
 * `;` or `}` at its own nesting level: brackets ((), [], {}) and strings nest, a mismatched closer inside a block is part of the block
 * (CSS Syntax: a block runs to ITS closer). */
export function cssDecls(text, a = 0, b = text.length) {
  const decls = [];
  const urls = [];
  const strs = [];
  let st = a;
  let colon = -1;
  const stack = [];
  const isCustom = () => colon >= 0 && /^\s*--[\w-]+\s*$/.test(text.slice(st, colon));
  const end = (e) => {
    if (colon >= 0) {
      const prop = text.slice(st, colon).trim();
      decls.push({ prop, custom: /^--[\w-]+$/.test(prop), a: colon + 1, b: e });
    }
    st = e + 1;
    colon = -1;
    stack.length = 0;
  };
  const CLOSE = { '(': ')', '[': ']', '{': '}' };
  for (let i = a; i < b; i++) {
    const c = text[i];
    if (c === '\\') { i++; continue; }
    if (c === '"' || c === "'") { const e = cssStringEnd(text, i, b); strs.push([i, e]); i = e - 1; continue; }
    if (isUrlAt(text, i)) { const e = urlEnd(text, i + 4, b); urls.push([i + 4, e]); i = e; continue; }
    if (c === '(' || c === '[') { stack.push(CLOSE[c]); continue; }
    if (c === ')' || c === ']') { if (stack.at(-1) === c) stack.pop(); continue; }
    if (c === '{') {
      if (stack.length > 0 || isCustom()) { stack.push('}'); continue; }
      st = i + 1; // the end of a prelude (selector, at-rule): not a declaration
      colon = -1;
      continue;
    }
    if (c === '}') {
      if (stack.length > 0) { if (stack.at(-1) === '}') stack.pop(); continue; }
      end(i);
      continue;
    }
    if (c === ';' && stack.length === 0) { end(i); continue; }
    if (c === ':' && colon < 0 && stack.length === 0) colon = i;
  }
  if (colon >= 0) end(b);
  return { decls, urls, strs };
}

const inside = (ranges, k) => ranges.some(([a, b]) => k >= a && k < b);

/** The literals of one source: { violations: [{ line, kind, text }], exempt (token-exempt), definitions (literals allowed as the value of
 * a custom-property declaration: token sources only), masked (the source, comments blanked) }.
 *   ext: the file's extension ('.css' default; '.ts'/'.mts'/'.js'/'.mjs'; '.astro'/'.svelte'/'.html'/'.svg');
 *   tokenSource: the file is a declared token source (see the header). */
export function scanSource(src, { ext = '.css', tokenSource = false } = {}) {
  const ctx = { src, m: src.split(''), comments: [], strings: [], css: [] };
  if (JS_EXT.has(ext)) lexJs(ctx, 0, src.length);
  else if (MARKUP_EXT.has(ext)) lexMarkup(ctx, ext);
  else { lexCss(ctx, 0, src.length); ctx.css.push([0, src.length]); }

  const defs = []; // where a literal may sit (token sources only): the custom-property values
  if (tokenSource && JS_EXT.has(ext)) {
    const m = ctx.m;
    const prevSig = (k) => { let j = k - 1; while (j >= 0 && /\s/.test(m[j])) j--; return j; };
    const nextSig = (k) => { let j = k; while (j < m.length && /\s/.test(m[j])) j++; return j; };
    const byStart = new Map(ctx.strings.map((t) => [t.a, t]));
    const entryValues = new Set();
    for (const k of ctx.strings) {
      if (!k.closed || k.interps.length > 0 || !/^--[\w-]+$/.test(src.slice(k.ca, k.cb))) continue;
      const p = prevSig(k.a);
      if (m[p] !== '{' && m[p] !== ',') continue;
      const col = nextSig(k.b);
      if (m[col] !== ':') continue;
      const v = byStart.get(nextSig(col + 1));
      if (!v || !v.closed || v.interps.length > 0) continue; // `${…}` is code: not a definition
      // ONE value: written out as `--name: <value>;` (bake.mjs, theme-css.ts) it must not end its declaration (`1; } .x { color: #fff`).
      const one = `--v:${src.slice(v.ca, v.cb).replace(/\\(["'`\\])/g, '$1')}`; // the CSS the string holds (JS quote escapes undone)
      const d = cssDecls(one).decls;
      if (d.length !== 1 || d[0].b !== one.length) continue;
      const after = nextSig(v.b);
      if (m[after] !== ',' && m[after] !== '}') continue;
      defs.push([v.ca, v.cb]);
      entryValues.add(v);
    }
    // Every other string of a .ts token source is read as CSS (a template that builds a stylesheet, a declaration list): its
    // custom-property values are definitions, everything else in it is linted. `${…}` is blanked for the CSS reading.
    for (const t of ctx.strings) {
      if (entryValues.has(t) || t.cb <= t.ca) continue;
      const text = ctx.m.slice();
      for (const [a, b] of t.interps) blank(text, a, b);
      const sub = { m: text, comments: [] };
      lexCss(sub, t.ca, t.cb, text.join(''));
      for (const [a, b] of sub.comments) comment(ctx, a, b);
      ctx.css.push([t.ca, t.cb, text.join('')]);
    }
  }

  // Links to a fragment (href="#main") and ids are not colours.
  const masked = ctx.m.join('').replace(/href=["'][^"']*["']|\bid=["'][^"']*["']/g, (x) => ' '.repeat(x.length));

  const urls = [];
  const cssStrs = [];
  const values = []; // [a, b] of every CSS declaration value (named colours are looked for there)
  for (const [a, b, text = masked] of ctx.css) {
    const r = cssDecls(text, a, b);
    urls.push(...r.urls.map(([ua, ub]) => [ua, ub, /^\s*["']?\s*data:/i.test(text.slice(ua, ub))]));
    cssStrs.push(...r.strs);
    for (const d of r.decls) {
      values.push([d.a, d.b]);
      if (tokenSource && d.custom) defs.push([d.a, d.b]);
    }
  }

  // A url() argument is a resource, not a value: no length in it; a colour in it counts only in a data: URL (an inline image).
  const found = [];
  const inUrl = (k) => urls.find(([a, b]) => k >= a && k < b);
  for (const re of [HEX, FN]) for (const x of masked.matchAll(re)) { const u = inUrl(x.index); if (!u || u[2]) found.push({ at: x.index, kind: 'colour', text: x[0] }); }
  for (const x of masked.matchAll(PX)) {
    if (ALLOWED_PX.has(Math.abs(Number(x[1]))) || inUrl(x.index)) continue;
    found.push({ at: x.index, kind: 'px length', text: x[0] });
  }
  for (const [a, b] of values) {
    for (const x of masked.slice(a, b).matchAll(NAMED)) {
      const at = a + x.index;
      if (!inside(cssStrs, at) && !inUrl(at)) found.push({ at, kind: 'named colour', text: x[0] });
    }
  }
  found.sort((p, q) => p.at - q.at);

  const lineStarts = [0];
  for (let k = 0; k < src.length; k++) if (src[k] === '\n') lineStarts.push(k + 1);
  const lineOf = (k) => { let lo = 0; let hi = lineStarts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= k) lo = mid; else hi = mid - 1; } return lo + 1; };
  // token-exempt counts in a comment only (a string that says it exempts nothing).
  const exemptLines = new Set();
  for (const [a, b] of ctx.comments) for (const x of src.slice(a, b).matchAll(/token-exempt:\s*\w/g)) exemptLines.add(lineOf(a + x.index));

  const violations = [];
  let exempt = 0;
  let definitions = 0;
  for (const f of found) {
    const line = lineOf(f.at);
    if (tokenSource && inside(defs, f.at)) { definitions++; continue; }
    if (exemptLines.has(line) || exemptLines.has(line - 1)) { exempt++; continue; }
    violations.push({ line, kind: tokenSource ? `${f.kind} outside a token definition` : f.kind, text: f.text });
  }
  return { violations, exempt, definitions, masked };
}

/** Blanks the comments of a source (CSS/JS block comments, HTML comments, JS line comments), keeping the line breaks. Heuristic, used by
 * the socle-state check below only (scanSource uses the lexers). */
export function stripComments(src) {
  const blankAll = (m) => m.replace(/[^\n]/g, ' ');
  return src
    .replace(/\/\*[\s\S]*?\*\//g, blankAll)
    .replace(/<!--[\s\S]*?-->/g, blankAll)
    .replace(/(^|[\s;{}(,])\/\/[^\n]*/g, (m, p) => p + blankAll(m.slice(p.length)));
}

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (name !== 'fonts') out.push(...files(p)); continue; }
    if (SCANNED.has(extname(name)) && !TOKEN_FILES.has(name)) out.push(p);
  }
  return out;
}

/** Lints src/themes/<id>/ (tokens.css and the dev-only folders excluded, fonts/ always; the token sources scanned under their rule):
 * { violations: [{ file, line, kind, text }], exempt, definitions, files, sources, devOnly }. */
export async function lintTheme(id) {
  const dir = join(THEMES, id);
  if (!existsSync(dir)) throw new Error(`[lint:theme] no theme ${id} (${dir})`);
  return lintDir(dir, await themeDeclaration(id));
}

/** An import and its module specifier: static (default / named / namespace bindings), side-effect (`import './x'`) or dynamic. */
const IMPORT_SPEC = /\bimport\b(\s*\(\s*|\s+(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\}|\*\s*as\s+([\w$]+))?\s*(?:from\s*)?)['"]([^'"]+)['"]/g;
/** LAB, the opt-in flag, imported from the theme's lab-env module. */
const LAB_IMPORT = /\bimport\s*\{[^}]*\bLAB\b[^}]*\}\s*from\s*['"][^'"]*\blab-env(?:\.ts)?['"]/;

/** The `{LAB && …}` expressions of a masked source: [[a, b]] (b = its closing brace). */
function labRegions(m) {
  const out = [];
  for (const x of m.matchAll(/\{\s*LAB\s*&&/g)) {
    let depth = 0;
    for (let k = x.index; k < m.length; k++) {
      if (m[k] === '{') depth++;
      else if (m[k] === '}' && --depth === 0) { out.push([x.index, k]); break; }
    }
  }
  return out;
}

/** The dev-only imports of one file that are not gated by LAB (review R8b r2 P2): [{ line, text }]. Gated = the file imports LAB from
 * lab-env, the import binds names (no side-effect import, no dynamic import), they are used, and every use of every bound name sits
 * inside a `{LAB && …}` expression. `masked` = the file with its comments blanked (scanSource). */
export function ungatedDevImports(file, masked, devDirs) {
  const out = [];
  const regions = labRegions(masked);
  const labImported = LAB_IMPORT.test(masked);
  for (const x of masked.matchAll(IMPORT_SPEC)) {
    const spec = x[5].split('?')[0];
    if (!spec.startsWith('.')) continue;
    const target = resolve(dirname(file), spec);
    if (!devDirs.some((d) => target.startsWith(d))) continue;
    const dynamic = x[1].includes('(');
    const names = [x[2], x[4], ...(x[3] ?? '').split(',').map((n) => n.trim().split(/\s+as\s+/).at(-1))].filter(Boolean);
    const stmtEnd = x.index + x[0].length;
    const uses = names.flatMap((n) => [...masked.matchAll(new RegExp(`(?<![\\w$.])${n.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'))]
      .map((u) => u.index).filter((k) => k < x.index || k >= stmtEnd));
    const gated = labImported && !dynamic && uses.length > 0 && uses.every((k) => regions.some(([a, b]) => k > a && k < b));
    if (!gated) out.push({ line: masked.slice(0, x.index).split('\n').length, text: x[5] });
  }
  return out;
}

/** The lint of one theme directory under a declaration (see lintTheme): the same result. Exported for the unit tests. */
export function lintDir(dir, decl = NO_DECLARATION) {
  const sources = new Set(sourceFiles(dir, decl.tokenSources));
  const devDirs = decl.devOnly.map((d) => {
    const p = join(dir, d);
    if (!existsSync(p) || !statSync(p).isDirectory()) throw new Error(`[lint:theme] dev-only folder "${d}" is not a folder of ${relative(ROOT, dir)}`);
    return p + sep;
  });
  const all = files(dir).filter((f) => !devDirs.some((d) => f.startsWith(d)));
  const violations = [];
  let exempt = 0;
  let definitions = 0;
  for (const f of all) {
    const src = readFileSync(f, 'utf8');
    const r = scanSource(src, { ext: extname(f), tokenSource: sources.has(f) });
    exempt += r.exempt;
    definitions += r.definitions;
    for (const v of r.violations) violations.push({ file: relative(ROOT, f), ...v });
    // Every linted file (a token source included) that imports a dev-only folder must gate it by the opt-in flag (LAB).
    for (const v of ungatedDevImports(f, r.masked, devDirs)) violations.push({ file: relative(ROOT, f), line: v.line, kind: 'dev-only import without the LAB guard', text: v.text });
  }
  return { violations, exempt, definitions, files: all.length - sources.size, sources: sources.size, devOnly: decl.devOnly };
}

// ---- B6 review r1 (B6-R1-4): no fixed opacity in a STATE of the socle's components ---------------------------------------------------
// A state (hover, focus, active, disabled, aria-*, has-*, data-*, group-/peer-) of a class in src/components, src/lib/components/ui and
// src/layouts may not apply `opacity-NN` nor a colour with an opacity modifier (`bg-primary/80`): the state is a token (`hover:bg-primary-hover`,
// `disabled:opacity-(--disabled-opacity)`, src/styles/tokens.css "State fills").
const STATE = /(^|:)(hover|focus|focus-visible|focus-within|active|disabled|aria-[^:]+|has-[^:]+|data-[^:]+|group-[^:]+|peer-[^:]+)$/;
const FIXED = /^!?(opacity-\d+|(bg|text|border|ring|outline|fill|stroke|decoration|shadow|from|via|to|divide|placeholder|caret|accent)-[\w-]+\/\d+)$/;
const SOCLE_DIRS = ['src/components', 'src/lib/components/ui', 'src/layouts'];

/** The state classes of one source that fix an opacity: [{ line, text }]. */
export function scanStateOpacity(src) {
  const out = [];
  stripComments(src).split('\n').forEach((l, i) => {
    for (const tok of l.split(/[\s"'`{}]+/)) {
      const cut = tok.lastIndexOf(':');
      if (cut <= 0) continue;
      const variants = tok.slice(0, cut);
      if (!variants.split(':').some((v) => STATE.test(v))) continue;
      if (FIXED.test(tok.slice(cut + 1))) out.push({ line: i + 1, text: tok });
    }
  });
  return out;
}

/** Lints the socle's components for fixed state opacities: { violations: [{ file, line, text }] }. */
export function lintSocleStates() {
  const violations = [];
  for (const d of SOCLE_DIRS) {
    for (const f of files(join(ROOT, d))) for (const v of scanStateOpacity(readFileSync(f, 'utf8'))) violations.push({ file: relative(ROOT, f), ...v });
  }
  return { violations };
}

/** One line per violation, `file:line  kind  text`, then the counts. */
export function formatLint(id, r) {
  const declared = [
    r.sources ? `, token sources declared: ${r.sources} file(s) (${r.definitions} literal(s) as custom-property values)` : '',
    r.devOnly?.length ? `, dev-only not linted: ${r.devOnly.join(', ')}` : '',
  ].join('');
  const head = `[lint:theme] ${id}: ${r.violations.length} hard-coded value(s) outside the token definitions, ${r.exempt} exempt (token-exempt), ${r.files} file(s)${declared}`;
  return [head, ...r.violations.map((v) => `  ${v.file}:${v.line}  ${v.kind}  ${v.text}`)].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(THEMES).filter((d) => statSync(join(THEMES, d)).isDirectory());
  let bad = 0;
  for (const id of ids) {
    const r = await lintTheme(id);
    console.log(formatLint(id, r));
    bad += r.violations.length;
  }
  const s = lintSocleStates();
  console.log(`[lint:theme] socle states: ${s.violations.length} fixed opacity(ies) in a state class (${SOCLE_DIRS.join(', ')})`);
  for (const v of s.violations) console.log(`  ${v.file}:${v.line}  state opacity  ${v.text}`);
  bad += s.violations.length;
  process.exit(bad > 0 ? 1 : 0);
}

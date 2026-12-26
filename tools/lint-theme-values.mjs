#!/usr/bin/env node
// B6-5 (g): static lint of a theme's own files. A theme changes its look through its tokens (src/themes/<id>/tokens.css) and the socle's
// tokens (src/styles/tokens.css); everywhere else in src/themes/<id>/ there is no literal colour (#hex, rgb(), hsl(), oklch()...) and no
// length in px other than 0, 1px or 2px (borders). A line (or the line just above it) that carries `token-exempt: <reason>` is exempt; the
// exemptions are counted in the report. Comments are not scanned.
//
//   node tools/lint-theme-values.mjs [<theme id> ...]     (default: every theme of src/themes)   exit 1 on any violation
//
// Used by the contract (tests/e2e/theme-visual.spec.ts, check g) and by `npm run lint:theme`; the scanner is unit-tested in
// tests/unit/lint-theme-values.test.mts.
//
// A theme may DECLARE, in its manifest (src/themes/<id>/theme.ts, key `lint`, validated in src/lib/theme-schema.ts):
//   - tokenSources: the files that ARE the token definitions and may hold literals (a daisyUI theme's definitions `alire/*.ts`,
//     `themes.ts`, the generated `baked.css`). `alire/*.ts` = every .ts file directly in alire/. Other files keep the strict rule.
//   - devOnly: the folders that are not part of the look (the lab, `lab`). They are not linted.
// Without a declaration only tokens.css may hold values (the default of every theme, 00-base included).
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, extname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const THEMES = join(ROOT, 'src/themes');
const SCANNED = new Set(['.astro', '.css', '.svelte', '.ts', '.mts', '.js', '.mjs', '.html', '.svg']);
/** Files a theme may hold values in without a declaration: its tokens (the one place for colours and lengths). */
const TOKEN_FILES = new Set(['tokens.css']);
/** The declaration of a theme without a `lint` key (the default). */
export const NO_DECLARATION = { tokenSources: [], devOnly: [] };

/** The `lint` declaration of a theme (its manifest's key), NO_DECLARATION when it has none. */
export async function themeDeclaration(id) {
  const f = join(THEMES, id, 'theme.ts');
  if (!existsSync(f)) return NO_DECLARATION;
  const manifest = (await import(pathToFileURL(f).href)).default;
  return { ...NO_DECLARATION, ...(manifest?.lint ?? {}) };
}

/** The files a token-source entry names: `alire/*.ts` = the .ts files of alire/, anything else = one file. Throws when one is missing. */
function sourceFiles(dir, entries) {
  const out = [];
  for (const e of entries) {
    const star = e.match(/^(.*\/)?\*(\.\w+)$/);
    if (star) {
      const d = join(dir, star[1] ?? '');
      const names = existsSync(d) ? readdirSync(d).filter((n) => n.endsWith(star[2]) && statSync(join(d, n)).isFile()) : [];
      if (names.length === 0) throw new Error(`[lint:theme] token source "${e}" matches no file in ${relative(ROOT, dir)}`);
      out.push(...names.map((n) => join(d, n)));
    } else {
      const p = join(dir, e);
      if (!existsSync(p)) throw new Error(`[lint:theme] token source "${e}" does not exist in ${relative(ROOT, dir)}`);
      out.push(p);
    }
  }
  return out;
}

const HEX = /(?<![\w&/#-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;
const FN = /\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(/g;
// A negative length counts too (lot R8b review P2: `outline-offset: -3px` was not seen). The sign is not part of the rule: -1px and -2px
// are the 1px and 2px of the rule (borders and hairline offsets); any other magnitude is a token.
const PX = /(?<![\w.#-])(-?\d*\.?\d+)px\b/g;
const ALLOWED_PX = new Set([0, 1, 2]);

/** Blanks the comments of a source (CSS/JS block comments, HTML comments, JS line comments), keeping the line breaks. */
export function stripComments(src) {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  return src
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/(^|[\s;{}(,])\/\/[^\n]*/g, (m, p) => p + blank(m.slice(p.length)));
}

/** The violations of one source text: [{ line, kind, text }], and the number of exempt occurrences. */
export function scanSource(src) {
  const lines = src.split('\n');
  const code = stripComments(src).split('\n');
  const violations = [];
  let exempt = 0;
  code.forEach((l, i) => {
    // Links to a fragment (href="#main") and ids are not colours.
    const text = l.replace(/href=["'][^"']*["']/g, '').replace(/\bid=["'][^"']*["']/g, '');
    const found = [];
    for (const m of text.matchAll(HEX)) found.push({ kind: 'colour', text: m[0] });
    for (const m of text.matchAll(FN)) found.push({ kind: 'colour', text: m[0] });
    for (const m of text.matchAll(PX)) if (!ALLOWED_PX.has(Math.abs(Number(m[1])))) found.push({ kind: 'px length', text: m[0] });
    if (found.length === 0) return;
    if (/token-exempt:\s*\w/.test(lines[i]) || (i > 0 && /token-exempt:\s*\w/.test(lines[i - 1]))) { exempt += found.length; return; }
    for (const f of found) violations.push({ line: i + 1, ...f });
  });
  return { violations, exempt };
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

/** Lints src/themes/<id>/ (tokens.css, the declared token sources and the dev-only folders excluded; fonts/ always):
 * { violations: [{ file, line, kind, text }], exempt, files, sources, devOnly }. */
export async function lintTheme(id) {
  const dir = join(THEMES, id);
  if (!existsSync(dir)) throw new Error(`[lint:theme] no theme ${id} (${dir})`);
  return lintDir(dir, await themeDeclaration(id));
}

/** The lint of one theme directory under a declaration (see lintTheme): the same result. Exported for the unit tests. */
export function lintDir(dir, decl = NO_DECLARATION) {
  const sources = new Set(sourceFiles(dir, decl.tokenSources));
  const devDirs = decl.devOnly.map((d) => {
    const p = join(dir, d);
    if (!existsSync(p)) throw new Error(`[lint:theme] dev-only folder "${d}" does not exist in ${relative(ROOT, dir)}`);
    return p + sep;
  });
  const list = files(dir).filter((f) => !sources.has(f) && !devDirs.some((d) => f.startsWith(d)));
  const violations = [];
  let exempt = 0;
  for (const f of list) {
    const r = scanSource(readFileSync(f, 'utf8'));
    exempt += r.exempt;
    for (const v of r.violations) violations.push({ file: relative(ROOT, f), ...v });
  }
  return { violations, exempt, files: list.length, sources: sources.size, devOnly: decl.devOnly };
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

/** One line per violation, `file:line  kind  text`, then the count of exemptions. */
export function formatLint(id, r) {
  const declared = [
    r.sources ? `, token sources declared: ${r.sources} file(s) (literals allowed)` : '',
    r.devOnly?.length ? `, dev-only not linted: ${r.devOnly.join(', ')}` : '',
  ].join('');
  const head = `[lint:theme] ${id}: ${r.violations.length} hard-coded value(s) outside the token files, ${r.exempt} exempt (token-exempt), ${r.files} file(s)${declared}`;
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

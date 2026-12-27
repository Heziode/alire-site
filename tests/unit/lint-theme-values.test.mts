// B6-5 (g): the static lint of a theme's files (tools/lint-theme-values.mjs). Synthetic sources: what is a violation, what is allowed, the
// exemption comment, the comments that are not scanned; and the real themes of this branch (00-base and 99-smoke are clean).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanSource, lintTheme, lintDir, formatLint, scanStateOpacity, lintSocleStates } from '../../tools/lint-theme-values.mjs';

test('B6 r1 (R1-4): a state class with a fixed opacity is found; tokens and rest-state opacities are not', () => {
  const t = (s: string) => scanStateOpacity(s).map((v: { text: string }) => v.text);
  assert.deepEqual(t('class="bg-solid hover:opacity-90 hover:bg-primary/80 disabled:opacity-50"'), ['hover:opacity-90', 'hover:bg-primary/80', 'disabled:opacity-50']);
  assert.deepEqual(t('class="dark:hover:bg-input/50 aria-[current=page]:[&_[data-tab-count]]:bg-primary/15 has-aria-expanded:bg-muted/50"'), ['dark:hover:bg-input/50', 'aria-[current=page]:[&_[data-tab-count]]:bg-primary/15', 'has-aria-expanded:bg-muted/50']);
  assert.deepEqual(t('class="hover:bg-primary-hover disabled:opacity-(--disabled-opacity) opacity-80 bg-muted/50 dark:bg-primary md:w-1/2"'), []);
});

test('B6 r1 (R1-4): the socle components (src/components, src/lib/components/ui, src/layouts) fix no state opacity', () => {
  assert.deepEqual(lintSocleStates().violations, []);
});

type Scan = { violations: { line: number; kind: string; text: string }[]; exempt: number; definitions: number };
const scan = (text: string, ext = '.css', tokenSource = false): Scan => scanSource(text, { ext, tokenSource });
const kinds = (text: string, ext = '.css') => scan(text, ext).violations.map((v) => `${v.kind}:${v.text}`);
/** In a token source: the literals rejected (`line:text`) and the number allowed as custom-property values. */
const tok = (text: string, ext = '.css') => { const r = scan(text, ext, true); return { bad: r.violations.map((v) => `${v.line}:${v.text}`), defs: r.definitions }; };

test('literal colours are violations: hex, rgb(), hsl(), oklch()', () => {
  assert.deepEqual(kinds('.a { color: #fff; background: #12AB34; }'), ['colour:#fff', 'colour:#12AB34']);
  assert.deepEqual(kinds('.a { color: rgb(0 0 0); border-color: hsl(10 20% 30%); fill: oklch(0.5 0.1 20); }'), ['colour:rgb(', 'colour:hsl(', 'colour:oklch(']);
  assert.deepEqual(kinds('<div class="bg-[#ff0000]">'), ['colour:#ff0000']);
});

test('lot R8b review P2: negative lengths count with their magnitude: -3px and -6px are violations, -1px and -2px are the rule\'s 1px and 2px', () => {
  assert.deepEqual(kinds('.a { outline-offset: -3px; inset: 0 -6px; }'), ['px length:-3px', 'px length:-6px']);
  assert.deepEqual(kinds('.a { outline-offset: -2px; box-shadow: inset 0 -1px 0 var(--rule); margin: 0 -1px; }'), []);
  assert.deepEqual(kinds('.a { outline-offset: calc(-1 * var(--focus-ring-width)); width: calc(100% - 4px); }'), ['px length:4px']);
});

test('px lengths are violations except 0, 1px and 2px', () => {
  assert.deepEqual(kinds('.a { padding: 12px; border: 1px solid; outline: 2px solid; margin: 0px; }'), ['px length:12px']);
  assert.deepEqual(kinds('<div class="w-[3px] h-[0.5px]">'), ['px length:3px', 'px length:0.5px']);
  assert.deepEqual(kinds('.a { width: 14rem; gap: var(--space-unit); }'), []);
});

test('fragment links, ids, comments and words are not values', () => {
  assert.deepEqual(kinds('<a href="#main">Skip</a> <h2 id="facts">x</h2>'), []);
  assert.deepEqual(kinds('/* 12px and #fff in a comment */ .a { color: var(--foreground); }'), []);
  assert.deepEqual(kinds('<!-- 40px -->\n<p>x</p>', '.astro'), []);
  assert.deepEqual(kinds('// rgb( in a line comment\nconst url = "https://x/#add";', '.ts'), []);
  assert.deepEqual(kinds('<p>#spark #embedded</p>'), []);
});

test('token-exempt on the line or the line above exempts it, and is counted', () => {
  const r = scanSource('.a { border-radius: 12px; } /* token-exempt: negative fixture */\n/* token-exempt: brand mark */\n.b { color: #000; }\n.c { top: 5px; }');
  assert.equal(r.exempt, 2);
  assert.deepEqual(r.violations.map((v: { line: number; text: string }) => `${v.line}:${v.text}`), ['4:5px']);
  assert.deepEqual(kinds('.a { top: 5px; } /* token-exempt: */'), ['px length:5px'], 'an exemption needs a reason');
});

test('the themes of this branch: 00-base and 99-smoke hold no value outside their tokens', async () => {
  for (const id of ['00-base', '99-smoke']) {
    const r = await lintTheme(id);
    assert.deepEqual(r.violations, [], id);
  }
});

test('lot R8b: theme 20 (daisyUI) holds no value outside its declared token sources, tokens.css and the lab', async () => {
  const r = await lintTheme('20-daisy');
  assert.deepEqual(r.violations, [], formatLint('20-daisy', r));
  assert.equal(r.exempt, 0, 'no token-exempt in theme 20');
  assert.deepEqual(r.devOnly, ['lab']);
  assert.equal(r.sources, 10, 'themes.ts, baked.css and the eight family definitions, named one by one');
});

/** A synthetic theme directory: `files` maps a relative path to its text. Removed after `fn`. */
function withTheme(files: Record<string, string>, fn: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'lint-theme-'));
  try {
    for (const [rel, text] of Object.entries(files)) {
      const p = join(dir, rel);
      mkdirSync(join(p, '..'), { recursive: true });
      writeFileSync(p, text);
    }
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('lot R8b review P1: a declared token source may hold literals on its definition lines only; a dev-only folder is not linted', () => {
  withTheme({
    'alire/05.ts': 'export default [\n  {\n    "vars": {\n      "--x": "#FFFFFF",\n      "--b": "3px"\n    }\n  }\n];\n',
    'alire/05.css': '.b { top: 9px; }',
    'themes.ts': "export const T = {\n  '--t': '#000000',\n};\n",
    'baked.css': ':root {\n  --c: #111111;\n}\n',
    'lab/Lab.svelte': '<div style="color:#abcdef"></div>',
    'layout.css': '.a { color: #123456; padding: 12px; }',
  }, (dir) => {
    const decl = { tokenSources: ['themes.ts', 'baked.css', 'alire/05.ts'], devOnly: ['lab'] };
    const r = lintDir(dir, decl);
    assert.deepEqual(r.violations.map((v: { text: string }) => v.text).sort(), ['#123456', '12px', '9px']);
    assert.equal(r.sources, 3);
    assert.equal(r.files, 2, 'alire/05.css and layout.css are linted; the lab is not walked');
    assert.equal(r.definitions, 4, '#FFFFFF, 3px, #000000, #111111: the values of custom properties');
    assert.match(formatLint('fixture', r), /token sources declared: 3 file\(s\) \(4 literal\(s\) as custom-property values\), dev-only not linted: lab/);
  });
});

// ---- review R8b r2 P1: the token boundary is the VALUE of a custom-property declaration, not the line ------------------------------
test('r2 P1 (the reviewer\'s bypasses): an unrelated declaration on the line of a custom property is a violation, CSS and TS', () => {
  assert.deepEqual(tok('--example: 0; color: #fff;'), { bad: ['1:#fff'], defs: 0 });
  assert.deepEqual(tok(':root { --example: 0; color: #fff; }'), { bad: ['1:#fff'], defs: 0 });
  assert.deepEqual(tok('export const v = {\n  "--example": "0", helper: "#fff",\n};\n', '.ts'), { bad: ['2:#fff'], defs: 0 });
  assert.deepEqual(tok('export const v = { "--example": "#000", helper: "#fff", "--b": "3px" };', '.ts'), { bad: ['1:#fff'], defs: 2 });
});

test('r2 P1: two custom properties on one line are both definitions; a custom property and a normal declaration: only the custom value', () => {
  assert.deepEqual(tok(':root { --a: #FFFFFF; --b: 3px; }'), { bad: [], defs: 2 });
  assert.deepEqual(tok(':root { --a: #FFFFFF; padding: 12px; }'), { bad: ['1:12px'], defs: 1 });
  assert.deepEqual(tok(':root { padding: 12px; --a: #FFFFFF }'), { bad: ['1:12px'], defs: 1 });
  assert.deepEqual(tok('const t = [{ vars: { "--a": "#FFFFFF", "--b": "3px" } }];', '.ts'), { bad: [], defs: 2 });
});

test('r2 P2: a multi-line custom-property value is a definition on every line; the declaration after it is not', () => {
  assert.deepEqual(tok(':root {\n  --shadow:\n    0 0 0 3px #15120E,\n    6px 6px 0 rgb(0 0 0 / 50%);\n  margin: 5px;\n}'), { bad: ['5:5px'], defs: 5 });
  assert.deepEqual(tok('export const t = { "--s": `0 0 0 3px\n  #15120E`, x: 1 };', '.ts'), { bad: [], defs: 2 });
});

test('r2 P1: brackets, strings, url() and escapes nest inside a custom value; the value ends at ITS `;` or `}`', () => {
  assert.deepEqual(tok(':root { --a: calc(3px; 4px); color: #fff; }'), { bad: ['1:#fff'], defs: 2 }, 'a `;` inside () is part of the value');
  assert.deepEqual(tok(':root { --a: "x; y: #fff"; color: #000; }'), { bad: ['1:#000'], defs: 1 }, 'a `;` inside a string too');
  assert.deepEqual(tok(':root { --a: { 3px }; color: #000 }'), { bad: ['1:#000'], defs: 1 }, '{} nest in a custom value');
  assert.deepEqual(tok(':root { --a: 1\\; color: #fff }'), { bad: [], defs: 1 }, 'an escaped `;` does not end the value (CSS), so #fff IS in it');
});

test('r2 P1: selectors and at-rule preludes of a token source are not definitions (nested at-rules)', () => {
  assert.deepEqual(tok('@media (min-width: 600px) {\n  :root { --a: 3px; }\n}'), { bad: ['1:600px'], defs: 1 });
  assert.deepEqual(tok('@supports (color: oklch(0 0 0)) { :root[data-x="#abc"] { --a: #fff; .b { color: #000; } } }'), { bad: ['1:oklch(', '1:#abc', '1:#000'], defs: 1 }, 'a selector string is not a definition either');
  assert.deepEqual(tok(':root, :root[data-theme="light"] { color-scheme: light; --a: #FAF4E1; }'), { bad: [], defs: 1 });
});

test('r2 P1: a TS token source: only the value of a quoted `--name` object entry; any other string or code is linted (as CSS when it is CSS)', () => {
  assert.deepEqual(tok("export const helper = () => '#FFFFFF';\nconst pad = '3px';\nconst o = {\n  '--ok': '#000000',\n};\n", '.ts'), { bad: ['1:#FFFFFF', '2:3px'], defs: 1 });
  assert.deepEqual(tok('const x = c ? "--a" : "#fff";', '.ts'), { bad: ['1:#fff'], defs: 0 }, 'a ternary is not an object entry');
  assert.deepEqual(tok('const o = { "--a": "#fff" + "#000" };', '.ts'), { bad: ['1:#fff', '1:#000'], defs: 0 }, 'the value must be ONE string literal');
  assert.deepEqual(tok('const o = { [`--a`]: "#fff", "--b": `${"#000"}` };', '.ts'), { bad: ['1:#fff', '1:#000'], defs: 0 }, 'computed keys and interpolated values are not definitions');
  assert.deepEqual(tok('export const css = `:root {\n  --a: #fff;\n  color: #000;\n}\n@media (width > 0) { .x { padding: 9px } }`;', '.ts'), { bad: ['3:#000', '5:9px'], defs: 1 }, 'CSS in a template literal is parsed as CSS');
  assert.deepEqual(tok('const s = "--a: 3px; top: 4px";', '.ts'), { bad: ['1:4px'], defs: 1 }, 'a declaration list in a string too');
});

test('r2 P2: comments are found by a string-aware lexer: hex in a comment is not scanned, comment-shaped text in a string hides nothing', () => {
  assert.deepEqual(tok('/* #fff 12px */ :root { --a: 0; /* #000 */ }'), { bad: [], defs: 0 });
  assert.deepEqual(tok('// #fff and 12px\nconst o = { /* #000 */ "--a": /* x */ "#111" }; /** #222 */', '.ts'), { bad: [], defs: 1 });
  assert.deepEqual(tok('export const css = `:root { /* #fff */ --a: 0; color: #000 }`;', '.ts'), { bad: ['1:#000'], defs: 0 }, 'a CSS comment inside a template');
  assert.deepEqual(kinds('.a { content: "/*"; color: #fff; } /* x */'), ['colour:#fff'], 'a /* inside a CSS string opens no comment');
  assert.deepEqual(kinds('const a = "/*", b = "#fff"; // */', '.ts'), ['colour:#fff'], 'nor inside a JS string');
  assert.deepEqual(kinds('const u = "a // b"; const c = "#fff";', '.ts'), ['colour:#fff'], '// inside a JS string is not a comment');
  assert.deepEqual(kinds('.a { background: url(https://x//y.png); color: #fff; }'), ['colour:#fff'], '// is not a CSS comment');
  assert.deepEqual(kinds('<!-- .a { color: #fff } -->'), ['colour:#fff'], '<!-- is not a CSS comment (CDO): what follows is CSS');
  assert.deepEqual(kinds('const re = /"/; const c = "#fff";', '.ts'), ['colour:#fff'], 'a quote in a regex literal opens no string');
});

test('r2 P2: url() arguments are resources: no length in them, no colour unless an inline data: image', () => {
  assert.deepEqual(kinds('.a { background: url(img/12px.png) no-repeat; mask: url("icons/5px-dot.svg#a"); clip-path: url(#c123); }'), []);
  assert.deepEqual(kinds('.a { background: url(img/12px.png); padding: 12px; }'), ['px length:12px'], 'outside url() the length counts');
  assert.deepEqual(kinds('.a { background: url("data:image/svg+xml,<svg fill=\'#ff0000\'/>"); }'), ['colour:#ff0000']);
  assert.deepEqual(tok(':root { --icon: url(a/12px.png); top: url(b/3px.png) }'), { bad: [], defs: 0 });
});

test('r2 P2: CSS named colours are literals in a declaration value; transparent, currentColor, var names and strings are not', () => {
  assert.deepEqual(kinds('.a { color: red; background: linear-gradient(White, transparent); border-color: currentColor; }'), ['named colour:red', 'named colour:White']);
  assert.deepEqual(kinds('.a { color: var(--red); content: "black"; font-family: "Gold Sans"; } .red > .white { grid-area: header; }'), []);
  assert.deepEqual(kinds('<p style="color: navy; margin: 0">red text</p><style>.x { fill: teal }</style>', '.astro'), ['named colour:navy', 'named colour:teal']);
  assert.deepEqual(tok(':root { --ink: black; outline-color: black; }'), { bad: ['1:black'], defs: 1 });
});

test('self-review: an entry value that would end its declaration once written as CSS is not a definition', () => {
  assert.deepEqual(tok('const o = { "--a": "1; } .x { color: #fff" };', '.ts'), { bad: ['1:#fff'], defs: 0 });
  assert.deepEqual(tok('const o = { "--a": "0; padding: 12px" };', '.ts'), { bad: ['1:12px'], defs: 0 });
  assert.deepEqual(tok('const o = { "--a": "calc(3px; 4px) \\"x;y\\" #fff" };', '.ts'), { bad: [], defs: 3 }, 'a ; nested in () or a string stays in the value');
});

test('self-review: JSX text in a markup expression opens no JS string (a later `//` is not a comment that hides a literal)', () => {
  assert.deepEqual(kinds("{a && <p>Don't</p>}\n<p>see http://x 12px</p>", '.astro'), ['px length:12px']);
  assert.deepEqual(kinds("---\nconst a = 1;\n---\n{a ? <b>it's</b> : <i>no</i>}\n<div style=\"top: 7px\"></div>", '.astro'), ['px length:7px']);
  assert.deepEqual(kinds('{items.map((i) => <li>{i /* 9px */}</li>)}<p>x</p>', '.astro'), [], 'a comment in a nested expression is still a comment');
});

test('r2: token-exempt counts in a comment only', () => {
  assert.deepEqual(kinds('const s = "token-exempt: no"; const c = "#fff";', '.ts'), ['colour:#fff']);
  assert.equal(scan('const c = "#fff"; // token-exempt: brand mark', '.ts').exempt, 1);
});

test('lot R8b review P1: a literal in a declared token source that is NOT a custom-property definition is a violation (no helper rides on the declaration)', () => {
  withTheme({
    'alire/05.ts': "export const helper = () => '#FFFFFF';\nconst pad = '3px';\nconst o = {\n  '--ok': '#000000',\n};\n'--top': '#111111';\n",
  }, (dir) => {
    const r = lintDir(dir, { tokenSources: ['alire/05.ts'], devOnly: [] });
    assert.deepEqual(r.violations.map((v: { kind: string; text: string }) => `${v.kind}|${v.text}`), [
      'colour outside a token definition|#FFFFFF',
      'px length outside a token definition|3px',
      'colour outside a token definition|#111111', // `'--x': v` outside an object literal is not an entry
    ]);
  });
});

test('lot R8b review P1: a declared token source that does not exist, or is a folder, fails loudly', () => {
  withTheme({ 'alire/05.ts': 'x', 'alire/05.css': 'x' }, (dir) => {
    assert.throws(() => lintDir(dir, { tokenSources: ['themes.ts'], devOnly: [] }), /token source "themes.ts" is not a file/);
    assert.throws(() => lintDir(dir, { tokenSources: ['alire'], devOnly: [] }), /token source "alire" is not a file/);
    assert.throws(() => lintDir(dir, { tokenSources: [], devOnly: ['lab'] }), /dev-only folder "lab" is not a folder/);
    assert.throws(() => lintDir(dir, { tokenSources: [], devOnly: ['alire/05.ts'] }), /dev-only folder "alire\/05.ts" is not a folder/, 'r2 P2: a file is not a dev-only folder');
  });
});

test('lot R8b review P1 + r2 P2: a file that imports a dev-only folder must gate every use by {LAB && …}, LAB from lab-env', () => {
  const head = "---\nimport { LAB } from '../lab-env';\nimport LabMount from '../lab/LabMount.astro';\nimport bootJs from '../lab/boot.js?raw';\n---\n";
  withTheme({
    'lab-env.ts': 'export const LAB = false;',
    'lab/LabMount.astro': "---\nimport x from './boot.js?raw';\n---\n",
    'lab/boot.js': '',
    'pages/Shell.astro': `${head}{LAB && <script is:inline set:html={bootJs /* a constant */}></script>}\n{LAB && <LabMount />}\n`,
    'pages/Bare.astro': "---\nimport LabMount from '../lab/LabMount.astro';\n---\n<LabMount />\n",
    'pages/Comment.astro': "---\nimport LabMount from '../lab/LabMount.astro';\n// LAB only\n---\n<LabMount />\n",
    'pages/Leak.astro': `${head}{LAB && <LabMount />}\n<LabMount />\n`,
    'pages/Fake.astro': "---\nimport LabMount from '../lab/LabMount.astro';\nconst LAB = true;\n---\n{LAB && <LabMount />}\n",
    'pages/Side.astro': "---\nimport { LAB } from '../lab-env';\nimport '../lab/lab.css';\n---\n",
    'pages/dyn.ts': "import { LAB } from '../lab-env';\nexport const m = LAB && import('../lab/boot.js');\n",
    'themes.ts': "import { LAB } from './lab-env';\nimport boot from './lab/boot.js?raw';\nexport const T = { '--a': '0' };\n",
  }, (dir) => {
    const r = lintDir(dir, { tokenSources: ['themes.ts'], devOnly: ['lab'] });
    const got = r.violations.map((v: { file: string; kind: string; text: string }) => `${v.file.split('/').pop()}|${v.text}`).sort();
    assert.deepEqual(got, [
      'Bare.astro|../lab/LabMount.astro', // no LAB at all
      'Comment.astro|../lab/LabMount.astro', // the word LAB in a comment is not a guard
      'Fake.astro|../lab/LabMount.astro', // a local LAB, not the opt-in flag of lab-env
      'Leak.astro|../lab/LabMount.astro', // one use outside {LAB && …}
      'Leak.astro|../lab/boot.js?raw', // an unused import is not a gated one (it may still be bundled)
      'Side.astro|../lab/lab.css', // a side-effect import cannot be gated
      'dyn.ts|../lab/boot.js', // a dynamic import neither
      'themes.ts|./lab/boot.js?raw', // a token source is checked too
    ]);
    assert.ok(r.violations.every((v: { kind: string }) => v.kind === 'dev-only import without the LAB guard'));
  });
});

test('lot R8b: without a declaration only tokens.css is exempt; literals in any other file stay violations', () => {
  withTheme({
    'alire/05.ts': 'export const v = "#FFFFFF";',
    'tokens.css': ':root { --c: #111111; }',
  }, (dir) => {
    const r = lintDir(dir);
    assert.deepEqual(r.violations.map((v: { text: string }) => v.text), ['#FFFFFF']);
  });
});

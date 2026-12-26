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

const kinds = (src: string) => scanSource(src).violations.map((v: { kind: string; text: string }) => `${v.kind}:${v.text}`);

test('literal colours are violations: hex, rgb(), hsl(), oklch()', () => {
  assert.deepEqual(kinds('.a { color: #fff; background: #12AB34; }'), ['colour:#fff', 'colour:#12AB34']);
  assert.deepEqual(kinds('.a { color: rgb(0 0 0); border-color: hsl(10 20% 30%); fill: oklch(0.5 0.1 20); }'), ['colour:rgb(', 'colour:hsl(', 'colour:oklch(']);
  assert.deepEqual(kinds('<div class="bg-[#ff0000]">'), ['colour:#ff0000']);
});

test('lot R8b review P2: negative lengths count with their magnitude: -3px and -6px are violations, -1px and -2px are the rule\'s 1px and 2px', () => {
  assert.deepEqual(kinds('.a { outline-offset: -3px; inset: 0 -6px; }'), ['px length:-3px', 'px length:-6px']);
  assert.deepEqual(kinds('.a { outline-offset: -2px; box-shadow: inset 0 -1px 0 red; margin: 0 -1px; }'), []);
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
  assert.deepEqual(kinds('<!-- 40px -->\n// rgb( in a line comment\nconst url = "https://x/#add";'), []);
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
  assert.ok(r.sources >= 10, 'the daisyUI definitions, themes.ts and baked.css are declared token sources');
});

test('lot R8b: a declared token source may hold literals, a dev-only folder is not linted, every other file keeps the strict rule', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lint-decl-'));
  try {
    mkdirSync(join(dir, 'alire'));
    mkdirSync(join(dir, 'lab'));
    writeFileSync(join(dir, 'alire', '05.ts'), 'export const v = { "--x": "#FFFFFF", "--b": "3px" };');
    writeFileSync(join(dir, 'alire', '05.css'), '.b { top: 9px; }');
    writeFileSync(join(dir, 'themes.ts'), 'export const T = "#000000";');
    writeFileSync(join(dir, 'baked.css'), ':root { --c: #111111; }');
    writeFileSync(join(dir, 'lab', 'Lab.svelte'), '<div style="color:#abcdef"></div>');
    writeFileSync(join(dir, 'layout.css'), '.a { color: #123456; padding: 12px; }');
    const decl = { tokenSources: ['themes.ts', 'baked.css', 'alire/*.ts'], devOnly: ['lab'] };
    const r = lintDir(dir, decl);
    assert.deepEqual(r.violations.map((v: { text: string }) => v.text).sort(), ['#123456', '12px', '9px']);
    assert.equal(r.sources, 3, 'themes.ts, baked.css and the .ts files of alire/');
    assert.equal(r.files, 2, 'alire/05.css and layout.css are linted; the lab is not walked');
    assert.match(formatLint('fixture', r), /token sources declared: 3 file\(s\) \(literals allowed\), dev-only not linted: lab/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('lot R8b: without a declaration only tokens.css is exempt; a declared source or dev-only folder that does not exist fails loudly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lint-nodecl-'));
  try {
    mkdirSync(join(dir, 'alire'));
    writeFileSync(join(dir, 'alire', '05.ts'), 'export const v = "#FFFFFF";');
    writeFileSync(join(dir, 'tokens.css'), ':root { --c: #111111; }');
    const r = lintDir(dir);
    assert.deepEqual(r.violations.map((v: { text: string }) => v.text), ['#FFFFFF']);
    assert.throws(() => lintDir(dir, { tokenSources: ['themes.ts'], devOnly: [] }), /token source "themes.ts" does not exist/);
    assert.throws(() => lintDir(dir, { tokenSources: ['beta/*.ts'], devOnly: [] }), /matches no file/);
    assert.throws(() => lintDir(dir, { tokenSources: [], devOnly: ['lab'] }), /dev-only folder "lab" does not exist/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

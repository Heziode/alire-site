// B6-5 (g): the static lint of a theme's files (tools/lint-theme-values.mjs). Synthetic sources: what is a violation, what is allowed, the
// exemption comment, the comments that are not scanned; and the real themes of this branch (00-base and 99-smoke are clean).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanSource, lintTheme, scanStateOpacity, lintSocleStates } from '../../tools/lint-theme-values.mjs';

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

test('the themes of this branch: 00-base and 99-smoke hold no value outside their tokens', () => {
  for (const id of ['00-base', '99-smoke']) {
    const r = lintTheme(id);
    assert.deepEqual(r.violations, [], id);
  }
});

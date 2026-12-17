// Lot F1-4: the colours of the query terms (--query-token-*, src/styles/tokens.css) are text colours: each must reach 4.5:1 (WCAG 2.2 AA)
// on the surfaces a search box sits on in 00-base (--background: the list page and the header; --card: the home box and the suggestion
// list; --code-bg: the active option), in light and in dark. The measured ratios are printed (docs/themes.md "Query tokens" quotes them).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { root } from './helpers.mts';

const socle = readFileSync(resolve(root, 'src/styles/tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const base = readFileSync(resolve(root, 'src/themes/00-base/tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Every value of `name` in the file, in order: light (`:root`), dark (`[data-theme="dark"]`), then the no-JS dark copy. */
const values = (css: string, name: string) => [...css.matchAll(new RegExp(`${name}\\s*:\\s*(#[0-9A-Fa-f]{6})\\s*;`, 'g'))].map((m) => m[1]!);
const lum = (hex: string) => {
  const n = hex.replace('#', '');
  const c = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};
const TOKENS = ['--query-token-tag', '--query-token-not-tag', '--query-token-login', '--query-token-filter', '--query-token-order', '--query-token-invalid'];
const SURFACES = ['--background', '--card', '--code-bg'];

test('F1-4 every query token has a light, a dark and an identical no-JS dark value', () => {
  for (const t of TOKENS) {
    const v = values(socle, t);
    assert.equal(v.length, 3, t);
    assert.equal(v[2], v[1], `${t}: the no-JS dark value is the dark one`);
  }
});

for (const [scheme, at] of [['light', 0], ['dark', 1]] as const) {
  test(`F1-4 query token colours reach 4.5:1 on the 00-base surfaces (${scheme})`, () => {
    const lines: string[] = [];
    for (const t of TOKENS) {
      const fg = values(socle, t)[at]!;
      const rs = SURFACES.map((s) => {
        const bg = values(base, s)[at]!;
        const r = ratio(fg, bg);
        assert.ok(r >= 4.5, `${t} ${fg} on ${s} ${bg} (${scheme}): ${r.toFixed(2)}:1`);
        return r.toFixed(2);
      });
      lines.push(`${t} ${fg}: ${rs.join(' / ')}`);
    }
    console.log(`[F1-4 contrast ${scheme}] on background / card / code-bg\n${lines.join('\n')}`);
  });
}

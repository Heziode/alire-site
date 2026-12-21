// Theme 20 · daisyUI lab: sanity check of the Alire themes (themes.ts + themes-ported.ts). Run: node src/themes/20-daisy/check-themes.mts
// Each Alire theme declares every daisyUI key, has a pair of the other scheme, and its text pairs reach WCAG AA (4.5:1) when both colours
// are hex. Exit 1 on any problem. Not a gate of the site: a helper for the study.
import { ALIRE_THEMES, DAISY_KEYS, themeByName } from './themes.ts';

const PAIRS: [string, string][] = [
  ['--color-base-content', '--color-base-100'], ['--color-base-content', '--color-base-200'],
  ['--color-primary-content', '--color-primary'], ['--color-secondary-content', '--color-secondary'],
  ['--color-accent-content', '--color-accent'], ['--color-neutral-content', '--color-neutral'],
  ['--color-info-content', '--color-info'], ['--color-success-content', '--color-success'],
  ['--color-warning-content', '--color-warning'], ['--color-error-content', '--color-error'],
  ['--color-primary', '--color-base-100'],
];
const lum = (hex: string) => {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const isHex = (v: string) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v);

const problems: string[] = [];
const names = new Set<string>();
for (const t of ALIRE_THEMES) {
  if (names.has(t.name)) problems.push(`${t.name}: duplicate name`);
  names.add(t.name);
  for (const k of DAISY_KEYS) if (!(k in t.vars)) problems.push(`${t.name}: missing ${k}`);
  const p = t.pair ? themeByName(t.pair) : undefined;
  if (!p) problems.push(`${t.name}: pair "${t.pair}" not found`);
  else if (p.scheme === t.scheme) problems.push(`${t.name}: pair ${p.name} has the same scheme`);
  for (const [fg, bg] of PAIRS) {
    const a = t.vars[fg], b = t.vars[bg];
    if (a && b && isHex(a) && isHex(b)) {
      const r = ratio(a, b);
      if (r < 4.5) problems.push(`${t.name}: ${fg} on ${bg} = ${r.toFixed(2)}:1 (< 4.5)`);
    }
  }
}
console.log(`${ALIRE_THEMES.length} Alire themes: ${[...names].join(', ')}`);
if (problems.length) { console.log(problems.map((p) => `  - ${p}`).join('\n')); process.exit(1); }
console.log('OK');

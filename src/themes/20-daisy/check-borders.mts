// Theme 20 · daisyUI lab: guard of the `--border` collision (lot S3-5, review S3 r1 G5). Run: node src/themes/20-daisy/check-borders.mts
// In this theme daisyUI's --border (a WIDTH) wins on :root, so every socle declaration that uses var(--border) as a COLOUR draws nothing
// unless tokens.css restates it (`html body <socle selector> { … var(--dz-rule) }`). This lists the socle declarations (src/styles/global.css)
// that use var(--border) and are neither restated in tokens.css nor excluded below; exit 1 if there is any. Not a gate of the site.
import { readFileSync } from 'node:fs';

const here = new URL('.', import.meta.url);
const socle = readFileSync(new URL('../../styles/global.css', here), 'utf8');
const tokens = readFileSync(new URL('./tokens.css', here), 'utf8');

/** Excluded on purpose (tokens.css says why): the facts grid (each family draws its own), the site header / footer (the Shell's own). */
const EXCLUDED = new Set(['dl[data-facts-grid]', '.site-header', '.site-footer']);

/** Every declaration of a CSS text with the full selector of its rule (nesting with &, @utility as a class, at-rules transparent). */
function declarations(css: string): { sel: string[]; decl: string }[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: { sel: string[]; decl: string }[] = [];
  const stack: string[][] = [];
  let buf = '';
  const current = () => stack.findLast((s) => s.length > 0) ?? [];
  for (const ch of text) {
    if (ch === '{') {
      const pre = buf.trim(); buf = '';
      if (pre.startsWith('@utility')) stack.push([`.${pre.split(/\s+/)[1]}`]);
      else if (pre.startsWith('@')) stack.push([]);
      else {
        const parts = splitTop(pre);
        const parent = current();
        stack.push(parent.length ? parent.flatMap((p) => parts.map((s) => (s.includes('&') ? s.replaceAll('&', p) : `${p} ${s}`))) : parts);
      }
    } else if (ch === '}') {
      if (buf.trim()) out.push({ sel: current(), decl: buf.trim() });
      buf = ''; stack.pop();
    } else if (ch === ';') {
      if (buf.trim()) out.push({ sel: current(), decl: buf.trim() });
      buf = '';
    } else buf += ch;
  }
  return out;
}
/** Split a selector list on its top-level commas. */
function splitTop(s: string): string[] {
  const out: string[] = []; let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean);
}

const restated = new Set(
  declarations(tokens).flatMap((d) => d.sel).filter((s) => s.startsWith('html body ')).map((s) => s.slice('html body '.length)),
);
const missing: string[] = [];
let uses = 0;
for (const d of declarations(socle)) {
  // a declaration that READS var(--border) (custom property definitions, e.g. --color-border, are handled on :root by tokens.css)
  if (!/var\(--border\)/.test(d.decl) || d.decl.startsWith('--')) continue;
  for (const sel of d.sel) {
    uses++;
    if (restated.has(sel) || EXCLUDED.has(sel)) continue;
    missing.push(`${sel} { ${d.decl} }`);
  }
}
console.log(`${uses} socle uses of var(--border) as a colour; ${restated.size} selectors restated in tokens.css; ${EXCLUDED.size} excluded`);
if (missing.length) { console.log(`not restated (${missing.length}):\n${missing.map((m) => `  - ${m}`).join('\n')}`); process.exit(1); }
console.log('OK');

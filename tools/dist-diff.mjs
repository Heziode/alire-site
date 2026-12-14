// Compare two built sites (docs/themes.md, "Proving 00-base"): `node tools/dist-diff.mjs <distA> <distB> [--show N]`.
// Content-hashed asset names (_astro/<name>.<hash>.<ext>) are normalised to <name>.[hash].<ext> in file paths AND in file contents, so a
// changed CSS or JS bundle counts once (as that asset) instead of once per page that links it. Prints: files only in A, only in B, and
// the files whose normalised bytes differ, grouped by top directory, with the first differing excerpt of the first N.
// Exit 0 = identical after normalisation, 1 = differences, 2 = usage error.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const [a, b, ...rest] = process.argv.slice(2);
if (!a || !b) {
  console.error('usage: node tools/dist-diff.mjs <distA> <distB> [--show N]');
  process.exit(2);
}
const show = rest[0] === '--show' ? Number(rest[1]) : 10;
const HASHED = /([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]{8}\.(js|css|woff2?|svg|png)/g;
const norm = (s) => s.replace(HASHED, '$1.[hash].$2');

function walk(root) {
  const out = new Map();
  const rec = (d) => {
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) rec(p);
      else {
        // several hashed files can share one normalised name (e.g. a chunk and its re-export stub): keep them all
        const k = norm(relative(root, p));
        out.set(k, [...(out.get(k) ?? []), p]);
      }
    }
  };
  rec(root);
  return out;
}

const A = walk(a);
const B = walk(b);
const onlyA = [...A.keys()].filter((k) => !B.has(k)).sort();
const onlyB = [...B.keys()].filter((k) => !A.has(k)).sort();
const differ = [];
const TEXT = /\.(html|css|js|json|xml|txt|svg|md)$/;
// the normalised contents of every file under one name, sorted (order of same-named files is irrelevant)
const contents = (k, paths) => paths.map((p) => (TEXT.test(k) ? norm(readFileSync(p, 'utf8')) : readFileSync(p).toString('base64'))).sort();
for (const [k, pa] of A) {
  const pb = B.get(k);
  if (!pb) continue;
  const ca = contents(k, pa);
  const cb = contents(k, pb);
  if (ca.length === cb.length && ca.every((c, i) => c === cb[i])) continue;
  differ.push(k);
}
differ.sort();
const group = (list) => {
  const g = new Map();
  for (const k of list) {
    const top = k.includes('/') ? k.slice(0, k.indexOf('/')) + '/' : k;
    g.set(top, (g.get(top) ?? 0) + 1);
  }
  return [...g].map(([t, n]) => `${t} ${n}`).join(', ');
};
const count = (m) => [...m.values()].reduce((n, l) => n + l.length, 0);
console.log(`files: A ${count(A)}, B ${count(B)} (${A.size} / ${B.size} distinct names after normalisation)`);
console.log(`only in A: ${onlyA.length}${onlyA.length ? ` (${group(onlyA)})` : ''}`);
for (const k of onlyA.slice(0, show)) console.log(`  - ${k}`);
console.log(`only in B: ${onlyB.length}${onlyB.length ? ` (${group(onlyB)})` : ''}`);
for (const k of onlyB.slice(0, show)) console.log(`  + ${k}`);
console.log(`differ (after hash normalisation): ${differ.length}${differ.length ? ` (${group(differ)})` : ''}`);
for (const k of differ.slice(0, show)) {
  const [sa, sb] = [contents(k, A.get(k)).join('\n'), contents(k, B.get(k)).join('\n')];
  let i = 0;
  while (i < sa.length && sa[i] === sb[i]) i++;
  console.log(`  ~ ${k} @${i}\n      A: ${JSON.stringify(sa.slice(Math.max(0, i - 60), i + 140))}\n      B: ${JSON.stringify(sb.slice(Math.max(0, i - 60), i + 140))}`);
}
process.exit(onlyA.length + onlyB.length + differ.length === 0 ? 0 : 1);

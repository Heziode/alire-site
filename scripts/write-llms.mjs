// Post-build (npm run build, after write-stubs.mjs; CDC G14): `llms.txt` at the root and `crates/<name>.md`, the Markdown twin of every
// crate page, from the generated index (src/generated/crates.json, home.json) and the raw READMEs already published in dist/readme-md.
// Demo builds (ALIRE_DEMO=1): only the demo set, the crates that have a page (docs/themes.md). Pure builders: scripts/lib/llms.mjs.
// Usage: node scripts/write-llms.mjs [dist]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crateMarkdown, llmsTxt } from './lib/llms.mjs';
import { pinnedBases } from './lib/readme.mts';
import { readDemoSet } from './lib/demo-set.mjs';
import { demoEnabled } from './lib/theme-env.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** Crate names are [a-z0-9_]+ (RC:159, write-stubs.mjs): anything else is never turned into a path. */
const NAME = /^[a-z0-9_]+$/;
const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/** Writes llms.txt and the crate twins into `dist`; returns the crate names written. `keep`: the demo set, or null for every crate. */
export function writeLlms(dist, generatedDir, keep = null) {
  const crates = JSON.parse(readFileSync(join(generatedDir, 'crates.json'), 'utf8'))
    .filter((c) => NAME.test(c.name) && (keep === null || keep.has(c.name)))
    .sort(byName);
  const home = JSON.parse(readFileSync(join(generatedDir, 'home.json'), 'utf8'));
  for (const c of crates) {
    const commit = c.versions?.[0]?.origin?.commit;
    const raw = commit ? join(dist, 'readme-md', c.name, `${commit}.md`) : null;
    const readme = raw && existsSync(raw) ? readFileSync(raw, 'utf8') : null;
    // B1b-2: the README's relative links resolve against the release's own forge commit (the same pinned bases as the HTML page)
    const pinned = pinnedBases(c.versions?.[0]?.origin);
    writeFileSync(join(dist, 'crates', `${c.name}.md`), crateMarkdown(c, { readme, asOf: home.as_of, pinned }));
  }
  writeFileSync(join(dist, 'llms.txt'), llmsTxt(crates, { asOf: home.as_of }));
  return crates.map((c) => c.name);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = resolve(root, process.argv[2] ?? 'dist');
  const keep = demoEnabled() ? readDemoSet() : null;
  const written = writeLlms(dist, join(root, 'src/generated'), keep);
  console.log(`[write-llms] llms.txt and ${written.length} crate Markdown page(s)${keep ? ' (demo set)' : ''}`);
}

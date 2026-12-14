// DEMO ONLY (ALIRE_DEMO=1, docs/themes.md): registered by astro.config.mjs only in a demo build, so a normal build is untouched.
// After the build, for the crates outside the demo set (whose pages are not rendered either, src/lib/demo.ts):
// - their per-crate files are removed: JSON twins (api/v1/crates/<name>.json, api/v1/ci/<name>.json), badges (badges/<name>.json,
//   badges/<name>/) and raw READMEs (readme-md/<name>/);
// - the registry-wide files that link to release pages keep every entry (lists and counts stay real) but an entry of such a crate
//   points to the current site: the Atom feed (feeds/releases.xml, href="../crates/<name>/<v>.html") and api/v1/releases.json
//   ("url":"../../crates/<name>/<v>.html"). scripts/check-demo.mjs checks that every local link of a demo build resolves.
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readDemoSet, currentSiteUrl } from '../../scripts/lib/demo-set.mjs';

export const PER_CRATE_DIRS = ['api/v1/crates', 'api/v1/ci', 'badges', 'readme-md'];
/** [file, pattern of a relative release link whose group 1 is the crate] */
const RELEASE_LINKS = [
  ['feeds/releases.xml', /href="\.\.\/(crates\/([^/"]+)\/)/g],
  ['api/v1/releases.json', /"url":"\.\.\/\.\.\/(crates\/([^/"]+)\/)/g],
];

/** Applies the demo pruning to a built site `out`; returns what was done (counts). */
export async function pruneDemo(out, keep, currentSite) {
  let removed = 0;
  for (const sub of PER_CRATE_DIRS) {
    const d = join(out, sub);
    if (!existsSync(d)) continue;
    for (const e of await readdir(d)) {
      if (keep.has(e.replace(/\.json$/, ''))) continue;
      await rm(join(d, e), { recursive: true, force: true });
      removed++;
    }
  }
  let rewritten = 0;
  for (const [file, re] of RELEASE_LINKS) {
    const p = join(out, file);
    if (!existsSync(p)) continue;
    const text = await readFile(p, 'utf8');
    const next = text.replace(re, (m, path, name) => {
      if (keep.has(decodeURIComponent(name))) return m;
      rewritten++;
      return m.slice(0, m.length - path.length).replace(/(\.\.\/)+$/, '') + currentSite + path;
    });
    if (next !== text) await writeFile(p, next);
  }
  return { removed, rewritten };
}

export default function themeDemo() {
  return {
    name: 'alire-theme-demo',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const keep = readDemoSet();
        const { removed, rewritten } = await pruneDemo(fileURLToPath(dir), keep, currentSiteUrl());
        logger.info(`demo: ${removed} per-crate file(s) or folder(s) outside the ${keep.size}-crate set removed; ${rewritten} feed/API release link(s) sent to the current site`);
      },
    },
  };
}

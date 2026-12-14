// DEMO ONLY (ALIRE_DEMO=1, docs/themes.md): registered by astro.config.mjs only in a demo build, so a normal build is untouched.
// After the build, the per-crate JSON twins (api/v1/crates/<name>.json, api/v1/ci/<name>.json) and badges (badges/<name>.json,
// badges/<name>/) of the crates outside the demo set are removed: their pages are not rendered either (src/lib/demo.ts). The
// registry-wide files (index.json, search index, stats, releases.json...) stay whole: lists, counts and the search are real.
import { readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readDemoSet } from '../../scripts/lib/demo-set.mjs';

export default function themeDemo() {
  return {
    name: 'alire-theme-demo',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const keep = readDemoSet();
        const out = fileURLToPath(dir);
        let removed = 0;
        for (const sub of ['api/v1/crates', 'api/v1/ci', 'badges']) {
          const d = join(out, sub);
          if (!existsSync(d)) continue;
          for (const e of await readdir(d)) {
            const name = e.replace(/\.json$/, '');
            if (keep.has(name)) continue;
            await rm(join(d, e), { recursive: true, force: true });
            removed++;
          }
        }
        logger.info(`demo: ${removed} per-crate API/badge file(s) or folder(s) outside the ${keep.size}-crate set removed`);
      },
    },
  };
}

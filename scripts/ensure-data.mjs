// `pretest:unit`: the unit tests read files of the data step (src/generated/*, public/api/v1/*: the "live" tests compare them with the
// index). On a fresh checkout (no build yet) they are absent; this runs `npm run data` then. When they are present (after a build) it
// changes nothing: CI's build.yml runs test:unit right after `npm run build`, whose data step had GH_TOKEN and CRATE_CI_SYNC, and a
// second data step without them would rewrite what the build snapshots. Refresh by hand with `npm run data`.
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** One file per output group of the data step: build-data (first and last written groups) and build-docs. */
export const DATA_FILES = ['src/generated/crates.json', 'src/generated/license-graph.json', 'src/generated/explore.json', 'public/api/v1/meta.json', 'src/generated/docs.json'];

/** The files of DATA_FILES missing under `root`. */
export const missingData = (root) => DATA_FILES.filter((f) => !existsSync(join(root, f)));

const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const missing = missingData(here);
  if (missing.length === 0) console.log('[ensure-data] data step output present (refresh: npm run data)');
  else {
    console.log(`[ensure-data] ${missing.join(', ')} missing: npm run data`);
    execFileSync('npm', ['run', 'data'], { cwd: here, stdio: 'inherit' });
    const still = missingData(here);
    if (still.length > 0) { console.error(`[ensure-data] still missing after npm run data: ${still.join(', ')}`); process.exit(1); }
  }
}

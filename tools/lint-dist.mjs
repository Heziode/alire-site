// Runs the four dist/ linters (criterion 15) and reports all of them; exit 2 if any had an operational error, else 1 if
// any found violations, else 0.   usage: node tools/lint-dist.mjs [dist-dir] [public-dir] [src-dir]
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { isMain, runCli } from './lib/common.mjs';
import { lint as dates } from './check-dates.mjs';
import { lint as claims } from './lint-claims.mjs';
import { lint as third } from './check-third-party.mjs';
import { lint as sinks } from './lint-sinks.mjs';

/** D-J28: README images are never published by this site; a dist/readme-assets/ is a leftover of the removed pipeline (served without its old sandbox headers). */
export function noReadmeAssets([dist]) {
  return existsSync(join(dist, 'readme-assets')) ? [{ file: 'readme-assets', line: 1, rule: 'readme-assets', message: 'dist/readme-assets/ must not exist (the self-hosted README image pipeline was removed, D-J28)' }] : [];
}

export function lintDist(dist = 'dist', pub = 'public', src = 'src', io = {}) {
  const codes = [
    runCli('check-dates', dates, [dist], io),
    runCli('lint-claims', claims, [dist], io),
    runCli('check-third-party', third, [dist], io),
    runCli('lint-sinks', sinks, [dist, pub, src], io),
    runCli('no-readme-assets', noReadmeAssets, [dist], io),
  ];
  return codes.includes(2) ? 2 : codes.includes(1) ? 1 : 0;
}

if (isMain(import.meta.url)) process.exit(lintDist(process.argv[2], process.argv[3], process.argv[4]));

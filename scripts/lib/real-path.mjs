// Path guard helper shared by scripts/check-determinism.mjs (scratch directory) and scripts/astro-cache.mjs (Astro cache directory).
import { lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

/** Real path `p` would have once created: realpath of its nearest existing ancestor + the missing components. Creates nothing. */
export function prospectiveRealPath(p) {
  const rest = [];
  let cur = resolve(p);
  for (;;) {
    try {
      lstatSync(cur);
      break;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      const up = dirname(cur);
      if (up === cur) throw e;
      rest.unshift(basename(cur));
      cur = up;
    }
  }
  return join(realpathSync(cur), ...rest);
}

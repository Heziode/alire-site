import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readIndex } from '../../scripts/lib/manifest.mts';
import { buildCrates } from '../../scripts/lib/model.mts';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const cloneDir = resolve(root, process.env.ALIRE_INDEX_DIR ?? '../.cache/alire-index');

let cache: ReturnType<typeof load> | undefined;
function load() {
  const manifests = readIndex(join(cloneDir, 'index'));
  return { manifests, crates: buildCrates(manifests) };
}
export const real = () => (cache ??= load());

/** Inverse of scripts/lib/obfuscate.mts encodeEmail (test helper; same as public/assets/site.js decodeEmail). */
export { decodeEmail as decodeObf } from '../../scripts/lib/obfuscate.mts';

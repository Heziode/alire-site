// The Astro incremental-build cache directory: ONE definition, used by astro.config.mjs (cacheDir) and scripts/astro-cache.mjs
// (verify / seal), so they can never disagree.
// A build with PUBLIC_PALETTE_PREVIEW=1 (src/layouts/Base.astro, src/integrations/palette-preview.mjs) renders different HTML
// from the same page keys: the flag is not in any page cacheKey or in the route dependency hash, so a shared cache would restore
// preview pages into a production build (or the reverse). Instead the flag is part of the cache IDENTITY: a preview build uses its
// own SIBLING directory "<cache>-palette-preview", so the two kinds of build never share an entry. A sibling, not a subdirectory:
// scripts/astro-cache.mjs claims a directory by marker, and a subdirectory would leave the parent non-empty and unmarked, which the
// next unflagged build would refuse. Unflagged: the directory is exactly what it was.
import { resolve } from 'node:path';

export const PREVIEW_CACHE_SUFFIX = '-palette-preview';
export const previewEnabled = (env = process.env) => env.PUBLIC_PALETTE_PREVIEW === '1';

/** ALIRE_ASTRO_CACHE_DIR (relative to `root`), else <root>/node_modules/.astro; plus "-palette-preview" for a preview build. */
export function astroCacheDir(root, env = process.env) {
  const base = resolve(root, env.ALIRE_ASTRO_CACHE_DIR || 'node_modules/.astro');
  return previewEnabled(env) ? base + PREVIEW_CACHE_SUFFIX : base;
}

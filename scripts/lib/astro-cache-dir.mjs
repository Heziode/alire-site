// The Astro incremental-build cache directory: ONE definition, used by astro.config.mjs (cacheDir) and scripts/astro-cache.mjs
// (verify / seal), so they can never disagree.
// A build with PUBLIC_PALETTE_PREVIEW=1 (src/layouts/Base.astro, src/integrations/palette-preview.mjs) renders different HTML
// from the same page keys: the flag is not in any page cacheKey or in the route dependency hash, so a shared cache would restore
// preview pages into a production build (or the reverse). Instead the flag is part of the cache IDENTITY: a preview build uses its
// own SIBLING directory "<cache>-palette-preview", so the two kinds of build never share an entry. A sibling, not a subdirectory:
// scripts/astro-cache.mjs claims a directory by marker, and a subdirectory would leave the parent non-empty and unmarked, which the
// next unflagged build would refuse. Unflagged: the directory is exactly what it was.
// Themes (docs/themes.md) follow the same rule: a theme other than the default (ALIRE_THEME) and the demo mode (ALIRE_DEMO=1) render
// other HTML from the same page keys, so each adds its own suffix ("-theme-<id>", "-demo"). The default theme 00-base adds nothing.
import { resolve } from 'node:path';
import { DEFAULT_FAMILY, DEFAULT_THEME, demoEnabled, familyId, themeId, votePreviewEnabled } from './theme-env.mjs';

export const PREVIEW_CACHE_SUFFIX = '-palette-preview';
export const previewEnabled = (env = process.env) => env.PUBLIC_PALETTE_PREVIEW === '1';

// The vote preview line (CDC G15, ALIRE_PREVIEW=1) changes the HTML of every page too: its own suffix.
/** Suffix of the cache identity for the theme, demo and vote preview flags; '' for a default build. */
export function variantSuffix(env = process.env) {
  const id = themeId(env);
  // A production family of theme 20 (ALIRE_FAMILY, docs/themes.md) renders other pages from the same keys: its own suffix; the default family none.
  const family = familyId(env);
  return (id === DEFAULT_THEME ? '' : `-theme-${id}`) + (family === DEFAULT_FAMILY ? '' : `-family-${family}`) + (demoEnabled(env) ? '-demo' : '') + (votePreviewEnabled(env) ? '-vote-preview' : '');
}

/** ALIRE_ASTRO_CACHE_DIR (relative to `root`), else <root>/node_modules/.astro; plus the theme / demo suffix (variantSuffix), plus
 * "-palette-preview" for a preview build. */
export function astroCacheDir(root, env = process.env) {
  const base = resolve(root, env.ALIRE_ASTRO_CACHE_DIR || 'node_modules/.astro') + variantSuffix(env);
  return previewEnabled(env) ? base + PREVIEW_CACHE_SUFFIX : base;
}

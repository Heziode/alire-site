// Build-time theme selection (docs/themes.md): ONE reading of ALIRE_THEME and ALIRE_DEMO, shared by astro.config.mjs (alias $theme,
// validation, cacheDir), scripts/lib/astro-cache-dir.mjs (cache identity), src/lib/demo.ts and scripts/demo-prune.mjs.
// Unset ALIRE_THEME = the default theme 00-base, which renders the site as it was before themes existed.
export const DEFAULT_THEME = '00-base';
const ID_RE = /^\d\d-[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The selected theme id. An empty value is the default; a malformed one throws (it would otherwise resolve a random path). */
export function themeId(env = process.env) {
  const v = env.ALIRE_THEME ?? '';
  if (v === '') return DEFAULT_THEME;
  if (!ID_RE.test(v)) throw new Error(`[theme] ALIRE_THEME=${JSON.stringify(v)} is not a theme id ("NN-slug", a directory of src/themes/)`);
  return v;
}

/** Demo mode (vote sub-sites): only the exact value 1 enables it. */
export const demoEnabled = (env = process.env) => env.ALIRE_DEMO === '1';

/** Vote sub-site preview (CDC G15, docs/themes.md): a full build with the permanent "Theme preview" line. Only the exact value 1. */
export const votePreviewEnabled = (env = process.env) => env.ALIRE_PREVIEW === '1';

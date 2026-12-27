// Build-time theme selection (docs/themes.md): ONE reading of ALIRE_THEME and ALIRE_DEMO, shared by astro.config.mjs (alias $theme,
// validation, cacheDir), scripts/lib/astro-cache-dir.mjs (cache identity), src/lib/demo.ts and scripts/demo-prune.mjs.
// Unset ALIRE_THEME = the default theme 00-base, which renders the site as it was before themes existed.
import { readdirSync } from 'node:fs';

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

// Production family of theme 20 (docs/themes.md, "Building one family site"): ALIRE_FAMILY=<NN-slug> builds the production site of one of
// the families of src/themes/20-daisy/presets/ (its daisyUI light/dark themes and its layout). Unset or empty: DEFAULT_FAMILY, the look
// config.ts has always produced (byte-identical output). Read for theme 20-daisy only (another theme ignores it); any other value there stops
// the build with the list.
export const DEFAULT_FAMILY = '05-brutalisme';
export const FAMILY_DIR = new URL('../../src/themes/20-daisy/presets/', import.meta.url);
const FAMILY_RE = /^\d\d-[a-z]+(?:-[a-z]+)*$/;

/** The families a build can select: the presets of theme 20, by id. */
export function familyIds() {
  return readdirSync(FAMILY_DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
}

/** The selected family id. ALIRE_FAMILY is read for ALIRE_THEME=20-daisy only: with another theme it is ignored (the test runs build other
 * themes in the same environment), so those builds are the default family's. For theme 20 a value that is not a family throws with the list. */
export function familyId(env = process.env) {
  const v = env.ALIRE_FAMILY ?? '';
  if (v === '' || themeId(env) !== '20-daisy') return DEFAULT_FAMILY;
  const families = familyIds();
  if (!FAMILY_RE.test(v) || !families.includes(v)) throw new Error(`[family] ALIRE_FAMILY=${JSON.stringify(v)} is not a family of theme 20 (families: ${families.join(', ')})`);
  return v;
}

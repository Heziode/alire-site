// Theme manifest: the type and its validator (docs/themes.md). Pure data, no import: astro.config.mjs validates the selected theme's
// manifest before the build starts (an invalid one fails the build with every problem listed), src/lib/theme.ts validates it again
// where the pages read it, and tests/unit/theme-schema.test.mts covers the rules.
//
// What a theme can NOT do through its manifest (CDC §0, ARCHITECTURE-THEMES §3): remove the cards/table switch of the crates page
// (`searchDefault` only picks the view shown first), add a free zone other than the three of the CDC (A14 home, R18 search, C28 crate),
// or disable a mandatory element: the mandatory elements are rendered by the socle and have no key here at all.

/** Every accepted value of every enumerated key. Values the socle does not render yet are refused (they would be silently ignored). */
export const MANIFEST_ENUMS = {
  'layout.home': ['hero-search'],
  'layout.crate': ['facts-right'],
  'layout.searchDefault': ['cards', 'table'],
  hero: ['none', 'light'],
  crateName: ['text'],
  readme: ['card'],
} as const;

/** The free zones (CDC §0): A14 `home.free`, R18 `search.filters.free`, C28 at ONE of `crate.versions.free` / `crate.readme.after`. */
export const ZONE_KEYS = ['home.free', 'search.filters.free', 'crate.versions.free', 'crate.readme.after'] as const;
export type ZoneKey = (typeof ZONE_KEYS)[number];
/** A zone value: the base name of a component in src/themes/<id>/zones/ (`'HomeFree'` = zones/HomeFree.astro), or null (empty). */
export type ZoneRef = string | null;

export interface ThemeManifest {
  /** Must equal the theme's directory name, e.g. '00-base'. */
  id: string;
  /** Human name, shown nowhere on the site; used by the vote tooling. */
  name: string;
  layout: {
    home: (typeof MANIFEST_ENUMS)['layout.home'][number];
    crate: (typeof MANIFEST_ENUMS)['layout.crate'][number];
    /** View shown first on /crates.html. The cards/table switch itself is always rendered by the socle (CDC R9). */
    searchDefault: (typeof MANIFEST_ENUMS)['layout.searchDefault'][number];
  };
  hero: (typeof MANIFEST_ENUMS)['hero'][number];
  crateName: (typeof MANIFEST_ENUMS)['crateName'][number];
  readme: (typeof MANIFEST_ENUMS)['readme'][number];
  /** The full list shown on the README page itself (CDC C23-C25). Only `false` is rendered by the socle so far (lot B1). */
  inlineOnReadme: { versions: false; dependencies: false; dependents: false };
  /** OPTIONNEL elements of the CDC the theme takes or leaves (exactly these keys, booleans). `latestUpdates`: the A15 block on the
   * home page; when on, the A8 list shows the new crates only (CDC A8). */
  optional: { latestUpdates: boolean };
  /** Exactly the four keys; null = empty zone. */
  zones: Record<ZoneKey, ZoneRef>;
}

const TOP_KEYS = ['id', 'name', 'layout', 'hero', 'crateName', 'readme', 'inlineOnReadme', 'optional', 'zones'];
const LAYOUT_KEYS = ['home', 'crate', 'searchDefault'];
const INLINE_KEYS = ['versions', 'dependencies', 'dependents'];
const OPTIONAL_KEYS = ['latestUpdates'];
/** The component of `hero: 'light'` (src/themes/<id>/zones/Hero.astro): zones/ holds the free zones and this one. */
const HERO_FILE = 'Hero';
const ID_RE = /^\d\d-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ZONE_RE = /^[A-Z][A-Za-z0-9]*$/;

const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);

function keys(where: string, v: unknown, expected: string[], errors: string[]): v is Record<string, any> {
  if (!isObj(v)) {
    errors.push(`${where}: must be an object`);
    return false;
  }
  for (const k of Object.keys(v)) if (!expected.includes(k)) errors.push(`${where}: unknown key "${k}" (allowed: ${expected.join(', ')})`);
  for (const k of expected) if (!(k in v)) errors.push(`${where}: missing key "${k}"`);
  return true;
}

function oneOf(where: string, v: unknown, allowed: readonly string[], errors: string[]) {
  if (!allowed.includes(v as string)) errors.push(`${where}: ${JSON.stringify(v)} is not one of ${allowed.map((a) => JSON.stringify(a)).join(' | ')}`);
}

/** Every problem of `raw` as a manifest for the theme directory `dirId`; empty = valid. `zoneFiles`: the component base names
 * present in the theme's zones/ directory, when the caller can list them (a zone naming a missing file is then an error). */
export function manifestErrors(raw: unknown, dirId: string, zoneFiles?: readonly string[]): string[] {
  const errors: string[] = [];
  if (!keys('manifest', raw, TOP_KEYS, errors)) return errors;
  const m = raw;
  if (typeof m.id !== 'string' || !ID_RE.test(m.id)) errors.push(`id: ${JSON.stringify(m.id)} must look like "NN-slug"`);
  else if (m.id !== dirId) errors.push(`id: "${m.id}" differs from the theme directory "${dirId}"`);
  if (typeof m.name !== 'string' || m.name.trim() === '') errors.push('name: must be a non-empty string');
  if (keys('layout', m.layout, LAYOUT_KEYS, errors)) {
    for (const k of LAYOUT_KEYS) if (k in m.layout) oneOf(`layout.${k}`, m.layout[k], MANIFEST_ENUMS[`layout.${k}` as keyof typeof MANIFEST_ENUMS], errors);
  }
  for (const k of ['hero', 'crateName', 'readme'] as const) if (k in m) oneOf(k, m[k], MANIFEST_ENUMS[k], errors);
  if (m.hero === 'light' && zoneFiles && !zoneFiles.includes(HERO_FILE)) errors.push(`hero: "light" needs src/themes/${dirId}/zones/${HERO_FILE}.astro`);
  if (keys('inlineOnReadme', m.inlineOnReadme, INLINE_KEYS, errors)) {
    for (const k of INLINE_KEYS) {
      const v = m.inlineOnReadme[k];
      if (typeof v !== 'boolean') errors.push(`inlineOnReadme.${k}: must be a boolean`);
      else if (v) errors.push(`inlineOnReadme.${k}: true is not rendered by the socle yet (lot B1); use false`);
    }
  }
  if (keys('optional', m.optional, OPTIONAL_KEYS, errors)) {
    for (const k of OPTIONAL_KEYS) if (k in m.optional && typeof m.optional[k] !== 'boolean') errors.push(`optional.${k}: must be a boolean`);
  }
  if (keys('zones', m.zones, [...ZONE_KEYS], errors)) {
    for (const k of ZONE_KEYS) {
      const v = m.zones[k];
      if (v === null || v === undefined) continue;
      if (typeof v !== 'string' || !ZONE_RE.test(v)) errors.push(`zones["${k}"]: ${JSON.stringify(v)} must be null or a component base name such as "HomeFree"`);
      else if (zoneFiles && !zoneFiles.includes(v)) errors.push(`zones["${k}"]: src/themes/${dirId}/zones/${v}.astro does not exist`);
    }
    if (m.zones['crate.versions.free'] && m.zones['crate.readme.after']) {
      errors.push('zones: C28 is ONE zone; fill "crate.versions.free" or "crate.readme.after", not both');
    }
  }
  return errors;
}

/** Throws one Error listing every problem; returns the manifest typed. */
export function validateManifest(raw: unknown, dirId: string, zoneFiles?: readonly string[]): ThemeManifest {
  const errors = manifestErrors(raw, dirId, zoneFiles);
  if (errors.length > 0) {
    throw new Error(`[theme] invalid manifest src/themes/${dirId}/theme.ts (${errors.length} problem${errors.length > 1 ? 's' : ''}):\n  - ${errors.join('\n  - ')}`);
  }
  return raw as unknown as ThemeManifest;
}

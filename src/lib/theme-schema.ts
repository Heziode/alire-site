// Theme manifest: the type and its validator (docs/themes.md). Pure data, no import: astro.config.mjs validates the selected theme's
// manifest before the build starts (an invalid one fails the build with every problem listed), src/lib/theme.ts validates it again
// where the pages read it, and tests/unit/theme-schema.test.mts covers the rules.
//
// What a theme can NOT do through its manifest (CDC §0, ARCHITECTURE-THEMES §3): remove the cards/table switch of the crates page
// (`searchDefault` only picks the view shown first), add a free zone other than the three of the CDC (A14 home, R18 search, C28 crate),
// or disable a mandatory element: the mandatory elements are rendered by the socle and have no key here at all.

/** The blocks of the home page a theme can order and drop (`layout.home.sections`). `free` is the A14 zone `home.free`. */
export const HOME_BLOCKS = ['stats', 'facets', 'newCrates', 'collections', 'latestUpdates', 'free', 'mostUsedTags', 'mostUsedCrates'] as const;
export type HomeBlock = (typeof HOME_BLOCKS)[number];

/** Every accepted value of every enumerated key. Values the socle does not render are refused (they would be silently ignored). */
export const MANIFEST_ENUMS = {
  'layout.home.hero': ['centered', 'split'],
  /** B3-5: the h1 of the home page. 'wordmark' = "alire" (the site as it was); 'tagline' = "The registry of Ada and SPARK crates". */
  'layout.home.title': ['wordmark', 'tagline'],
  /** B3-6: the latestUpdates block. 'block' = full width (the site as it was); 'grid' = a cell of the list grid (compact variant). */
  'layout.home.latestUpdates': ['block', 'grid'],
  /** B3-10: the list blocks of the home page. 'plain' = as they were; 'panel' = each bordered, with a tinted head, rows ruled. */
  'layout.home.blockStyle': ['plain', 'panel'],
  /** B3-11: the install block of a crate page. 'plain' = the card as it was; 'band' = a full band in --primary (AA with --primary-foreground). */
  'layout.crate.install': ['plain', 'band'],
  'layout.crate.facts': ['right', 'top'],
  'layout.searchDefault': ['cards', 'table'],
  'search.cardMeta': ['dependents'],
  hero: ['none', 'light'],
  crateName: ['text'],
  readme: ['card'],
} as const;

/** The free zones (CDC §0): A14 `home.free`, R18 `search.filters.free`, C28 at ONE of `crate.versions.free` / `crate.readme.after`. */
export const ZONE_KEYS = ['home.free', 'search.filters.free', 'crate.versions.free', 'crate.readme.after'] as const;
export type ZoneKey = (typeof ZONE_KEYS)[number];
/** A zone value: the base name of a component in src/themes/<id>/zones/ (`'HomeFree'` = zones/HomeFree.astro), or null (empty). */
export type ZoneRef = string | null;

/** Components of src/themes/<id>/zones/ that REPLACE a socle component (they are not free zones and have no manifest key): `HomeAside`
 * (the figures panel of `layout.home.hero: 'split'`), `Wordmark` (the header visual; the home link and its name stay in the socle). */
export const SLOT_FILES = ['HomeAside', 'Wordmark'] as const;
/** Budget of zones/Wordmark.astro (B2-5): the wordmark is a header graphic, not a page. */
export const WORDMARK_MAX_BYTES = 10 * 1024;

/** Contract of zones/Wordmark.astro (B2-5, review P2): inline markup only. The component may not reference any file or URL (no
 * frontmatter import, no src/href/srcset/data attribute, no url(), no @import, no external URL, no script or link, no image element),
 * so its own size is the size of everything it draws. The SVG namespace is the only URL accepted. Returns every problem; empty = valid. */
export function wordmarkErrors(source: string): string[] {
  const errors: string[] = [];
  const bytes = new TextEncoder().encode(source).length;
  if (bytes > WORDMARK_MAX_BYTES) errors.push(`${bytes} bytes, over the ${WORDMARK_MAX_BYTES}-byte budget`);
  const markup = source.replace(/xmlns\s*=\s*(["'])http:\/\/www\.w3\.org\/2000\/svg\1/g, '');
  const rules: [RegExp, string][] = [
    [/(^|\n)\s*---/, 'a frontmatter (---): the wordmark is static markup'],
    [/\{/, 'an expression {…}: the wordmark is static markup'],
    [/\bimport\b/, 'an import, static or dynamic: the wordmark references no file'],
    [/\bfetch\s*\(/, 'a fetch(): the wordmark references no URL'],
    [/<(img|image|picture|source|video|audio|object|embed|iframe|script|link|style)\b/i, 'an element that loads a resource (inline SVG text and shapes only)'],
    [/\b(src|srcset|href|poster|data)\s*=/i, 'a src/href/srcset/data attribute (no referenced file)'],
    [/url\s*\(|@import/i, 'a url() or @import (no referenced file)'],
    [/https?:\/\/|(["'(=]\s*)\/\/\S/i, 'an external URL'],
    [/\son[a-z]+\s*=/i, 'an event handler attribute'],
  ];
  for (const [re, what] of rules) if (re.test(markup)) errors.push(`refers to ${what}`);
  return errors;
}

export interface ThemeManifest {
  /** Must equal the theme's directory name, e.g. '00-base'. */
  id: string;
  /** Human name, shown nowhere on the site; used by the vote tooling. */
  name: string;
  layout: {
    home: {
      /** 'centered': title, search and install line in the middle (the site as it was). 'split': the same on the left, the figures panel
       * (zones/HomeAside.astro, or the socle's default table) on the right. */
      hero: (typeof MANIFEST_ENUMS)['layout.home.hero'][number];
      /** The blocks after the hero, in this order; a block absent from the list is not rendered. */
      sections: HomeBlock[];
      /** Columns of the grid of the list blocks (newCrates, collections, mostUsedTags, mostUsedCrates): 1 to 3. */
      columns: 1 | 2 | 3;
      /** The h1 of the home page (B3-5): 'wordmark' = "alire" with the accessible name of the site (the site as it was); 'tagline' = the
       * socle's English tagline "The registry of Ada and SPARK crates". The text is the socle's: a theme only picks one of the two. */
      title: (typeof MANIFEST_ENUMS)['layout.home.title'][number];
      /** B3-6: 'block' = the latestUpdates block is full width (00-base); 'grid' = it shares the grid of the list blocks next to it, as one
       * compact cell. Only meaningful when `latestUpdates` is in `sections` and `optional.latestUpdates` is on. */
      latestUpdates: (typeof MANIFEST_ENUMS)['layout.home.latestUpdates'][number];
      /** B3-10: 'plain' = the blocks as they were (00-base); 'panel' = newCrates, mostUsedTags, mostUsedCrates, latestUpdates and free each in
       * a bordered panel with a tinted head and ruled rows (CSS only, the blocks' markup is unchanged). */
      blockStyle: (typeof MANIFEST_ENUMS)['layout.home.blockStyle'][number];
    };
    crate: {
      /** 'right': the facts aside on the right from lg (the site as it was). 'top': facts as a band above the README, the install block
       * directly under the title. */
      facts: (typeof MANIFEST_ENUMS)['layout.crate.facts'][number];
      /** B3-11: 'plain' = the install card as it was; 'band' = the install block as a full band in the primary colour, emphasised. */
      install: (typeof MANIFEST_ENUMS)['layout.crate.install'][number];
    };
    /** View shown first on /crates.html. The cards/table switch itself is always rendered by the socle (CDC R9). */
    searchDefault: (typeof MANIFEST_ENUMS)['layout.searchDefault'][number];
  };
  search: {
    /** Extra data on each card or row of /crates.html (none by default): `dependents` = the number of direct dependents, as `data-meta`. */
    cardMeta: (typeof MANIFEST_ENUMS)['search.cardMeta'][number][];
  };
  hero: (typeof MANIFEST_ENUMS)['hero'][number];
  crateName: (typeof MANIFEST_ENUMS)['crateName'][number];
  readme: (typeof MANIFEST_ENUMS)['readme'][number];
  /** true = the full list is shown on the README page itself and its sub-page does not exist (CDC C23-C25). */
  inlineOnReadme: { versions: boolean; dependencies: boolean; dependents: boolean };
  /** OPTIONNEL elements of the CDC the theme takes or leaves (exactly these keys, booleans). `latestUpdates`: the A15 block on the
   * home page; when on, the A8 list shows the new crates only (CDC A8). */
  optional: { latestUpdates: boolean };
  /** Exactly the four keys; null = empty zone. */
  zones: Record<ZoneKey, ZoneRef>;
  /** OPTIONAL (absent = the socle's probes). The template the incremental gate (scripts/check-incremental.mjs, scenario e) edits: a theme
   * that renders its own crate facts names that component here, and the gate proves the edit reaches the pages. Path under src/, `.astro`. */
  probe?: { facts: string };
  /** OPTIONAL (absent = only tokens.css may hold values, as in every theme). The declaration tools/lint-theme-values.mjs reads (`npm run
   * lint:theme`): `tokenSources` are the files of the theme that ARE its token definitions, named one by one (`themes.ts`, `baked.css`,
   * `alire/02-catalogue.ts`), where a literal may sit inside the value of a custom-property declaration only; `devOnly` are the folders
   * that are not part of the look (`lab`) and are not linted. */
  lint?: { tokenSources: string[]; devOnly: string[] };
}

const TOP_KEYS = ['id', 'name', 'layout', 'search', 'hero', 'crateName', 'readme', 'inlineOnReadme', 'optional', 'zones'];
/** Top-level keys a manifest may leave out. */
const TOP_OPTIONAL = ['probe', 'lint'];
/** The probe template a theme may name (the path shape only: the gate checks that the file exists and carries the anchor). */
const PROBE_FACTS_RE = /^src\/[A-Za-z0-9_./-]+\.astro$/;
/** A token source (review R8b P1): ONE file of the theme, named explicitly: `themes.ts`, `alire/02-catalogue.ts`, `baked.css`. At most two
 * folders deep, a .ts or .css extension; no glob, no `..`, no absolute path, no folder (no extension). */
const LINT_SOURCE_RE = /^(?:[A-Za-z0-9_-]+\/){0,2}[A-Za-z0-9_-]+\.(?:ts|css)$/;
/** A dev-only folder of the theme (`lab`, `lab/sub`): a folder name only, at most two levels, never `.`, the theme or a parent. */
const LINT_DIR_RE = /^(?:[A-Za-z0-9_-]+\/){0,2}[A-Za-z0-9_-]+$/;
/** Files that may never be token sources: the manifest and the theme's own tokens (already excluded by the lint). */
const LINT_NEVER_SOURCE = ['theme.ts', 'tokens.css'];

/** Every problem of a theme's `lint` declaration (lot R8b review P1), empty = valid. Shape and scope only; the lint also checks that each
 * named file or folder exists. Over-broad declarations are refused: a glob (`*`, `**`), a folder as a token source, the theme itself
 * (`.`, empty), a path outside the theme (`..`, absolute), a dev-only folder that holds a token source. */
export function lintDeclarationErrors(lint: unknown): string[] {
  const errors: string[] = [];
  if (!keys('lint', lint, ['tokenSources', 'devOnly'], errors)) return errors;
  const l = lint as { tokenSources: unknown; devOnly: unknown };
  if (!Array.isArray(l.tokenSources)) errors.push('lint.tokenSources: must be a list of file names (empty = none)');
  else {
    const seen = new Set<unknown>();
    for (const s of l.tokenSources) {
      if (typeof s !== 'string' || !LINT_SOURCE_RE.test(s)) errors.push(`lint.tokenSources[]: ${JSON.stringify(s)} must be one file of the theme, named (e.g. "alire/02-catalogue.ts"): no glob, no folder, no "..", no path outside the theme`);
      else if (LINT_NEVER_SOURCE.includes(s)) errors.push(`lint.tokenSources[]: ${JSON.stringify(s)} can never be a token source`);
      if (seen.has(s)) errors.push(`lint.tokenSources[]: ${JSON.stringify(s)} listed twice`);
      seen.add(s);
    }
  }
  if (!Array.isArray(l.devOnly)) errors.push('lint.devOnly: must be a list of folder names (empty = none)');
  else {
    for (const d of l.devOnly) {
      if (typeof d !== 'string' || !LINT_DIR_RE.test(d)) errors.push(`lint.devOnly[]: ${JSON.stringify(d)} must be a folder of the theme (e.g. "lab"): no glob, no ".", no "..", no file`);
      else if (Array.isArray(l.tokenSources) && l.tokenSources.some((s) => typeof s === 'string' && s.startsWith(`${d}/`))) {
        errors.push(`lint.devOnly[]: ${JSON.stringify(d)} holds a token source: a dev-only folder cannot be a token source`);
      }
    }
  }
  return errors;
}
const LAYOUT_KEYS = ['home', 'crate', 'searchDefault'];
const HOME_KEYS = ['hero', 'sections', 'columns', 'title', 'latestUpdates', 'blockStyle'];
const CRATE_KEYS = ['facts', 'install'];
const SEARCH_KEYS = ['cardMeta'];
const INLINE_KEYS = ['versions', 'dependencies', 'dependents'];
const OPTIONAL_KEYS = ['latestUpdates'];
/** The component of `hero: 'light'` (src/themes/<id>/zones/Hero.astro): zones/ holds the free zones and this one. */
const HERO_FILE = 'Hero';
const ID_RE = /^\d\d-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ZONE_RE = /^[A-Z][A-Za-z0-9]*$/;

const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);

function keys(where: string, v: unknown, expected: readonly string[], errors: string[], optional: readonly string[] = []): v is Record<string, any> {
  if (!isObj(v)) {
    errors.push(`${where}: must be an object`);
    return false;
  }
  for (const k of Object.keys(v)) if (!expected.includes(k)) errors.push(`${where}: unknown key "${k}" (allowed: ${expected.join(', ')})`);
  for (const k of expected) if (!optional.includes(k) && !(k in v)) errors.push(`${where}: missing key "${k}"`);
  return true;
}

function oneOf(where: string, v: unknown, allowed: readonly unknown[], errors: string[]) {
  if (!allowed.includes(v)) errors.push(`${where}: ${JSON.stringify(v)} is not one of ${allowed.map((a) => JSON.stringify(a)).join(' | ')}`);
}

/** Every problem of `raw` as a manifest for the theme directory `dirId`; empty = valid. `zoneFiles`: the component base names
 * present in the theme's zones/ directory, when the caller can list them (a zone naming a missing file is then an error). */
export function manifestErrors(raw: unknown, dirId: string, zoneFiles?: readonly string[]): string[] {
  const errors: string[] = [];
  if (!keys('manifest', raw, [...TOP_KEYS, ...TOP_OPTIONAL], errors, TOP_OPTIONAL)) return errors;
  const m = raw;
  if ('probe' in m) {
    if (keys('probe', m.probe, ['facts'], errors)) {
      if (typeof m.probe.facts !== 'string' || !PROBE_FACTS_RE.test(m.probe.facts) || m.probe.facts.includes('..')) {
        errors.push(`probe.facts: ${JSON.stringify(m.probe.facts)} must be a path under src/ ending in .astro`);
      }
    }
  }
  if ('lint' in m) errors.push(...lintDeclarationErrors(m.lint));
  if (typeof m.id !== 'string' || !ID_RE.test(m.id)) errors.push(`id: ${JSON.stringify(m.id)} must look like "NN-slug"`);
  else if (m.id !== dirId) errors.push(`id: "${m.id}" differs from the theme directory "${dirId}"`);
  if (typeof m.name !== 'string' || m.name.trim() === '') errors.push('name: must be a non-empty string');
  if (keys('layout', m.layout, LAYOUT_KEYS, errors)) {
    const l = m.layout;
    if (keys('layout.home', l.home, HOME_KEYS, errors)) {
      oneOf('layout.home.hero', l.home.hero, MANIFEST_ENUMS['layout.home.hero'], errors);
      if (!Array.isArray(l.home.sections)) errors.push('layout.home.sections: must be a list of block ids');
      else {
        for (const s of l.home.sections) oneOf('layout.home.sections[]', s, HOME_BLOCKS, errors);
        const seen = new Set<unknown>();
        for (const s of l.home.sections) {
          if (seen.has(s)) errors.push(`layout.home.sections: "${String(s)}" listed twice`);
          seen.add(s);
        }
      }
      oneOf('layout.home.columns', l.home.columns, [1, 2, 3], errors);
      oneOf('layout.home.title', l.home.title, MANIFEST_ENUMS['layout.home.title'], errors);
      oneOf('layout.home.latestUpdates', l.home.latestUpdates, MANIFEST_ENUMS['layout.home.latestUpdates'], errors);
      oneOf('layout.home.blockStyle', l.home.blockStyle, MANIFEST_ENUMS['layout.home.blockStyle'], errors);
    }
    if (keys('layout.crate', l.crate, CRATE_KEYS, errors)) {
      oneOf('layout.crate.facts', l.crate.facts, MANIFEST_ENUMS['layout.crate.facts'], errors);
      oneOf('layout.crate.install', l.crate.install, MANIFEST_ENUMS['layout.crate.install'], errors);
    }
    oneOf('layout.searchDefault', l.searchDefault, MANIFEST_ENUMS['layout.searchDefault'], errors);
  }
  if (keys('search', m.search, SEARCH_KEYS, errors)) {
    if (!Array.isArray(m.search.cardMeta)) errors.push('search.cardMeta: must be a list (empty = none)');
    else for (const v of m.search.cardMeta) oneOf('search.cardMeta[]', v, MANIFEST_ENUMS['search.cardMeta'], errors);
  }
  for (const k of ['hero', 'crateName', 'readme'] as const) if (k in m) oneOf(k, m[k], MANIFEST_ENUMS[k], errors);
  if (m.hero === 'light' && zoneFiles && !zoneFiles.includes(HERO_FILE)) errors.push(`hero: "light" needs src/themes/${dirId}/zones/${HERO_FILE}.astro`);
  if (keys('inlineOnReadme', m.inlineOnReadme, INLINE_KEYS, errors)) {
    for (const k of INLINE_KEYS) {
      const v = m.inlineOnReadme[k];
      if (typeof v !== 'boolean') errors.push(`inlineOnReadme.${k}: must be a boolean`);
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

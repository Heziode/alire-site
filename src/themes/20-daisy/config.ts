// Theme 20 · daisyUI lab: the PRODUCTION choice of the theme. A build without the lab renders exactly this: the colours of `theme`
// (baked into baked.css by `node src/themes/20-daisy/bake.mjs`) and the layout of `layout` (the <html> attributes and the variants the
// pages render). The lab starts from it and its Export tab prints a replacement for this object.
import type { ThemeChoice } from './theme-css.ts';
import type { LayoutConfig } from './layout.ts';
import p02 from './presets/02-catalogue.json' with { type: 'json' };
import p03 from './presets/03-halftone.json' with { type: 'json' };
import p04 from './presets/04-synthese.json' with { type: 'json' };
import p05 from './presets/05-brutalisme.json' with { type: 'json' };
import p06 from './presets/06-arrondi.json' with { type: 'json' };
import p07 from './presets/07-retro.json' with { type: 'json' };
import p09 from './presets/09-cartographie.json' with { type: 'json' };
import p10 from './presets/10-manuel.json' with { type: 'json' };

export interface DaisyConfig { theme: ThemeChoice; layout: LayoutConfig }

/** A family's preset (presets/NN-slug.json): the reference look of the family, its daisyUI themes and its layout keys. */
export interface FamilyPreset { label: string; theme: ThemeChoice; layout: LayoutConfig }
export const PRESETS: Record<string, FamilyPreset> = {
  '02-catalogue': p02, '03-halftone': p03, '04-synthese': p04, '05-brutalisme': p05,
  '06-arrondi': p06, '07-retro': p07, '09-cartographie': p09, '10-manuel': p10,
};

/** The family of a build: the constant astro.config.mjs defines from ALIRE_FAMILY (docs/themes.md, "Building one family site"). Without
 * the definition (a process that did not define it, e.g. the lab's dev server) the default family: 05-brutalisme, config.ts's own choice. */
declare const __ALIRE_FAMILY__: string | undefined;
export const FAMILY: string = typeof __ALIRE_FAMILY__ === 'string' ? __ALIRE_FAMILY__ : '05-brutalisme';

const base: DaisyConfig = {
  theme: { light: 'alire-brutalisme', dark: 'alire-brutalisme-dark', overrides: {} },
  // the layout of the 05 Brutalisme family, the same values as presets/05-brutalisme.json (production wears the brutalisme colours, so it
  // takes that family's layout too: crate facts as a ruled table above the tabs, the install in the README rail, etc.)
  layout: {
    values: {
      brand: 'text', width: 'wide', navPhone: 'wrap', navbar: 'bordered', density: 'normal', cards: 'border', footer: 'simple',
      'home.hero': 'split', 'home.heroAside': 'quickstart', 'home.heroBg': 'none', 'home.heroBleed': 'off', 'home.title': 'tagline',
      'home.stats': 'tiles', 'home.figureArrows': 'off', 'home.searchLabel': 'on', 'home.heroTags': 'sentence',
      'home.statsHead': 'title', 'home.tags': 'chips', 'home.columns': '2', 'home.pairRatio': '7-5', 'home.lists': 'rows',
      'crate.cols': '2', 'crate.mobile': 'main-first', 'crate.facts': 'grid', 'crate.installAt': 'aside', 'crate.header': 'split',
      'crate.headBleed': 'off', 'crate.tabs': 'border', 'crate.tabsJoin': 'on', 'crate.install': 'card', 'crate.people': 'rail',
      'crate.railTabs': 'readme', 'crate.aside': 'normal', 'crate.sticky': 'off', 'crate.readme': 'card',
      'list.cardCols': '2', 'list.azIndex': 'off',
    },
    sections: [
      { id: 'stats', on: true, full: true },
      { id: 'perYear', on: true, full: false },
      { id: 'mostUsedCrates', on: true, full: false },
      { id: 'newCrates', on: true, full: false },
      { id: 'latestUpdates', on: true, full: false },
      { id: 'mostUsedTags', on: true, full: true },
      { id: 'quickstart', on: false, full: false },
      { id: 'collections', on: false, full: false },
      { id: 'letters', on: false, full: false },
    ],
  },
};
/** The production choice of a family: its preset's themes, and its layout keys over the base layout above (the preset's sections). */
export function configFor(family: string): DaisyConfig {
  const preset = PRESETS[family];
  if (!preset) throw new Error(`[theme 20] no preset for the family "${family}" (presets/: ${Object.keys(PRESETS).join(', ')})`);
  return {
    theme: preset.theme,
    layout: { values: { ...base.layout.values, ...preset.layout.values }, sections: preset.layout.sections ?? base.layout.sections },
  };
}

const config: DaisyConfig = configFor(FAMILY);
export default config;

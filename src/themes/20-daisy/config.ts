// Theme 20 · daisyUI lab: the PRODUCTION choice of the theme. A build without the lab renders exactly this: the colours of `theme`
// (baked into baked.css by `node src/themes/20-daisy/bake.mjs`) and the layout of `layout` (the <html> attributes and the variants the
// pages render). The lab starts from it and its Export tab prints a replacement for this object.
import type { ThemeChoice } from './theme-css.ts';
import type { LayoutConfig } from './layout.ts';

export interface DaisyConfig { theme: ThemeChoice; layout: LayoutConfig }

const config: DaisyConfig = {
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
export default config;

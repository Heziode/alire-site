// Theme 20 · daisyUI lab: the PRODUCTION choice of the theme. A build without the lab renders exactly this: the colours of `theme`
// (baked into baked.css by `node src/themes/20-daisy/bake.mjs`) and the layout of `layout` (the <html> attributes and the variants the
// pages render). The lab starts from it and its Export tab prints a replacement for this object.
import type { ThemeChoice } from './theme-css.ts';
import type { LayoutConfig } from './layout.ts';

export interface DaisyConfig { theme: ThemeChoice; layout: LayoutConfig }

const config: DaisyConfig = {
  theme: { light: 'alire-brutalisme', dark: 'alire-brutalisme-dark', overrides: {} },
  layout: {
    values: {
      width: 'wide', navbar: 'bordered', density: 'normal', cards: 'border', footer: 'simple',
      'home.hero': 'split', 'home.heroAside': 'quickstart', 'home.heroBg': 'none', 'home.title': 'tagline', 'home.stats': 'stats',
      'home.columns': '2', 'home.lists': 'rows',
      'crate.cols': '2', 'crate.facts': 'aside', 'crate.header': 'split', 'crate.tabs': 'lift', 'crate.install': 'mockup',
      'crate.aside': 'normal', 'crate.sticky': 'on', 'crate.readme': 'card',
    },
    sections: [
      { id: 'stats', on: true, full: true },
      { id: 'mostUsedCrates', on: true, full: false },
      { id: 'perYear', on: true, full: false },
      { id: 'newCrates', on: true, full: false },
      { id: 'latestUpdates', on: true, full: false },
      { id: 'mostUsedTags', on: true, full: true },
      { id: 'quickstart', on: false, full: false },
      { id: 'collections', on: false, full: false },
    ],
  },
};
export default config;

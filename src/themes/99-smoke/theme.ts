// Smoke theme: proves the mechanism (docs/themes.md) with other colours, another font and one filled free zone. A test fixture,
// never submitted to the vote. Build: ALIRE_THEME=99-smoke npm run build.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '99-smoke',
  name: 'Smoke test (not for the vote)',
  layout: {
    // Every B2 hook on: split hero with its own figures panel, the blocks in another order without collections or facets, 3 columns,
    // facts on top of the README (zones/HomeAside.astro, zones/Wordmark.astro, tokens.css are the theme's own).
    home: { hero: 'split', sections: ['newCrates', 'stats', 'mostUsedTags', 'mostUsedCrates', 'free'], columns: 3, title: 'tagline', latestUpdates: 'block', blockStyle: 'panel' },
    crate: { facts: 'top', install: 'band' },
    searchDefault: 'table',
  },
  search: { cardMeta: ['dependents'] },
  hero: 'light',
  crateName: 'text',
  readme: 'card',
  inlineOnReadme: { versions: false, dependencies: false, dependents: false },
  optional: { latestUpdates: false },
  zones: { 'home.free': 'HomeFree', 'search.filters.free': 'SearchFree', 'crate.versions.free': null, 'crate.readme.after': null },
};
export default manifest;

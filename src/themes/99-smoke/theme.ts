// Smoke theme: proves the mechanism (docs/themes.md) with other colours, another font and one filled free zone. A test fixture,
// never submitted to the vote. Build: ALIRE_THEME=99-smoke npm run build.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '99-smoke',
  name: 'Smoke test (not for the vote)',
  layout: {
    home: { hero: 'centered', sections: ['stats', 'facets', 'newCrates', 'collections', 'latestUpdates', 'free'], columns: 2 },
    crate: { facts: 'right' },
    searchDefault: 'table',
  },
  search: { cardMeta: [] },
  hero: 'light',
  crateName: 'text',
  readme: 'card',
  inlineOnReadme: { versions: false, dependencies: false, dependents: false },
  optional: { latestUpdates: false },
  zones: { 'home.free': 'HomeFree', 'search.filters.free': 'SearchFree', 'crate.versions.free': null, 'crate.readme.after': null },
};
export default manifest;

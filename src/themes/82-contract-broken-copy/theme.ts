// Negative fixture of the theme contract (lot SB, CDC C39): a theme whose crate page keeps the old behaviour, Copy hidden without the
// Clipboard API (pages/Crate.astro). Only the contract test C39 must FAIL on it: ALIRE_THEME=82-contract-broken-copy ALIRE_DEMO=1.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '82-contract-broken-copy',
  name: 'Copy-over-http contract negative fixture (not for the vote)',
  layout: {
    home: { hero: 'centered', sections: ['stats', 'facets', 'newCrates', 'collections', 'latestUpdates', 'free'], columns: 2, title: 'wordmark', latestUpdates: 'block', blockStyle: 'plain' },
    crate: { facts: 'right', install: 'plain' },
    searchDefault: 'cards',
  },
  search: { cardMeta: [] },
  hero: 'none',
  crateName: 'text',
  readme: 'card',
  inlineOnReadme: { versions: false, dependencies: false, dependents: false },
  optional: { latestUpdates: true },
  zones: { 'home.free': null, 'search.filters.free': null, 'crate.versions.free': null, 'crate.readme.after': null },
};
export default manifest;

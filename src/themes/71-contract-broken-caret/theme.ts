// Negative fixture of the theme contract (lot G1): the 00-base tokens and a search-box mirror whose letter-spacing differs from the
// input's (tokens.css): the coloured text drifts from the caret. Only the contract test "C34 (G1)" must FAIL on it.
// ALIRE_THEME=71-contract-broken-caret ALIRE_DEMO=1. Never submitted, never built for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '71-contract-broken-caret',
  name: 'Search caret contract negative fixture (not for the vote)',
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

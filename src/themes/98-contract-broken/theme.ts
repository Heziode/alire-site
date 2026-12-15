// Negative fixture of the theme contract (lot B5-4): a theme whose home template omits the mandatory search (A2). The contract spec must
// FAIL on it: tests/e2e/theme-contract.spec.ts, run against `ALIRE_THEME=98-contract-broken`. Never submitted, never built for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '98-contract-broken',
  name: 'Contract negative fixture (not for the vote)',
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

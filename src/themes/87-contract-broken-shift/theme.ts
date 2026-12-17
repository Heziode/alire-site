// Negative fixture (lot F1-8 d): the socle's list page, plus a block that appears ABOVE the results after the page has loaded, without any
// input: a layout shift. The theme contract must FAIL on "F1 d" (tests/e2e/theme-contract.spec.ts, `ALIRE_THEME=87-contract-broken-shift`).
// Never submitted, never built for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '87-contract-broken-shift',
  name: 'Contract negative fixture, layout shift of the list (not for the vote)',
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

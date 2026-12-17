// Negative fixture (lot F1-8 d, review r1 F3): the socle's list page, plus a block that appears above the results after the page has
// loaded and goes away again, without any input. The first result ends where it started (same place, same width), but the page jumped
// twice: the theme contract must FAIL on the CLS assertion of "C35" only (tests/e2e/theme-contract.spec.ts,
// `ALIRE_THEME=86-contract-broken-cls`). 87-contract-broken-shift covers the place/width assertion. Never submitted, never built for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '86-contract-broken-cls',
  name: 'Contract negative fixture, layout shift that undoes itself (not for the vote)',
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

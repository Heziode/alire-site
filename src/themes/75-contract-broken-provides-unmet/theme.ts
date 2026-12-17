// Negative fixture of the theme contract (lot F6, review r1 F1, C42): a theme whose Dependents page (pages/CrateDependents.astro) shows a
// crate whose constraint no provided version meets as plain text, without its link. The contract spec must FAIL on it, on the assertion
// "C42: the unmet crate asis is a link next to its constraint gnat =2019" of the test "C42 Dependents via provides…":
// tests/e2e/theme-contract.spec.ts, run against `ALIRE_THEME=75-contract-broken-provides-unmet`. Never submitted, never built for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '75-contract-broken-provides-unmet',
  name: 'Contract negative fixture, Dependents page with an unmet-constraint crate not linked (not for the vote)',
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

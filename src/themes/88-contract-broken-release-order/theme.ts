// Negative fixture of the theme contract (lot F5, review r1 F3): a theme whose release page shows each changed dependency constraint the
// wrong way round (new -> old). The contract spec must FAIL on it (test "C30 the release page shows the changes since the previous
// release…", its direction check): tests/e2e/theme-contract.spec.ts, run against `ALIRE_THEME=88-contract-broken-release-order`. Never
// submitted, never built for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '88-contract-broken-release-order',
  name: 'Contract negative fixture, release changes reversed (not for the vote)',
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

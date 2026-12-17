// Negative fixture of the theme contract (lot F5): a theme whose release page ignores the comparison with the previous release (every
// release reads as a first release). The contract spec must FAIL on it (test "C30 the release page shows the changes since the previous
// release…"): tests/e2e/theme-contract.spec.ts, run against `ALIRE_THEME=91-contract-broken-release`. Never submitted, never built for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '91-contract-broken-release',
  name: 'Contract negative fixture, release page without its changes (not for the vote)',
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

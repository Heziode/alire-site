// Negative fixture of the theme contract (lot F3): a theme whose Licenses tab shows the tree WITHOUT the notice (declared, not verified, not
// legal advice; indicative resolution). The contract spec must FAIL on it (test "C31 Licenses tab (termicap): the notice ABOVE the tree…"):
// tests/e2e/theme-contract.spec.ts, run against `ALIRE_THEME=90-contract-broken-licenses ALIRE_DEMO=1`. Never submitted, never built for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '90-contract-broken-licenses',
  name: 'Contract negative fixture, license tree without its notice (not for the vote)',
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

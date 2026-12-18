// Negative fixture of the theme contract (lot L, C43): a theme whose Licenses tab shows the tree WITHOUT the alerts and OSADL synthesis.
// The contract spec must FAIL on it ("C43 the Licenses tab: …"): tests/e2e/theme-contract.spec.ts, run against
// `ALIRE_THEME=64-contract-broken-osadl npm run build` (full build: the reference crate ashell is not in the demo set). Not for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '64-contract-broken-osadl',
  name: 'Contract negative fixture, license tree without the OSADL synthesis (not for the vote)',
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

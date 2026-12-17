// Negative fixture of the theme contract (lot F3, review r1 F2): a theme whose Licenses tab is the socle's (notice, summary, statuses) but
// whose tree stops at the direct dependencies, and (review r2 F4) a release page whose tree is reduced to the root. The contract spec must
// FAIL on it (tests "C31 Licenses tab (tzif)" and "C31 release page (termicap|tzif)": "… every node of the WHOLE tree …"): tests/e2e/theme-contract.spec.ts, run against `ALIRE_THEME=81-contract-broken-license-depth ALIRE_DEMO=1`. Never for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '81-contract-broken-license-depth',
  name: 'Contract negative fixture, license tree cut after the direct dependencies (not for the vote)',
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

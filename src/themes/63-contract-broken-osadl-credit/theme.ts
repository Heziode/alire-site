// Negative fixture of the theme contract (lot L, C43): a theme whose OSADL synthesis has NO credit (CC-BY-4.0 link, OSADL source, "work in
// progress", "not legal advice"). The contract spec must FAIL on it ("C43 the Licenses tab: …", the credit assertions):
// tests/e2e/theme-contract.spec.ts, run against `ALIRE_THEME=63-contract-broken-osadl-credit npm run build` (full build). Not for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '63-contract-broken-osadl-credit',
  name: 'Contract negative fixture, OSADL synthesis without its credit (not for the vote)',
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

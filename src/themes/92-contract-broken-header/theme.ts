// Negative fixture of the theme contract (lot B7-1): a theme whose Shell keeps a header search with its button but without suggestions. The
// contract spec must FAIL on it (test "G4 with JS, the header search suggests crates…"): tests/e2e/theme-contract.spec.ts, run against
// `ALIRE_THEME=92-contract-broken-header`. Never submitted, never built for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '92-contract-broken-header',
  name: 'Contract negative fixture, header search without suggestions (not for the vote)',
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

// Negative fixture of the theme contract (lot F2, C32): a theme whose Code page (pages/CrateCode.astro) keeps the crate frame and its tabs
// but drops the code browser (no mount point, no file list). The contract spec must FAIL on it (test "C32 Code: hal has the tab "Code"; its
// page lists the files…"): tests/e2e/theme-contract.spec.ts, run against `ALIRE_THEME=89-contract-broken-code`. Never submitted, never built
// for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '89-contract-broken-code',
  name: 'Contract negative fixture, Code page without the code browser (not for the vote)',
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

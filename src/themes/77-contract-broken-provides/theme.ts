// Negative fixture of the theme contract (lot F6, C42): a theme whose Dependents page (pages/CrateDependents.astro) keeps the crate frame,
// the socle's Used by and Via provides sections, but MIXES the two lists: the direct dependents are also listed under "Via provides". The
// contract spec must FAIL on it, on the assertion "C42: the direct dependent <name> is not listed under Via provides" of the test "C42
// Dependents via provides…": tests/e2e/theme-contract.spec.ts, run against `ALIRE_THEME=77-contract-broken-provides`. Never submitted,
// never built for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '77-contract-broken-provides',
  name: 'Contract negative fixture, Dependents page mixing direct and via-provides dependents (not for the vote)',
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

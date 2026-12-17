// Negative fixture of the theme contract (lot T2, owner rule "no data twice on a page"): a theme whose README page (pages/Crate.astro) is
// the socle's, plus the old summary heading "Used by (N)" above the summary: the number of direct dependents is printed twice (that heading
// and the Dependents tab). The contract spec must FAIL on it, on "T2: tzif direct dependents count 1 printed once" of the test "T2 each fact once…" of
// tests/e2e/theme-contract.spec.ts, run against `ALIRE_THEME=74-contract-broken-dup-count ALIRE_DEMO=1`. Never submitted, never built
// for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '74-contract-broken-dup-count',
  name: 'Contract negative fixture, README page printing the direct dependents count twice (not for the vote)',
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

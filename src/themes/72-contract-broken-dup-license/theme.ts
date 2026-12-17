// Negative fixture of the theme contract (lot T2 review r1 F1, CDC C6 amended 2026-12-17: each fact once on the page): a theme whose README
// page (pages/Crate.astro) is the socle's, plus a line "License: <expression>" as PLAIN TEXT above the summary: the licence is then printed
// twice (that text and the header's links). The contract spec must FAIL on it, on "T2: tzif licence BSD-3-Clause also printed as plain
// text" of the test "T2 each fact once…" of tests/e2e/theme-contract.spec.ts, run against `ALIRE_THEME=72-contract-broken-dup-license
// ALIRE_DEMO=1`. Never submitted, never built for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '72-contract-broken-dup-license',
  name: 'Contract negative fixture, README page printing the licence twice, once as plain text (not for the vote)',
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

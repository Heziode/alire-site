// Negative fixture of the visual check (h) (lot SB): the tokens of 00-base and a home page with four broken states (pages/Home.astro): a
// button whose hover fill covers only its label, a link whose focus is a bottom border (a one-sided ring), a button whose ring its container
// cuts, a link whose ring is 1 px. tests/e2e/theme-visual.spec.ts check (h) must FAIL on each, and on nothing else; (a) to (g) pass.
// ALIRE_THEME=83-visual-broken-states ALIRE_DEMO=1. Never submitted, never built for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '83-visual-broken-states',
  name: 'Hover and focus states check negative fixture (not for the vote)',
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

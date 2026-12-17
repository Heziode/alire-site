// Negative fixture of the theme contract (lot F4, C41): the socle's envelope without the menu entry "Explore". The contract test "C41" must
// FAIL on it, on every page ("C41: the menu has an Explore entry"); everything else passes. Never submitted, never built for the vote.
// Built with `ALIRE_THEME=79-contract-broken-explore-menu ALIRE_DEMO=1 npm run build`.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '79-contract-broken-explore-menu',
  name: 'Contract negative fixture, menu without Explore (not for the vote)',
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

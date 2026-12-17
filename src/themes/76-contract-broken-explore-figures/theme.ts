// Negative fixture of the theme contract (lot F4, review r1 F1): the socle's Explore template given a wrong figure and two wrong target
// rows; every other list is right. "C40 a" must FAIL on those checks only (see pages/Explore.astro). Never submitted, never built for the vote.
// Built with `ALIRE_THEME=76-contract-broken-explore-figures ALIRE_DEMO=1 npm run build`.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '76-contract-broken-explore-figures',
  name: 'Contract negative fixture, Explore figures and target rows wrong (not for the vote)',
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

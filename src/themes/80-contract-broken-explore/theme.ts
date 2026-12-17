// Negative fixture of the theme contract (lot F4, C40): the socle's Explore template given two wrong lists: "Also widely used" repeats the
// first "Start here" crate, and every ready-made search links the topic alone (`#spark`). "C40 a" and "C40 b" must FAIL; the rest passes.
// Built with `ALIRE_THEME=80-contract-broken-explore ALIRE_DEMO=1 npm run build`.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '80-contract-broken-explore',
  name: 'Contract negative fixture, Explore lists wrong (not for the vote)',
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

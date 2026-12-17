// Negative fixture of the visual check (e) (lot SB, review r1 F1): a list item whose only control is a boxed button, and whose hover fill
// covers the button's label only (pages/Home.astro), placed after four correct buttons, so (h), which samples the first four controls of
// a page, does not reach it: (e) must FAIL on it (the fill must cover the whole box of that control), and nothing else fails.
// ALIRE_THEME=78-visual-broken-boxed-item ALIRE_DEMO=1. Never submitted, never built for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '78-visual-broken-boxed-item',
  name: 'Boxed list item hover negative fixture (not for the vote)',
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

// Negative fixture of the visual check (d) (lot B6, review r1, B6-R1-3): the tokens of 00-base (--radius 0.375rem) and a home page with an
// isolated painted button whose corners are square. tests/e2e/theme-visual.spec.ts check (d) must FAIL on it (a square corner is allowed only
// inside a joined group, [data-joined]). ALIRE_THEME=94-visual-broken-radius ALIRE_DEMO=1. Never submitted, never built for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '94-visual-broken-radius',
  name: 'Corner check negative fixture (not for the vote)',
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

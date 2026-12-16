// Negative fixture of the visual checks (lot B6-5): a theme whose home page adds, on purpose, one defect per check a to e (an incomplete
// grid, an inset panel head, a ring on half a search group, a rounded button, a partial hover fill). tests/e2e/theme-visual.spec.ts must
// FAIL on it, each check for its own reason (ALIRE_THEME=95-visual-broken ALIRE_DEMO=1). Never submitted, never built for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '95-visual-broken',
  name: 'Visual checks negative fixture (not for the vote)',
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

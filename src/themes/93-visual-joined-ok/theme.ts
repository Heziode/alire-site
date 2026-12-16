// POSITIVE fixture of the visual check (d) (lot B6, review r3): the tokens of 00-base and, on the home page, a joined group that does not clip
// its children, opened by a transparent field and closed by a painted button whose inner corners are square and outer corners --radius.
// tests/e2e/theme-visual.spec.ts must PASS on it (ALIRE_THEME=93-visual-joined-ok ALIRE_DEMO=1). Never submitted, never built for the vote.
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '93-visual-joined-ok',
  name: 'Corner check positive fixture (not for the vote)',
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

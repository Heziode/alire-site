// Theme 20 · daisyUI lab (study, 2026-12-21): the site on daisyUI 5, with a live theme and layout lab in dev (lab/Lab.svelte). The
// production look is config.ts (colours baked by bake.mjs, layout attributes written by pages/Shell.astro); this manifest only feeds the
// socle pages the theme does not replace (crates list, tags, explore, release, docs).
import type { ThemeManifest } from '../../lib/theme-schema.ts';

const manifest: ThemeManifest = {
  id: '20-daisy',
  name: 'daisyUI lab',
  layout: {
    home: { hero: 'centered', title: 'tagline', sections: ['stats', 'mostUsedCrates', 'newCrates', 'latestUpdates', 'mostUsedTags'], columns: 2, latestUpdates: 'grid', blockStyle: 'panel' },
    crate: { facts: 'right', install: 'plain' },
    searchDefault: 'cards',
  },
  search: { cardMeta: ['dependents'] },
  hero: 'none',
  crateName: 'text',
  readme: 'card',
  inlineOnReadme: { versions: false, dependencies: false, dependents: false },
  optional: { latestUpdates: true },
  zones: { 'home.free': null, 'search.filters.free': null, 'crate.versions.free': null, 'crate.readme.after': null },
  // the facts template a normal build renders (config.ts: family 05-brutalisme; CrateFrame → FamilySlot "Facts"), for check-incremental (e)
  probe: { facts: 'src/themes/20-daisy/alire/05-brutalisme/Facts.astro' },
  // tools/lint-theme-values.mjs (lot R8b, owner D14): the daisyUI token definitions (the families' `vars`, the shared code tokens, the
  // generated baked.css) may hold the literals they define; the lab is dev only. Everything else keeps the strict rule.
  lint: { tokenSources: ['themes.ts', 'baked.css', 'alire/*.ts'], devOnly: ['lab'] },
};
export default manifest;

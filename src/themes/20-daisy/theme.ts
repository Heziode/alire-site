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
  // tools/lint-theme-values.mjs (lot R8b, owner D14, review P1): exactly the files that DEFINE tokens may hold literals, and only inside the
  // VALUE of a custom-property declaration (parsed, not per line; review R8b r2): the shared registry (themes.ts), the generated colours
  // (baked.css) and the eight family definitions (alire/NN-*.ts). Named one by one: a helper or a component added later is linted like any other file.
  // devOnly `lab`: the lab panel and its boot script. Production imports them only behind the LAB opt-in (pages/Shell.astro); the lint
  // checks that every use of such an import sits in a `{LAB && …}` expression, and the production HTML carries no lab markup.
  lint: {
    tokenSources: [
      'themes.ts', 'baked.css',
      'alire/02-catalogue.ts', 'alire/03-halftone.ts', 'alire/04-synthese.ts', 'alire/05-brutalisme.ts',
      'alire/06-arrondi.ts', 'alire/07-retro.ts', 'alire/09-cartographie.ts', 'alire/10-manuel.ts',
    ],
    devOnly: ['lab'],
  },
};
export default manifest;

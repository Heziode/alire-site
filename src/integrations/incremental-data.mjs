// Incremental build (D-J44, experimental.incrementalBuild): a page with a `cacheKey` is restored from config.cacheDir when its
// key, its route's dependency hash and its content entries are unchanged. That dependency hash covers the compiled code of every
// module the route imports, the src/generated/*.json data modules included (checked on astro 7.4.14: a changed JSON import
// re-renders every page of every route importing it, and Base.astro used to import index.json, so a new index commit re-rendered
// all 4.5k pages). This plugin marks those data modules the way Astro marks content-collection data ("content-data", which
// plugin-incremental.js leaves out of the route hash), so generated data reaches a keyed page ONLY through its cacheKey.
// Consequence, and the rule for every getStaticPaths route: its cacheKey (src/lib/page-key.ts) must cover everything that page
// reads from src/generated (and the environment), or the route must return no cacheKey (always rendered). Code, templates, CSS
// and dependencies stay in the dependency hash. scripts/check-incremental.mjs proves incremental == clean on fixture changes.
// src/lib/readme-files.ts (only the lazy glob of src/generated/readme/*.json, whose code is the list of README files) is marked
// too: an excluded module is pruned with its imports.
// If a later astro drops this marker, data modules are hashed again: every keyed page re-renders (slower, never stale).
const GENERATED = /\/src\/(?:generated\/.+\.json|lib\/readme-files\.ts)$/;
export const CONTENT_DATA_META = { astroIncremental: { kind: 'content-data' } };

export default function incrementalData() {
  return {
    name: 'incremental-data',
    hooks: {
      'astro:config:setup': ({ updateConfig }) => {
        updateConfig({
          vite: {
            plugins: [{
              name: 'incremental-data-modules',
              enforce: 'post',
              transform(code, id) {
                if (GENERATED.test(id.split('?')[0])) return { code, map: null, meta: CONTENT_DATA_META };
              },
            }],
          },
        });
      },
    },
  };
}

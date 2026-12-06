// Emits src/lib/header-search.ts as its own client chunk (content-hashed like every other chunk: _astro/header-search.<hash>.js),
// so a deploy never leaves a cached entry pointing at hashed imports that no longer exist. The framework-free
// public/assets/site.js import()s it on the first interaction with the header search box. Base.astro renders the form's
// data-search-module as `__HEADER_SEARCH_MODULE__`; after the build this hook swaps the placeholder for the hashed file NAME
// (deterministic: the hash is a content hash). site.js resolves it against its own URL (../_astro/<name>), so any mount path works
// and the page never names an _astro/ path (reading pages reference no framework chunk).
// It runs before the relative-urls hook (integration order in astro.config.mjs). A missing chunk or a page whose placeholder
// cannot be replaced fails the build.
import { fileURLToPath } from 'node:url';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ENTRY = fileURLToPath(new URL('../lib/header-search.ts', import.meta.url));
export const PLACEHOLDER = '__HEADER_SEARCH_MODULE__';

async function* htmlFiles(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* htmlFiles(p);
    else if (e.name.endsWith('.html')) yield p;
  }
}

export default function headerSearch() {
  return {
    name: 'header-search',
    hooks: {
      'astro:config:setup': ({ updateConfig }) => {
        updateConfig({
          vite: {
            plugins: [
              {
                name: 'header-search-entry',
                applyToEnvironment: (env) => env.name === 'client',
                buildStart() {
                  this.emitFile({ type: 'chunk', id: ENTRY, name: 'header-search', preserveSignature: 'strict' });
                },
              },
            ],
          },
        });
      },
      'astro:build:done': async ({ dir }) => {
        const root = fileURLToPath(dir);
        const found = (await readdir(join(root, '_astro'))).filter((f) => /^header-search\.[A-Za-z0-9_-]+\.js$/.test(f));
        if (found.length !== 1) throw new Error(`header-search: expected exactly one _astro/header-search.<hash>.js, found ${JSON.stringify(found)}`);
        const target = found[0];
        let n = 0;
        for await (const f of htmlFiles(root)) {
          const html = await readFile(f, 'utf8');
          if (!html.includes(PLACEHOLDER)) continue;
          await writeFile(f, html.split(PLACEHOLDER).join(target));
          n++;
        }
        if (n === 0) throw new Error('header-search: no page carries the module placeholder');
        console.log(`[header-search] _astro/${target} written into ${n} pages`);
      },
    },
  };
}

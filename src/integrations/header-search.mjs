// Emits src/lib/header-search.ts as a client chunk with a FIXED file name (dist/assets/header-search.js), so the
// framework-free public/assets/site.js can import() it on the first interaction with the header search box without
// knowing any content hash. Its dependencies (svelte runtime, the island, the search grammar) stay hashed in _astro/.
import { fileURLToPath } from 'node:url';

const ENTRY = fileURLToPath(new URL('../lib/header-search.ts', import.meta.url));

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
                  this.emitFile({ type: 'chunk', id: ENTRY, fileName: 'assets/header-search.js', preserveSignature: 'strict' });
                },
              },
            ],
          },
        });
      },
    },
  };
}

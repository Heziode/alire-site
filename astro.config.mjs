import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import docsIndex from './src/integrations/docs-index.mjs';
import relativeUrls from './src/integrations/relative-urls.mjs';
import headerSearch from './src/integrations/header-search.mjs';

// Static output; legacy URL contract: /crates/<name>.html (build.format 'file').
export default defineConfig({
  output: 'static',
  outDir: './dist',
  trailingSlash: 'never',
  build: { format: 'file' },
  integrations: [svelte(), docsIndex(), headerSearch(), relativeUrls()],
  vite: {
    plugins: [tailwindcss()],
    resolve: { alias: { $lib: fileURLToPath(new URL('./src/lib', import.meta.url)) } },
    // Invariant (b): JS chunk imports between assets are relative (HTML/CSS are handled by the integration).
    experimental: {
      renderBuiltUrl(_filename, { hostType }) {
        if (hostType === 'js') return { relative: true };
      },
    },
  },
});

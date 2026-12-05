import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import relativeUrls from './src/integrations/relative-urls.mjs';

// Static output; legacy URL contract: /crates/<name>.html (build.format 'file').
// ALIRE_OUT_DIR (relative to this directory) redirects the output; scripts/write-stubs.mjs and
// scripts/write-headers.mjs honour it too. Used by tests/legacy/determinism.test.mts for its isolated second build.
export default defineConfig({
  output: 'static',
  outDir: process.env.ALIRE_OUT_DIR || './dist',
  trailingSlash: 'never',
  build: { format: 'file' },
  integrations: [svelte(), relativeUrls()],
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

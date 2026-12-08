import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import docsIndex from './src/integrations/docs-index.mjs';
import relativeUrls from './src/integrations/relative-urls.mjs';
import headerSearch from './src/integrations/header-search.mjs';
import incrementalData from './src/integrations/incremental-data.mjs';
import palettePreview, { PALETTE_PREVIEW } from './src/integrations/palette-preview.mjs';
import { astroCacheDir } from './scripts/lib/astro-cache-dir.mjs';

// Static output; legacy URL contract: /crates/<name>.html (build.format 'file').
// Incremental build (D-J44, src/integrations/incremental-data.mjs): keyed pages whose inputs did not change are restored from the
// cache instead of rendered. Cache: ALIRE_ASTRO_CACHE_DIR (build.yml: <ALIRE_CACHE_ROOT>/astro, kept across runs), else Astro's default
// node_modules/.astro. Full build: `npx astro build --force`, or delete the cache directory (README, RUNBOOK 7d).
export default defineConfig({
  output: 'static',
  outDir: './dist',
  trailingSlash: 'never',
  build: { format: 'file' },
  // astroCacheDir: the same directory scripts/astro-cache.mjs verifies and seals; a palette-preview build gets its own sibling directory
  // (its HTML differs from the same page keys), so a preview build and a production build never share cached pages.
  ...(process.env.ALIRE_ASTRO_CACHE_DIR || PALETTE_PREVIEW ? { cacheDir: astroCacheDir(fileURLToPath(new URL('.', import.meta.url))) } : {}),
  experimental: { incrementalBuild: true },
  integrations: [svelte(), incrementalData(), docsIndex(), headerSearch(), relativeUrls(), ...(PALETTE_PREVIEW ? [palettePreview()] : [])],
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

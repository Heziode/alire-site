import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import docsIndex from './src/integrations/docs-index.mjs';
import relativeUrls from './src/integrations/relative-urls.mjs';
import headerSearch from './src/integrations/header-search.mjs';
import incrementalData from './src/integrations/incremental-data.mjs';
import palettePreview, { PALETTE_PREVIEW } from './src/integrations/palette-preview.mjs';
import { astroCacheDir, variantSuffix } from './scripts/lib/astro-cache-dir.mjs';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { themeId, demoEnabled } from './scripts/lib/theme-env.mjs';
import { validateManifest, wordmarkErrors } from './src/lib/theme-schema.ts';
import themeDemo from './src/integrations/theme-demo.mjs';

// Theme (docs/themes.md): ALIRE_THEME=<id> (default 00-base) points the alias $theme at src/themes/<id>/ and its manifest is validated
// HERE, before anything is built: an unknown theme or an invalid manifest stops the build with the list of problems.
const THEME = themeId();
const themeDir = fileURLToPath(new URL(`./src/themes/${THEME}/`, import.meta.url));
if (!existsSync(`${themeDir}theme.ts`) || !existsSync(`${themeDir}tokens.css`)) {
  const known = readdirSync(new URL('./src/themes/', import.meta.url)).filter((d) => /^\d\d-/.test(d));
  throw new Error(`[theme] ALIRE_THEME=${THEME}: src/themes/${THEME}/theme.ts and tokens.css are required (themes: ${known.join(', ')})`);
}
const zoneFiles = existsSync(`${themeDir}zones`) ? readdirSync(`${themeDir}zones`).filter((f) => f.endsWith('.astro')).map((f) => f.slice(0, -6)) : [];
validateManifest((await import(`./src/themes/${THEME}/theme.ts`)).default, THEME, zoneFiles);
// B2-5: the theme's wordmark is a header graphic: inline markup only, budget 10 KB (docs/themes.md, "Wordmark"). Checked on the source,
// since the component may reference nothing else (wordmarkErrors).
const wordmarkFile = `${themeDir}zones/Wordmark.astro`;
if (existsSync(wordmarkFile)) {
  const problems = wordmarkErrors(readFileSync(wordmarkFile, 'utf8'));
  if (problems.length > 0) throw new Error(`[theme] ${THEME}: zones/Wordmark.astro: ${problems.join('; ')}`);
}
const DEMO = demoEnabled();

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
  // Same for a theme other than 00-base and for the demo mode (variantSuffix): each has its own cache directory.
  ...(process.env.ALIRE_ASTRO_CACHE_DIR || PALETTE_PREVIEW || variantSuffix() ? { cacheDir: astroCacheDir(fileURLToPath(new URL('.', import.meta.url))) } : {}),
  experimental: { incrementalBuild: true },
  integrations: [svelte(), incrementalData(), docsIndex(), headerSearch(), relativeUrls(), ...(PALETTE_PREVIEW ? [palettePreview()] : []), ...(DEMO ? [themeDemo()] : [])],
  vite: {
    plugins: [tailwindcss()],
    resolve: { alias: { $lib: fileURLToPath(new URL('./src/lib', import.meta.url)), $theme: themeDir.replace(/\/$/, '') } },
    // Invariant (b): JS chunk imports between assets are relative (HTML/CSS are handled by the integration).
    experimental: {
      renderBuiltUrl(_filename, { hostType }) {
        if (hostType === 'js') return { relative: true };
      },
    },
  },
});

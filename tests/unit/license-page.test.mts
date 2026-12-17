// Lot F3: the socle's license section rendered by the REAL release route (Astro container), for a release the data step's graph does not
// hold (synthetic data): the section says so in words, never an empty section, and keeps no tree. Needs src/generated (npm run data).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, type ViteDevServer } from 'vite';
import { getViteConfig } from 'astro/config';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { parseManifest } from '../../scripts/lib/manifest.mts';
import { buildReleases } from '../../scripts/lib/releases.mts';
import { createContainer } from '../support/container.mts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
let server: ViteDevServer;
let container: Awaited<ReturnType<typeof AstroContainer.create>>;

before(async () => {
  const cfg = await getViteConfig({ root }, { root, logLevel: 'error' })({ mode: 'development', command: 'serve' });
  server = await createServer({ ...cfg, configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
  container = await createContainer(server);
});
after(async () => {
  await (server as unknown as Record<symbol, Promise<void> | undefined>)[Symbol.for('astro.devServerAppReady')];
  await server?.close();
});

test('release page of a release missing from license-graph.json: "not in the data of this build", no tree, the notice not shown', async () => {
  const [rel] = buildReleases([parseManifest('zz_synthetic-1.0.0.toml', 'zz_synthetic', '1.0.0', 'name = "zz_synthetic"\nversion = "1.0.0"\nlicenses = "MIT"\n', 'zz')], new Map(), () => {});
  const page = (await server.ssrLoadModule('/src/pages/crates/[name]/[version].astro')).default;
  const html = await container.renderToString(page, { props: { release: rel }, request: new Request('http://localhost/crates/zz_synthetic/1.0.0.html') });
  const section = /<section[^>]*data-license-section[\s\S]*?<\/section>/.exec(html)?.[0] ?? '';
  assert.match(section, /data-license-empty="not-resolved"[^>]*>The license tree of zz_synthetic 1\.0\.0 is not in the data of this build\.</);
  assert.equal(/data-slot="license-tree"/.test(section), false);
  assert.equal(/not legal advice/.test(section), false);
});

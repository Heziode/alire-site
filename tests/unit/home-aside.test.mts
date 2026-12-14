// The socle's default figures panel (B2-2, `layout.home.hero: 'split'` without zones/HomeAside.astro): rendered from a synthetic
// HomeFacts through the Astro container, so the test needs no build and no theme that uses the default panel.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { getViteConfig } from 'astro/config';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { root } from './helpers.mts';
import { createContainer } from '../support/container.mts';

const home = {
  schema_version: '1.0',
  index_commit: '0123456789abcdef0123456789abcdef01234567',
  as_of: '2026-12-01',
  crates: 1234,
  releases: 5678,
  spark: 12,
  spark_pct: 1.0,
  embedded: 987,
  spark_embedded: 45,
  os: [],
  recent: [],
  collections: [],
  most_used_tags: [],
  most_used_crates: [],
} as const;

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

const aside = async (facts: object, freshness?: object) => container.renderToString((await server.ssrLoadModule(join(root, 'src/components/home/HomeAside.astro'))).default, { props: { home: facts, ...(freshness ? { freshness } : {}) } });

test('default figures panel: the five figures of the home facts, exact counts, the as-of line and the commit', async () => {
  const html = await aside(home);
  assert.match(html, /data-testid="home-aside"/, 'the socle panel carries its test id');
  const rows = [...html.matchAll(/<th scope="row"[^>]*>([^<]*)<\/th>\s*<td[^>]*>([^<]*)<\/td>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows, [
    ['Crates', '1,234'],
    ['Releases', '5,678'],
    ['Crates tagged #spark', '12 (1.0%)'],
    ['Embedded crates', '987'],
    ['SPARK + Embedded crates', '45'],
  ]);
  assert.match(html, /index commit <code[^>]*>0123456<\/code>/, 'the commit is shortened to 7 characters');
});

test('default figures panel: the counts are exact (no compact form) above a thousand', async () => {
  const html = await aside({ ...home, crates: 123456 });
  assert.match(html, /<td[^>]*>123,456<\/td>/);
});

// B3-3: with the freshness of the data, a second table gives the index sync, the CI copy and the build, each with its status; the legend
// lists only the statuses present. Without it (above), the panel has no such table.
test('freshness (B3-3): three rows with their status, and a legend of the statuses present only', async () => {
  const html = await aside(home, { builtAt: '2026-12-14T19:20:45Z', indexSyncedAt: '2026-12-06T17:51:59Z', ciSnapshotAt: null, ciSource: 'none' });
  assert.match(html, /data-testid="home-aside-freshness"/);
  assert.match(html, /data-status="synced"/);
  assert.match(html, /data-status="no data"/);
  assert.match(html, /data-status="built"/);
  assert.doesNotMatch(html, /data-status="copied"/);
  assert.doesNotMatch(html, /data-status="kept copy"/);
  assert.match(html, /no CI results/);
});

test('freshness (B3-3): the panel has no freshness table when the data is not given', async () => {
  const html = await aside(home);
  assert.doesNotMatch(html, /home-aside-freshness/);
});

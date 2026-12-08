// Test-only: renders ONE Astro component to HTML with the given props, through the project's own Astro/Vite config and
// the Astro container API (astro/container, shipped with the installed astro: no extra dependency). Used to render the
// home data component with synthetic facts (tests/e2e/home-render.spec.ts), so its populated and empty states are tested
// independently of whatever the live index holds (D-J14). Nothing here ships.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, type ViteDevServer } from 'vite';
import { getViteConfig } from 'astro/config';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { createContainer } from './container.mts';

const root = fileURLToPath(new URL('../..', import.meta.url));

export interface AstroRenderer {
  render(file: string, props: Record<string, unknown>, url: string): Promise<string>;
  close(): Promise<void>;
}

export async function astroRenderer(): Promise<AstroRenderer> {
  // SSR only: no client dependency pre-bundling, and a cache inside this checkout's ignored .astro/ (node_modules is
  // shared with other checkouts and must not be written).
  const config = await getViteConfig({
    root, logLevel: 'silent', cacheDir: join(root, '.astro/vite-test'), optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, ws: false },
  }, { root, logLevel: 'silent' })({ mode: 'test', command: 'serve' });
  const vite: ViteDevServer = await createServer({ ...config, configFile: false });
  const container = await createContainer(vite);
  return {
    async render(file, props, url) {
      const mod = (await vite.ssrLoadModule(file)) as { default: Parameters<typeof container.renderToString>[0] };
      return container.renderToString(mod.default, { props, request: new Request(url) });
    },
    close: () => vite.close(),
  };
}

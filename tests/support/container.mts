// Test-only: an Astro container that can render the pages' Svelte components (the shadcn-svelte parts of the crate pages,
// D-UX10: rendered on the server, no client:*). AstroContainer.create() alone has no framework renderer. The renderer is loaded
// through the SAME Vite server as the pages, so it and the compiled components share one Svelte runtime. Nothing here ships.
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import type { ViteDevServer } from 'vite';

export async function createContainer(vite: ViteDevServer): Promise<AstroContainer> {
  const container = await AstroContainer.create();
  const renderer = (await vite.ssrLoadModule('@astrojs/svelte/server.js')).default;
  container.addServerRenderer({ name: '@astrojs/svelte', renderer });
  return container;
}

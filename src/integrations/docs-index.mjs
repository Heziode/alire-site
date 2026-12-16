// build.format 'file' emits the route src/pages/docs/index.astro as dist/docs.html; the legacy URL /docs/ needs
// dist/docs/index.html. Must be listed BEFORE relative-urls in astro.config.mjs (hooks run in order), so that
// root-absolute URLs are relativized against the final location. The page itself already uses root prefix '../'.
import { existsSync } from 'node:fs';
import { mkdir, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** B7-7: the dev server's path for a request to the docs folder (`/docs/`, `/docs/index.html`, query kept), or null for any other URL.
 * `astro dev` with trailingSlash 'never' answers 404 to `/docs/`, the URL every page links to (the legacy URL, a folder in the build). */
export function devDocsPath(url) {
  const m = /^\/docs\/(?:index\.html)?([?#].*)?$/.exec(url ?? '');
  return m ? `/docs${m[1] ?? ''}` : null;
}

export default function docsIndex() {
  return {
    name: 'docs-index',
    hooks: {
      // Dev only: serve the folder URL with the route of src/pages/docs/index.astro, so the menu's "Docs" works in `astro dev` as in the build.
      // FIRST in the stack: Astro puts its trailing-slash check at the front of the stack in its own post hook (vite-plugin-astro-server),
      // which answers 404 to `/docs/`; this post plugin comes after Astro's, so its unshift runs later and lands before that check.
      'astro:config:setup': ({ command, updateConfig }) => {
        if (command !== 'dev') return;
        updateConfig({
          vite: {
            plugins: [{
              name: 'docs-index-dev',
              enforce: 'post',
              configureServer(server) {
                return () => {
                  server.middlewares.stack.unshift({
                    route: '',
                    handle: (req, _res, next) => {
                      const to = devDocsPath(req.url);
                      if (to) { req.url = to; req.originalUrl = to; }
                      next();
                    },
                  });
                };
              },
            }],
          },
        });
      },
      'astro:build:done': async ({ dir }) => {
        const d = fileURLToPath(dir);
        const from = join(d, 'docs.html');
        const to = join(d, 'docs', 'index.html');
        if (!existsSync(from)) throw new Error('docs-index: dist/docs.html was not emitted');
        if (existsSync(to)) throw new Error('docs-index: dist/docs/index.html already exists');
        await mkdir(join(d, 'docs'), { recursive: true });
        await rename(from, to);
      },
    },
  };
}

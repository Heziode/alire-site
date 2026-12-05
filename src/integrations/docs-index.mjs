// build.format 'file' emits the route src/pages/docs/index.astro as dist/docs.html; the legacy URL /docs/ needs
// dist/docs/index.html. Must be listed BEFORE relative-urls in astro.config.mjs (hooks run in order), so that
// root-absolute URLs are relativized against the final location. The page itself already uses root prefix '../'.
import { existsSync } from 'node:fs';
import { mkdir, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export default function docsIndex() {
  return {
    name: 'docs-index',
    hooks: {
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

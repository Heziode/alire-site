// PREVIEW ONLY. Active when the build has PUBLIC_PALETTE_PREVIEW=1 (see astro.config.mjs): copies preview/palettes.css and
// preview/palette-preview.js into dist/assets/. Without the flag the integration is not registered, so production output
// (HTML, CSS, JS, file list) is byte-identical to a build without this feature.
import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { previewEnabled } from '../../scripts/lib/astro-cache-dir.mjs';

export const PALETTE_PREVIEW = previewEnabled();

export default function palettePreview() {
  return {
    name: 'alire-palette-preview',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        const out = join(fileURLToPath(dir), 'assets');
        await mkdir(out, { recursive: true });
        for (const f of ['palettes.css', 'palette-preview.js']) {
          await copyFile(new URL(`../../preview/${f}`, import.meta.url), join(out, f));
        }
      },
    },
  };
}

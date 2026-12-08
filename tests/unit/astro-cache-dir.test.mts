// The Astro cache directory (scripts/lib/astro-cache-dir.mjs): unchanged without the palette-preview flag, a separate
// subdirectory with it, so a preview build and a production build can never share cached pages (palette-preview F1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { astroCacheDir, previewEnabled } from '../../scripts/lib/astro-cache-dir.mjs';

const root = '/proj';

test('unflagged: exactly the directory the build used before the feature', () => {
  assert.equal(astroCacheDir(root, {}), join(root, 'node_modules/.astro'));
  assert.equal(astroCacheDir(root, { ALIRE_ASTRO_CACHE_DIR: '/c/astro' }), '/c/astro');
  assert.equal(astroCacheDir(root, { ALIRE_ASTRO_CACHE_DIR: 'rel/cache' }), join(root, 'rel/cache'));
});

test('flagged: a different directory, a sibling of the unflagged one (never inside it: the parent would be left unmarked)', () => {
  for (const env of [{}, { ALIRE_ASTRO_CACHE_DIR: '/c/astro' }]) {
    const off = astroCacheDir(root, env);
    const on = astroCacheDir(root, { ...env, PUBLIC_PALETTE_PREVIEW: '1' });
    assert.notEqual(on, off);
    assert.equal(on, `${off}-palette-preview`);
    assert.ok(!on.startsWith(`${off}/`), 'not below the unflagged directory');
  }
});

test('only the exact value 1 enables the preview (same predicate as Base.astro and the integration)', () => {
  for (const v of [undefined, '', '0', 'true', 'yes', ' 1']) assert.equal(previewEnabled({ PUBLIC_PALETTE_PREVIEW: v }), false, String(v));
  assert.equal(previewEnabled({ PUBLIC_PALETTE_PREVIEW: '1' }), true);
});

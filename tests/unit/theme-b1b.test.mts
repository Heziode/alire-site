// Theme optional elements of lot B1b (docs/themes.md): the optional flags and the light hero of the manifest, the vote preview flag
// (CDC G15) and its cache identity (scripts/lib/astro-cache-dir.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { manifestErrors } from '../../src/lib/theme-schema.ts';
import { votePreviewEnabled } from '../../scripts/lib/theme-env.mjs';
import { variantSuffix } from '../../scripts/lib/astro-cache-dir.mjs';

const base = async () => structuredClone((await import('../../src/themes/00-base/theme.ts')).default) as any;

test('optional.latestUpdates must be present and a boolean; an unknown optional key is refused', async () => {
  const m = await base();
  assert.deepEqual(manifestErrors(m, '00-base', []), []);
  m.optional.latestUpdates = 'yes';
  assert.deepEqual(manifestErrors(m, '00-base', []), ['optional.latestUpdates: must be a boolean']);
  m.optional = { latestUpdates: true, aside: true };
  assert.deepEqual(manifestErrors(m, '00-base', []), ['optional: unknown key "aside" (allowed: latestUpdates)']);
  delete m.optional.aside;
  delete m.optional.latestUpdates;
  assert.deepEqual(manifestErrors(m, '00-base', []), ['optional: missing key "latestUpdates"']);
});

test('hero "light" is accepted only with its component zones/Hero.astro; "none" needs nothing', async () => {
  const m = await base();
  m.hero = 'light';
  assert.deepEqual(manifestErrors(m, '00-base', []), ['hero: "light" needs src/themes/00-base/zones/Hero.astro']);
  assert.deepEqual(manifestErrors(m, '00-base', ['Hero']), []);
  m.hero = 'heavy';
  assert.match(manifestErrors(m, '00-base', ['Hero']).join('\n'), /hero: "heavy" is not one of "none" \| "light"/);
});

test('the vote preview flag is the exact value 1 (CDC G15)', () => {
  assert.equal(votePreviewEnabled({ ALIRE_PREVIEW: '1' }), true);
  assert.equal(votePreviewEnabled({ ALIRE_PREVIEW: 'true' }), false);
  assert.equal(votePreviewEnabled({}), false);
});

test('a vote preview build has its own cache identity, so its pages never mix with a full build', () => {
  assert.equal(variantSuffix({}), '');
  assert.equal(variantSuffix({ ALIRE_THEME: '05-x', ALIRE_PREVIEW: '1' }), '-theme-05-x-vote-preview');
  assert.equal(variantSuffix({ ALIRE_THEME: '05-x' }), '-theme-05-x');
});

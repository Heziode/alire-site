// Lot B3, manifest keys added to the socle (docs/themes.md): the validator refuses an unknown value and a missing key, and each theme
// that ships a manifest sets the key. The default (00-base) keeps the site as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { manifestErrors } from '../../src/lib/theme-schema.ts';
import base from '../../src/themes/00-base/theme.ts';
import smoke from '../../src/themes/99-smoke/theme.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

test('layout.home.title (B3-5): 00-base shows the wordmark, 99-smoke the tagline; each value is accepted', () => {
  assert.equal(base.layout.home.title, 'wordmark');
  assert.equal(smoke.layout.home.title, 'tagline');
  assert.deepEqual(manifestErrors(base, '00-base'), []);
  assert.deepEqual(manifestErrors(smoke, '99-smoke'), []);
  const other = clone(base);
  other.layout.home.title = 'tagline';
  assert.deepEqual(manifestErrors(other, '00-base'), []);
});

test('layout.home.title (B3-5): a value outside the list, or a missing key, fails with a message naming the key', () => {
  const bad = clone(base);
  bad.layout.home.title = 'logo';
  assert.ok(manifestErrors(bad, '00-base').some((e) => e.startsWith('layout.home.title: "logo" is not one of')));
  const missing = clone(base) as any;
  delete missing.layout.home.title;
  assert.ok(manifestErrors(missing, '00-base').includes('layout.home: missing key "title"'));
});

// B3-6: latestUpdates joins the list grid only with layout.home.latestUpdates 'grid'; 'block' (00-base) keeps the order as it was.
import { blockRuns } from '../../src/lib/home-blocks.ts';

test('latestUpdates (B3-6): with block (00-base) it is a full-width block after the grid, as before', () => {
  const runs = blockRuns(base.layout.home.sections, false);
  assert.deepEqual(runs, [
    { grid: false, ids: ['stats'] },
    { grid: false, ids: ['facets'] },
    { grid: true, ids: ['newCrates', 'collections'] },
    { grid: false, ids: ['latestUpdates'] },
    { grid: false, ids: ['free'] },
  ]);
});

test('latestUpdates (B3-6): with grid it shares the neighbouring list grid as one compact cell', () => {
  const runs = blockRuns(base.layout.home.sections, true);
  assert.deepEqual(runs, [
    { grid: false, ids: ['stats'] },
    { grid: false, ids: ['facets'] },
    { grid: true, ids: ['newCrates', 'collections', 'latestUpdates'] },
    { grid: false, ids: ['free'] },
  ]);
});

test('layout.home.latestUpdates (B3-6): block and grid are accepted, another value is refused', () => {
  const ok = clone(base);
  ok.layout.home.latestUpdates = 'grid';
  assert.deepEqual(manifestErrors(ok, '00-base'), []);
  const bad = clone(base) as any;
  bad.layout.home.latestUpdates = 'row';
  assert.ok(manifestErrors(bad, '00-base').some((e) => e.startsWith('layout.home.latestUpdates: "row" is not one of')));
});

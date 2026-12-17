// Lot B5-6: the scope table of the e2e suite (tests/e2e/theme-scope.ts) is complete and valid: every spec file has a row, every page name
// is a page template name of src/lib/theme-pages.ts, and the selection of the specs a theme ignores follows the table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { SPEC_PAGES, specsIgnoredFor } from '../e2e/theme-scope.ts';

const PAGE_NAMES = ['Home', 'Crate', 'CrateVersions', 'CrateDependencies', 'CrateDependents', 'CrateBuilds', 'CrateLicenses', 'CrateCode', 'Release', 'CratesIndex', 'Tags', 'Tag', 'NotFound'];

test('every e2e spec file has a row in SPEC_PAGES, and no row names a missing file', () => {
  const specs = readdirSync(new URL('../e2e/', import.meta.url)).filter((f) => f.endsWith('.spec.ts')).sort();
  assert.deepEqual(Object.keys(SPEC_PAGES).sort(), specs);
});

test('every page name of SPEC_PAGES is a page template name (src/lib/theme-pages.ts)', () => {
  for (const [file, pages] of Object.entries(SPEC_PAGES)) {
    for (const p of pages) assert.ok(PAGE_NAMES.includes(p), `${file}: unknown page "${p}"`);
  }
});

test('specsIgnoredFor: nothing replaced, nothing ignored (00-base)', () => {
  assert.deepEqual(specsIgnoredFor([]), []);
});

test('specsIgnoredFor: a spec with no page always runs; a spec bound to a replaced page is ignored', () => {
  const ignored = specsIgnoredFor(['CratesIndex']);
  assert.ok(ignored.includes('docs.spec.ts'));
  assert.ok(!ignored.includes('guard.spec.ts'));
  assert.ok(!ignored.includes('theme-contract.spec.ts'));
  assert.ok(!ignored.includes('zz-escapes.spec.ts'));
  assert.ok(!ignored.includes('badges.spec.ts'), 'badges is bound to Crate only');
});

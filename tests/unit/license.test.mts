// Build-time SPDX license tokens (src/lib/license.ts): exact results for each branch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { licenseList, licenseHref, licenseTokens } from '../../src/lib/license.ts';

const CAL = (id: string) => `https://choosealicense.com/licenses/${id}`;

test('MIT: one linked id (choosealicense.com page, as crates.io and the prototype)', () => {
  assert.deepEqual(licenseTokens('MIT'), [{ kind: 'license', text: 'MIT', href: CAL('mit') }]);
});

test('MIT OR Apache-2.0: ids linked, operator as text', () => {
  assert.deepEqual(licenseTokens('MIT OR Apache-2.0'), [
    { kind: 'license', text: 'MIT', href: CAL('mit') },
    { kind: 'op', text: 'OR' },
    { kind: 'license', text: 'Apache-2.0', href: CAL('apache-2.0') },
  ]);
});

test('WITH: the license and its exception are both linked (spdx.org), the operator is text', () => {
  assert.deepEqual(licenseTokens('GPL-3.0-or-later WITH GCC-exception-3.1'), [
    { kind: 'license', text: 'GPL-3.0-or-later', href: 'https://spdx.org/licenses/GPL-3.0-or-later.html' },
    { kind: 'op', text: 'WITH' },
    { kind: 'exception', text: 'GCC-exception-3.1', href: 'https://spdx.org/licenses/GCC-exception-3.1.html' },
  ]);
});

test('nested parentheses are kept where written', () => {
  assert.deepEqual(licenseTokens('(MIT OR (Apache-2.0 AND BSD-3-Clause))').map((t) => t.text), ['(', 'MIT', 'OR', '(', 'Apache-2.0', 'AND', 'BSD-3-Clause', ')', ')']);
  assert.deepEqual(licenseTokens('(MIT)'), [{ kind: 'paren', text: '(' }, { kind: 'license', text: 'MIT', href: CAL('mit') }, { kind: 'paren', text: ')' }]);
});

test('"+" stays in the text and is dropped from the link', () => {
  assert.deepEqual(licenseTokens('GPL-2.0+'), [{ kind: 'license', text: 'GPL-2.0+', href: CAL('gpl-2.0') }]);
});

test('LicenseRef-* (and DocumentRef) are valid SPDX but have no page: text, no link', () => {
  assert.deepEqual(licenseTokens('LicenseRef-Proprietary'), [{ kind: 'license', text: 'LicenseRef-Proprietary', href: null }]);
  assert.equal(licenseHref('DocumentRef-x:LicenseRef-y'), null);
});

test('non-SPDX and invalid strings give null (plain text, never a link)', () => {
  for (const bad of ['GPL 3.0', 'custom-eula', 'MIT/Apache-2.0', 'mit', 'MIT OR', 'MIT WITH nope', 'OR', '((MIT)']) assert.equal(licenseTokens(bad), null, bad);
});

test('empty or missing give null', () => {
  for (const v of ['', '   ', null, undefined]) assert.equal(licenseTokens(v), null, String(v));
});

test('licenseList: list boundaries kept, a scalar is one entry (even with a comma), empty/missing give none', () => {
  assert.deepEqual(licenseList(['MIT', 'GPL 3.0']), ['MIT', 'GPL 3.0']);
  assert.deepEqual(licenseList('MIT OR Apache-2.0'), ['MIT OR Apache-2.0']);
  assert.deepEqual(licenseList('MIT, Apache-2.0'), ['MIT, Apache-2.0']);
  assert.equal(licenseTokens('MIT, Apache-2.0'), null);
  for (const v of ['', '  ', null, undefined, []]) assert.deepEqual(licenseList(v), [], String(v));
  assert.deepEqual(licenseList(['MIT', '']), ['MIT']);
});

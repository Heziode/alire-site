// Lot T2, review r1 F1: the probe of the contract test "T2 each fact once" (tests/e2e/fact-places.ts). The DOM walk runs in the browser
// (contract and fixtures 72-74); here, the pure parts: the licence-expression pattern and the expected facts built from the data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factQuery, licensePattern, wholeNumberPattern } from '../e2e/fact-places.ts';

// Review r2 F2: a count followed by sentence punctuation is a count; a piece of a version or an identifier is not.
const count = (n: number, text: string) => new RegExp(wholeNumberPattern(n)).test(text);

test('wholeNumberPattern: sentence punctuation around the number is still the number', () => {
  assert.equal(count(1, 'Used by: 1.'), true);
  assert.equal(count(0, 'Dependencies: 0.'), true);
  assert.equal(count(1, '(1)'), true);
  assert.equal(count(1, 'Used by 1, then'), true);
  assert.equal(count(30, 'Dependents 30'), true);
  assert.equal(count(3, 'Dependencies\n3'), true);
  assert.equal(count(2, 'Dependents2'), true); // a label glued to its count (no space)
});

test('wholeNumberPattern: never a piece of a version or an identifier', () => {
  for (const n of [3, 0]) assert.equal(count(n, '3.0.3'), false, `3.0.3 / ${n}`);
  for (const n of [16, 2, 0]) assert.equal(count(n, '16.2.0-pre0'), false, `16.2.0-pre0 / ${n}`);
  assert.equal(count(3, 'BSD-3-Clause'), false);
  assert.equal(count(1, '1.0rc1'), false);
  assert.equal(count(3, 'Dependents 30'), false);
  assert.equal(count(0, 'Dependents 30'), false);
  assert.equal(count(1, 'GCC-exception-3.1'), false);
});

test('factQuery: the page fills the whole-number template with each count', () => {
  const q = factQuery({ name: 'x', licenses: 'MIT', dependencies: [], versions: [{ version: '1.0.0', added_on: '2026-01-01' }] }, { crates: { x: { direct: [] } } });
  assert.equal(q.wholeTemplate.split('#').join('7'), wholeNumberPattern(7));
});

const finds = (expr: string, text: string) => new RegExp(licensePattern(expr)).test(text);

test('licensePattern: the whole expression, as written or with other white space; a final sentence dot allowed', () => {
  assert.equal(finds('MIT', 'MIT'), true);
  assert.equal(finds('MIT', 'License: MIT.'), true);
  assert.equal(finds('MIT', '(MIT)'), true);
  assert.equal(finds('BSD-3-Clause', 'Dependencies: GPL-3.0-or-later, BSD-3-Clause'), true);
  const gnat = 'GPL-3.0-or-later AND GPL-3.0-or-later WITH GCC-exception-3.1';
  assert.equal(finds(gnat, 'GPL-3.0-or-later  AND\nGPL-3.0-or-later WITH GCC-exception-3.1'), true);
});

test('licensePattern: never inside a longer identifier or word', () => {
  for (const t of ['MIT-0', 'SMIT', 'MIT+', 'MITx', 'MIT.0', 'mit']) assert.equal(finds('MIT', t), false, t);
  assert.equal(finds('Apache-2.0', 'Apache-2.0.1'), false);
  assert.equal(finds('BSD-3-Clause', 'BSD-3-Clause-Clear'), false);
  assert.equal(finds('GPL-3.0-or-later', 'LGPL-3.0-or-later'), false);
  // a compound expression is found whole only: one of its terms alone is not the crate's expression
  assert.equal(finds('GPL-3.0-or-later AND GPL-3.0-or-later WITH GCC-exception-3.1', 'GPL-3.0-or-later WITH GCC-exception-3.1'), false);
});

test('factQuery: expected facts from the data (version, day, identifiers with their occurrences, counts, via provides)', () => {
  const crate = { name: 'g', licenses: 'GPL-3.0-or-later AND GPL-3.0-or-later WITH GCC-exception-3.1', dependencies: [], versions: [{ version: '1.0.0-pre0', added_on: '2026-10-29T10:00:00+01:00' }] };
  const dj = { crates: { g: { direct: ['a'] } }, via_provides: { g: { total: 115 } } };
  const q = factQuery(crate, dj);
  assert.deepEqual([q.version, q.date, q.deps, q.direct, q.via], ['1.0.0-pre0', '2026-10-29', 0, 1, 115]);
  assert.deepEqual(q.licenses, [{ id: 'GPL-3.0-or-later', n: 2 }, { id: 'GCC-exception-3.1', n: 1 }]);
  assert.equal(q.licenseText, licensePattern(crate.licenses));
  assert.equal(factQuery({ ...crate, licenses: null }, dj).licenseText, '');
});

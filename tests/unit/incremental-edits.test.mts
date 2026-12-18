// The scenario edits of the incremental gate (scripts/check-incremental.mjs EDITS) still apply to the current sources: a component
// or fixture change that drops an anchor shows here, in the unit tests, and not only in the closing runner's incremental gate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EDITS, editText } from '../../scripts/check-incremental.mjs';

for (const [label, [rel, from, to]] of Object.entries(EDITS)) {
  test(`EDITS.${label}: applies exactly once to ${rel}`, () => {
    const before = readFileSync(rel, 'utf8');
    const after = editText(before, rel, from, to);
    assert.notEqual(after, before);
  });
}

test('EDITS.template: the edit marks the facts section element itself (the gate then looks for data-fixture-edit in the pages)', () => {
  const [rel, from, to] = EDITS.template;
  const after = editText(readFileSync(rel, 'utf8'), rel, from, to);
  assert.match(after, /<section [^>]*\bdata-facts data-fixture-edit\b[^>]*>/);
});

test('EDITS.template anchor: attribute order free, data-facts-grid ignored, zero or two anchors refused', () => {
  const [rel, from, to] = EDITS.template;
  assert.equal(editText('<section data-facts>', rel, from, to), '<section data-facts data-fixture-edit>');
  assert.equal(editText('<section a="1" data-facts b="2">', rel, from, to), '<section a="1" data-facts data-fixture-edit b="2">');
  assert.equal(editText('<section data-facts\n  b>', rel, from, to), '<section data-facts data-fixture-edit\n  b>');
  assert.equal(editText('<dl data-facts-grid=""></dl><section data-facts>', rel, from, to), '<dl data-facts-grid=""></dl><section data-facts data-fixture-edit>');
  assert.throws(() => editText('<dl data-facts-grid=""></dl>', rel, from, to), /does not contain exactly one .*\(found 0\)/);
  assert.throws(() => editText('<a data-facts></a><b data-facts></b>', rel, from, to), /does not contain exactly one .*\(found 2\)/);
});

test('string anchors: zero or two occurrences refused', () => {
  assert.throws(() => editText('x', 'f', 'y', 'z'), /exactly one "y" \(found 0\)/);
  assert.throws(() => editText('yy', 'f', 'y', 'z'), /exactly one "y" \(found 2\)/);
  assert.equal(editText('xyx', 'f', 'y', 'z'), 'xzx');
});

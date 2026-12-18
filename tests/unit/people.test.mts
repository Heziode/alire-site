import { test } from 'node:test';
import assert from 'node:assert/strict';
import { peopleOf } from '../../src/lib/people.ts';

test('peopleOf: a maintainer who is also an author is one entry with both roles, in order', () => {
  const p = peopleOf({
    maintainers: [{ name: 'Ann Lee', email_obf: 'A1' }],
    authors: [{ name: 'Ann  Lee ', email_obf: null }, { name: 'Bo', email_obf: null }],
  });
  assert.deepEqual(p, [
    { name: 'Ann Lee', roles: ['maintainer', 'author'], email_obf: 'A1' },
    { name: 'Bo', roles: ['author'], email_obf: null },
  ]);
});

test('peopleOf: an author-only and a maintainer-only entry keep their single role', () => {
  assert.deepEqual(peopleOf({ maintainers: [{ name: 'M', email_obf: null }], authors: [{ name: 'A', email_obf: null }] }), [
    { name: 'M', roles: ['maintainer'], email_obf: null },
    { name: 'A', roles: ['author'], email_obf: null },
  ]);
});

test('peopleOf: the same name with two different addresses is two people (no address is dropped)', () => {
  const p = peopleOf({ maintainers: [{ name: 'Sam', email_obf: 'X' }, { name: 'Sam', email_obf: 'Y' }] });
  assert.deepEqual(p, [
    { name: 'Sam', roles: ['maintainer'], email_obf: 'X' },
    { name: 'Sam', roles: ['maintainer'], email_obf: 'Y' },
  ]);
});

test('peopleOf: Sam/X, Sam/Y, Sam/Y is two people: the second Sam/Y joins the Sam/Y entry, not a third one (review F2)', () => {
  const p = peopleOf({ maintainers: [{ name: 'Sam', email_obf: 'X' }, { name: 'Sam', email_obf: 'Y' }, { name: 'Sam', email_obf: 'Y' }] });
  assert.deepEqual(p, [
    { name: 'Sam', roles: ['maintainer'], email_obf: 'X' },
    { name: 'Sam', roles: ['maintainer'], email_obf: 'Y' },
  ]);
});

test('peopleOf: a role is added to the matching address entry, not to the first entry of the name (review F2)', () => {
  const p = peopleOf({ maintainers: [{ name: 'Sam', email_obf: 'X' }, { name: 'Sam', email_obf: 'Y' }], authors: [{ name: 'Sam', email_obf: 'Y' }] });
  assert.deepEqual(p, [
    { name: 'Sam', roles: ['maintainer'], email_obf: 'X' },
    { name: 'Sam', roles: ['maintainer', 'author'], email_obf: 'Y' },
  ]);
});

test('peopleOf: nameless entries are never merged; an author without name stays "Anonymous" (name null)', () => {
  const p = peopleOf({ maintainers: [{ name: null, email_obf: 'Z' }], authors: [{ name: null, email_obf: null }, { name: null, email_obf: null }] });
  assert.deepEqual(p, [
    { name: null, roles: ['maintainer'], email_obf: 'Z' },
    { name: null, roles: ['author'], email_obf: null },
    { name: null, roles: ['author'], email_obf: null },
  ]);
});

test('peopleOf: a missing address on the first record is filled from the merged one; no lists gives no people', () => {
  assert.deepEqual(peopleOf({ authors: [{ name: 'Cy', email_obf: null }], maintainers: [{ name: 'Cy', email_obf: 'Q' }] }), [
    { name: 'Cy', roles: ['maintainer', 'author'], email_obf: 'Q' },
  ]);
  assert.deepEqual(peopleOf({}), []);
  assert.deepEqual(peopleOf({ maintainers: null, authors: null }), []);
});

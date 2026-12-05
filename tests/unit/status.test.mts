// /status.html figures (src/lib/status.ts): differences between two INPUT timestamps, synthetic values only
// (no live index, no real clock, D-J14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PENDING_SOURCE_TEXT, ageBetween, installRow, pendingRow } from '../../src/lib/status.ts';

const T = '2026-12-01T00:00:00Z';
const plus = (ms: number) => new Date(Date.parse(T) + ms).toISOString().replace('.000Z', 'Z');
const S = 1000, MIN = 60 * S, H = 60 * MIN, D = 24 * H;

test('ageBetween: exact unit boundaries, floored', () => {
  const cases: [number, string][] = [
    [0, 'less than 1 min'], [59 * S, 'less than 1 min'], [MIN, '1 min'], [59 * MIN + 59 * S, '59 min'],
    [H, '1 h'], [47 * H + 59 * MIN, '47 h'], [48 * H - S, '47 h'], [2 * D, '2 d'], [2 * D + 23 * H, '2 d'], [30 * D, '30 d'],
  ];
  for (const [ms, text] of cases) assert.equal(ageBetween(T, plus(ms)), text, `${ms} ms`);
});

test('ageBetween: invalid instants and a source dated after the fetch throw (never a made-up age)', () => {
  assert.throws(() => ageBetween('yesterday', T), RangeError);
  assert.throws(() => ageBetween(T, 'x'), /invalid timestamps/);
  assert.throws(() => ageBetween(plus(1000), T), /is after/);
});

test('pendingRow: one line per source kind, the snapshot keeps its own time, age = fetch attempt - snapshot', () => {
  const snap = { snapshot_at: T };
  assert.deepEqual(pendingRow({ snapshot: snap, status: { ok: true, source: 'api' }, checked_at: T }),
    { name: 'Pending submissions', state: PENDING_SOURCE_TEXT.api, dataAt: T, age: 'less than 1 min' });
  assert.deepEqual(pendingRow({ snapshot: snap, status: { ok: false, source: 'cache' }, checked_at: plus(7 * H + 5 * MIN) }),
    { name: 'Pending submissions', state: PENDING_SOURCE_TEXT.cache, dataAt: T, age: '7 h' });
  assert.deepEqual(pendingRow({ snapshot: snap, status: { ok: false, source: 'previous' }, checked_at: plus(3 * D) }),
    { name: 'Pending submissions', state: PENDING_SOURCE_TEXT.previous, dataAt: T, age: '3 d' });
  assert.deepEqual(pendingRow({ snapshot: null, status: { ok: false, source: 'none' }, checked_at: T }),
    { name: 'Pending submissions', state: PENDING_SOURCE_TEXT.none, dataAt: null, age: null });
  assert.equal(new Set(Object.values(PENDING_SOURCE_TEXT)).size, 4, 'four distinct states');
});

test('installRow: live = fetch instant; cached = its own as_of and the age at fetch; unavailable = no date, no age', () => {
  assert.deepEqual(installRow({ status: 'ok', as_of: null }, T),
    { name: 'alr releases', state: 'Live: fetched from the GitHub API during this build', dataAt: T, age: 'less than 1 min' });
  assert.deepEqual(installRow({ status: 'cached', as_of: T }, plus(36 * H)),
    { name: 'alr releases', state: 'Last good copy kept from an earlier build (the GitHub API was unavailable)', dataAt: T, age: '36 h' });
  // "unavailable" carries only a DATE in as_of (D15: never the build time): no age may be derived from it
  assert.deepEqual(installRow({ status: 'unavailable', as_of: '2026-12-01' }, plus(5 * D)),
    { name: 'alr releases', state: 'Unavailable: the GitHub releases API could not be read and no earlier copy exists', dataAt: null, age: null });
  assert.throws(() => installRow({ status: 'cached', as_of: null }, T), /cached install data without as_of/);
});

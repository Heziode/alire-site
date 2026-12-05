// /status.html figures (src/lib/status.ts): differences between two INPUT timestamps, synthetic values only
// (no live index, no real clock, D-J14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadExternal } from '../../scripts/lib/external.mts';
import { fixtureFetcher } from '../../scripts/lib/fetch.mts';
import { AGE_UNAVAILABLE, PENDING_SOURCE_TEXT, ageBetween, indexRow, installRow, pendingRow } from '../../src/lib/status.ts';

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
  // a bad data source degrades its row, it never throws (the build must survive)
  const cachedText = 'Last good copy kept from an earlier build (the GitHub API was unavailable)';
  assert.deepEqual(installRow({ status: 'cached', as_of: null }, T), { name: 'alr releases', state: cachedText, dataAt: null, age: AGE_UNAVAILABLE });
  assert.deepEqual(installRow({ status: 'cached', as_of: '2026-13-45T00:00:00Z' }, T), { name: 'alr releases', state: cachedText, dataAt: null, age: AGE_UNAVAILABLE });
  assert.deepEqual(installRow({ status: 'cached', as_of: plus(H) }, T), { name: 'alr releases', state: cachedText, dataAt: plus(H), age: AGE_UNAVAILABLE }, 'future');
});

test('pendingRow: invalid or future snapshot time degrades the row (no throw)', () => {
  const base = { status: { ok: false, source: 'cache' as const }, checked_at: T };
  assert.deepEqual(pendingRow({ ...base, snapshot: { snapshot_at: 'soon' } }), { name: 'Pending submissions', state: PENDING_SOURCE_TEXT.cache, dataAt: null, age: AGE_UNAVAILABLE });
  assert.deepEqual(pendingRow({ ...base, snapshot: { snapshot_at: plus(MIN) } }), { name: 'Pending submissions', state: PENDING_SOURCE_TEXT.cache, dataAt: plus(MIN), age: AGE_UNAVAILABLE });
});

test('indexRow: age of the head commit at the fetch instant; invalid or future date = explicit unavailable', () => {
  const state = 'Branch b; the sync time is in the footer of this page';
  assert.deepEqual(indexRow('b', T, plus(3 * H)), { name: 'Alire index', state, dataAt: T, age: '3 h' });
  assert.deepEqual(indexRow('b', T, T), { name: 'Alire index', state, dataAt: T, age: 'less than 1 min' });
  assert.deepEqual(indexRow('b', plus(S), T), { name: 'Alire index', state, dataAt: plus(S), age: AGE_UNAVAILABLE });
  assert.deepEqual(indexRow('b', 'not a date', T), { name: 'Alire index', state, dataAt: null, age: AGE_UNAVAILABLE });
});

test('actual fallback path: API down + a releases cache dated in the future -> the build goes on, the status row says unavailable', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'status-cache-'));
  try {
    writeFileSync(join(dir, 'alr-releases.json'), JSON.stringify({ fetched_at: plus(5 * D), releases: [{ tag_name: 'v2.1.0', draft: false, prerelease: false, published_at: T, assets: [] }] }));
    const ext = await loadExternal({ fetcher: fixtureFetcher({}), cacheDir: dir, fetchClock: () => new Date(Date.parse(T)) });
    assert.equal(ext.install.status, 'unavailable');
    assert.deepEqual(installRow(ext.install, ext.pending.checked_at).age, null);
    assert.deepEqual(pendingRow(ext.pending).age, null);
    assert.ok(ext.degraded.some((d) => d.feature === 'install' && /cached copy rejected/.test(d.reason)));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

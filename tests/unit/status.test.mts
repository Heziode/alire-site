// /status.html figures (src/lib/status.ts): differences between two INPUT timestamps, synthetic values only
// (no live index, no real clock, D-J14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadExternal } from '../../scripts/lib/external.mts';
import { fixtureFetcher } from '../../scripts/lib/fetch.mts';
import { AGE_UNAVAILABLE, PENDING_SOURCE_TEXT, ageBetween, crateCiRow, indexRow, installRow, pendingRow } from '../../src/lib/status.ts';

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

// N1 (review R2): Date.parse normalizes impossible calendar dates (2026-02-30 -> 2026-03-02); every row must reject
// them through the shared round-trip check (src/lib/dates.ts isIsoSeconds) instead of showing an age.
const FEB30 = '2026-02-30T00:00:00Z';
const LEAP_BAD = '2025-02-29T00:00:00Z'; // 2025 is not a leap year
const LEAP_OK = '2024-02-29T00:00:00Z';

test('N1 ageBetween: an impossible calendar date is invalid (throws), a real leap day is not', () => {
  assert.throws(() => ageBetween(FEB30, '2026-03-05T00:00:00Z'), /invalid timestamps/);
  assert.throws(() => ageBetween(LEAP_BAD, '2025-03-05T00:00:00Z'), /invalid timestamps/);
  assert.throws(() => ageBetween(T, FEB30), /invalid timestamps/);
  assert.equal(ageBetween(LEAP_OK, '2024-03-01T00:00:00Z'), '24 h');
});

test('N1 indexRow: impossible calendar dates degrade the row; a real leap day gets its exact age', () => {
  const state = 'Branch b; the sync time is in the footer of this page';
  assert.deepEqual(indexRow('b', FEB30, T), { name: 'Alire index', state, dataAt: null, age: AGE_UNAVAILABLE });
  assert.deepEqual(indexRow('b', LEAP_BAD, T), { name: 'Alire index', state, dataAt: null, age: AGE_UNAVAILABLE });
  assert.deepEqual(indexRow('b', LEAP_OK, '2024-03-01T00:00:00Z'), { name: 'Alire index', state, dataAt: LEAP_OK, age: '24 h' });
  // an impossible fetch instant cannot give an age either (the data date itself stays shown)
  assert.deepEqual(indexRow('b', T, FEB30), { name: 'Alire index', state, dataAt: T, age: AGE_UNAVAILABLE });
});

test('N1 pendingRow: impossible calendar snapshot dates degrade the row; a real leap day gets its exact age', () => {
  const base = { status: { ok: false, source: 'cache' as const } };
  assert.deepEqual(pendingRow({ ...base, snapshot: { snapshot_at: FEB30 }, checked_at: T }),
    { name: 'Pending submissions', state: PENDING_SOURCE_TEXT.cache, dataAt: null, age: AGE_UNAVAILABLE });
  assert.deepEqual(pendingRow({ ...base, snapshot: { snapshot_at: LEAP_BAD }, checked_at: T }),
    { name: 'Pending submissions', state: PENDING_SOURCE_TEXT.cache, dataAt: null, age: AGE_UNAVAILABLE });
  assert.deepEqual(pendingRow({ ...base, snapshot: { snapshot_at: LEAP_OK }, checked_at: '2024-03-02T00:00:00Z' }),
    { name: 'Pending submissions', state: PENDING_SOURCE_TEXT.cache, dataAt: LEAP_OK, age: '2 d' });
});

test('N1 installRow: impossible calendar dates degrade the row (cached as_of and live fetch instant); a real leap day gets its exact age', () => {
  const cachedText = 'Last good copy kept from an earlier build (the GitHub API was unavailable)';
  const liveText = 'Live: fetched from the GitHub API during this build';
  assert.deepEqual(installRow({ status: 'cached', as_of: FEB30 }, T), { name: 'alr releases', state: cachedText, dataAt: null, age: AGE_UNAVAILABLE });
  assert.deepEqual(installRow({ status: 'cached', as_of: LEAP_BAD }, T), { name: 'alr releases', state: cachedText, dataAt: null, age: AGE_UNAVAILABLE });
  assert.deepEqual(installRow({ status: 'cached', as_of: LEAP_OK }, '2024-02-29T03:00:00Z'), { name: 'alr releases', state: cachedText, dataAt: LEAP_OK, age: '3 h' });
  assert.deepEqual(installRow({ status: 'ok', as_of: null }, FEB30), { name: 'alr releases', state: liveText, dataAt: null, age: AGE_UNAVAILABLE });
  assert.deepEqual(installRow({ status: 'ok', as_of: null }, LEAP_OK), { name: 'alr releases', state: liveText, dataAt: LEAP_OK, age: 'less than 1 min' });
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

test('crateCiRow: the snapshot keeps its own date; age = fetch instant - snapshot; cache and none say so; bad dates degrade the row', () => {
  const live = 'Results branch of alire-crates-ci as of the sync of this build (unsigned, published by crate-CI)';
  const cached = 'Last good copy kept from an earlier build (this build has no successful sync of the results branch)';
  assert.deepEqual(crateCiRow({ snapshot_at: T, source: 'sync' }, plus(5 * H)), { name: 'Crate CI results', state: live, dataAt: T, age: '5 h' });
  assert.deepEqual(crateCiRow({ snapshot_at: T, source: 'cache' }, plus(3 * D)), { name: 'Crate CI results', state: cached, dataAt: T, age: '3 d' });
  assert.deepEqual(crateCiRow({ snapshot_at: null, source: 'none' }, T), {
    name: 'Crate CI results', state: 'Unavailable: this build has no successful sync of the results branch of alire-crates-ci and no earlier copy exists; pages show no CI data', dataAt: null, age: null,
  });
  // a snapshot without a source, or a source without a snapshot, is "unavailable" too (never an invented date)
  assert.equal(crateCiRow({ snapshot_at: null, source: 'sync' }, T).dataAt, null);
  assert.equal(crateCiRow({ snapshot_at: T, source: 'none' }, T).dataAt, null);
  assert.deepEqual(crateCiRow({ snapshot_at: FEB30, source: 'sync' }, T), { name: 'Crate CI results', state: live, dataAt: null, age: AGE_UNAVAILABLE });
  assert.deepEqual(crateCiRow({ snapshot_at: plus(S), source: 'cache' }, T), { name: 'Crate CI results', state: cached, dataAt: plus(S), age: AGE_UNAVAILABLE });
  assert.deepEqual(crateCiRow({ snapshot_at: T, source: 'sync' }, FEB30), { name: 'Crate CI results', state: live, dataAt: T, age: AGE_UNAVAILABLE });
});

test('loadExternal: a non-synced crate-CI source is published as a degradation (since = the fetch instant); a synced one is not', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'status-ci-'));
  try {
    const run = (crateCi?: { source: 'sync' | 'cache' | 'none'; reason: string | null; snapshotAt: string | null }) =>
      loadExternal({ fetcher: fixtureFetcher({}), cacheDir: null, fetchClock: () => new Date(Date.parse(T)), crateCi });
    const only = (e: Awaited<ReturnType<typeof run>>) => e.degraded.filter((d) => d.feature === 'crate-ci');
    assert.deepEqual(only(await run()), []);
    assert.deepEqual(only(await run({ source: 'sync', reason: null, snapshotAt: T })), []);
    assert.deepEqual(only(await run({ source: 'none', reason: 'no synced results tree', snapshotAt: null })),
      [{ feature: 'crate-ci', reason: 'results branch unavailable (no synced results tree); no earlier copy, pages show no CI data', since: T }]);
    assert.deepEqual(only(await run({ source: 'cache', reason: 'x', snapshotAt: plus(-D) })),
      [{ feature: 'crate-ci', reason: `results branch unavailable (x); showing the last good copy from ${plus(-D)}`, since: T }]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

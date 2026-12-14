// Lot B3-3: the rows and the legend of the figures panel's freshness table (src/lib/home-freshness.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshnessRows, presentStatuses, type Freshness } from '../../src/lib/home-freshness.ts';

const base: Freshness = { builtAt: '2026-12-14T19:20:45Z', indexSyncedAt: '2026-12-06T17:51:59Z', ciSnapshotAt: '2026-12-05T13:04:08Z', ciSource: 'sync' };

test('three rows in reading order: index, CI results, site build; each carries its time and status', () => {
  const rows = freshnessRows(base);
  assert.deepEqual(rows.map((r) => r.label), ['Index synchronised', 'CI results copied', 'Site built']);
  assert.deepEqual(rows.map((r) => r.status), ['synced', 'copied', 'built']);
  assert.equal(rows[0]!.at, base.indexSyncedAt);
  assert.equal(rows[1]!.at, base.ciSnapshotAt);
  assert.equal(rows[2]!.at, base.builtAt);
});

test('CI source: a copy kept from an earlier run says so; no source says no data', () => {
  assert.equal(freshnessRows({ ...base, ciSource: 'cache' })[1]!.status, 'kept copy');
  const none = freshnessRows({ ...base, ciSource: 'none', ciSnapshotAt: null })[1]!;
  assert.equal(none.status, 'no data');
  assert.equal(none.at, null);
});

test('a missing index sync is shown as unsynced, with no time', () => {
  const r = freshnessRows({ ...base, indexSyncedAt: null })[0]!;
  assert.equal(r.status, 'unsynced');
  assert.equal(r.at, null);
});

test('the legend lists only the statuses present, once each, in order of appearance', () => {
  const legend = presentStatuses(freshnessRows(base));
  assert.deepEqual(legend.map((l) => l.status), ['synced', 'copied', 'built']);
  const partial = presentStatuses(freshnessRows({ ...base, indexSyncedAt: null, ciSource: 'none', ciSnapshotAt: null }));
  assert.deepEqual(partial.map((l) => l.status), ['unsynced', 'no data', 'built']);
  assert.ok(!partial.some((l) => l.status === 'copied' || l.status === 'kept copy'));
});

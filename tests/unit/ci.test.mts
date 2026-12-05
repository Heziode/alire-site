// Crate-CI presentation rules (src/lib/ci.ts): staleness against the snapshot date, matrix shape, summaries. Synthetic values only (D-J14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CI_STATUS, STALE_AFTER_DAYS, buildMatrix, compareDotted, isCiStatus, isFresh, isStale, noRecentDetail, summarize, summaryText, type CiCell } from '../../src/lib/ci.ts';

const S = '2026-01-05T00:00:00Z';
const D = 86_400_000;
const before = (ms: number) => new Date(Date.parse(S) - ms).toISOString().replace('.000Z', 'Z');

test('isStale: the threshold is relative to the snapshot; exactly 90 days is still recent, one second more is stale', () => {
  assert.equal(STALE_AFTER_DAYS, 90);
  assert.equal(isStale(S, S), false);
  assert.equal(isStale(before(90 * D), S), false);
  assert.equal(isStale(before(90 * D + 1000), S), true);
  assert.equal(isStale(before(400 * D), S), true);
  assert.equal(isStale(new Date(Date.parse(S) + D).toISOString().replace('.000Z', 'Z'), S), false, 'a result after the snapshot is not "old"');
});

test('isStale: total. No date = not stale (untested); an invalid date or snapshot = stale, never a throw', () => {
  assert.equal(isStale(null, S), false);
  for (const bad of ['yesterday', '2026-02-30T00:00:00Z', '']) assert.equal(isStale(bad, S), true, bad);
  assert.equal(isStale(S, 'x'), true);
});

test('isFresh: untested is never fresh; a tested cell is fresh iff not stale', () => {
  assert.equal(isFresh(['14', 'linux', 'd', 'untested', null], S), false);
  assert.equal(isFresh(['14', 'linux', 'd', 'success', before(D)], S), true);
  assert.equal(isFresh(['14', 'linux', 'd', 'failing', before(91 * D)], S), false);
  assert.equal(isFresh(['14', 'linux', 'd', 'success', null], S), false);
});

test('every status has a label and a glyph; label never rests on the glyph', () => {
  for (const [k, v] of Object.entries(CI_STATUS)) {
    assert.equal(isCiStatus(k), true);
    assert.match(v.label, /^[A-Za-z]/);
    assert.ok(v.glyph.length > 0);
  }
  assert.equal(new Set(Object.values(CI_STATUS).map((v) => v.label)).size, Object.keys(CI_STATUS).length, 'labels are distinct');
  for (const bad of ['', 'Success', 'passed', null, undefined, 3, 'constructor', '__proto__']) assert.equal(isCiStatus(bad), false, String(bad));
});

test('compareDotted: numeric per segment, non-numeric after numbers, shorter first, never locale dependent', () => {
  const sorted = ['14.2.1', '9.0.0', '10.3.2', '13.2.2', '13', '13.2', 'x', '14.2.1a'].sort(compareDotted);
  assert.deepEqual(sorted, ['9.0.0', '10.3.2', '13', '13.2', '13.2.2', '14.2.1', '14.2.1a', 'x']);
  assert.equal(compareDotted('1.0', '1.0'), 0);
});

const cell = (gnat: string, os: string, distro: string, status: CiCell[3], at: string | null): CiCell => [gnat, os, distro, status, at];

test('buildMatrix: columns GNAT ascending, rows OS then distro, missing combinations null, one row per (OS, distro)', () => {
  const m = buildMatrix([
    cell('14.2.1', 'linux', 'ubuntu-24.04', 'success', S),
    cell('9.3.0', 'linux', 'ubuntu-24.04', 'failing', S),
    cell('14.2.1', 'macos', 'darwin-25.4.0', 'success', S),
    cell('14.2.1', 'linux', 'debian-12', 'untested', null),
  ]);
  assert.deepEqual(m.gnats, ['9.3.0', '14.2.1']);
  assert.deepEqual(m.rows.map((r) => `${r.os}/${r.distro}`), ['linux/debian-12', 'linux/ubuntu-24.04', 'macos/darwin-25.4.0']);
  assert.deepEqual(m.rows.map((r) => r.cells.map((c) => (c ? c[3] : null))), [[null, 'untested'], ['failing', 'success'], [null, 'success']]);
  assert.deepEqual(buildMatrix([]), { gnats: [], rows: [] });
});

test('summarize / summaryText: counts by group, stale and untested apart, exact sentence', () => {
  const cells = [
    cell('14', 'linux', 'a', 'success', before(D)), cell('14', 'linux', 'b', 'success', before(2 * D)),
    cell('14', 'linux', 'c', 'failing', before(D)), cell('14', 'linux', 'd', 'missing-dependencies', before(D)), cell('14', 'linux', 'e', 'unavailable', before(D)),
    cell('14', 'linux', 'f', 'internal-ci-error', before(D)), cell('14', 'linux', 'g', 'success', before(100 * D)), cell('14', 'linux', 'h', 'untested', null),
  ];
  const s = summarize(cells, S);
  assert.deepEqual(s, { pass: 2, fail: 1, unsupported: 2, error: 1, stale: 1, untested: 1, recent: 6 });
  assert.equal(summaryText(s), '2 pass, 1 fail, 2 missing dependencies or unavailable, 1 CI or alr error across 6 recent results; 1 older than 90 days (no recent data)');
  assert.equal(summaryText({ pass: 1, fail: 0, unsupported: 0, error: 2, stale: 0, untested: 0, recent: 3 }), '1 pass, 0 fail, 2 CI or alr errors across 3 recent results');
  assert.equal(summaryText({ pass: 1, fail: 0, unsupported: 0, error: 0, stale: 0, untested: 0, recent: 1 }), '1 pass, 0 fail across 1 recent result');
  assert.deepEqual(summarize([], S), { pass: 0, fail: 0, unsupported: 0, error: 0, stale: 0, untested: 0, recent: 0 });
});

test('noRecentDetail: untested-only, stale dated results and no result at all are three different statements (F3)', () => {
  const z = { pass: 0, fail: 0, unsupported: 0, error: 0, stale: 0, untested: 0, recent: 0 };
  assert.equal(noRecentDetail(null, 'below'), '');
  assert.equal(noRecentDetail(z, 'below'), '');
  assert.equal(noRecentDetail({ ...z, stale: 2 }, 'below'), ' Its results are older than 90 days before the snapshot (shown below for reference).');
  assert.equal(noRecentDetail({ ...z, stale: 2 }, 'link'), ' Its results are older than 90 days before the snapshot;');
  assert.equal(noRecentDetail({ ...z, untested: 3 }, 'below'), ' It has only "Not tested" entries (crate-CI has not run it yet) (shown below for reference).');
  assert.equal(noRecentDetail({ ...z, untested: 3 }, 'link'), ' It has only "Not tested" entries (crate-CI has not run it yet);');
  assert.doesNotMatch(noRecentDetail({ ...z, untested: 1 }, 'link'), /older than/);
  // a mix (N2): only the DATED results are old; the untested entries are undated and said apart. Matrix ('below') and summary ('link') variants.
  const mixed = summarize([['14', 'linux', 'a', 'success', before(100 * D)], ['14', 'linux', 'b', 'untested', null]], S);
  assert.deepEqual([mixed.stale, mixed.untested, mixed.recent], [1, 1, 0]);
  assert.equal(noRecentDetail(mixed, 'below'), ' Its dated results are older than 90 days before the snapshot, and its other entries are "Not tested" (crate-CI has not run them yet) (shown below for reference).');
  assert.equal(noRecentDetail(mixed, 'link'), ' Its dated results are older than 90 days before the snapshot, and its other entries are "Not tested" (crate-CI has not run them yet);');
  // end to end through summarize: an untested-only release
  assert.equal(noRecentDetail(summarize([['14', 'linux', 'd', 'untested', null]], S), 'link'), ' It has only "Not tested" entries (crate-CI has not run it yet);');
});

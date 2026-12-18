import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resultLinks, resultRecordHref, validRunUrl } from '../../src/lib/ci-links.ts';
import { parseEntry, indexRecords, serializeCache, parseCache } from '../../scripts/lib/crate-ci.mts';

// synthetic result: crate "fakecrate" 1.2.3, no real data
const PLACE = { crate: 'fakecrate', version: '1.2.3', os: 'linux', distro: 'ubuntu-24.04', gnat: '14.2.1' };
const RECORD = 'https://github.com/alire-project/alire-crates-ci/blob/results/status/fa/fakecrate/1.2.3/linux/ubuntu-24.04/gnat=14.2.1/fakecrate-1.2.3.yaml';
const RUN = 'https://github.com/alire-project/alire-crates-ci/actions/runs/123456789/job/987654321';
const SNAP = '2026-12-18T08:00:00Z';

test('option (a): the result file and its .yaml.log on the results branch, from the path segments', () => {
  assert.equal(resultRecordHref(PLACE), RECORD);
  assert.deepEqual(resultLinks(PLACE), { record: RECORD, log: `${RECORD}.log`, logIsRun: false });
  assert.ok(resultLinks(PLACE).log.endsWith('/fakecrate-1.2.3.yaml.log'));
});

test('two-letter prefix is the first two letters of the crate; a one-letter crate keeps what it has', () => {
  assert.match(resultRecordHref({ ...PLACE, crate: 'x' }), /\/status\/x\/x\/1\.2\.3\//);
});

test('option (b): a valid run_url is the build log and wins; the record link is kept', () => {
  assert.deepEqual(resultLinks({ ...PLACE, runUrl: RUN }), { record: RECORD, log: RUN, logIsRun: true });
});

test('option (b): an invalid run_url is ignored (other host, other repository, not a number)', () => {
  for (const bad of ['https://evil.example/actions/runs/1', 'https://github.com/alire-project/alire-crates-ci/actions/runs/x', 'javascript:alert(1)', 'https://github.com/alire-project/other/actions/runs/1']) {
    assert.equal(validRunUrl(bad), null, bad);
    assert.equal(resultLinks({ ...PLACE, runUrl: bad }).logIsRun, false, bad);
  }
  assert.equal(validRunUrl(RUN), RUN);
  assert.equal(validRunUrl(undefined), null);
});

const yaml = (extra = '') => [
  'badge: false', 'crate: fakecrate', 'distro: ubuntu-24.04', 'gnat: 14.2.1', 'last_attempt: 2026-12-10 12:00:00.000000+00:00',
  'platform: linux', 'status: success', 'version: 1.2.3', extra,
].filter(Boolean).join('\n') + '\n';
const REL = ['fa', 'fakecrate', '1.2.3', 'linux', 'ubuntu-24.04', 'gnat=14.2.1', 'fakecrate-1.2.3.yaml'];

test('parseEntry: a run_url key is carried when valid, dropped when not, absent when missing', () => {
  const withRun = parseEntry(REL, yaml(`run_url: ${RUN}`), SNAP);
  assert.ok('record' in withRun);
  assert.equal(withRun.record.runUrl, RUN);
  const bad = parseEntry(REL, yaml('run_url: https://evil.example/x'), SNAP);
  assert.ok('record' in bad);
  assert.equal('runUrl' in bad.record, false);
  const none = parseEntry(REL, yaml(), SNAP);
  assert.ok('record' in none);
  assert.equal('runUrl' in none.record, false);
});

test('indexRecords: a cell has a 6th element only when the record carries a run URL', () => {
  const ok = parseEntry(REL, yaml(`run_url: ${RUN}`), SNAP);
  const plain = parseEntry(REL, yaml(), SNAP);
  assert.ok('record' in ok && 'record' in plain);
  const live = new Map([['fakecrate', new Set(['1.2.3'])]]);
  const idx = indexRecords([ok.record, { ...plain.record, gnat: '13.2.0' }], live);
  const cells = idx.crates.get('fakecrate')!.get('1.2.3')!;
  assert.equal(cells.length, 2);
  const withUrl = cells.find((c) => c[0] === '14.2.1')!;
  const without = cells.find((c) => c[0] === '13.2.0')!;
  assert.equal(withUrl.length, 6);
  assert.equal(withUrl[5], RUN);
  assert.equal(without.length, 5);
});

test('cache: round-trip keeps the run URL; a bad URL in the cache invalidates the copy (total, never throws)', () => {
  const rec = parseEntry(REL, yaml(`run_url: ${RUN}`), SNAP);
  const plain = parseEntry(REL, yaml(), SNAP);
  assert.ok('record' in rec && 'record' in plain);
  const snap = { snapshot_at: SNAP, records: [rec.record, { ...plain.record, gnat: '13.2.0' }] };
  assert.deepEqual(parseCache(serializeCache(snap)), snap);
  const tampered = JSON.stringify({ snapshot_at: SNAP, rows: [['fakecrate', '1.2.3', '14.2.1', 'linux', 'ubuntu-24.04', 'success', '2026-12-10T12:00:00Z', 'https://evil.example/x']] });
  assert.equal(parseCache(tampered), null);
});

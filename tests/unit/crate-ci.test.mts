// Crate-CI results parser, loader and outputs (scripts/lib/crate-ci.mts). Literal values only on synthetic fixtures (D-J14); the one test
// on the live results tree (if the build synced one) checks invariants against an independent file count, never a literal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  CACHE_FILE, SNAPSHOT_MARKER, ciOutputs, indexRecords, loadCrateCi, parseAttemptDate, parseCache, parseEntry, parseFields, readResults, serializeCache,
  syncOutcomeProblem, type CiRecord,
} from '../../scripts/lib/crate-ci.mts';
import { toJson } from '../../scripts/lib/emit.mts';
import { crateCiDegradation } from '../../scripts/lib/external.mts';
import { SNAPSHOT_AT, resultYaml, writeCiFixture, writeResult } from '../fixtures/crates-ci/make.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'crate-ci-'));
const S = '2026-01-05T00:00:00Z';
/** The tests below are about the tree; the sync outcome gate has its own test. */
const OK = 'success';
const path = (o: Partial<Record<'crate' | 'version' | 'platform' | 'distro' | 'gnat' | 'file', string>> = {}) => {
  const crate = o.crate ?? 'zz_crate';
  const version = o.version ?? '1.0.0';
  return ['zz', crate, version, o.platform ?? 'linux', o.distro ?? 'ubuntu-24.04', `gnat=${o.gnat ?? '14.2.1'}`, o.file ?? `${crate}-${version}.yaml`];
};
const yaml = (o: Record<string, string> = {}) => resultYaml({ crate: 'zz_crate', version: '1.0.0', platform: 'linux', distro: 'ubuntu-24.04', gnat: '14.2.1', status: 'success', lastAttempt: '2026-01-04 10:00:00.5+00:00', ...o });

test('parseFields: top-level scalars only; log lines (indented list items) never count; first key wins; quotes removed', () => {
  const text = ['badge: false', 'log:', "- 'status: failing", '', "  status: failing'", '- "x"', "  version: 9", "platform: 'linux'", 'status: success', 'status: failing', 'gnat: "14.2.1"', ''].join('\n');
  assert.deepEqual(parseFields(text), { badge: 'false', log: '', platform: 'linux', status: 'success', gnat: '14.2.1' });
});

test('parseAttemptDate: UTC with fraction -> seconds; never / missing / impossible / non-UTC / garbage -> null', () => {
  assert.equal(parseAttemptDate('2026-03-09 01:18:55.961164+00:00'), '2026-03-09T01:18:55Z');
  assert.equal(parseAttemptDate('2026-03-09 01:18:55+00:00'), '2026-03-09T01:18:55Z');
  for (const bad of ['never', '', undefined, '2026-02-30 00:00:00.0+00:00', '2025-02-29 00:00:00+00:00', '2026-01-01 25:00:00+00:00', '2026-01-01 00:00:00+02:00', '2026-01-01T00:00:00Z', '2026-01-01 00:00:00']) {
    assert.equal(parseAttemptDate(bad), null, String(bad));
  }
});

test('parseEntry: a good entry, an untested entry (no date), and every skip reason with its exact message', () => {
  const ok = parseEntry(path(), yaml(), S);
  assert.deepEqual(ok, { record: { crate: 'zz_crate', version: '1.0.0', gnat: '14.2.1', platform: 'linux', distro: 'ubuntu-24.04', status: 'success', at: '2026-01-04T10:00:00Z' } });
  assert.deepEqual(parseEntry(path(), yaml({ status: 'untested', lastAttempt: 'never' }), S), { record: { crate: 'zz_crate', version: '1.0.0', gnat: '14.2.1', platform: 'linux', distro: 'ubuntu-24.04', status: 'untested', at: null } });
  assert.deepEqual(parseEntry(path(), yaml({ status: 'failing', lastAttempt: '2026-01-05 00:00:00+00:00' }), S), { record: { crate: 'zz_crate', version: '1.0.0', gnat: '14.2.1', platform: 'linux', distro: 'ubuntu-24.04', status: 'failing', at: S } }, 'dated exactly at the snapshot is allowed');
  const w = 'zz/zz_crate/1.0.0/linux/ubuntu-24.04/gnat=14.2.1/zz_crate-1.0.0.yaml';
  const cases: [string, ReturnType<typeof parseEntry>][] = [
    ['depth', parseEntry(path().slice(1), yaml(), S)],
    ['gnat dir', parseEntry(path({ gnat: '' }), yaml(), S)],
    ['file name', parseEntry(path({ file: 'other-1.0.0.yaml' }), yaml(), S)],
    ['crate', parseEntry(path(), yaml({ crate: 'other' }), S)],
    ['version', parseEntry(path(), yaml({ version: '2.0.0' }), S)],
    ['platform', parseEntry(path(), yaml({ platform: 'macos' }), S)],
    ['distro', parseEntry(path(), yaml({ distro: 'arch' }), S)],
    ['gnat', parseEntry(path(), yaml({ gnat: '13.1.0' }), S)],
    ['status', parseEntry(path(), yaml({ status: 'exploded' }), S)],
    ['missing date', parseEntry(path(), yaml({ lastAttempt: 'never' }), S)],
    ['impossible date', parseEntry(path(), yaml({ lastAttempt: '2026-02-30 00:00:00+00:00' }), S)],
    ['after snapshot', parseEntry(path(), yaml({ lastAttempt: '2026-01-05 00:00:01+00:00' }), S)],
  ];
  assert.deepEqual(cases.map(([k, r]) => [k, 'skip' in r ? r.skip : null]), [
    ['depth', 'zz_crate/1.0.0/linux/ubuntu-24.04/gnat=14.2.1/zz_crate-1.0.0.yaml: unexpected path depth 6 (expected 7)'],
    ['gnat dir', `${w.replace('gnat=14.2.1', 'gnat=')}: directory "gnat=" is not gnat=<version>`],
    ['file name', `${w.replace('zz_crate-1.0.0.yaml', 'other-1.0.0.yaml')}: file name is not zz_crate-1.0.0.yaml`],
    ['crate', `${w}: crate "other" disagrees with the path ("zz_crate")`],
    ['version', `${w}: version "2.0.0" disagrees with the path ("1.0.0")`],
    ['platform', `${w}: platform "macos" disagrees with the path ("linux")`],
    ['distro', `${w}: distro "arch" disagrees with the path ("ubuntu-24.04")`],
    ['gnat', `${w}: gnat "13.1.0" disagrees with the path ("14.2.1")`],
    ['status', `${w}: unknown status "exploded"`],
    ['missing date', `${w}: last_attempt "never" is missing or not a valid UTC date`],
    ['impossible date', `${w}: last_attempt "2026-02-30 00:00:00+00:00" is missing or not a valid UTC date`],
    ['after snapshot', `${w}: last_attempt 2026-01-05T00:00:01Z is after the snapshot ${S}`],
  ]);
  // a field absent from the file is a disagreement too, never a crash
  assert.deepEqual(parseEntry(path(), 'status: success\n', S), { skip: `${w}: crate "(missing)" disagrees with the path ("zz_crate")` });
});

test('readResults on the synthetic tree: exact records, every skip warned, logs never read', () => {
  const dir = tmp();
  try {
    const names = { recent: { name: 'aa_recent', version: '1.0.0' }, staleOnly: { name: 'bb_stale', version: '2.0.0' }, none: { name: 'cc_none', version: '3.0.0' } };
    writeCiFixture(dir, names);
    const logPath = join(dir, 'status', 'aa', 'aa_recent', '1.0.0', 'linux', 'ubuntu-24.04', 'gnat=14.2.1', 'aa_recent-1.0.0.yaml.log');
    writeFileSync(logPath, 'status: failing\n'); // a raw log next to a result: ignored, not even a warning
    const warns: string[] = [];
    const { records, skipped } = readResults(dir, SNAPSHOT_AT, (m) => warns.push(m));
    assert.equal(records.length, 10); // 8 cells of the recent crate + 1 stale-only + 1 release unknown to the index
    assert.equal(skipped, 2);
    assert.equal(warns.length, 2);
    assert.match(warns.join('\n'), /crate-ci: skipped aa\/aa_recent\/1\.0\.0\/linux\/arch\/gnat=14\.2\.1\/aa_recent-1\.0\.0\.yaml: last_attempt "2026-02-30 00:00:00\.000000\+00:00" is missing or not a valid UTC date/);
    assert.match(warns.join('\n'), /crate-ci: skipped README\.txt: not a result file/);
    assert.equal(records.filter((r) => r.crate === 'aa_recent' && r.version === '1.0.0').length, 8);
    assert.deepEqual(records.find((r) => r.distro === 'debian-12'), { crate: 'aa_recent', version: '1.0.0', gnat: '14.2.1', platform: 'linux', distro: 'debian-12', status: 'untested', at: null });
    // deterministic order: the same tree read twice gives the same records
    assert.deepEqual(readResults(dir, SNAPSHOT_AT, () => {}).records, records);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('cache: roundtrip, and any malformed copy is rejected as a whole', () => {
  const rec: CiRecord[] = [
    { crate: 'a', version: '1', gnat: '14', platform: 'linux', distro: 'd', status: 'success', at: '2026-01-01T00:00:00Z' },
    { crate: 'a', version: '1', gnat: '14', platform: 'linux', distro: 'e', status: 'untested', at: null },
  ];
  assert.deepEqual(parseCache(serializeCache({ snapshot_at: S, records: rec })), { snapshot_at: S, records: rec });
  const row = ['a', '1', '14', 'linux', 'd', 'success', '2026-01-01T00:00:00Z'];
  const good = (rows: unknown[], at: unknown = S) => JSON.stringify({ snapshot_at: at, rows });
  assert.notEqual(parseCache(good([row])), null);
  for (const bad of [
    'not json', '[]', 'null', good([row], 'yesterday'), good([row], '2026-02-30T00:00:00Z'), JSON.stringify({ snapshot_at: S }), good([row.slice(1)]),
    good([[...row.slice(0, 5), 'exploded', row[6]]]), good([[...row.slice(0, 6), '2026-02-30T00:00:00Z']]), good([[...row.slice(0, 6), '2026-01-06T00:00:00Z']]),
    good([[...row.slice(0, 5), 'untested', '2026-01-01T00:00:00Z']]), good([['', ...row.slice(1)]]), good([[1, ...row.slice(1)]]),
  ]) assert.equal(parseCache(bad), null, bad);
});

function tree(dir: string, snapshot: string | null = S) {
  mkdirSync(dir, { recursive: true });
  writeResult(dir, { crate: 'zz_crate', version: '1.0.0', platform: 'linux', distro: 'ubuntu-24.04', gnat: '14.2.1', status: 'success', lastAttempt: '2026-01-04 10:00:00+00:00' });
  if (snapshot !== null) writeFileSync(join(dir, SNAPSHOT_MARKER), snapshot + '\n');
}

test('loadCrateCi: synced tree -> cache written; tree gone -> last good copy with its own date; copy invalid -> none', () => {
  const root = tmp();
  try {
    const dir = join(root, 'tree');
    const cachePath = join(root, 'cache', CACHE_FILE);
    tree(dir);
    const a = loadCrateCi({ syncOutcome: OK, dir, cachePath });
    assert.equal(a.source, 'sync');
    assert.equal(a.reason, null);
    assert.equal(a.snapshot!.snapshot_at, S);
    assert.equal(a.snapshot!.records.length, 1);
    assert.ok(existsSync(cachePath));
    const b = loadCrateCi({ syncOutcome: OK, dir: join(root, 'gone'), cachePath });
    assert.equal(b.source, 'cache');
    assert.equal(b.reason, 'no synced results tree');
    assert.deepEqual(b.snapshot, a.snapshot);
    writeFileSync(cachePath, '{"snapshot_at":"yesterday","rows":[]}');
    const c = loadCrateCi({ syncOutcome: OK, dir: join(root, 'gone'), cachePath });
    assert.equal(c.source, 'none');
    assert.equal(c.snapshot, null);
    assert.equal(c.reason, 'no synced results tree; the last-good copy is unreadable or invalid');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('loadCrateCi: every unusable tree degrades with its own reason, never throws; no cache = none', () => {
  const root = tmp();
  try {
    const none = (dir: string | null, why: string, warn?: (m: string) => void) => {
      const r = loadCrateCi({ syncOutcome: OK, dir, cachePath: null, warn });
      assert.equal(r.source, 'none');
      assert.equal(r.snapshot, null);
      assert.equal(r.reason, why);
    };
    none(null, 'no synced results tree');
    none(join(root, 'absent'), 'no synced results tree');
    mkdirSync(join(root, 'nostatus'));
    none(join(root, 'nostatus'), 'the synced tree has no status/ directory');
    tree(join(root, 'nomarker'), null);
    none(join(root, 'nomarker'), `snapshot date marker ${SNAPSHOT_MARKER} is missing or not an RFC 3339 UTC instant (a sync that failed or was interrupted leaves none)`);
    tree(join(root, 'badmarker'), '2026-02-30T00:00:00Z');
    none(join(root, 'badmarker'), `snapshot date marker ${SNAPSHOT_MARKER} is missing or not an RFC 3339 UTC instant (a sync that failed or was interrupted leaves none)`);
    // a format change: entries exist but none parses -> degraded, not "no results"
    const warns: string[] = [];
    mkdirSync(join(root, 'junk', 'status', 'zz'), { recursive: true });
    writeFileSync(join(root, 'junk', 'status', 'zz', 'x.yaml'), 'whatever: 1\n');
    writeFileSync(join(root, 'junk', SNAPSHOT_MARKER), S + '\n');
    none(join(root, 'junk'), 'none of the 1 entries could be parsed', (m) => warns.push(m));
    assert.equal(warns.length, 1);
    assert.match(warns[0]!, /unexpected path depth 2/);
    // status/ present but empty: a valid, empty snapshot (nothing was skipped)
    mkdirSync(join(root, 'empty', 'status'), { recursive: true });
    writeFileSync(join(root, 'empty', SNAPSHOT_MARKER), S + '\n');
    const e = loadCrateCi({ syncOutcome: OK, dir: join(root, 'empty'), cachePath: null });
    assert.deepEqual([e.source, e.snapshot], ['sync', { snapshot_at: S, records: [] }]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('loadCrateCi: a cache that cannot be written warns and does not fail', () => {
  const root = tmp();
  try {
    tree(join(root, 'tree'));
    writeFileSync(join(root, 'blocker'), 'a file where a directory is needed');
    const warns: string[] = [];
    const r = loadCrateCi({ syncOutcome: OK, dir: join(root, 'tree'), cachePath: join(root, 'blocker', CACHE_FILE), warn: (m) => warns.push(m) });
    assert.equal(r.source, 'sync');
    assert.equal(warns.length, 1);
    assert.match(warns[0]!, /^crate-ci: WARNING last-good copy could NOT be written/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('loadCrateCi (N1): a complete tree with a valid marker is used ONLY when the sync outcome is success; anything else = cache, else none, cache untouched', () => {
  const root = tmp();
  try {
    const dir = join(root, 'tree');
    const cachePath = join(root, 'cache', CACHE_FILE);
    tree(dir);
    const cases: [string | undefined, string][] = [
      [undefined, 'no sync outcome for this build (CRATE_CI_SYNC is not set: no sync step ran before it)'],
      ['', 'no sync outcome for this build (CRATE_CI_SYNC is not set: no sync step ran before it)'],
      ['failure', 'the sync step of this build did not succeed (CRATE_CI_SYNC=failure)'],
      ['cancelled', 'the sync step of this build did not succeed (CRATE_CI_SYNC=cancelled)'],
      ['skipped', 'the sync step of this build did not succeed (CRATE_CI_SYNC=skipped)'],
      ['Success', 'CRATE_CI_SYNC is not a sync outcome'],
      ['ok; <b>', 'CRATE_CI_SYNC is not a sync outcome'],
    ];
    for (const [outcome, why] of cases) {
      assert.equal(syncOutcomeProblem(outcome), why);
      const r = loadCrateCi({ syncOutcome: outcome, dir, cachePath });
      assert.deepEqual([r.source, r.snapshot, r.reason], ['none', null, why], String(outcome));
      assert.equal(existsSync(cachePath), false, 'a build that did not sync never writes the last-good copy');
    }
    assert.equal(syncOutcomeProblem('success'), null);
    const good = loadCrateCi({ syncOutcome: 'success', dir, cachePath });
    assert.deepEqual([good.source, good.reason, good.snapshot!.snapshot_at], ['sync', null, S]);
    const failed = loadCrateCi({ syncOutcome: 'failure', dir, cachePath });
    assert.deepEqual([failed.source, failed.reason, failed.snapshot], ['cache', 'the sync step of this build did not succeed (CRATE_CI_SYNC=failure)', good.snapshot]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

const rec = (crate: string, version: string, gnat: string, status: CiRecord['status'], at: string | null, distro = 'd'): CiRecord => ({ crate, version, gnat, platform: 'linux', distro, status, at });
const crates = [
  { name: 'aa', versions: [{ version: '2.0.0' }, { version: '1.0.0' }] },
  { name: 'bb', versions: [{ version: '1.0.0' }] },
];

test('indexRecords / ciOutputs: only releases of the index are published; stale flags are relative to the snapshot; JSON first, no clock', () => {
  const records = [
    rec('aa', '1.0.0', '14.2.1', 'success', '2026-01-04T00:00:00Z'),
    rec('aa', '1.0.0', '13.2.2', 'failing', '2025-10-07T00:00:00Z'), // exactly 90 days before the snapshot: recent
    rec('aa', '1.0.0', '12.2.1', 'failing', '2025-10-06T23:59:59Z'), // one second more: stale
    rec('aa', '2.0.0', '14.2.1', 'untested', null),
    rec('aa', '9.9.9', '14.2.1', 'success', '2026-01-01T00:00:00Z'), // not in the index
    rec('removed', '1.0.0', '14.2.1', 'success', '2026-01-01T00:00:00Z'), // crate not in the index
  ];
  const idx = indexRecords(records, new Map([['aa', new Set(['1.0.0', '2.0.0'])]]));
  assert.equal(idx.dropped, 2);
  assert.deepEqual([...idx.crates.keys()], ['aa']);
  const out = ciOutputs({ snapshot: { snapshot_at: S, records }, source: 'sync', reason: null, skipped: 0 }, crates, toJson);
  assert.deepEqual([...out.api.keys()], ['ci/aa.json', 'ci.json']);
  assert.equal(out.dropped, 2);
  const meta = JSON.parse(out.api.get('ci.json')!);
  assert.deepEqual({ ...meta, notice: typeof meta.notice }, {
    schema_version: '1.0', source: 'sync', snapshot_at: S, stale_after_days: 90, notice: 'string', crates_with_results: 1, releases_with_results: 2, results: 4,
  });
  assert.match(meta.notice, /unsigned, published by crate-CI/);
  assert.match(meta.notice, /environment problem/);
  const aa = JSON.parse(out.api.get('ci/aa.json')!);
  assert.deepEqual(aa.releases.map((r: { version: string }) => r.version), ['2.0.0', '1.0.0'], 'releases in the index order (newest first)');
  assert.deepEqual(aa.releases[1].results.map((r: { gnat: string; stale: boolean }) => [r.gnat, r.stale]), [['12.2.1', true], ['13.2.2', false], ['14.2.1', false]]);
  assert.deepEqual(aa.releases[0].results, [{ gnat: '14.2.1', os: 'linux', distro: 'd', status: 'untested', tested_at: null, stale: false }]);
  assert.deepEqual(out.pages.crates.aa!['2.0.0'], [['14.2.1', 'linux', 'd', 'untested', null]]);
  assert.equal(out.pages.snapshot_at, S);
  assert.equal(out.api.get('ci.json')!.endsWith('\n'), true);
  // pure: the same inputs give the same bytes
  const again = ciOutputs({ snapshot: { snapshot_at: S, records: [...records].reverse() }, source: 'sync', reason: null, skipped: 0 }, crates, toJson);
  assert.deepEqual([...again.api], [...out.api]);
  assert.deepEqual(again.pages, out.pages);
});

test('ciOutputs without data: ci.json says so (null snapshot), no per-crate file, empty page data', () => {
  const out = ciOutputs({ snapshot: null, source: 'none', reason: 'x', skipped: 0 }, crates, toJson);
  assert.deepEqual([...out.api.keys()], ['ci.json']);
  const meta = JSON.parse(out.api.get('ci.json')!);
  assert.equal(meta.snapshot_at, null);
  assert.equal(meta.source, 'none');
  assert.equal(meta.results, 0);
  assert.deepEqual(out.pages, { snapshot_at: null, crates: {} });
  assert.deepEqual(out.meta, { snapshot_at: null, source: 'none' });
  // a snapshot with no result for any release of the index is a valid empty snapshot
  const empty = ciOutputs({ snapshot: { snapshot_at: S, records: [] }, source: 'cache', reason: 'y', skipped: 0 }, crates, toJson);
  assert.deepEqual([...empty.api.keys()], ['ci.json']);
  assert.deepEqual(empty.meta, { snapshot_at: S, source: 'cache' });
});

test('crateCiDegradation: only a non-synced source degrades, with the reason and the copy date', () => {
  assert.equal(crateCiDegradation({ source: 'sync', reason: null, snapshotAt: S }), null);
  assert.deepEqual(crateCiDegradation({ source: 'cache', reason: 'no synced results tree', snapshotAt: S }), { reason: `results branch unavailable (no synced results tree); showing the last good copy from ${S}` });
  assert.deepEqual(crateCiDegradation({ source: 'none', reason: null, snapshotAt: null }), { reason: 'results branch unavailable (unknown reason); no earlier copy, pages show no CI data' });
});

// The live tree (only present when a sync ran): invariants against an independent count, never literals. This checks the PARSER on
// whatever tree is there, so it vouches for the outcome (OK); whether a build may publish that tree is the outcome gate, tested above.
test('live results tree: every result file is a record or a counted skip; records are valid, unique and not after the snapshot', () => {
  const dir = resolve(process.env.ALIRE_CRATES_CI_DIR ?? join(import.meta.dirname, '../../../.cache/alire-crates-ci'));
  const load = loadCrateCi({ syncOutcome: OK, dir, cachePath: null });
  if (!existsSync(join(dir, 'status'))) {
    assert.equal(load.source, 'none');
    assert.equal(load.snapshot, null);
    return;
  }
  const count = (d: string): number => readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? count(join(d, e.name)) : e.name.endsWith('.yaml') ? 1 : 0), 0);
  if (load.source === 'none') { assert.ok(load.reason, 'an unusable live tree always says why'); return; }
  assert.equal(load.source, 'sync');
  const snap = load.snapshot!;
  assert.equal(snap.records.length + load.skipped >= count(join(dir, 'status')), true, 'every .yaml file is a record or a skip');
  const keys = new Set<string>();
  for (const r of snap.records) {
    assert.equal(keys.has(JSON.stringify([r.crate, r.version, r.gnat, r.platform, r.distro])), false);
    keys.add(JSON.stringify([r.crate, r.version, r.gnat, r.platform, r.distro]));
    assert.equal(r.status === 'untested' ? r.at === null : r.at !== null && r.at <= snap.snapshot_at, true);
  }
});

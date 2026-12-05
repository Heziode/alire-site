// Tombstones + release dates from git history, on a SYNTHETIC repository built in a temp dir (the real clone is never touched).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { foldHistory, manifestKey, parseNameStatus, readHistory } from '../../scripts/lib/history.mts';
import { buildTombstones, incidentsUrl, parseTombstoneOverrides } from '../../scripts/lib/tombstones.mts';
import { readIndexGit } from '../../scripts/lib/git.mts';
import { readIndex } from '../../scripts/lib/manifest.mts';
import { applyReleaseDates, buildCrates } from '../../scripts/lib/model.mts';
import { buildOutputs } from '../../scripts/lib/emit.mts';
import { badgeJson, removedBadgeJson } from '../../scripts/lib/badge.mts';
import { root } from './helpers.mts';

const D1 = '2024-01-10T10:00:00Z';
const D2 = '2024-02-20T10:00:00Z';
const D3 = '2024-03-05T10:00:00Z';
const D4 = '2024-04-15T10:00:00Z';

function sh(cwd: string, args: string[], date?: string) {
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.org', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.org', ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}) };
  return execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd, env, encoding: 'utf8' }).trim();
}
const manifest = (name: string, version: string, extra = '') => `name = "${name}"\nversion = "${version}"\ndescription = "d"\n${extra}`;
function put(repo: string, crate: string, file: string, text: string) {
  const p = join(repo, 'index', crate.slice(0, 2), crate, file);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
}
function rm(repo: string, crate: string, file?: string) {
  rmSync(join(repo, 'index', crate.slice(0, 2), crate, file ?? ''), { recursive: true, force: true });
}

/**
 * c1 (D1): aa_one 1.0.0, bb_two 1.0.0 (depends on aa_one) + bb_two-external
 * c2 (D2): aa_one 1.1.0
 * c3 (D3): bb_two removed entirely  -> crate tombstone
 * c4 (D4): aa_one 1.0.0 removed     -> a deleted RELEASE of a live crate: not a crate tombstone
 */
function fixtureRepo() {
  const repo = mkdtempSync(join(tmpdir(), 'tomb-'));
  sh(repo, ['init', '-q', '-b', 'stable-1.4.0']);
  put(repo, 'aa_one', 'aa_one-1.0.0.toml', manifest('aa_one', '1.0.0'));
  put(repo, 'bb_two', 'bb_two-1.0.0.toml', manifest('bb_two', '1.0.0', '[[depends-on]]\naa_one = "*"\n'));
  put(repo, 'bb_two', 'bb_two-external.toml', 'name = "bb_two"\ndescription = "d"\n[[external]]\nkind = "system"\n');
  sh(repo, ['add', '-A']); sh(repo, ['commit', '-qm', 'c1'], D1);
  put(repo, 'aa_one', 'aa_one-1.1.0.toml', manifest('aa_one', '1.1.0'));
  sh(repo, ['add', '-A']); sh(repo, ['commit', '-qm', 'c2'], D2);
  rm(repo, 'bb_two');
  sh(repo, ['add', '-A']); sh(repo, ['commit', '-qm', 'c3'], D3);
  rm(repo, 'aa_one', 'aa_one-1.0.0.toml');
  sh(repo, ['add', '-A']); sh(repo, ['commit', '-qm', 'c4'], D4);
  return repo;
}
// git prints committer dates with a numeric offset; compare instants, not strings.
const same = (a: string | undefined, b: string) => assert.equal(new Date(a ?? 'x').getTime(), new Date(b).getTime(), `${a} vs ${b}`);

test('parseNameStatus / manifestKey: paths, statuses, non-manifest files ignored', () => {
  const out = '@@aaa\t2024-01-01T00:00:00Z\nA\tindex/ha/hal/hal-1.0.0.toml\nD\tindex/ha/hal/hal-external.toml\nM\tREADME.md\n\n@@bbb\t2024-01-02T00:00:00Z\n';
  const e = parseNameStatus(out);
  assert.deepEqual(e.map((x) => [x.commit, x.status, x.path]), [['aaa', 'A', 'index/ha/hal/hal-1.0.0.toml'], ['aaa', 'D', 'index/ha/hal/hal-external.toml'], ['aaa', 'M', 'README.md']]);
  assert.deepEqual(manifestKey('index/ha/hal/hal-1.0.0.toml'), { crate: 'hal', key: 'hal@1.0.0', external: false, version: '1.0.0' });
  assert.equal(manifestKey('index/ha/hal/hal-external.toml')!.external, true);
  assert.equal(manifestKey('index/index.toml'), null);
  assert.equal(manifestKey('index/ha/hal/other-1.0.0.toml'), null);
});

test('readHistory on a synthetic repo: first-add dates and newest deletion per crate', () => {
  const repo = fixtureRepo();
  try {
    const h = readHistory(repo, new Set());
    same(h.adds.get('aa_one@1.0.0'), D1);
    same(h.adds.get('aa_one@1.1.0'), D2);
    same(h.adds.get('bb_two@1.0.0'), D1);
    const bb = h.deletions.get('bb_two')!;
    same(bb.date, D3);
    assert.deepEqual(bb.versions, ['1.0.0']);
    assert.match(bb.commit, /^[0-9a-f]{40}$/);
    const aa = h.deletions.get('aa_one')!;
    same(aa.date, D4);
    assert.deepEqual(aa.versions, ['1.0.0']);

    // tombstones: only the crate that is gone entirely; the deleted release of a live crate is not one
    const t = buildTombstones(h, new Set(['aa_one']), []);
    assert.deepEqual(t.map((x) => [x.name, x.source, x.removed_versions, x.reason, x.incident_url]), [['bb_two', 'git', ['1.0.0'], null, null]]);
    same(t[0]!.removed_on, D3);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('first-add wins over re-adds; shallow-boundary commits never give a date', () => {
  const e = [
    { commit: 'c3', date: '2024-03-01T00:00:00Z', status: 'A', path: 'index/aa/aa_one/aa_one-1.0.0.toml' }, // re-add after a delete
    { commit: 'c2', date: '2024-02-01T00:00:00Z', status: 'D', path: 'index/aa/aa_one/aa_one-1.0.0.toml' },
    { commit: 'c1', date: '2024-01-01T00:00:00Z', status: 'A', path: 'index/aa/aa_one/aa_one-1.0.0.toml' },
    { commit: 'c1', date: '2024-01-01T00:00:00Z', status: 'A', path: 'index/aa/aa_one/aa_one-0.9.0.toml' },
  ];
  assert.equal(foldHistory(e, new Set()).adds.get('aa_one@1.0.0'), '2024-01-01T00:00:00Z');
  const boundary = foldHistory(e, new Set(['c1']));
  assert.equal(boundary.adds.get('aa_one@0.9.0'), undefined, 'only added in the boundary commit: unknown');
  assert.equal(boundary.adds.get('aa_one@1.0.0'), '2024-03-01T00:00:00Z', 'a real add inside the window still counts');
});

test('real shallow clone of the synthetic repo: pre-window releases stay null, tombstone detection degrades to none', () => {
  const repo = fixtureRepo();
  const clone = mkdtempSync(join(tmpdir(), 'tomb-shallow-'));
  try {
    execFileSync('git', ['clone', '-q', '--depth', '1', `file://${repo}`, clone]);
    const info = readIndexGit(clone);
    assert.equal(info.shallow.size, 1);
    const h = readHistory(clone, info.shallow);
    assert.equal(h.adds.size, 0, 'the only commit is the shallow boundary: it lists every file as added');
    assert.equal(h.deletions.size, 0);
    const crates = buildCrates(readIndex(join(clone, 'index')));
    applyReleaseDates(crates, h.adds);
    assert.deepEqual(crates.flatMap((c) => c.versions.map((v) => v.added_on)), [null]);
    assert.deepEqual(crates.map((c) => c.indexed_since), [null]);
  } finally { rmSync(repo, { recursive: true, force: true }); rmSync(clone, { recursive: true, force: true }); }
});

test('release dates + indexed_since from the full synthetic history', () => {
  const repo = fixtureRepo();
  try {
    const crates = buildCrates(readIndex(join(repo, 'index')));
    applyReleaseDates(crates, readHistory(repo, new Set()).adds);
    const aa = crates.find((c) => c.name === 'aa_one')!;
    assert.deepEqual(aa.versions.map((v) => v.version), ['1.1.0']);
    same(aa.versions[0]!.added_on!, D2);
    same(aa.indexed_since!, D2);
    // one dated release + one undated release => "since" would be a false statement: null
    const partial = buildCrates(readIndex(join(repo, 'index')));
    partial[0]!.versions.push({ ...partial[0]!.versions[0]!, version: '0.1.0' });
    applyReleaseDates(partial, new Map([['aa_one@1.1.0', D2]]));
    assert.equal(partial[0]!.versions[1]!.added_on, null);
    assert.equal(partial[0]!.indexed_since, null);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('override file: parsing, validation, merge with git, live-name conflict', () => {
  const ok = parseTombstoneOverrides('[[tombstone]]\nname = "old_one"\nremoved_on = 2023-05-01\nreason = "withdrawn"\nincident_url = "https://github.com/alire-project/alire-index/issues/1"\n[[tombstone]]\nname = "bb_two"\nremoved_on = "2024-03-06"\n');
  assert.deepEqual(ok.map((o) => [o.name, o.removed_on, o.reason, o.incident_url]), [
    ['old_one', '2023-05-01', 'withdrawn', 'https://github.com/alire-project/alire-index/issues/1'],
    ['bb_two', '2024-03-06', null, null],
  ]);
  assert.deepEqual(parseTombstoneOverrides(''), []);
  for (const [bad, re] of [
    ['[[tombstone]]\nname = "Bad-Name"\nremoved_on = 2023-05-01\n', /"name" must match/],
    ['[[tombstone]]\nname = "x"\n', /"removed_on" must be a date/],
    ['[[tombstone]]\nname = "x"\nremoved_on = "soon"\n', /"removed_on" must be a date/],
    ['[[tombstone]]\nname = "x"\nremoved_on = 2023-05-01\nincident_url = "javascript:alert(1)"\n', /not a safe http\(s\) URL/],
    ['[[tombstone]]\nname = "x"\nremoved_on = 2023-05-01\n[[tombstone]]\nname = "x"\nremoved_on = 2023-05-02\n', /duplicate/],
    ['tombstone = 3\n', /array of tables/],
    ['name = \n', /invalid TOML/],
  ] as const) assert.throws(() => parseTombstoneOverrides(bad), re, bad);

  const repo = fixtureRepo();
  try {
    const h = readHistory(repo, new Set());
    const merged = buildTombstones(h, new Set(['aa_one']), ok);
    assert.deepEqual(merged.map((t) => [t.name, t.source]), [['bb_two', 'config'], ['old_one', 'config']]);
    assert.equal(merged[0]!.removed_on, '2024-03-06', 'the override wins on date');
    assert.deepEqual(merged[0]!.removed_versions, ['1.0.0'], 'versions still come from git');
    assert.match(merged[0]!.removed_commit!, /^[0-9a-f]{40}$/);
    assert.throws(() => buildTombstones(h, new Set(['aa_one', 'old_one']), ok), /"old_one" is listed as removed but is present in the index/);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('outputs: tombstones.json, "removed" badge in the live byte format, purge from every list', () => {
  const repo = fixtureRepo();
  try {
    const crates = buildCrates(readIndex(join(repo, 'index'))); // HEAD: bb_two is gone
    const tombs = buildTombstones(readHistory(repo, new Set()), new Set(crates.map((c) => c.name)), []);
    const git = { commit: 'a'.repeat(40), committed_at: D4, branch: 'stable-1.4.0' };
    const o = buildOutputs(crates, git, { tombstones: tombs, meta: { builtAt: '2026-12-05T00:00:00Z', indexSyncedAt: '2026-12-05T00:00:00Z', indexSyncedMethod: 'marker', generatorCommit: null } });

    const tj = JSON.parse(o.api.get('tombstones.json')!);
    assert.deepEqual(Object.keys(tj), ['schema_version', 'incidents_url', 'tombstones']);
    assert.equal(tj.incidents_url, 'https://github.com/alire-project/alire-index/blob/stable-1.4.0/INCIDENTS.md');
    assert.deepEqual(Object.keys(tj.tombstones[0]), ['name', 'removed_on', 'removed_commit', 'removed_versions', 'source', 'reason', 'incident_url']);
    assert.equal(tj.tombstones[0].name, 'bb_two');

    // badge: same bytes as a live badge with label/message swapped (hal fixture = live capture)
    const hal = readFileSync(join(root, 'tests/fixtures/badges/hal.json'), 'utf8');
    const expected = hal.replace('"label": "hal"', '"label": "bb_two"').replace(/"message": "[^"]*"/, '"message": "removed"');
    assert.equal(o.badges.get('bb_two.json'), expected);
    assert.equal(removedBadgeJson('bb_two'), badgeJson('bb_two', 'removed'));
    assert.equal(JSON.parse(o.badges.get('bb_two.json')!).message, 'removed');

    // purge: nowhere else
    assert.equal(o.api.has('crates/bb_two.json'), false);
    for (const f of ['index.json', 'search-index.json']) assert.ok(!o.api.get(f)!.includes('bb_two'), f);
    assert.deepEqual(JSON.parse(o.api.get('crates/aa_one.json')!).dependents, [], 'bb_two no longer lists as a dependent');
    for (const [f, text] of o.api) if (f !== 'tombstones.json') assert.ok(!text.includes('bb_two'), `${f} still mentions the removed crate`);
    assert.deepEqual([...o.badges.keys()].filter((f) => f.startsWith('bb_')), ['bb_two.json']);
    assert.throws(() => buildOutputs(crates, git, { tombstones: [{ ...tombs[0]!, name: 'aa_one' }] }), /also a live crate/);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('incidentsUrl: branch name is validated', () => {
  assert.equal(incidentsUrl('stable-1.4.0'), 'https://github.com/alire-project/alire-index/blob/stable-1.4.0/INCIDENTS.md');
  assert.equal(incidentsUrl('HEAD'), 'https://github.com/alire-project/alire-index/blob/master/INCIDENTS.md');
  assert.equal(incidentsUrl('a b"><x'), 'https://github.com/alire-project/alire-index/blob/master/INCIDENTS.md');
});

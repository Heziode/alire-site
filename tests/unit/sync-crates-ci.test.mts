// scripts/sync-crates-ci.sh against a synthetic local remote (no network): sparse (results only, never the raw logs), the snapshot marker is the
// committer date of the fetched head, a failed sync exits non-zero. Its exit status is the sync OUTCOME the workflow passes to the build
// (CRATE_CI_SYNC = the step's outcome): the loader reads the tree only on `success`, whatever the tree and its marker hold (N1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { CACHE_FILE, SNAPSHOT_MARKER, loadCrateCi, treeMismatch } from '../../scripts/lib/crate-ci.mts';
import { crateCiDegradation } from '../../scripts/lib/external.mts';
import { crateCiRow } from '../../src/lib/status.ts';
import { resultYaml } from '../fixtures/crates-ci/make.mjs';

const script = resolve(import.meta.dirname, '../../scripts/sync-crates-ci.sh');
// Hermetic git: no user or system config (the machine may rewrite URLs), UTC.
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', TZ: 'UTC', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' };
const git = (cwd: string, args: string[], extra: Record<string, string> = {}) => execFileSync('git', args, { cwd, env: { ...env, ...extra }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const YAML = 'status/zz/zz_crate/1.0.0/linux/ubuntu-24.04/gnat=14.2.1/zz_crate-1.0.0.yaml';
const result = (status: string) => resultYaml({ crate: 'zz_crate', version: '1.0.0', platform: 'linux', distro: 'ubuntu-24.04', gnat: '14.2.1', status, lastAttempt: '2025-12-01 00:00:00.5+00:00' });

function commit(repo: string, at: string, files: Record<string, string>) {
  for (const [rel, text] of Object.entries(files)) { mkdirSync(dirname(join(repo, rel)), { recursive: true }); writeFileSync(join(repo, rel), text); }
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '-m', 'results'], { GIT_COMMITTER_DATE: at, GIT_AUTHOR_DATE: at });
}
const sync = (dir: string, url: string) => spawnSync('bash', [script, dir, url], { env, encoding: 'utf8' });
/** What build.yml does: the step's outcome (continue-on-error) becomes CRATE_CI_SYNC of the build step. */
const outcome = (r: { status: number | null }) => (r.status === 0 ? 'success' : 'failure');
const FAILED = 'the sync step of this build did not succeed (CRATE_CI_SYNC=failure)';
const CACHED_ROW = 'Last good copy kept from an earlier build (this build has no successful sync of the results branch)';
const LIVE_ROW = 'Results branch of alire-crates-ci as of the sync of this build (unsigned, published by crate-CI)';
const NONE_ROW = 'Unavailable: this build has no successful sync of the results branch of alire-crates-ci and no earlier copy exists; pages show no CI data';
const CHECKED = '2026-01-07T00:00:00Z';

test('sync-crates-ci.sh: clone (sparse, no logs), marker = committer date, update; a failed sync is never a sync, whatever the tree holds', (t) => {
  // Root ignores directory permissions (e.g. an `act` container): only the N1 step, which needs chmod 0555 to make the sync fail, is
  // skipped then; every other step runs. Without N1 the tree stays at the previous head, which is what the later steps expect anyway.
  const asRoot = process.getuid?.() === 0;
  const root = mkdtempSync(join(tmpdir(), 'sync-ci-'));
  try {
    const remote = join(root, 'remote');
    mkdirSync(remote);
    git(remote, ['init', '-q', '-b', 'results']);
    git(remote, ['config', 'uploadpack.allowFilter', 'true']);
    git(remote, ['config', 'uploadpack.allowAnySHA1InWant', 'true']);
    commit(remote, '2026-01-05T00:00:00+00:00', { [YAML]: result('success'), [`${YAML}.log`]: 'LOG\n', 'README.md': 'x\n' });
    const dir = join(root, 'clone');
    const cachePath = join(root, 'cache', CACHE_FILE);

    // success path: exact source, reason and status-page text
    const a = sync(dir, remote);
    assert.equal(a.status, 0, a.stderr);
    const head = git(remote, ['rev-parse', 'HEAD']).trim();
    assert.equal(readFileSync(join(dir, '.alire-ci-snapshot-at'), 'utf8'), `2026-01-05T00:00:00Z\n${head}\n`);
    const live = loadCrateCi({ dir, syncOutcome: outcome(a), cachePath });
    assert.deepEqual([live.source, live.reason, live.snapshot!.records.map((r) => r.status)], ['sync', null, ['success']]);
    assert.equal(crateCiDegradation({ source: live.source, reason: live.reason, snapshotAt: live.snapshot!.snapshot_at }), null);
    assert.equal(crateCiRow({ source: live.source, snapshot_at: live.snapshot!.snapshot_at }, CHECKED).state, LIVE_ROW);
    assert.equal(existsSync(join(dir, YAML)), true);
    assert.equal(existsSync(join(dir, `${YAML}.log`)), false, 'raw logs are not checked out');
    assert.equal(existsSync(join(dir, 'README.md')), false, 'nothing outside status/**/*.yaml is checked out');
    assert.equal(git(dir, ['status', '--porcelain']), '', 'the marker is excluded from the clone status');

    // a newer head: the clone is updated, the marker follows the NEW committer date (a non-UTC offset is converted)
    commit(remote, '2026-01-06T03:00:00+02:00', { [YAML]: result('failing') });
    const b = sync(dir, remote);
    assert.equal(b.status, 0, b.stderr);
    assert.equal(readFileSync(join(dir, '.alire-ci-snapshot-at'), 'utf8'), `2026-01-06T01:00:00Z\n${git(remote, ['rev-parse', 'HEAD']).trim()}\n`);
    assert.equal(readFileSync(join(dir, YAML), 'utf8'), result('failing'));
    assert.equal(loadCrateCi({ dir, syncOutcome: outcome(b), cachePath }).snapshot!.records[0]!.status, 'failing');
    const goodMarker = readFileSync(join(dir, SNAPSHOT_MARKER), 'utf8');

    if (asRoot) t.diagnostic('N1 skipped: running as root, chmod 0555 cannot make the sync fail');
    else {
    // N1: the marker cannot be removed (checkout dir readable, not writable): the script fails at once, the OLD tree keeps its MATCHING
    // marker (treeMismatch finds nothing wrong), and still the build does not call it a sync: last good copy, exact reason and texts
    commit(remote, '2026-01-07T00:00:00+00:00', { [YAML]: result('unavailable') });
    chmodSync(dir, 0o555);
    let c;
    try { c = sync(dir, remote); } finally { chmodSync(dir, 0o755); }
    assert.notEqual(c.status, 0);
    assert.match(c.stderr, /Permission denied/);
    assert.equal(readFileSync(join(dir, SNAPSHOT_MARKER), 'utf8'), goodMarker, 'the old marker survived');
    assert.equal(treeMismatch(dir, goodMarker.trim().split('\n')[1]!), null, 'and it matches the old tree');
    const c1 = loadCrateCi({ dir, syncOutcome: outcome(c), cachePath });
    assert.deepEqual([c1.source, c1.reason, c1.snapshot!.snapshot_at, c1.snapshot!.records[0]!.status], ['cache', FAILED, '2026-01-06T01:00:00Z', 'failing']);
    assert.deepEqual(crateCiDegradation({ source: c1.source, reason: c1.reason, snapshotAt: c1.snapshot!.snapshot_at }),
      { reason: `results branch unavailable (${FAILED}); showing the last good copy from 2026-01-06T01:00:00Z` });
    assert.equal(crateCiRow({ source: c1.source, snapshot_at: c1.snapshot!.snapshot_at }, CHECKED).state, CACHED_ROW);
    const c2 = loadCrateCi({ dir, syncOutcome: outcome(c), cachePath: null });
    assert.deepEqual([c2.source, c2.reason, c2.snapshot], ['none', FAILED, null]);
    assert.equal(crateCiRow({ source: c2.source, snapshot_at: null }, CHECKED).state, NONE_ROW);
    } // end N1
    // the same tree, no sync step at all (a local `npm run build`): never a sync either
    const local = loadCrateCi({ dir, syncOutcome: undefined, cachePath });
    assert.deepEqual([local.source, local.reason], ['cache', 'no sync outcome for this build (CRATE_CI_SYNC is not set: no sync step ran before it)']);

    // a failing fetch (unreachable remote) on an intact old tree: non-zero, outcome failure -> last good copy (the marker is gone too)
    const d = sync(dir, join(root, 'does-not-exist'));
    assert.notEqual(d.status, 0);
    assert.equal(existsSync(join(dir, SNAPSHOT_MARKER)), false);
    assert.equal(readFileSync(join(dir, YAML), 'utf8'), result('failing'), 'the old tree is still there');
    const d1 = loadCrateCi({ dir, syncOutcome: outcome(d), cachePath });
    assert.deepEqual([d1.source, d1.reason, d1.snapshot!.snapshot_at], ['cache', FAILED, '2026-01-06T01:00:00Z']);
    // ... and if the old marker were somehow back (a failed sync with the marker intact): still the outcome decides
    writeFileSync(join(dir, SNAPSHOT_MARKER), goodMarker);
    assert.deepEqual([loadCrateCi({ dir, syncOutcome: outcome(d), cachePath }).source, loadCrateCi({ dir, syncOutcome: outcome(d), cachePath: null }).source], ['cache', 'none']);

    // a failing first clone: non-zero and no marker
    const fresh = join(root, 'fresh');
    const e = sync(fresh, join(root, 'does-not-exist'));
    assert.notEqual(e.status, 0);
    assert.equal(existsSync(join(fresh, SNAPSHOT_MARKER)), false);
    assert.deepEqual(loadCrateCi({ dir: fresh, syncOutcome: outcome(e), cachePath: null }).reason, FAILED);

    assert.equal(spawnSync('bash', [script], { env }).status, 2, 'usage error');

    // defence in depth on a SUCCESSFUL outcome: a marker and a tree that describe different commits are unusable (checked against HEAD)
    const ok = sync(dir, remote);
    assert.equal(ok.status, 0, ok.stderr);
    const marker = join(dir, SNAPSHOT_MARKER);
    const [at, sha] = readFileSync(marker, 'utf8').trim().split('\n') as [string, string];
    assert.equal(treeMismatch(dir, sha), null);
    const other = 'f'.repeat(40);
    writeFileSync(marker, `${at}\n${other}\n`);
    assert.equal(treeMismatch(dir, other), `snapshot marker ${SNAPSHOT_MARKER} names commit ${other.slice(0, 12)} but the tree is at ${sha.slice(0, 12)}`);
    const mism = loadCrateCi({ dir, syncOutcome: 'success', cachePath });
    assert.equal(mism.source, 'cache');
    assert.equal(mism.reason, treeMismatch(dir, other));
    writeFileSync(marker, `${at}\nnot-a-commit\n`);
    assert.equal(loadCrateCi({ dir, syncOutcome: 'success', cachePath: null }).reason, `snapshot marker ${SNAPSHOT_MARKER} names an invalid commit id`);
    assert.equal(treeMismatch(join(root, 'not-a-repo'), sha), `snapshot marker ${SNAPSHOT_MARKER} names a commit but the tree is not a readable git checkout`);
    writeFileSync(marker, `${at}\n${sha}\n`);
    assert.equal(loadCrateCi({ dir, syncOutcome: 'success', cachePath: null }).source, 'sync', 'the matching marker is accepted');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

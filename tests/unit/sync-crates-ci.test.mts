// scripts/sync-crates-ci.sh against a synthetic local remote (no network): sparse (results only, never the raw logs), the snapshot marker is the
// committer date of the fetched head, a failed sync exits non-zero and leaves the previous tree and marker untouched (the workflow treats that as non-fatal).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { CACHE_FILE, SNAPSHOT_MARKER, loadCrateCi, treeMismatch } from '../../scripts/lib/crate-ci.mts';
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

test('sync-crates-ci.sh: clone (sparse, no logs), marker = committer date, update, and a failed sync keeps the previous state', () => {
  const root = mkdtempSync(join(tmpdir(), 'sync-ci-'));
  try {
    const remote = join(root, 'remote');
    mkdirSync(remote);
    git(remote, ['init', '-q', '-b', 'results']);
    git(remote, ['config', 'uploadpack.allowFilter', 'true']);
    git(remote, ['config', 'uploadpack.allowAnySHA1InWant', 'true']);
    commit(remote, '2026-01-05T00:00:00+00:00', { [YAML]: result('success'), [`${YAML}.log`]: 'LOG\n', 'README.md': 'x\n' });
    const dir = join(root, 'clone');

    const a = sync(dir, remote);
    assert.equal(a.status, 0, a.stderr);
    const head = git(remote, ['rev-parse', 'HEAD']).trim();
    assert.equal(readFileSync(join(dir, '.alire-ci-snapshot-at'), 'utf8'), `2026-01-05T00:00:00Z\n${head}\n`);
    const cachePath = join(root, 'cache', CACHE_FILE);
    const live = loadCrateCi({ dir, cachePath });
    assert.deepEqual([live.source, live.snapshot!.records.map((r) => r.status)], ['sync', ['success']]);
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
    assert.equal(loadCrateCi({ dir, cachePath }).snapshot!.records[0]!.status, 'failing');

    // F2: a failing sync leaves the OLD tree but NO marker, so the loader does not call it a sync: it uses the last good copy
    const c = sync(dir, join(root, 'does-not-exist'));
    assert.notEqual(c.status, 0);
    assert.equal(existsSync(join(dir, '.alire-ci-snapshot-at')), false);
    assert.equal(readFileSync(join(dir, YAML), 'utf8'), result('failing'), 'the old tree is still there');
    const after = loadCrateCi({ dir, cachePath });
    assert.equal(after.source, 'cache');
    assert.equal(after.snapshot!.snapshot_at, '2026-01-06T01:00:00Z');
    assert.match(after.reason!, /marker \.alire-ci-snapshot-at is missing .*failed or was interrupted/);
    // without a last good copy the same situation is "none", never "sync"
    const noCache = loadCrateCi({ dir, cachePath: null });
    assert.deepEqual([noCache.source, noCache.snapshot], ['none', null]);

    // a failing first clone: non-zero and no marker, no half-made directory that the build could mistake for data
    const fresh = join(root, 'fresh');
    const d = sync(fresh, join(root, 'does-not-exist'));
    assert.notEqual(d.status, 0);
    assert.equal(existsSync(join(fresh, '.alire-ci-snapshot-at')), false);

    assert.equal(spawnSync('bash', [script], { env }).status, 2, 'usage error');

    // F2: a marker and a tree that describe different commits are unusable (checked against the tree's HEAD)
    const ok = sync(dir, remote);
    assert.equal(ok.status, 0, ok.stderr);
    const marker = join(dir, SNAPSHOT_MARKER);
    const [at, sha] = readFileSync(marker, 'utf8').trim().split('\n') as [string, string];
    assert.equal(treeMismatch(dir, sha), null);
    const other = 'f'.repeat(40);
    writeFileSync(marker, `${at}\n${other}\n`);
    assert.equal(treeMismatch(dir, other), `snapshot marker ${SNAPSHOT_MARKER} names commit ${other.slice(0, 12)} but the tree is at ${sha.slice(0, 12)}`);
    const mism = loadCrateCi({ dir, cachePath });
    assert.equal(mism.source, 'cache');
    assert.equal(mism.reason, treeMismatch(dir, other));
    writeFileSync(marker, `${at}\nnot-a-commit\n`);
    assert.equal(loadCrateCi({ dir, cachePath: null }).reason, `snapshot marker ${SNAPSHOT_MARKER} names an invalid commit id`);
    assert.equal(treeMismatch(join(root, 'not-a-repo'), sha), `snapshot marker ${SNAPSHOT_MARKER} names a commit but the tree is not a readable git checkout`);
    writeFileSync(marker, `${at}\n${sha}\n`);
    assert.equal(loadCrateCi({ dir, cachePath: null }).source, 'sync', 'the matching marker is accepted');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

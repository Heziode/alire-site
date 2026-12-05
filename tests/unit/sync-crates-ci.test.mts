// scripts/sync-crates-ci.sh against a synthetic local remote (no network): sparse (results only, never the raw logs), the snapshot marker is the
// committer date of the fetched head, a failed sync exits non-zero and leaves the previous tree and marker untouched (the workflow treats that as non-fatal).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const script = resolve(import.meta.dirname, '../../scripts/sync-crates-ci.sh');
// Hermetic git: no user or system config (the machine may rewrite URLs), UTC.
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', TZ: 'UTC', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' };
const git = (cwd: string, args: string[], extra: Record<string, string> = {}) => execFileSync('git', args, { cwd, env: { ...env, ...extra }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const YAML = 'status/zz/zz_crate/1.0.0/linux/ubuntu-24.04/gnat=14.2.1/zz_crate-1.0.0.yaml';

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
    commit(remote, '2026-01-05T00:00:00+00:00', { [YAML]: 'status: success\n', [`${YAML}.log`]: 'LOG\n', 'README.md': 'x\n' });
    const dir = join(root, 'clone');

    const a = sync(dir, remote);
    assert.equal(a.status, 0, a.stderr);
    assert.equal(readFileSync(join(dir, '.alire-ci-snapshot-at'), 'utf8'), '2026-01-05T00:00:00Z\n');
    assert.equal(existsSync(join(dir, YAML)), true);
    assert.equal(existsSync(join(dir, `${YAML}.log`)), false, 'raw logs are not checked out');
    assert.equal(existsSync(join(dir, 'README.md')), false, 'nothing outside status/**/*.yaml is checked out');
    assert.equal(git(dir, ['status', '--porcelain']), '', 'the marker is excluded from the clone status');

    // a newer head: the clone is updated, the marker follows the NEW committer date (a non-UTC offset is converted)
    commit(remote, '2026-01-06T03:00:00+02:00', { [YAML]: 'status: failing\n' });
    const b = sync(dir, remote);
    assert.equal(b.status, 0, b.stderr);
    assert.equal(readFileSync(join(dir, '.alire-ci-snapshot-at'), 'utf8'), '2026-01-06T01:00:00Z\n');
    assert.equal(readFileSync(join(dir, YAML), 'utf8'), 'status: failing\n');

    // a failing sync: non-zero, tree and marker untouched
    const c = sync(dir, join(root, 'does-not-exist'));
    assert.notEqual(c.status, 0);
    assert.equal(readFileSync(join(dir, '.alire-ci-snapshot-at'), 'utf8'), '2026-01-06T01:00:00Z\n');
    assert.equal(readFileSync(join(dir, YAML), 'utf8'), 'status: failing\n');

    // a failing first clone: non-zero and no marker, no half-made directory that the build could mistake for data
    const fresh = join(root, 'fresh');
    const d = sync(fresh, join(root, 'does-not-exist'));
    assert.notEqual(d.status, 0);
    assert.equal(existsSync(join(fresh, '.alire-ci-snapshot-at')), false);

    assert.equal(spawnSync('bash', [script], { env }).status, 2, 'usage error');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

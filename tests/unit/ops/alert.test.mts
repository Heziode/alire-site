// Criteria 4 and 10 (and R22): alert issues are opened/updated exactly once and selected by label AND bot author.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { raiseBuildFailing, raiseDegraded, readDegraded, upsertAlert } from '../../../scripts/ops/alert.mjs';
import { createClient } from '../../../scripts/ops/github.mjs';
import { OpsError, loadConfig } from '../../../scripts/ops/config.mjs';
import { cfg, mockGithub } from './mock-github.mts';

test('criterion 4: forced failure opens exactly ONE site-build-failing issue, assigned PO+BO, and later failures update it', async () => {
  const gh = mockGithub();
  const first = await raiseBuildFailing(gh.client, cfg, { runUrl: 'https://example.invalid/runs/1' });
  assert.deepEqual([first.action, gh.issues.length], ['created', 1]);
  assert.deepEqual(gh.issues[0].labels.map((l) => l.name).sort(), ['alert', 'site-build-failing']);
  assert.deepEqual(gh.issues[0].assignees, ['po-login', 'bo-login']);
  assert.match(gh.issues[0].body, /runs\/1/);

  const second = await raiseBuildFailing(gh.client, cfg, { runUrl: 'https://example.invalid/runs/2' });
  const third = await raiseBuildFailing(gh.client, cfg, { runUrl: 'https://example.invalid/runs/3' });
  assert.deepEqual([second.action, third.action], ['updated', 'updated']);
  assert.equal(gh.issues.length, 1, 'still exactly one issue');
  assert.equal(gh.calls.filter((c) => c.op === 'createIssue').length, 1);
  assert.deepEqual(gh.issues[0].comments.map((c) => /runs\/(\d)/.exec(c.body)![1]), ['2', '3']);
});

test('criterion 10: a look-alike issue (same labels, same title, other author) is ignored; so is a bot issue with other labels', async () => {
  const gh = mockGithub([
    { title: 'Site build is failing', user: { login: 'mallory' }, labels: ['alert', 'site-build-failing'] as never },
    { title: 'Site build is failing', labels: ['alert'] as never },
  ]);
  const r = await raiseBuildFailing(gh.client, cfg, { runUrl: 'https://example.invalid/runs/9' });
  assert.equal(r.action, 'created');
  assert.equal(gh.issues.length, 3);
  assert.equal(r.number, 3);
  assert.deepEqual(gh.issues[0].comments, [], 'look-alike untouched');
  assert.deepEqual(gh.issues[1].comments, [], 'other-label bot issue untouched');
  // and the next run finds the bot issue, not the look-alike
  const again = await raiseBuildFailing(gh.client, cfg, { runUrl: 'https://example.invalid/runs/10' });
  assert.deepEqual([again.action, again.number, gh.issues.length], ['updated', 3, 3]);
});

test('closed alert issues are not reused (state open only)', async () => {
  const gh = mockGithub([{ state: 'closed', labels: ['alert', 'site-build-failing'] as never }]);
  const r = await raiseBuildFailing(gh.client, cfg, { runUrl: 'u' });
  assert.deepEqual([r.action, gh.issues.length], ['created', 2]);
});

test('duplicate bot alerts: the oldest is updated and the others are reported, never touched', async () => {
  const gh = mockGithub([{ labels: ['x'] as never }, { labels: ['x'] as never }]);
  const r = await upsertAlert(gh.client, { labels: ['x'], title: 't', body: 'b' });
  assert.deepEqual([r.action, r.number, r.duplicates], ['updated', 1, [2]]);
  assert.equal(gh.issues[1].comments.length, 0);
});

test('S6: one degraded issue per feature (label degraded + degraded:<feature>), none duplicated, no comment spam', async () => {
  const gh = mockGithub();
  const list = [{ feature: 'docs', reason: 'HTTP 503', since: '2026-12-05T00:00:00Z' }, { feature: 'install', reason: 'bad url', since: '2026-12-05T01:00:00Z' }];
  await raiseDegraded(gh.client, cfg, list);
  await raiseDegraded(gh.client, cfg, list);
  assert.equal(gh.issues.length, 2);
  assert.deepEqual(gh.issues.map((i) => i.labels.map((l) => l.name)), [['degraded', 'degraded:docs'], ['degraded', 'degraded:install']]);
  assert.ok(gh.issues.every((i) => i.comments.length === 0));
});

test('degraded entries: malformed entry throws (nothing swallowed); absent file means nothing to report', async () => {
  const gh = mockGithub();
  await assert.rejects(raiseDegraded(gh.client, cfg, [{ feature: 'Bad Name', reason: 'r', since: 's' }]), /must be \{feature/);
  await assert.rejects(raiseDegraded(gh.client, cfg, [{ feature: 'ok', reason: 'r' } as never]), /must be \{feature/);
  assert.equal(gh.issues.length, 0);
  const dir = mkdtempSync(join(tmpdir(), 'deg-'));
  try {
    assert.deepEqual(readDegraded(join(dir, 'degraded.json')), []);
    writeFileSync(join(dir, 'degraded.json'), '{"not":"array"}');
    assert.throws(() => readDegraded(join(dir, 'degraded.json')), /expected a JSON array/);
    writeFileSync(join(dir, 'degraded.json'), '[{"feature":"pending","reason":"r","since":"2026-12-05T00:00:00Z"}]');
    assert.equal(readDegraded(join(dir, 'degraded.json')).length, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('GitHub client: pages, drops pull requests, sends the label filter, and rejects on non-2xx with status and body', async () => {
  const urls: string[] = [];
  const page = (n: number, extra: object = {}) => Array.from({ length: n }, (_, i) => ({ number: i + 1, ...extra }));
  const f = async (url: string) => {
    urls.push(url);
    const p = Number(new URL(url).searchParams.get('page'));
    const body = p === 1 ? [...page(99), { number: 1000, pull_request: {} }] : page(2, { number: 5000 });
    return { ok: true, status: 200, text: async () => JSON.stringify(body) };
  };
  const c = createClient({ token: 't', repo: 'o/r', fetch: f as never });
  const rows = await c.listIssues({ labels: ['a', 'b'] });
  assert.equal(rows.length, 101);
  assert.ok(urls[0].includes('labels=a%2Cb') && urls[0].includes('state=open'));
  const bad = createClient({ token: 't', repo: 'o/r', fetch: (async () => ({ ok: false, status: 403, text: async () => 'forbidden' })) as never });
  await assert.rejects(bad.createIssue({ title: 't', body: 'b', labels: [], assignees: [] }), /POST \/issues -> 403: forbidden/);
  assert.throws(() => createClient({ token: '', repo: 'o/r' }), /GITHUB_TOKEN/);
  assert.throws(() => createClient({ token: 't', repo: 'nope' }), /owner\/name/);
});

test('config: real config/ops.toml loads, flags TODO-human placeholders; fewer than 2 org owners is refused', () => {
  const real = loadConfig();
  assert.ok(real.placeholders.length >= 4);
  assert.equal(real.amberHours, 36);
  assert.equal(real.redDays, 7);
  assert.equal(real.tolerance, 0.1);
  const dir = mkdtempSync(join(tmpdir(), 'cfg-'));
  try {
    const p = join(dir, 'ops.toml');
    writeFileSync(p, '[people]\nproduct_owner="a"\nbuild_owner="b"\norg_owners=["only-one"]\n[upstream]\nindex_url="u"\nindex_branch="b"\nalr_releases_url="u"\nlive_meta_url="u"\nrdap_url="u"\n');
    assert.throws(() => loadConfig({ opsPath: p }), (e) => e instanceof OpsError && /at least 2/.test((e as Error).message));
    assert.throws(() => loadConfig({ opsPath: join(dir, 'missing.toml') }), (e) => e instanceof OpsError && /cannot load config/.test((e as Error).message));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

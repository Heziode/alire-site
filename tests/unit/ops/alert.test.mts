// Criteria 4 and 10 (and R22): alert issues are opened/updated exactly once and selected by label AND bot author.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { raiseBuildFailing, raiseDegraded, readDegraded, upsertAlert } from '../../../scripts/ops/alert.mjs';
import { checkStaleness, quarterlyChecklist } from '../../../scripts/ops/watchdog.mjs';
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
    writeFileSync(join(dir, 'degraded.json'), '{"not":"degraded"}');
    assert.throws(() => readDegraded(join(dir, 'degraded.json')), /expected \{"degraded"/);
    // A bare array is not the generator's shape (build-data writes {"degraded": [...]}).
    writeFileSync(join(dir, 'degraded.json'), '[{"feature":"pending","reason":"r","since":"2026-12-05T00:00:00Z"}]');
    assert.throws(() => readDegraded(join(dir, 'degraded.json')), /expected \{"degraded"/);
    writeFileSync(join(dir, 'degraded.json'), '{"degraded":[{"feature":"pending","reason":"r","since":"2026-12-05T00:00:00Z"}]}');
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

test('R4-P1 github client: commentEditStates is one GraphQL POST for the edit markers; HTTP errors, GraphQL errors and short answers reject', async () => {
  const node = (id: string) => ({ __typename: 'IssueComment', id, fullDatabaseId: '3000000001', lastEditedAt: null, includesCreatedEdit: false, author: { login: 'po' } });
  const sent: { url: string; init: { method: string; headers: Record<string, string>; body: string } }[] = [];
  const answering = (answer: (ids: string[]) => { ok?: boolean; status?: number; text: string }) => createClient({
    token: 't', repo: 'o/r', fetch: (async (url: string, init: never) => {
      sent.push({ url, init });
      const a = answer(JSON.parse((init as { body: string }).body).variables.ids);
      return { ok: a.ok ?? true, status: a.status ?? 200, text: async () => a.text };
    }) as never,
  });
  const good = answering((ids) => ({ text: JSON.stringify({ data: { nodes: ids.map(node) } }) }));
  assert.deepEqual(await good.commentEditStates(['IC_a', 'IC_b']), [node('IC_a'), node('IC_b')]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, 'https://api.github.com/graphql');
  assert.equal(sent[0].init.method, 'POST');
  assert.equal(sent[0].init.headers.authorization, 'Bearer t');
  const q = JSON.parse(sent[0].init.body);
  assert.deepEqual(q.variables, { ids: ['IC_a', 'IC_b'] });
  for (const field of ['nodes(ids:$ids)', '... on IssueComment', 'id', 'fullDatabaseId', 'lastEditedAt', 'includesCreatedEdit', 'author{login}']) assert.ok(q.query.includes(field), field);
  assert.ok(!/mutation/.test(q.query), 'read only');
  // more than 100 ids: batched, order kept
  const many = Array.from({ length: 150 }, (_, i) => `IC_${i}`);
  sent.length = 0;
  assert.deepEqual((await good.commentEditStates(many)).map((n) => (n as { id: string }).id), many);
  assert.deepEqual(sent.map((s) => JSON.parse(s.init.body).variables.ids.length), [100, 50]);
  const rejects = (answer: { ok?: boolean; status?: number; text: string }, re: RegExp) => assert.rejects(answering(() => answer).commentEditStates(['IC_a']), re);
  await rejects({ ok: false, status: 401, text: 'Bad credentials' }, /GitHub GraphQL -> 401: Bad credentials/);
  await rejects({ ok: false, status: 502, text: '' }, /GitHub GraphQL -> 502/);
  // GraphQL reports failures with HTTP 200 and an `errors` member, possibly next to partial data
  await rejects({ text: JSON.stringify({ errors: [{ type: 'FORBIDDEN', message: 'Resource not accessible by integration' }] }) }, /GitHub GraphQL errors: .*Resource not accessible/);
  await rejects({ text: JSON.stringify({ data: { nodes: [node('IC_a')] }, errors: [{ message: 'partial' }] }) }, /GitHub GraphQL errors: .*partial/);
  await rejects({ text: JSON.stringify({ data: { nodes: [node('IC_a')] }, errors: [] }) }, /GitHub GraphQL errors/);
  await rejects({ text: '<html>oops' }, /answer is not JSON/);
  await rejects({ text: 'null' }, /GitHub GraphQL errors/);
  await rejects({ text: '{}' }, /has no data/);
  await rejects({ text: JSON.stringify({ data: null }) }, /has no data/);
  await rejects({ text: JSON.stringify({ data: {} }) }, /answered no node\(s\) for 1 id\(s\)/);
  await rejects({ text: JSON.stringify({ data: { nodes: [] } }) }, /answered 0 node\(s\) for 1 id\(s\)/);
  await rejects({ text: JSON.stringify({ data: { nodes: [node('IC_a'), node('IC_b')] } }) }, /answered 2 node\(s\) for 1 id\(s\)/);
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

test('operators: TODO-human placeholders resolve to nobody; the issue is created with no assignee and the watchdog text carries no @mention', async () => {
  const real = loadConfig({ env: {} });
  assert.deepEqual(real.people, { po: '', bo: '', owners: [], assignees: [] });
  const gh = mockGithub();
  await raiseBuildFailing(gh.client, real, { runUrl: 'https://example.invalid/run/1' });
  assert.equal(gh.issues.length, 1);
  assert.deepEqual(gh.issues[0].assignees, []);
  const wd = mockGithub();
  await checkStaleness({ client: wd.client, cfg: real, fetchJson: async () => ({ ok: true as const, data: { built_at: '2020-01-01T00:00:00Z' } }), now: Date.parse('2026-12-05T12:00:00Z') });
  assert.deepEqual(wd.issues[0].assignees, []);
  assert.ok(!/@/.test(wd.issues[0].body), wd.issues[0].body);
  const q = await quarterlyChecklist({ client: wd.client, cfg: real, now: Date.parse('2026-10-01T00:00:00Z') });
  assert.ok(q.quarter);
  assert.ok(!/@/.test(wd.issues.at(-1)!.body));
});

test('operators: ALIRE_* repository variables override the file; empty ones do not; ALIRE_LIVE_META_URL overrides live_meta_url', () => {
  const set = loadConfig({ env: { ALIRE_PRODUCT_OWNER: ' po ', ALIRE_BUILD_OWNER: '', ALIRE_ORG_OWNERS: 'a, b,,TODO-human-x', ALIRE_LIVE_META_URL: 'https://me.github.io/r/api/v1/meta.json' } });
  assert.deepEqual(set.people, { po: 'po', bo: '', owners: ['a', 'b'], assignees: ['po'] });
  assert.equal(set.upstream.live_meta_url, 'https://me.github.io/r/api/v1/meta.json');
  assert.equal(loadConfig({ env: { ALIRE_LIVE_META_URL: '' } }).upstream.live_meta_url, 'https://alire.ada.dev/api/v1/meta.json');
});

test('operators: placeholders with surrounding whitespace are still nobody (env and ops.toml, all three variables)', () => {
  const env = loadConfig({ env: { ALIRE_PRODUCT_OWNER: ' TODO-human-po ', ALIRE_BUILD_OWNER: '\tTODO-human-bo', ALIRE_ORG_OWNERS: ' TODO-human-o1 , TODO-human-o2 ,  ' } });
  assert.deepEqual(env.people, { po: '', bo: '', owners: [], assignees: [] });
  const dir = mkdtempSync(join(tmpdir(), 'cfg-ws-'));
  try {
    const p = join(dir, 'ops.toml');
    writeFileSync(p, '[people]\nproduct_owner=" TODO-human-po"\nbuild_owner="TODO-human-bo "\norg_owners=[" TODO-human-1","TODO-human-2 "]\n[upstream]\nindex_url="u"\nindex_branch="b"\nalr_releases_url="u"\nlive_meta_url="u"\nrdap_url="u"\n');
    assert.deepEqual(loadConfig({ opsPath: p, env: {} }).people, { po: '', bo: '', owners: [], assignees: [] });
    const mixed = loadConfig({ opsPath: p, env: { ALIRE_PRODUCT_OWNER: ' real ', ALIRE_ORG_OWNERS: ' x ' } });
    assert.deepEqual(mixed.people, { po: 'real', bo: '', owners: ['x'], assignees: ['real'] });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

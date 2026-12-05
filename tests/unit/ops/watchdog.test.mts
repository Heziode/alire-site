// Watchdog (L3, R21, R12, L6) with a mocked GitHub client, mocked fetch and mocked git. Criterion 10 also holds here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkDomain, checkStaleness, deletionProbe, quarterlyChecklist, runWatchdog } from '../../../scripts/ops/watchdog.mjs';
import { isRdapWindow, quarterlyId, rdapExpiry } from '../../../scripts/ops/decisions.mjs';
import { cfg, mockGithub } from './mock-github.mts';

const NOW = Date.parse('2026-12-05T12:00:00Z');
const metaAge = (hours: number) => async () => ({ ok: true as const, data: { built_at: new Date(NOW - hours * 3600_000).toISOString(), index_commit: 'a'.repeat(40), index_branch: 'stable-1.4.0' } });
const names = (i: { labels: { name: string }[] }) => i.labels.map((l) => l.name).sort();

test('L3 / criterion 5 input: 40 h old live meta opens ONE site-stale issue, repeated runs add nothing', async () => {
  const gh = mockGithub();
  for (let n = 0; n < 3; n++) await checkStaleness({ client: gh.client, cfg, fetchJson: metaAge(40), now: NOW });
  assert.equal(gh.issues.length, 1);
  assert.deepEqual(names(gh.issues[0]), ['alert', 'site-stale']);
  assert.deepEqual(gh.issues[0].assignees, ['po-login', 'bo-login']);
  assert.ok(!/@owner-one/.test(gh.issues[0].body), 'amber does not mention owners');
  assert.equal(gh.issues[0].comments.length, 0);
});

test('L3: fresh site -> no issue at all', async () => {
  const gh = mockGithub();
  const r = await checkStaleness({ client: gh.client, cfg, fetchJson: metaAge(2), now: NOW });
  assert.deepEqual([r.state, r.action, gh.issues.length], ['ok', 'none', 0]);
});

test('L3: 8 d old -> red label and both org owners mentioned', async () => {
  const gh = mockGithub();
  await checkStaleness({ client: gh.client, cfg, fetchJson: metaAge(8 * 24), now: NOW });
  assert.deepEqual(names(gh.issues[0]), ['alert', 'red', 'site-stale']);
  assert.match(gh.issues[0].body, /@owner-one @owner-two/);
});

test('L3: an amber issue is escalated exactly once when the site turns red (label + one comment mentioning owners)', async () => {
  const gh = mockGithub();
  await checkStaleness({ client: gh.client, cfg, fetchJson: metaAge(40), now: NOW });
  await checkStaleness({ client: gh.client, cfg, fetchJson: metaAge(8 * 24), now: NOW });
  await checkStaleness({ client: gh.client, cfg, fetchJson: metaAge(9 * 24), now: NOW });
  assert.equal(gh.issues.length, 1);
  assert.deepEqual(names(gh.issues[0]), ['alert', 'red', 'site-stale']);
  assert.equal(gh.issues[0].comments.length, 1);
  assert.match(gh.issues[0].comments[0].body, /@owner-one @owner-two/);
});

test('L3: unreachable live meta.json is itself reported (state unknown), with the reason', async () => {
  const gh = mockGithub();
  const r = await checkStaleness({ client: gh.client, cfg, fetchJson: async () => ({ ok: false as const, error: 'HTTP 404' }), now: NOW });
  assert.equal(r.state, 'unknown');
  assert.match(gh.issues[0].body, /unreachable: HTTP 404/);
});

test('criterion 10 (watchdog): a look-alike site-stale issue by another author is ignored', async () => {
  const gh = mockGithub([{ user: { login: 'mallory' }, labels: ['site-stale'] as never }]);
  const r = await checkStaleness({ client: gh.client, cfg, fetchJson: metaAge(40), now: NOW });
  assert.deepEqual([r.action, r.number, gh.issues.length], ['created', 2, 2]);
});

// ---------------------------------------------------------------- R21
const HEAD = 'b'.repeat(40);
function fakeGit(log: string | Error) {
  const seen: string[][] = [];
  const git = (args: string[]) => {
    seen.push(args);
    if (args[0] === 'ls-remote') return `${HEAD}\trefs/heads/stable-1.4.0\n`;
    if (args[0] === 'fetch') return '';
    if (args[0] === 'log') { if (log instanceof Error) throw log; return log; }
    throw new Error(`unexpected git ${args[0]}`);
  };
  return { git, seen };
}

test('R21: a deletion in the new index commits dispatches build.yml on main (mocked dispatch asserted)', async () => {
  const gh = mockGithub();
  const g = fakeGit('index/aa/aaa/aaa-1.0.0.toml\n');
  const r = await deletionProbe({ client: gh.client, cfg, git: g.git, liveIndexCommit: 'a'.repeat(40), branch: 'stable-1.4.0' });
  assert.deepEqual(gh.dispatched, [{ workflow: 'build.yml', ref: 'main' }]);
  assert.deepEqual([r.moved, r.deletions, r.dispatched], [true, ['index/aa/aaa/aaa-1.0.0.toml'], true]);
  assert.ok(g.seen.some((a) => a[0] === 'log' && a.includes('--diff-filter=D') && a.includes(`${'a'.repeat(40)}..FETCH_HEAD`) && a.includes('index/')));
});

test('F5: after a criterion-12 transition the probe follows the branch the LIVE site serves, not the configured one', async () => {
  const gh = mockGithub();
  const g = fakeGit('index/aa/aaa/aaa-1.0.0.toml\n');
  assert.equal(cfg.upstream.index_branch, 'stable-1.4.0');
  const fetchJson = async () => ({ ok: true as const, data: { built_at: new Date(NOW - 3600_000).toISOString(), index_commit: 'a'.repeat(40), index_branch: 'stable-1.5.0' } });
  const r = await runWatchdog({ client: gh.client, cfg, fetchJson, git: g.git, now: NOW });
  assert.equal(r.deletion.dispatched, true);
  const ls = g.seen.find((a) => a[0] === 'ls-remote')!;
  const fetch = g.seen.find((a) => a[0] === 'fetch')!;
  assert.equal(ls[ls.length - 1], 'refs/heads/stable-1.5.0');
  assert.equal(fetch[fetch.length - 1], 'stable-1.5.0');
  assert.ok(!g.seen.flat().includes('refs/heads/stable-1.4.0') && !g.seen.flat().includes('stable-1.4.0'));
});

test('F5: unusable branch names (missing, option-like, path-escaping) are errors, never passed to git', async () => {
  const gh = mockGithub();
  const never = () => { throw new Error('git must not run'); };
  for (const branch of [undefined, '', '--upload-pack=x', '-x', 'a b', 'a;b', '\n']) {
    await assert.rejects(deletionProbe({ client: gh.client, cfg, git: never, liveIndexCommit: 'a'.repeat(40), branch: branch as never }), /not a usable branch name/, String(branch));
  }
});

test('R21: HEAD moved but no deletion -> no dispatch; HEAD unchanged -> no fetch, no dispatch', async () => {
  const gh = mockGithub();
  const g = fakeGit('');
  assert.deepEqual(await deletionProbe({ client: gh.client, cfg, git: g.git, liveIndexCommit: 'a'.repeat(40), branch: 'stable-1.4.0' }), { moved: true, deletions: [], historyGap: false, dispatched: false });
  const same = fakeGit('');
  assert.deepEqual(await deletionProbe({ client: gh.client, cfg, git: same.git, liveIndexCommit: HEAD, branch: 'stable-1.4.0' }), { moved: false, deletions: [], dispatched: false });
  assert.deepEqual(same.seen.map((a) => a[0]), ['ls-remote']);
  assert.deepEqual(gh.dispatched, []);
});

test('R21: deployed commit missing from fetched history -> cannot prove no deletion -> rebuild (reported as historyGap)', async () => {
  const gh = mockGithub();
  const errs: string[] = [];
  const orig = console.error; console.error = (m: string) => errs.push(m);
  try {
    const r = await deletionProbe({ client: gh.client, cfg, git: fakeGit(new Error('bad revision')).git, liveIndexCommit: 'a'.repeat(40), branch: 'stable-1.4.0' });
    assert.deepEqual([r.historyGap, r.dispatched], [true, true]);
  } finally { console.error = orig; }
  assert.equal(gh.dispatched.length, 1);
  assert.match(errs[0], /bad revision/);
});

test('R21: ls-remote garbage and a failing git fetch are errors, not "no deletion"', async () => {
  const gh = mockGithub();
  await assert.rejects(deletionProbe({ client: gh.client, cfg, git: () => 'fatal', liveIndexCommit: 'a'.repeat(40), branch: 'stable-1.4.0' }), /returned no HEAD/);
  const git = (args: string[]) => { if (args[0] === 'ls-remote') return `${HEAD}\tx`; throw new Error('network down'); };
  await assert.rejects(deletionProbe({ client: gh.client, cfg, git, liveIndexCommit: 'a'.repeat(40), branch: 'stable-1.4.0' }), /network down/);
  assert.deepEqual(gh.dispatched, []);
});

// ---------------------------------------------------------------- R12 / L6
test('R12: RDAP expiry <= 60 d opens ONE domain-expiry issue; far expiry does nothing; bad answers throw', async () => {
  const rdap = (days: number) => async () => ({ ok: true as const, data: { events: [{ eventAction: 'expiration', eventDate: new Date(NOW + days * 86400_000).toISOString() }] } });
  const gh = mockGithub();
  assert.equal((await checkDomain({ client: gh.client, cfg, fetchJson: rdap(300), now: NOW })).action, 'none');
  await checkDomain({ client: gh.client, cfg, fetchJson: rdap(30), now: NOW });
  await checkDomain({ client: gh.client, cfg, fetchJson: rdap(29), now: NOW });
  assert.equal(gh.issues.length, 1);
  assert.deepEqual(names(gh.issues[0]), ['alert', 'domain-expiry']);
  await assert.rejects(checkDomain({ client: gh.client, cfg, fetchJson: async () => ({ ok: false as const, error: 'HTTP 429' }), now: NOW }), /RDAP query failed: HTTP 429/);
  await assert.rejects(checkDomain({ client: gh.client, cfg, fetchJson: async () => ({ ok: true as const, data: {} }), now: NOW }), /no expiration event/);
  assert.equal(rdapExpiry({ events: [{ eventAction: 'expiration', eventDate: new Date(NOW + 60.5 * 86400_000).toISOString() }] }, NOW, 60).state, 'expiring');
});

test('R12 window is Monday 06 UTC only; L6 quarter ids only on the 1st of Jan/Apr/Jul/Oct', () => {
  assert.equal(isRdapWindow(Date.parse('2026-12-07T06:30:00Z')), true);
  assert.equal(isRdapWindow(Date.parse('2026-12-07T07:00:00Z')), false);
  assert.equal(isRdapWindow(Date.parse('2026-12-08T06:30:00Z')), false);
  assert.equal(quarterlyId(Date.parse('2027-01-01T03:00:00Z')), '2027-Q1');
  assert.equal(quarterlyId(Date.parse('2027-10-01T23:59:00Z')), '2027-Q4');
  assert.equal(quarterlyId(Date.parse('2027-01-02T03:00:00Z')), null);
  assert.equal(quarterlyId(Date.parse('2027-02-01T03:00:00Z')), null);
});

test('L6: quarterly checklist is opened once per quarter (even after being closed), assigned PO+BO, naming both', async () => {
  const gh = mockGithub();
  const day = Date.parse('2027-04-01T00:00:00Z');
  for (let h = 0; h < 5; h++) await quarterlyChecklist({ client: gh.client, cfg, now: day + h * 3600_000 });
  assert.equal(gh.issues.length, 1);
  assert.deepEqual(names(gh.issues[0]), ['quarter-2027-Q2', 'quarterly-checklist']);
  assert.match(gh.issues[0].body, /@po-login.*@bo-login.*measured hours/s);
  gh.issues[0].state = 'closed';
  await quarterlyChecklist({ client: gh.client, cfg, now: day + 7 * 3600_000 });
  assert.equal(gh.issues.length, 1);
  assert.equal((await quarterlyChecklist({ client: gh.client, cfg, now: Date.parse('2027-04-02T00:00:00Z') })).action, 'none');
});

test('runWatchdog: stale + deletion + Monday window + quarter day all fire in one run; no index_commit skips R21 with a reason', async () => {
  const gh = mockGithub();
  const quarterDay = Date.parse('2027-04-01T06:10:00Z'); // a Thursday: quarter day, outside the Monday RDAP window
  const fetchJson = async (url: string) => url === cfg.upstream.rdap_url
    ? { ok: true as const, data: { events: [{ eventAction: 'expiration', eventDate: '2030-01-01T00:00:00Z' }] } }
    : { ok: true as const, data: { built_at: new Date(quarterDay - 50 * 3600_000).toISOString(), index_commit: 'a'.repeat(40), index_branch: 'stable-1.4.0' } };
  const r = await runWatchdog({ client: gh.client, cfg, fetchJson, git: fakeGit('index/x/y/z.toml').git, now: quarterDay });
  assert.equal(r.stale.state, 'stale');
  assert.equal(r.deletion.dispatched, true);
  assert.deepEqual(r.domain, { skipped: 'outside the weekly window' });
  assert.equal(r.quarterly.quarter, '2027-Q2');
  const nometa = await runWatchdog({ client: mockGithub().client, cfg, fetchJson: async () => ({ ok: true as const, data: { built_at: new Date(NOW).toISOString() } }), git: () => { throw new Error('must not run'); }, now: NOW });
  assert.deepEqual(nometa.deletion, { skipped: 'live meta.json has no index_commit/index_branch' });
});

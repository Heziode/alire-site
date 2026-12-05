// Criterion 22: a fixture index with a deletion AND an unparseable manifest fails validation; the incident site serves
// the dated status page at every former crate URL (no crate list, search, install command or badge copy); restoring needs
// the other operator's ACK.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIncident, parseNames } from '../../../scripts/ops/build-incident.mjs';
import { checkAck } from '../../../scripts/ops/ack.mjs';
import { incidentAcknowledged, incidentBlocksDeploy, planBuild } from '../../../scripts/ops/decisions.mjs';
import { probeIndex } from '../../../scripts/ops/index-probe.mjs';
import { lint as dates } from '../../../tools/check-dates.mjs';
import { lint as claims } from '../../../tools/lint-claims.mjs';
import { lint as third } from '../../../tools/check-third-party.mjs';
import { cfg, mockGithub } from './mock-github.mts';
import { fixtureIndex, git, writeManifest } from './fixtures.mts';

const SCRIPT = fileURLToPath(new URL('../../../scripts/ops/build-incident.mjs', import.meta.url));

test('criterion 22: deletion + unparseable manifest => validation fails (no deploy, L2 alert, incident suggested)', () => {
  const idx = fixtureIndex(['aaa', 'bbb', 'ccc']);
  try {
    const before = git(idx, 'rev-parse', 'HEAD');
    git(idx, 'rm', '-q', 'index/bb/bbb/bbb-1.0.0.toml');                          // deletion
    writeManifest(idx, 'ccc', '2.0.0', 'name = "ccc"\nversion = = broken\n');       // unparseable manifest
    git(idx, 'add', '-A'); git(idx, 'commit', '-q', '-m', 'bad day');

    const probe = probeIndex(idx, { since: before });
    assert.deepEqual(probe.deletions, ['index/bb/bbb/bbb-1.0.0.toml']);
    assert.equal(probe.parseOk, false);
    assert.deepEqual(probe.parseErrors.map((e: any) => e.file), ['index/cc/ccc/ccc-2.0.0.toml']);

    const plan = planBuild({ state: { index_branch: 'stable-1.4.0', crate_count: 3 }, index: { probe }, announced: null, candidate: null, cfg });
    assert.equal(plan.deploy, false);
    assert.equal(plan.incidentSuggested, true);
    assert.deepEqual(plan.alerts[0].labels, ['alert', 'site-build-failing']);
    assert.match(plan.alerts[0].body, /unparseable.*ccc-2\.0\.0\.toml.*1 deleted manifest.*incident site/s);
  } finally { rmSync(idx, { recursive: true, force: true }); }
});

test('deletion alone is NOT a validation failure (tombstone path); an unparseable manifest alone fails without suggesting the incident site', () => {
  const idx = fixtureIndex(['aaa', 'bbb']);
  try {
    const first = git(idx, 'rev-parse', 'HEAD');
    git(idx, 'rm', '-q', 'index/bb/bbb/bbb-1.0.0.toml'); git(idx, 'commit', '-q', '-m', 'del');
    const del = probeIndex(idx, { since: first });
    const p1 = planBuild({ state: { index_branch: 'stable-1.4.0', crate_count: 2 }, index: { probe: del }, announced: null, candidate: null, cfg });
    assert.deepEqual([p1.deploy, del.deletions.length], [true, 1]);
    writeManifest(idx, 'aaa', '2.0.0', 'not toml = = =');
    const bad = probeIndex(idx);
    const p2 = planBuild({ state: { index_branch: 'stable-1.4.0', crate_count: 2 }, index: { probe: bad }, announced: null, candidate: null, cfg });
    assert.deepEqual([p2.deploy, p2.incidentSuggested], [false, false]);
  } finally { rmSync(idx, { recursive: true, force: true }); }
});

test('index probe: a manifest without name/version is reported; externals need no version; a git failure on `since` is thrown', () => {
  const idx = fixtureIndex(['aaa']);
  try {
    writeManifest(idx, 'aaa', '3.0.0', 'description = "no name"\n');
    writeManifest(idx, 'aaa', 'external', 'name = "aaa"\n');
    const p = probeIndex(idx);
    assert.deepEqual(p.parseErrors.map((e: any) => [e.file, e.error]), [['index/aa/aaa/aaa-3.0.0.toml', 'missing string `name`']]);
    assert.throws(() => probeIndex(idx, { since: 'f'.repeat(40) }), /unknown revision|bad revision|Invalid revision range/);
  } finally { rmSync(idx, { recursive: true, force: true }); }
});

function assembled(names: string[]) {
  const out = mkdtempSync(join(tmpdir(), 'incident-'));
  buildIncident({ names, since: '2026-12-05T10:00:00Z', issueUrl: 'https://github.com/o/r/issues/7', out });
  return out;
}

test('criterion 22: every former crate URL answers with the SAME dated status page; no crate list, search, install command or badge copy', () => {
  const names = ['aaa', 'bbb_ccc', 'hal'];
  const out = assembled(names);
  try {
    const status = readFileSync(join(out, 'crates/aaa.html'), 'utf8');
    for (const n of names) for (const p of [`crates/${n}.html`, `crates/${n}/index.html`]) assert.equal(readFileSync(join(out, p), 'utf8'), status, p);
    for (const p of ['index.html', 'crates.html', 'tags.html', '404.html', 'search/index.html']) assert.equal(readFileSync(join(out, p), 'utf8'), status, p);
    assert.match(status, /<time datetime="2026-12-05T10:00:00Z">2026-12-05T10:00:00Z<\/time>/);
    assert.ok(status.includes('href="https://github.com/o/r/issues/7"'));
    assert.ok(!status.includes('@@'), 'placeholders all stamped');
    assert.ok(!/<form|<input|<script|<img|<iframe|alr (with|install|get)|\.json|shields\.io|!\[/i.test(status), 'no search form, install command, badge markup or crate list');
    assert.ok(!names.some((n) => status.includes(n)), 'no crate name on the page');
    // the only generated files are copies of the hand-written page (+ .nojekyll)
    const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
    for (const f of files) assert.ok(f.endsWith('.nojekyll') || readFileSync(f, 'utf8') === status, f);
    assert.deepEqual([dates([out]), claims([out]), third([out])], [[], [], []], 'passes the dist linters');
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('incident template: hand-written source has the placeholders and no script', () => {
  const src = readFileSync(new URL('../../../incident/status.html', import.meta.url), 'utf8');
  assert.ok(src.includes('@@SINCE@@') && src.includes('@@ISSUE_URL@@'));
  assert.ok(!/<script/i.test(src));
});

test('build-incident: invalid input is an error (no partial output): bad date, bad issue URL, bad crate name, empty list', () => {
  const out = join(tmpdir(), 'incident-never');
  const ok = { names: ['aaa'], since: '2026-12-05T10:00:00Z', issueUrl: 'https://github.com/o/r/issues/7', out };
  assert.throws(() => buildIncident({ ...ok, since: 'yesterday' }), /--since must be RFC 3339/);
  assert.throws(() => buildIncident({ ...ok, since: '2026-12-05T10:00:00Z"><script>' }), /--since/);
  assert.throws(() => buildIncident({ ...ok, issueUrl: 'javascript:alert(1)' }), /--issue-url/);
  assert.throws(() => buildIncident({ ...ok, issueUrl: 'https://evil.example/o/r/issues/7' }), /--issue-url/);
  assert.throws(() => parseNames('Bad-Name\n'), /invalid crate name/);
  assert.throws(() => parseNames('../x\n'), /invalid crate name/);
  assert.throws(() => parseNames('\n'), /empty/);
  assert.deepEqual(parseNames('{"crates":[{"name":"b"},{"name":"a"}]}'), ['a', 'b']);
  assert.equal(existsSync(out), false);
});

test('build-incident CLI: missing crate list -> exit 2; success -> exit 0', () => {
  const w = mkdtempSync(join(tmpdir(), 'incident-cli-'));
  try {
    const args = (crates: string) => [SCRIPT, '--crates', crates, '--since', '2026-12-05T10:00:00Z', '--issue-url', 'https://github.com/o/r/issues/7', '--out', join(w, 'out')];
    const bad = spawnSync(process.execPath, args(join(w, 'missing.txt')), { encoding: 'utf8' });
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /crates\.txt/);
    writeFileSync(join(w, 'crates.txt'), 'aaa\nbbb\n');
    assert.equal(spawnSync(process.execPath, args(join(w, 'crates.txt')), { encoding: 'utf8' }).status, 0);
    assert.ok(existsSync(join(w, 'out', 'crates', 'bbb', 'index.html')));
  } finally { rmSync(w, { recursive: true, force: true }); }
});

// ------------------------------------------------------------- restore needs the OTHER operator's ACK
test('criterion 22: restore requires an ACK from the other operator (PO or BO), not the actor, not a stranger, not lowercase', async () => {
  const ops = ['po-login', 'bo-login'];
  const T = '2026-12-05T11:00:00Z';
  const c = (login: string, body: string) => ({ user: { login }, body, created_at: T, updated_at: T });
  assert.equal(incidentAcknowledged({ comments: [], actor: 'bo-login', operators: ops }), false);
  assert.equal(incidentAcknowledged({ comments: [c('bo-login', 'ACK')], actor: 'bo-login', operators: ops }), false, 'own ACK');
  assert.equal(incidentAcknowledged({ comments: [c('mallory', 'ACK')], actor: 'bo-login', operators: ops }), false, 'stranger');
  assert.equal(incidentAcknowledged({ comments: [c('po-login', 'ack')], actor: 'bo-login', operators: ops }), false, 'lowercase');
  assert.equal(incidentAcknowledged({ comments: [c('po-login', 'I do not ACK this')], actor: 'bo-login', operators: ops }), false, 'ACK not first word');
  assert.equal(incidentAcknowledged({ comments: [c('po-login', 'ACK: data verified')], actor: 'bo-login', operators: ops }), true);
  const gh = mockGithub([{ labels: ['incident'] as never }]);
  assert.equal(await checkAck({ client: gh.client as never, cfg: cfg as never, issue: 1, actor: 'bo-login' }), false);
  gh.issues[0].comments.push({ user: { login: 'po-login' }, body: 'ACK', created_at: T, updated_at: T });
  assert.equal(await checkAck({ client: gh.client as never, cfg: cfg as never, issue: 1, actor: 'bo-login' }), true);
});

test('R3-N1: an EDITED comment never counts as an ACK (edits keep the original author login); unedited ACK by the other operator counts', async () => {
  const ops = ['po-login', 'bo-login'];
  const T = '2026-12-05T11:00:00Z';
  const ack = (extra: object) => [{ user: { login: 'po-login' }, body: 'ACK: verified', ...extra }];
  const acked = (extra: object) => incidentAcknowledged({ comments: ack(extra), actor: 'bo-login', operators: ops });
  assert.equal(acked({ created_at: T, updated_at: T }), true, 'unedited ACK by the other operator');
  assert.equal(acked({ created_at: T, updated_at: '2026-12-05T11:05:00Z' }), false, 'edited (e.g. a maintainer rewrote "LGTM" to "ACK")');
  assert.equal(acked({}), false, 'no timestamps: fail closed');
  assert.equal(acked({ created_at: T }), false, 'no updated_at: fail closed');
  assert.equal(acked({ created_at: '', updated_at: '' }), false, 'empty timestamps: fail closed');
  // end to end through restore(): only an edited ACK on the active issue -> refused, flag unchanged
  const r = dataRemote(ACTIVE);
  try {
    const gh = mockGithub(Array.from({ length: 7 }, () => ({ labels: ['incident'] as never })));
    gh.issues[6].comments.push({ user: { login: 'po-login' }, body: 'ACK: verified', created_at: T, updated_at: '2026-12-05T12:00:00Z' });
    const tip = r.dataTip();
    await assert.rejects(restore({ git: gitIn(r.clone), client: gh.client as never, cfg: cfg as never, issue: 7, actor: 'bo-login' }), /no unedited ACK comment/);
    assert.equal(r.dataTip(), tip);
    gh.issues[6].comments.push({ user: { login: 'po-login' }, body: 'ACK: fresh', created_at: T, updated_at: T });
    assert.equal((await restore({ git: gitIn(r.clone), client: gh.client as never, cfg: cfg as never, issue: 7, actor: 'bo-login' })).cleared, true, 'a fresh ACK works');
  } finally { r.done(); }
});

// ------------------------------------------------------------- F2: builds must not replace an active incident site
import { checkGate } from '../../../scripts/ops/incident-gate.mjs';
import { flagContent } from '../../../scripts/ops/incident-flag.mjs';

const gitStub = (opts: { lsRemote?: 'ok' | number; incident?: string | null }) => (args: string[]) => {
  if (args[0] === 'ls-remote') {
    if (opts.lsRemote === 'ok' || opts.lsRemote === undefined) return 'sha\trefs/heads/data\n';
    throw Object.assign(new Error(`ls-remote exit ${opts.lsRemote}`), { status: opts.lsRemote });
  }
  if (args[0] === 'fetch') return '';
  if (args[0] === 'ls-tree') return opts.incident === null || opts.incident === undefined ? '' : 'incident.json\n';
  if (args[0] === 'show') return opts.incident!;
  throw new Error(`unexpected git ${args[0]}`);
};

test('F2 gate: no data branch / no incident.json / cleared flag => allowed; active flag => blocked with the reason', () => {
  assert.equal(checkGate(gitStub({ lsRemote: 2 })).blocked, false);
  assert.equal(checkGate(gitStub({ incident: null })).blocked, false);
  assert.equal(checkGate(gitStub({ incident: '{"active":false,"issue":7,"cleared_by":"po"}' })).blocked, false);
  const v = checkGate(gitStub({ incident: '{"active":true,"issue":7,"since":"2026-12-05T10:00:00Z"}' }));
  assert.equal(v.blocked, true);
  assert.match(v.reason!, /since 2026-12-05T10:00:00Z.*#7.*ACK/);
});

test('F2 gate: git trouble and malformed incident.json are errors (never "allowed")', () => {
  assert.throws(() => checkGate(gitStub({ lsRemote: 128 })), /ls-remote exit 128/);
  assert.throws(() => checkGate(gitStub({ incident: '{oops' })), SyntaxError);
  assert.equal(checkGate(gitStub({ incident: '{"active":"yes"}' })).blocked, true, 'malformed flag fails closed');
  for (const body of ['null', '[]', '"x"', '{}']) assert.equal(checkGate(gitStub({ incident: body })).blocked, true, `incident.json = ${body} blocks`);
});

test('F2 gate CLI against a real local remote: active flag => exit 1; restored flag => exit 0; no data branch => exit 0', () => {
  const w = mkdtempSync(join(tmpdir(), 'gate-'));
  const gate = (cwd: string) => spawnSync(process.execPath, [fileURLToPath(new URL('../../../scripts/ops/incident-gate.mjs', import.meta.url))], { cwd, encoding: 'utf8' });
  try {
    const origin = join(w, 'origin.git'); const seed = join(w, 'seed'); const clone = join(w, 'clone');
    git(w, 'init', '--quiet', '--bare', '-b', 'main', origin);
    git(w, 'clone', '--quiet', origin, seed);
    writeFileSync(join(seed, 'f'), 'x'); git(seed, 'add', '-A'); git(seed, 'commit', '-q', '-m', 'main'); git(seed, 'push', '-q', 'origin', 'HEAD:main');
    git(w, 'clone', '--quiet', origin, clone);
    assert.equal(gate(clone).status, 0, 'no data branch');
    git(seed, 'switch', '-q', '--orphan', 'data');
    writeFileSync(join(seed, 'incident.json'), JSON.stringify({ active: true, issue: 7, since: '2026-12-05T10:00:00Z' }));
    git(seed, 'add', '-A'); git(seed, 'commit', '-q', '-m', 'incident'); git(seed, 'push', '-q', 'origin', 'data');
    const blocked = gate(clone);
    assert.equal(blocked.status, 1);
    assert.match(blocked.stderr, /refusing to deploy: incident active/);
    writeFileSync(join(seed, 'incident.json'), JSON.stringify({ active: false, issue: 7, cleared_by: 'po' }));
    git(seed, 'commit', '-q', '-am', 'restored'); git(seed, 'push', '-q', 'origin', 'data');
    assert.equal(gate(clone).status, 0, 'restored');
    const broken = join(w, 'not-a-repo'); mkdirSync(broken);
    assert.equal(gate(broken).status, 2, 'operational error');
  } finally { rmSync(w, { recursive: true, force: true }); }
});

// ------------------------------------------------------------- R2-P1: restore is bound to the ACTIVE incident (real git remote)
import { LEASE_REJECTED, Refusal, gitIn, redact, restore } from '../../../scripts/ops/incident-restore.mjs';

function dataRemote(flag: unknown) {
  const w = mkdtempSync(join(tmpdir(), 'restore-'));
  const origin = join(w, 'origin.git'); const seed = join(w, 'seed'); const clone = join(w, 'clone');
  git(w, 'init', '--quiet', '--bare', '-b', 'main', origin);
  git(w, 'clone', '--quiet', origin, seed);
  writeFileSync(join(seed, 'f'), 'x'); git(seed, 'add', '-A'); git(seed, 'commit', '-q', '-m', 'main'); git(seed, 'push', '-q', 'origin', 'HEAD:main');
  git(seed, 'switch', '-q', '--orphan', 'data');
  writeFileSync(join(seed, 'state.json'), '{"index_branch":"stable-1.4.0"}\n');
  if (flag !== undefined) writeFileSync(join(seed, 'incident.json'), typeof flag === 'string' ? flag : JSON.stringify(flag));
  git(seed, 'add', '-A'); git(seed, 'commit', '-q', '-m', 'flag'); git(seed, 'push', '-q', 'origin', 'data');
  git(w, 'clone', '--quiet', origin, clone);
  const remoteFlag = () => git(seed, '--git-dir', origin, 'show', 'data:incident.json');
  const dataTip = () => git(seed, '--git-dir', origin, 'rev-parse', 'data');
  return { w, seed, clone, remoteFlag, dataTip, done: () => rmSync(w, { recursive: true, force: true }) };
}
const ACTIVE = { active: true, issue: 7, since: '2026-12-05T10:00:00Z', published_by: 'bo-login' };
const ghWith = (acks: Record<number, string[]>) => {
  const gh = mockGithub([{ labels: ['incident'] as never }]);
  for (const [n, logins] of Object.entries(acks)) {
    while (gh.issues.length < Number(n)) gh.add({ labels: ['incident'] as never });
    gh.issues[Number(n) - 1].comments.push(...logins.map((login) => ({ user: { login }, body: 'ACK: verified', created_at: '2026-12-05T11:00:00Z', updated_at: '2026-12-05T11:00:00Z' })));
  }
  return gh.client as never;
};

test('R2-P1 restore: an ACK on an OLDER incident is refused and the active flag is unchanged', async () => {
  const r = dataRemote(ACTIVE);
  try {
    const before = [r.remoteFlag(), r.dataTip()];
    // issue #3 (an old incident) carries a perfectly valid ACK by the other operator; the active flag names #7
    await assert.rejects(restore({ git: gitIn(r.clone), client: ghWith({ 3: ['po-login'] }), cfg: cfg as never, issue: 3, actor: 'bo-login' }),
      { name: 'Error', message: 'issue #3 is not the active incident: the flag names issue #7; restore that one (its ACK is what counts)' });
    assert.deepEqual([r.remoteFlag(), r.dataTip()], before, 'flag and data branch untouched');
  } finally { r.done(); }
});

test('R2-P1 restore: on the active issue, an ACK by the publisher or by the actor is refused; flag unchanged', async () => {
  const r = dataRemote(ACTIVE);
  try {
    const before = [r.remoteFlag(), r.dataTip()];
    // publisher bo-login ACKs and po-login presses restore: same operator as the publisher -> refused
    await assert.rejects(restore({ git: gitIn(r.clone), client: ghWith({ 7: ['bo-login'] }), cfg: cfg as never, issue: 7, actor: 'po-login' }),
      /issue #7 has no unedited ACK comment from an operator other than po-login \(restoring\) and bo-login \(published\)/);
    // po-login ACKs and presses restore himself -> refused
    await assert.rejects(restore({ git: gitIn(r.clone), client: ghWith({ 7: ['po-login'] }), cfg: cfg as never, issue: 7, actor: 'po-login' }), /no unedited ACK comment/);
    // a non-operator ACK -> refused
    await assert.rejects(restore({ git: gitIn(r.clone), client: ghWith({ 7: ['mallory'] }), cfg: cfg as never, issue: 7, actor: 'bo-login' }), /no unedited ACK comment/);
    assert.deepEqual([r.remoteFlag(), r.dataTip()], before);
  } finally { r.done(); }
});

test('R2-P1 restore: right issue + ACK by the other operator clears the flag (audit record, other data files kept)', async () => {
  const r = dataRemote(ACTIVE);
  try {
    const before = r.dataTip();
    const res = await restore({ git: gitIn(r.clone), client: ghWith({ 7: ['po-login'] }), cfg: cfg as never, issue: 7, actor: 'bo-login' });
    assert.equal(res.previous, before);
    assert.equal(r.dataTip(), res.commit);
    assert.deepEqual(JSON.parse(r.remoteFlag()), { active: false, issue: 7, cleared_by: 'bo-login', published_by: 'bo-login', since: '2026-12-05T10:00:00Z' });
    assert.equal(incidentBlocksDeploy(JSON.parse(r.remoteFlag())).blocked, false, 'deploys allowed again');
    assert.equal(git(r.seed, '--git-dir', join(r.w, 'origin.git'), 'show', 'data:state.json'), '{"index_branch":"stable-1.4.0"}', 'other data files kept');
    assert.equal(git(r.seed, '--git-dir', join(r.w, 'origin.git'), 'rev-parse', `${res.commit}^`), before, 'parent = the commit that was read');
    // a second restore finds no ACTIVE incident and refuses
    await assert.rejects(restore({ git: gitIn(r.clone), client: ghWith({ 7: ['po-login'] }), cfg: cfg as never, issue: 7, actor: 'bo-login' }), /does not describe an active incident/);
  } finally { r.done(); }
});

test('R2-P1 restore: compare-and-swap — if data moves between read and write, nothing is written and restore fails', async () => {
  const r = dataRemote(ACTIVE);
  try {
    const real = gitIn(r.clone);
    let raced = '';
    const racing = (args: string[], input?: string) => {
      if (args[0] === 'push' && !raced) {
        // a concurrent publish for a NEW incident lands on `data` after restore read the flag
        writeFileSync(join(r.seed, 'incident.json'), JSON.stringify({ ...ACTIVE, issue: 9, since: '2026-12-05T12:00:00Z' }));
        git(r.seed, 'commit', '-q', '-am', 'incident #9'); git(r.seed, 'push', '-q', 'origin', 'data');
        raced = r.dataTip();
      }
      return real(args, input);
    };
    await assert.rejects(restore({ git: racing, client: ghWith({ 7: ['po-login'] }), cfg: cfg as never, issue: 7, actor: 'bo-login' }), (e: Error) => {
      assert.ok(e instanceof Refusal, 'lease rejection is a refusal (CLI exit 1)');
      assert.match(e.message, /the data branch moved since the flag was read at [0-9a-f]{12} \(compare-and-swap failed, nothing written\)/);
      assert.match(e.message, /\[rejected\].*\(stale info\)/, "git's verdict is quoted");
      return true;
    });
    assert.equal(r.dataTip(), raced, 'the concurrent write survives');
    assert.equal(JSON.parse(r.remoteFlag()).issue, 9);
    assert.equal(JSON.parse(r.remoteFlag()).active, true);
  } finally { r.done(); }
});

test('R3-N2 restore: a push failure that is NOT a lease rejection is an operational error (exit 2) with git\'s message, credentials redacted', async () => {
  // (a) the remote refuses the ref (hook / branch protection / permission): `[remote rejected]`, not "data moved"
  const r = dataRemote(ACTIVE);
  try {
    const hook = join(r.w, 'origin.git', 'hooks', 'pre-receive');
    writeFileSync(hook, '#!/bin/sh\necho "permission denied to github-actions[bot] (protected branch)" >&2\nexit 1\n', { mode: 0o755 });
    const tip = r.dataTip();
    await assert.rejects(restore({ git: gitIn(r.clone), client: ghWith({ 7: ['po-login'] }), cfg: cfg as never, issue: 7, actor: 'bo-login' }), (e: Error) => {
      assert.ok(!(e instanceof Refusal), 'not a refusal: CLI exit 2');
      assert.match(e.message, /^pushing the cleared flag failed \(nothing written\): git push .*failed: /);
      assert.match(e.message, /permission denied to github-actions\[bot\] \(protected branch\)/, "git's stderr is included");
      assert.match(e.message, /\[remote rejected\].*pre-receive hook declined/);
      assert.doesNotMatch(e.message, /branch moved|compare-and-swap/);
      return true;
    });
    assert.equal(r.dataTip(), tip);
  } finally { r.done(); }
  // (b) transport / auth failure on a remote URL that carries a token: exit 2, token never echoed
  const r2 = dataRemote(ACTIVE);
  try {
    const real = gitIn(r2.clone);
    const broken = (args: string[], input?: string) => {
      if (args[0] === 'push') real(['remote', 'set-url', 'origin', 'https://x-access-token:s3cr3t-T0KEN@127.0.0.1:9/o/r.git']);
      return real(args, input);
    };
    await assert.rejects(restore({ git: broken, client: ghWith({ 7: ['po-login'] }), cfg: cfg as never, issue: 7, actor: 'bo-login' }), (e: Error) => {
      assert.ok(!(e instanceof Refusal), 'not a refusal: CLI exit 2');
      assert.match(e.message, /^pushing the cleared flag failed \(nothing written\): git push /);
      assert.ok(!e.message.includes('s3cr3t-T0KEN'), `no secret in: ${e.message}`);
      return true;
    });
    assert.equal(JSON.parse(r2.remoteFlag()).active, true);
  } finally { r2.done(); }
  // classifier + redaction on git's literal messages
  assert.ok(LEASE_REJECTED.test(' ! [rejected]        abc -> data (stale info)'));
  assert.ok(LEASE_REJECTED.test(' ! [rejected]        abc -> data (fetch first)'));
  assert.ok(LEASE_REJECTED.test(' ! [rejected]        abc -> data (non-fast-forward)'));
  assert.ok(!LEASE_REJECTED.test(' ! [remote rejected] abc -> data (pre-receive hook declined)'));
  assert.ok(!LEASE_REJECTED.test("remote: Permission to o/r.git denied to bot.\nfatal: unable to access 'https://github.com/o/r/': The requested URL returned error: 403"));
  assert.equal(redact("fatal: unable to access 'https://user:tok@github.com/o/r/'"), "fatal: unable to access 'https://***@github.com/o/r/'");
});

test('R2-P1 restore: missing or malformed flag on the data branch fails with a clear message (never clears)', async () => {
  const call = (r: ReturnType<typeof dataRemote>) => restore({ git: gitIn(r.clone), client: ghWith({ 7: ['po-login'] }), cfg: cfg as never, issue: 7, actor: 'bo-login' });
  const cases: [unknown, RegExp][] = [
    [undefined, /has no incident\.json: no incident to clear/],
    ['{oops', /is not valid JSON/],
    ['null', /is not a JSON object/],
    ['[]', /is not a JSON object/],
    [{}, /does not describe an active incident \(active: undefined\)/],
    [{ ...ACTIVE, issue: '7' }, /no valid issue number \("7"\)/],
    [{ ...ACTIVE, published_by: undefined }, /no valid published_by/],
  ];
  for (const [flag, re] of cases) {
    const r = dataRemote(flag);
    try {
      const tip = r.dataTip();
      await assert.rejects(call(r), re, JSON.stringify(flag));
      assert.equal(r.dataTip(), tip);
    } finally { r.done(); }
  }
});

test('R2-P1 restore CLI: refusal => exit 1 with the reason; usage error => exit 2', () => {
  const r = dataRemote(ACTIVE);
  const SCRIPT_R = fileURLToPath(new URL('../../../scripts/ops/incident-restore.mjs', import.meta.url));
  try {
    const run = (args: string[], env: Record<string, string> = {}) => spawnSync(process.execPath, [SCRIPT_R, ...args], { cwd: r.clone, encoding: 'utf8', env: { ...process.env, GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r', ...env } });
    const wrong = run(['--issue', '3', '--actor', 'bo-login']);
    assert.equal(wrong.status, 1, wrong.stderr);
    assert.match(wrong.stderr, /incident-restore: refused: issue #3 is not the active incident: the flag names issue #7/);
    assert.equal(run(['--issue', 'x', '--actor', 'bo-login']).status, 2);
    assert.equal(JSON.parse(r.remoteFlag()).active, true);
  } finally { r.done(); }
});

test('F2 flag file: set needs issue, since, actor; clear keeps an audit record; bad input throws', () => {
  assert.deepEqual(flagContent('set', { issue: '7', since: '2026-12-05T10:00:00Z', actor: 'bo-login' }), { active: true, issue: 7, since: '2026-12-05T10:00:00Z', published_by: 'bo-login' });
  assert.deepEqual(flagContent('clear', { issue: '7', actor: 'po-login' }), { active: false, issue: 7, cleared_by: 'po-login' });
  assert.throws(() => flagContent('set', { issue: 'x', since: '2026-12-05T10:00:00Z', actor: 'a' }), /--issue/);
  assert.throws(() => flagContent('set', { issue: '7', since: 'now', actor: 'a' }), /--since/);
  assert.throws(() => flagContent('set', { issue: '7', since: '2026-12-05T10:00:00Z', actor: 'a b; rm' }), /--actor/);
  assert.throws(() => flagContent('toggle', { issue: '7', actor: 'a' }), /mode must be/);
});

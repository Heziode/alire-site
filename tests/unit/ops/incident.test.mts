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
// A REST issue comment (id + node_id as GitHub sends them) and the GraphQL node GitHub answers for a NEVER-edited comment.
type RestComment = { id: number; node_id: string; user: { login: string }; body?: string; created_at?: string; updated_at?: string };
let commentSeq = 3_100_000_000;
const rest = <T extends object>(c: T) => { const id = commentSeq++; return { id, node_id: `IC_test${id}`, ...c } as T & RestComment; };
const cleanNode = (c: RestComment) => ({ __typename: 'IssueComment', id: c.node_id, fullDatabaseId: String(c.id), lastEditedAt: null, includesCreatedEdit: false, author: { login: c.user.login } });
const cleanProofs = (comments: RestComment[]) => new Map(comments.map((c) => [c.node_id, cleanNode(c)]));

test('criterion 22: restore requires an ACK from the other operator (PO or BO), not the actor, not a stranger, not lowercase', async () => {
  const ops = ['po-login', 'bo-login'];
  const T = '2026-12-05T11:00:00Z';
  const c = (login: string, body: string) => rest({ user: { login }, body, created_at: T, updated_at: T });
  // every comment below comes with GitHub's never-edited proof: only the WHO/WHAT rules are under test here
  const ackd = (comments: RestComment[]) => incidentAcknowledged({ comments, proofs: cleanProofs(comments), actor: 'bo-login', operators: ops });
  assert.equal(ackd([]), false);
  assert.equal(ackd([c('bo-login', 'ACK')]), false, 'own ACK');
  assert.equal(ackd([c('mallory', 'ACK')]), false, 'stranger');
  assert.equal(ackd([c('po-login', 'ack')]), false, 'lowercase');
  assert.equal(ackd([c('po-login', 'I do not ACK this')]), false, 'ACK not first word');
  assert.equal(ackd([c('po-login', 'ACK: data verified')]), true);
  const gh = mockGithub([{ labels: ['incident'] as never }]);
  assert.equal(await checkAck({ client: gh.client as never, cfg: cfg as never, issue: 1, actor: 'bo-login' }), false);
  gh.issues[0].comments.push({ user: { login: 'po-login' }, body: 'ACK', created_at: T, updated_at: T });
  assert.equal(await checkAck({ client: gh.client as never, cfg: cfg as never, issue: 1, actor: 'bo-login' }), true);
});

test('R3-N1: an EDITED comment never counts as an ACK (edits keep the original author login); unedited ACK by the other operator counts', async () => {
  const ops = ['po-login', 'bo-login'];
  const T = '2026-12-05T11:00:00Z';
  const ack = (extra: object) => [rest({ user: { login: 'po-login' }, body: 'ACK: verified', ...extra })];
  // the GraphQL proof is clean throughout: the REST timestamp rule alone must still refuse (it stays an additional check)
  const acked = (extra: object) => { const comments = ack(extra); return incidentAcknowledged({ comments, proofs: cleanProofs(comments), actor: 'bo-login', operators: ops }); };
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

// ------------------------------------------------------------- R4-P1: the never-edited proof is GitHub's edit marker, not timestamps
test('R4-P1 decision: an ACK counts only with a positive never-edited proof (lastEditedAt null, includesCreatedEdit false, same comment)', () => {
  const ops = ['po-login', 'bo-login'];
  const T = '2026-12-05T11:00:00Z';
  const c = rest({ user: { login: 'po-login' }, body: 'ACK: verified', created_at: T, updated_at: T }); // REST timestamps EQUAL
  const node = cleanNode(c);
  const withProof = (proof: unknown, comment: object = c) => incidentAcknowledged({ comments: [comment] as never, proofs: new Map([[c.node_id, proof]]), actor: 'bo-login', operators: ops });
  assert.equal(withProof(node), true, 'clean proof of that very comment');
  // no proof at all: the pre-R4 rule (timestamps only) is gone
  assert.equal(incidentAcknowledged({ comments: [c], actor: 'bo-login', operators: ops } as never), false, 'no proofs: timestamps alone never suffice');
  assert.equal(incidentAcknowledged({ comments: [c], proofs: new Map(), actor: 'bo-login', operators: ops }), false, 'no proof for that comment');
  assert.equal(incidentAcknowledged({ comments: [c], proofs: { [c.node_id]: node } as never, actor: 'bo-login', operators: ops }), false, 'proofs not a Map');
  // edited, including the same-second edit that leaves created_at === updated_at
  assert.equal(withProof({ ...node, lastEditedAt: '2026-12-05T11:05:00Z' }), false, 'edited later');
  assert.equal(withProof({ ...node, lastEditedAt: T }), false, 'edited within the second of creation (timestamps equal)');
  assert.equal(withProof({ ...node, includesCreatedEdit: true }), false, 'includesCreatedEdit true');
  assert.equal(withProof({ ...node, lastEditedAt: T, includesCreatedEdit: true }), false);
  // missing or wrongly typed markers are not a proof
  const { lastEditedAt: _l, ...noLast } = node;
  const { includesCreatedEdit: _i, ...noInc } = node;
  assert.equal(withProof(noLast), false, 'lastEditedAt missing');
  assert.equal(withProof(noInc), false, 'includesCreatedEdit missing');
  for (const v of [undefined, false, 0, '']) assert.equal(withProof({ ...node, lastEditedAt: v }), false, `lastEditedAt = ${JSON.stringify(v)}`);
  for (const v of [undefined, null, 0, '', 'false']) assert.equal(withProof({ ...node, includesCreatedEdit: v }), false, `includesCreatedEdit = ${JSON.stringify(v)}`);
  for (const p of [undefined, null, 'x', 1, true, [], [node]]) assert.equal(withProof(p), false, `proof = ${JSON.stringify(p)}`);
  // the proof must be about the comment evaluated: REST node_id / id / author all have to match
  assert.equal(withProof({ ...node, id: 'IC_other' }), false, 'another node id');
  assert.equal(withProof({ ...node, fullDatabaseId: String(c.id + 1) }), false, 'another database id');
  assert.equal(withProof({ ...node, fullDatabaseId: c.id }), false, 'database id of the wrong type');
  assert.equal(withProof({ ...node, author: { login: 'bo-login' } }), false, 'another author');
  assert.equal(withProof({ ...node, author: null }), false, 'no author');
  const { id: _id, ...noRestId } = c;
  const { node_id: _n, ...noNodeId } = c;
  assert.equal(withProof(node, noRestId), false, 'REST comment without id');
  assert.equal(withProof(node, noNodeId), false, 'REST comment without node_id');
  assert.equal(withProof(node, { ...c, id: String(c.id) }), false, 'REST id not an integer');
  // the timestamp rule stays an additional check
  assert.equal(withProof(node, { ...c, updated_at: '2026-12-05T11:00:01Z' }), false, 'clean proof but REST timestamps differ');
});

test('R4-P1 restore: edited ACKs are refused through restore() (same-second edit included) and the flag stays set; a clean ACK clears it', async () => {
  const T = '2026-12-05T11:00:00Z';
  const cases: [string, Record<string, unknown>][] = [
    ['edited later, REST timestamps still equal', { lastEditedAt: '2026-12-05T11:30:00Z' }],
    ['edited within the second of creation', { lastEditedAt: T }],
    ['includesCreatedEdit true', { includesCreatedEdit: true }],
    ['proof of another comment (node id)', { id: 'IC_other' }],
    ['proof of another comment (database id)', { fullDatabaseId: '1' }],
    ['proof by another author', { author: { login: 'bo-login' } }],
  ];
  for (const [name, gql] of cases) {
    const r = dataRemote(ACTIVE);
    try {
      const gh = mockGithub(Array.from({ length: 7 }, () => ({ labels: ['incident'] as never })));
      gh.issues[6].comments.push({ user: { login: 'po-login' }, body: 'ACK: verified', created_at: T, updated_at: T, gql });
      const before = [r.remoteFlag(), r.dataTip()];
      if (gql.id === 'IC_other') {
        // a node that is not the comment asked for is an unreadable answer: operational error, not "no ACK"
        await assert.rejects(restore({ git: gitIn(r.clone), client: gh.client as never, cfg: cfg as never, issue: 7, actor: 'bo-login' }), (e: Error) => !(e instanceof Refusal) && /is unusable \(the node is not that issue comment\)/.test(e.message), name);
      } else {
        await assert.rejects(restore({ git: gitIn(r.clone), client: gh.client as never, cfg: cfg as never, issue: 7, actor: 'bo-login' }), (e: Error) => e instanceof Refusal && /no unedited ACK comment/.test(e.message), name);
      }
      assert.deepEqual([r.remoteFlag(), r.dataTip()], before, `${name}: flag untouched`);
      assert.equal(JSON.parse(r.remoteFlag()).active, true);
      assert.deepEqual(gh.calls.filter((x) => x.op === 'commentEditStates').map((x) => x.args), [[[gh.issues[6].comments[0].node_id]]], 'the edit state of exactly that comment was asked');
      // the other operator posts a fresh, never-edited ACK: accepted end to end, flag cleared
      gh.issues[6].comments.push({ user: { login: 'po-login' }, body: 'ACK: fresh', created_at: T, updated_at: T });
      if (gql.id === 'IC_other') gh.issues[6].comments.shift();
      const res = await restore({ git: gitIn(r.clone), client: gh.client as never, cfg: cfg as never, issue: 7, actor: 'bo-login' });
      assert.equal(res.cleared, true, `${name}: a clean ACK by the other operator clears`);
      assert.deepEqual(JSON.parse(r.remoteFlag()), { active: false, issue: 7, cleared_by: 'bo-login', published_by: 'bo-login', since: '2026-12-05T10:00:00Z' });
      assert.equal(incidentBlocksDeploy(JSON.parse(r.remoteFlag())).blocked, false);
    } finally { r.done(); }
  }
});

test('R4-P1 restore: a GraphQL error or an unreadable edit state is an operational error (CLI exit 2), never an accepted ACK; flag unchanged', async () => {
  const T = '2026-12-05T11:00:00Z';
  const run = async (prep: (gh: ReturnType<typeof mockGithub>) => void, re: RegExp) => {
    const r = dataRemote(ACTIVE);
    try {
      const gh = mockGithub(Array.from({ length: 7 }, () => ({ labels: ['incident'] as never })));
      gh.issues[6].comments.push({ user: { login: 'po-login' }, body: 'ACK: verified', created_at: T, updated_at: T });
      prep(gh);
      const before = [r.remoteFlag(), r.dataTip()];
      await assert.rejects(restore({ git: gitIn(r.clone), client: gh.client as never, cfg: cfg as never, issue: 7, actor: 'bo-login' }), (e: Error) => {
        assert.ok(!(e instanceof Refusal), `not a refusal (CLI exit 2): ${e.message}`);
        assert.match(e.message, re);
        return true;
      });
      assert.deepEqual([r.remoteFlag(), r.dataTip()], before, 'flag and data branch untouched');
    } finally { r.done(); }
  };
  const gqlOf = (gh: ReturnType<typeof mockGithub>, gql: Record<string, unknown> | null) => { gh.issues[6].comments[0].gql = gql; };
  await run((gh) => { gh.state.graphqlError = new Error('GitHub GraphQL errors: [{"type":"FORBIDDEN","message":"Resource not accessible by integration"}]'); }, /GitHub GraphQL errors: .*FORBIDDEN/);
  await run((gh) => gqlOf(gh, null), /is unusable \(no IssueComment node returned\)/);
  await run((gh) => gqlOf(gh, { __typename: 'Issue' }), /is unusable \(the node is not that issue comment\)/);
  await run((gh) => gqlOf(gh, { lastEditedAt: undefined }), /lastEditedAt missing or neither null nor a string/);
  await run((gh) => gqlOf(gh, { lastEditedAt: false }), /lastEditedAt missing or neither null nor a string/);
  await run((gh) => gqlOf(gh, { lastEditedAt: 0 }), /lastEditedAt missing or neither null nor a string/);
  await run((gh) => gqlOf(gh, { includesCreatedEdit: undefined }), /includesCreatedEdit missing or not a boolean/);
  await run((gh) => gqlOf(gh, { includesCreatedEdit: null }), /includesCreatedEdit missing or not a boolean/);
  await run((gh) => gqlOf(gh, { includesCreatedEdit: 'false' }), /includesCreatedEdit missing or not a boolean/);
  await run((gh) => gqlOf(gh, { fullDatabaseId: undefined }), /fullDatabaseId missing or not a decimal string/);
  // R5: author / author.login missing or wrongly typed
  for (const author of [undefined, null, 'po-login', [], ['po-login']]) await run((gh) => gqlOf(gh, { author }), /is unusable \(author missing or not an object\)/);
  for (const login of [undefined, null, '', 7, {}]) await run((gh) => gqlOf(gh, { author: { login } }), /is unusable \(author\.login missing or not a non-empty string\)/);
  // R5: ONE malformed node next to a perfectly valid candidate is still an operational error (the valid one is not accepted)
  const second = (gh: ReturnType<typeof mockGithub>, gql: Record<string, unknown> | null, first = false) => {
    const valid = { user: { login: 'po-login' }, body: 'ACK: fresh', created_at: T, updated_at: T };
    if (first) { gh.issues[6].comments.unshift(valid); gh.issues[6].comments[1].gql = gql; } else { gh.issues[6].comments.push(valid); gh.issues[6].comments[0].gql = gql; }
  };
  for (const first of [false, true]) {
    await run((gh) => second(gh, { author: undefined }, first), /author missing or not an object/);
    await run((gh) => second(gh, { author: { login: 7 } }, first), /author\.login missing or not a non-empty string/);
    await run((gh) => second(gh, { author: {} }, first), /author\.login missing or not a non-empty string/);
    await run((gh) => second(gh, { includesCreatedEdit: undefined }, first), /includesCreatedEdit missing or not a boolean/);
    await run((gh) => second(gh, { lastEditedAt: undefined }, first), /lastEditedAt missing or neither null nor a string/);
    await run((gh) => second(gh, null, first), /no IssueComment node returned/);
  }
  // a client that answers fewer / more nodes than asked, or nothing
  for (const answer of [[], undefined, null, {}]) {
    await run((gh) => { (gh.client as { commentEditStates: unknown }).commentEditStates = async () => answer; }, /GitHub GraphQL returned (0|no) node\(s\) for 1 comment\(s\)/);
  }
  await run((gh) => { (gh.client as { commentEditStates: unknown }).commentEditStates = async (ids: string[]) => [...ids, ...ids].map(() => null); }, /returned 2 node\(s\) for 1 comment\(s\)/);
  // a client without the method at all (an old mock, a partial client) cannot accept either
  await run((gh) => { delete (gh.client as { commentEditStates?: unknown }).commentEditStates; }, /commentEditStates is not a function/);
});

test('R4-P1 checkAck: REST comments without node_id never count and no proof is asked for non-candidates', async () => {
  const T = '2026-12-05T11:00:00Z';
  const asked: string[][] = [];
  const client = (comments: object[]) => ({ listComments: async () => comments, commentEditStates: async (ids: string[]) => { asked.push(ids); return ids.map((id) => ({ __typename: 'IssueComment', id, fullDatabaseId: '3200000001', lastEditedAt: null, includesCreatedEdit: false, author: { login: 'po-login' } })); } });
  const ok = (comments: object[]) => checkAck({ client: client(comments) as never, cfg: cfg as never, issue: 7, actor: 'bo-login' });
  const base = { id: 3200000001, user: { login: 'po-login' }, body: 'ACK', created_at: T, updated_at: T };
  assert.equal(await ok([base]), false, 'no node_id');
  assert.equal(await ok([{ ...base, node_id: '' }]), false, 'empty node_id');
  assert.equal(await ok([{ ...base, node_id: 7 }]), false, 'node_id not a string');
  assert.equal(await ok([{ ...base, node_id: 'IC_a', user: { login: 'mallory' } }, { ...base, node_id: 'IC_b', body: 'LGTM' }, { ...base, node_id: 'IC_c', updated_at: '2026-12-05T11:00:09Z' }]), false);
  assert.deepEqual(asked, [], 'GraphQL is not called without a candidate');
  assert.equal(await ok([{ ...base, node_id: 'IC_a', id: undefined }]), false, 'no REST id: the proof cannot be bound to the comment');
  assert.equal(await ok([{ ...base, node_id: 'IC_a', id: 3200000002 }]), false, 'REST id differs from the node fullDatabaseId');
  assert.equal(await ok([{ ...base, node_id: 'IC_a' }]), true);
  assert.deepEqual(asked, [['IC_a'], ['IC_a'], ['IC_a']]);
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

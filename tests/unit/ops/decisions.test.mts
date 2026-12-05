// Criteria 12 and 17 at decision-function level, plus plan.mjs end to end on fixture index clones (real git).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { announcedBranch, decideIndexBranch, evaluateStaleness, planBuild, incidentBlocksDeploy } from '../../../scripts/ops/decisions.mjs';
import { probeIndex } from '../../../scripts/ops/index-probe.mjs';
import { main as planMain, probeCandidate } from '../../../scripts/ops/plan.mjs';
import { cfg } from './mock-github.mts';
import { fixtureIndex, git } from './fixtures.mts';

const T0 = Date.parse('2026-12-05T12:00:00Z');
const base = { current: 'stable-1.4.0', previousCrateCount: 100, tolerance: 0.1 };

// ------------------------------------------------------------- criterion 12
test('announcedBranch: highest stable-X.Y.Z named in the release body; null when none or no body', () => {
  assert.equal(announcedBranch({ body: 'index: stable-1.4.0 and also stable-1.10.0 / stable-1.9.9' }), 'stable-1.10.0');
  assert.equal(announcedBranch({ body: 'nothing here' }), null);
  assert.equal(announcedBranch({}), null);
  assert.equal(announcedBranch(null), null);
});

test('criterion 12: announced branch is followed when it parses and the crate count is within +-10 % (boundary inclusive)', () => {
  for (const crateCount of [90, 100, 110]) {
    const d = decideIndexBranch({ ...base, announced: 'stable-1.5.0', candidate: { parseOk: true, crateCount } });
    assert.deepEqual([d.branch, d.followed, d.alert === null, d.info?.kind], ['stable-1.5.0', true, true, 'index-branch-followed'], String(crateCount));
  }
});

test('criterion 12: otherwise the old branch is kept and an alert is requested (count out of range, unparseable, unprobeable, unknown baseline)', () => {
  const cases: [string, Parameters<typeof decideIndexBranch>[0], RegExp][] = [
    ['count +11 %', { ...base, announced: 'stable-1.5.0', candidate: { parseOk: true, crateCount: 111 } }, /outside \+-10 %/],
    ['count -11 %', { ...base, announced: 'stable-1.5.0', candidate: { parseOk: true, crateCount: 89 } }, /outside \+-10 %/],
    ['unparseable', { ...base, announced: 'stable-1.5.0', candidate: { parseOk: false, crateCount: 100 } }, /does not parse/],
    ['unprobeable', { ...base, announced: 'stable-1.5.0', candidate: null }, /could not be fetched/],
    ['no baseline', { ...base, previousCrateCount: null as never, announced: 'stable-1.5.0', candidate: { parseOk: true, crateCount: 100 } }, /previous crate count unknown/],
  ];
  for (const [name, input, re] of cases) {
    const d = decideIndexBranch(input);
    assert.equal(d.branch, 'stable-1.4.0', name);
    assert.equal(d.followed, false, name);
    assert.equal(d.alert?.kind, 'index-branch-rejected', name);
    assert.match(d.alert!.reason, re, name);
  }
});

test('criterion 12: nothing announced, or the same branch announced: no change, no alert', () => {
  for (const announced of [null, 'stable-1.4.0']) {
    assert.deepEqual(decideIndexBranch({ ...base, announced, candidate: null }), { branch: 'stable-1.4.0', followed: false, alert: null, info: null });
  }
});

// ------------------------------------------------------------- criterion 17 (S6)
const goodProbe = { crateCount: 100, manifestCount: 300, parseOk: true, parseErrors: [], deletions: [] };
const state = { index_branch: 'stable-1.4.0', crate_count: 100 };

test('criterion 17: upstream (alr releases / docs) trouble never blocks the plan: no announcement means no branch change, deploy stays true, no L2', () => {
  const plan = planBuild({ state, index: { probe: goodProbe }, announced: null, candidate: null, cfg });
  assert.deepEqual([plan.deploy, plan.blocked, plan.alerts, plan.nextState], [true, false, [], state]);
});

test('criterion 17: index unparseable -> NO deploy, L2 alert (labels alert + site-build-failing), old state kept', () => {
  const probe = { ...goodProbe, parseOk: false, parseErrors: [{ file: 'index/aa/aa/aa-1.0.0.toml', error: 'bad toml' }] };
  const plan = planBuild({ state, index: { probe }, announced: 'stable-1.5.0', candidate: { parseOk: true, crateCount: 100 }, cfg });
  assert.equal(plan.deploy, false);
  assert.equal(plan.branch, 'stable-1.4.0');
  assert.equal(plan.followed, false);
  assert.equal(plan.incidentSuggested, false);
  assert.equal(plan.alerts.length, 1);
  assert.deepEqual(plan.alerts[0].labels, ['alert', 'site-build-failing']);
  assert.match(plan.alerts[0].body, /nothing was deployed.*index\/aa\/aa\/aa-1\.0\.0\.toml: bad toml/);
});

test('criterion 17: index could not be probed at all -> NO deploy and L2 alert carrying the reason', () => {
  const plan = planBuild({ state, index: { probe: null, error: 'git log failed' }, announced: null, candidate: null, cfg });
  assert.equal(plan.deploy, false);
  assert.match(plan.alerts[0].body, /index unavailable: git log failed/);
});

test('plan: a followed branch updates state; a rejected branch alerts but still deploys the old branch', () => {
  const follow = planBuild({ state, index: { probe: goodProbe }, announced: 'stable-1.5.0', candidate: { parseOk: true, crateCount: 105 }, cfg });
  assert.deepEqual([follow.deploy, follow.branch, follow.followed, follow.nextState.index_branch, follow.nextState.crate_count], [true, 'stable-1.5.0', true, 'stable-1.5.0', 105]);
  assert.deepEqual(follow.alerts.map((a: any) => [a.kind, a.labels]), [['index-branch-followed', ['info', 'index-branch-followed']]]);
  const reject = planBuild({ state, index: { probe: goodProbe }, announced: 'stable-1.5.0', candidate: { parseOk: true, crateCount: 200 }, cfg });
  assert.deepEqual([reject.deploy, reject.branch, reject.nextState.index_branch], [true, 'stable-1.4.0', 'stable-1.4.0']);
  assert.deepEqual(reject.alerts.map((a: any) => [a.kind, a.labels]), [['index-branch-rejected', ['alert', 'index-branch']]]);
});

// ------------------------------------------------------------- staleness (feeds criterion 5 / L3)
test('evaluateStaleness: ok up to 36 h, stale after, red after 7 d, unknown when unreachable or without built_at', () => {
  const at = (h: number) => ({ ok: true as const, meta: { built_at: new Date(T0 - h * 3600_000).toISOString() } });
  const ev = (fetched: any) => evaluateStaleness({ fetched, now: T0, amberHours: 36, redDays: 7 }).state;
  assert.deepEqual([ev(at(1)), ev(at(36)), ev(at(40)), ev(at(7 * 24)), ev(at(8 * 24))], ['ok', 'ok', 'stale', 'stale', 'red']);
  assert.equal(ev({ ok: false, error: 'HTTP 500' }), 'unknown');
  assert.equal(ev({ ok: true, meta: {} }), 'unknown');
});

// ------------------------------------------------------------- plan.mjs end to end on git fixtures
test('plan.mjs on a good fixture index: deploy, state.json carries index_commit, no degraded.json written by the plan', () => {
  const idx = fixtureIndex(['aaa', 'bbb']);
  const w = mkdtempSync(join(tmpdir(), 'plan-'));
  try {
    writeFileSync(join(w, 'upstream.json'), JSON.stringify({ alr_release: { ok: true, data: { body: 'stable-1.4.0' } } }));
    writeFileSync(join(w, 'state.json'), JSON.stringify({ index_branch: 'stable-1.4.0', crate_count: 2 }));
    assert.equal(planMain(['--state', join(w, 'state.json'), '--upstream', join(w, 'upstream.json'), '--index-dir', idx, '--candidate-dir', join(w, 'cand'), '--out', join(w, 'out')]), 0);
    const plan = JSON.parse(readFileSync(join(w, 'out', 'plan.json'), 'utf8'));
    assert.equal(plan.deploy, true);
    assert.equal(JSON.parse(readFileSync(join(w, 'out', 'state.json'), 'utf8')).index_commit, git(idx, 'rev-parse', 'HEAD'));
    assert.ok(!existsSync(join(w, 'out', 'degraded.json')), 'degraded.json is the generator\'s, not the plan\'s');
    assert.equal(plan.blocked, false);
  } finally { rmSync(idx, { recursive: true, force: true }); rmSync(w, { recursive: true, force: true }); }
});

test('criterion 12 end to end: announced branch fixture is cloned+probed; followed when parse OK and count within 10 %', () => {
  const idx = fixtureIndex(Array.from({ length: 10 }, (_, i) => `crate${i}`));
  const cand = fixtureIndex(Array.from({ length: 11 }, (_, i) => `crate${i}`)); // +10 %
  const bad = fixtureIndex(Array.from({ length: 13 }, (_, i) => `crate${i}`)); // +30 %
  const w = mkdtempSync(join(tmpdir(), 'plan-'));
  const clone = (src: string) => (_b: string, d: string) => { execFileSync('git', ['clone', '--quiet', src, d]); };
  try {
    assert.deepEqual(probeCandidate({ cfg, branch: 'stable-1.5.0', dir: join(w, 'c1'), clone: clone(cand) }), { parseOk: true, crateCount: 11 });
    assert.equal(probeCandidate({ cfg, branch: 'stable-1.5.0', dir: join(w, 'c2'), clone: () => { throw new Error('no such branch'); } }), null);
    const input = (candidate: any) => planBuild({ state: { index_branch: 'stable-1.4.0', crate_count: 10 }, index: { probe: probeIndex(idx) }, announced: 'stable-1.5.0', candidate, cfg });
    assert.equal(input(probeCandidate({ cfg, branch: 'b', dir: join(w, 'c3'), clone: clone(cand) })).branch, 'stable-1.5.0');
    const rejected = input(probeCandidate({ cfg, branch: 'b', dir: join(w, 'c4'), clone: clone(bad) }));
    assert.deepEqual([rejected.branch, rejected.alerts[0].kind], ['stable-1.4.0', 'index-branch-rejected']);
    const unparseable = input({ ...probeCandidate({ cfg, branch: 'b', dir: join(w, 'c5'), clone: clone(cand) }), parseOk: false });
    assert.deepEqual([unparseable.branch, unparseable.alerts[0].kind], ['stable-1.4.0', 'index-branch-rejected']);
  } finally { for (const d of [idx, cand, bad, w]) rmSync(d, { recursive: true, force: true }); }
});

test('F2 decision: incidentBlocksDeploy fails closed; plan.mjs honours --incident (no deploy, no alert, blocked=true, state untouched)', () => {
  assert.deepEqual(incidentBlocksDeploy(undefined), { blocked: false }, 'only an absent file means no incident');
  assert.deepEqual(incidentBlocksDeploy({ active: false, issue: 7 }), { blocked: false });
  assert.equal(incidentBlocksDeploy({ active: true, issue: 7, since: '2026-12-05T10:00:00Z' }).blocked, true);
  assert.match(incidentBlocksDeploy({ active: true, issue: 7, since: '2026-12-05T10:00:00Z' }).reason!, /issue #7.*ACK/);
  assert.equal(incidentBlocksDeploy({ active: 'yes' }).blocked, true, 'malformed flag blocks');
  // R2-P2: a PRESENT flag that is not an object with a boolean `active` blocks, with a clear reason
  const v = (x: unknown) => incidentBlocksDeploy(x as never);
  assert.deepEqual([v(null).blocked, v(null).reason], [true, 'incident.json is not a JSON object (got null); treated as an active incident, fix the flag on the data branch']);
  assert.deepEqual([v([]).blocked, v([]).reason], [true, 'incident.json is not a JSON object (got an array); treated as an active incident, fix the flag on the data branch']);
  assert.deepEqual([v('x').blocked, v('x').reason], [true, 'incident.json is not a JSON object (got a string); treated as an active incident, fix the flag on the data branch']);
  assert.deepEqual([v({}).blocked, v({}).reason], [true, 'incident.json has no boolean `active`; treated as an active incident, fix the flag on the data branch']);
  assert.equal(v({ active: null, issue: 7 }).blocked, true, 'active: null blocks');
  assert.equal(v(0).blocked, true, 'a number blocks');
  const idx = fixtureIndex(['aaa']);
  const w = mkdtempSync(join(tmpdir(), 'plan-'));
  try {
    writeFileSync(join(w, 'upstream.json'), '{}');
    writeFileSync(join(w, 'state.json'), JSON.stringify({ index_branch: 'stable-1.4.0', crate_count: 1 }));
    writeFileSync(join(w, 'incident.json'), JSON.stringify({ active: true, issue: 7, since: '2026-12-05T10:00:00Z' }));
    const run = (extra: string[]) => planMain(['--state', join(w, 'state.json'), '--upstream', join(w, 'upstream.json'), ...extra, '--index-dir', idx, '--candidate-dir', join(w, 'cand'), '--out', join(w, 'out')]);
    assert.equal(run(['--incident', join(w, 'incident.json')]), 0);
    const blocked = JSON.parse(readFileSync(join(w, 'out', 'plan.json'), 'utf8'));
    assert.deepEqual([blocked.deploy, blocked.blocked, blocked.alerts], [false, true, []]);
    assert.equal(run([]), 0);
    assert.equal(JSON.parse(readFileSync(join(w, 'out', 'plan.json'), 'utf8')).deploy, true, 'without the flag the same index deploys');
    assert.equal(run(['--incident', join(w, 'absent.json')]), 0);
    assert.equal(JSON.parse(readFileSync(join(w, 'out', 'plan.json'), 'utf8')).deploy, true, 'an absent flag file = no incident');
    for (const body of ['null', '[]', '"x"', '{}']) {
      writeFileSync(join(w, 'incident.json'), body);
      assert.equal(run(['--incident', join(w, 'incident.json')]), 0);
      const p = JSON.parse(readFileSync(join(w, 'out', 'plan.json'), 'utf8'));
      assert.deepEqual([p.deploy, p.blocked], [false, true], `incident.json = ${body} blocks`);
      assert.match(p.blockedReason, /treated as an active incident/);
    }
    writeFileSync(join(w, 'incident.json'), '{not json');
    assert.throws(() => run(['--incident', join(w, 'incident.json')]), /cannot read/);
  } finally { rmSync(idx, { recursive: true, force: true }); rmSync(w, { recursive: true, force: true }); }
});

test('plan.mjs operational errors: missing flag and unreadable upstream.json throw (CLI exit 2), not a silent plan', () => {
  assert.throws(() => planMain(['--state', 'x']), /missing --out/);
  const w = mkdtempSync(join(tmpdir(), 'plan-'));
  try {
    assert.throws(() => planMain(['--state', join(w, 's.json'), '--upstream', join(w, 'nope.json'), '--index-dir', w, '--candidate-dir', w, '--out', w]), /cannot read .*nope\.json/);
  } finally { rmSync(w, { recursive: true, force: true }); }
});

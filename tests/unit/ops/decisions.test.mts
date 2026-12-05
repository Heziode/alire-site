// Criteria 12 and 17 at decision-function level, plus plan.mjs end to end on fixture index clones (real git).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { announcedBranch, decideIndexBranch, evaluateStaleness, planBuild, resolveUpstream } from '../../../scripts/ops/decisions.mjs';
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
test('S6 resolveUpstream: success refreshes; failure keeps the last good dated value; degraded only at the 3rd consecutive miss; recovery resets', () => {
  let last: any = { value: { v: 'good' }, at: '2026-12-04T00:00:00Z', misses: 0, since: null };
  const fail = { ok: false as const, error: 'HTTP 503' };
  const step = (result: any) => (last = (({ degraded, ...s }) => ({ ...s, degraded }))(resolveUpstream({ feature: 'docs', result, last, now: T0, degradeAfter: 3 })));
  const r1 = step(fail); assert.deepEqual([r1.value, r1.at, r1.misses, r1.degraded], [{ v: 'good' }, '2026-12-04T00:00:00Z', 1, null]);
  const r2 = step(fail); assert.deepEqual([r2.misses, r2.degraded], [2, null]);
  const r3 = step(fail);
  assert.equal(r3.misses, 3);
  assert.equal(r3.degraded?.feature, 'docs');
  assert.equal(r3.degraded?.since, '2026-12-05T12:00:00Z');
  assert.match(r3.degraded!.reason, /HTTP 503.*last good value from 2026-12-04T00:00:00Z/);
  const ok = step({ ok: true, data: { v: 'new' } });
  assert.deepEqual([ok.value, ok.misses, ok.degraded, ok.at], [{ v: 'new' }, 0, null, '2026-12-05T12:00:00Z']);
});

test('S6 resolveUpstream: no earlier value -> value null and the reason says so', () => {
  const r = resolveUpstream({ feature: 'pending', result: { ok: false, error: 'boom' }, last: undefined, now: T0, degradeAfter: 1 });
  assert.deepEqual([r.value, r.at, r.misses], [null, null, 1]);
  assert.match(r.degraded!.reason, /no earlier value/);
});

const goodProbe = { crateCount: 100, manifestCount: 300, parseOk: true, parseErrors: [], deletions: [] };
const state = { index_branch: 'stable-1.4.0', crate_count: 100, upstream: { docs_list: { value: ['a'], at: '2026-12-04T00:00:00Z', misses: 2, since: '2026-12-04T12:00:00Z' }, alr_release: { value: { tag: 'v2.1' }, at: '2026-12-04T00:00:00Z', misses: 0, since: null } } };

test('criterion 17: docs list and alr API down -> build still deploys with last good dated values, degraded entries at the 3rd miss, no L2', () => {
  const plan = planBuild({
    state, index: { probe: goodProbe }, announced: null, candidate: null, now: T0, cfg,
    upstream: { docs_list: { ok: false, error: 'HTTP 503' }, alr_release: { ok: false, error: 'timeout' } },
  });
  assert.equal(plan.deploy, true);
  assert.deepEqual(plan.alerts, []);
  assert.deepEqual(plan.degraded.map((d: any) => d.feature), ['docs_list'], 'docs at 3rd miss; alr at 1st miss is not yet degraded');
  assert.deepEqual(plan.nextState.upstream.docs_list.value, ['a']);
  assert.equal(plan.nextState.upstream.docs_list.at, '2026-12-04T00:00:00Z');
  assert.deepEqual(plan.nextState.upstream.alr_release.value, { tag: 'v2.1' });
  assert.equal(plan.nextState.upstream.alr_release.misses, 1);
});

test('criterion 17: the PR list degrades at its first miss (degrade.misses.pending = 1)', () => {
  const plan = planBuild({ state: { ...state, upstream: {} }, index: { probe: goodProbe }, announced: null, candidate: null, now: T0, cfg, upstream: { pending: { ok: false, error: 'HTTP 502' } } });
  assert.equal(plan.deploy, true);
  assert.deepEqual(plan.degraded.map((d: any) => d.feature), ['pending']);
});

test('criterion 17: index unparseable -> NO deploy, L2 alert (labels alert + site-build-failing), old state kept; upstreams still tracked', () => {
  const probe = { ...goodProbe, parseOk: false, parseErrors: [{ file: 'index/aa/aa/aa-1.0.0.toml', error: 'bad toml' }] };
  const plan = planBuild({ state, index: { probe }, announced: 'stable-1.5.0', candidate: { parseOk: true, crateCount: 100 }, now: T0, cfg, upstream: { docs_list: { ok: true, data: ['b'] } } });
  assert.equal(plan.deploy, false);
  assert.equal(plan.branch, 'stable-1.4.0');
  assert.equal(plan.followed, false);
  assert.equal(plan.incidentSuggested, false);
  assert.equal(plan.alerts.length, 1);
  assert.deepEqual(plan.alerts[0].labels, ['alert', 'site-build-failing']);
  assert.match(plan.alerts[0].body, /nothing was deployed.*index\/aa\/aa\/aa-1\.0\.0\.toml: bad toml/);
});

test('criterion 17: index could not be probed at all -> NO deploy and L2 alert carrying the reason', () => {
  const plan = planBuild({ state, index: { probe: null, error: 'git log failed' }, announced: null, candidate: null, now: T0, cfg, upstream: {} });
  assert.equal(plan.deploy, false);
  assert.match(plan.alerts[0].body, /index unavailable: git log failed/);
});

test('plan: a followed branch updates state; a rejected branch alerts but still deploys the old branch', () => {
  const follow = planBuild({ state, index: { probe: goodProbe }, announced: 'stable-1.5.0', candidate: { parseOk: true, crateCount: 105 }, now: T0, cfg, upstream: {} });
  assert.deepEqual([follow.deploy, follow.branch, follow.followed, follow.nextState.index_branch, follow.nextState.crate_count], [true, 'stable-1.5.0', true, 'stable-1.5.0', 105]);
  assert.deepEqual(follow.alerts.map((a: any) => [a.kind, a.labels]), [['index-branch-followed', ['info', 'index-branch-followed']]]);
  const reject = planBuild({ state, index: { probe: goodProbe }, announced: 'stable-1.5.0', candidate: { parseOk: true, crateCount: 200 }, now: T0, cfg, upstream: {} });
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
test('plan.mjs on a good fixture index: deploy, state.json carries index_commit, degraded.json is [] (absent upstreams => nothing to report)', () => {
  const idx = fixtureIndex(['aaa', 'bbb']);
  const w = mkdtempSync(join(tmpdir(), 'plan-'));
  try {
    writeFileSync(join(w, 'upstream.json'), JSON.stringify({ alr_release: { ok: true, data: { body: 'stable-1.4.0' } } }));
    writeFileSync(join(w, 'state.json'), JSON.stringify({ index_branch: 'stable-1.4.0', crate_count: 2 }));
    assert.equal(planMain(['--state', join(w, 'state.json'), '--upstream', join(w, 'upstream.json'), '--index-dir', idx, '--candidate-dir', join(w, 'cand'), '--out', join(w, 'out')]), 0);
    const plan = JSON.parse(readFileSync(join(w, 'out', 'plan.json'), 'utf8'));
    assert.equal(plan.deploy, true);
    assert.equal(JSON.parse(readFileSync(join(w, 'out', 'state.json'), 'utf8')).index_commit, git(idx, 'rev-parse', 'HEAD'));
    assert.deepEqual(JSON.parse(readFileSync(join(w, 'out', 'degraded.json'), 'utf8')), []);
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
    const input = (candidate: any) => planBuild({ state: { index_branch: 'stable-1.4.0', crate_count: 10, upstream: {} }, index: { probe: probeIndex(idx) }, announced: 'stable-1.5.0', candidate, now: T0, cfg, upstream: {} });
    assert.equal(input(probeCandidate({ cfg, branch: 'b', dir: join(w, 'c3'), clone: clone(cand) })).branch, 'stable-1.5.0');
    const rejected = input(probeCandidate({ cfg, branch: 'b', dir: join(w, 'c4'), clone: clone(bad) }));
    assert.deepEqual([rejected.branch, rejected.alerts[0].kind], ['stable-1.4.0', 'index-branch-rejected']);
    const unparseable = input({ ...probeCandidate({ cfg, branch: 'b', dir: join(w, 'c5'), clone: clone(cand) }), parseOk: false });
    assert.deepEqual([unparseable.branch, unparseable.alerts[0].kind], ['stable-1.4.0', 'index-branch-rejected']);
  } finally { for (const d of [idx, cand, bad, w]) rmSync(d, { recursive: true, force: true }); }
});

test('plan.mjs operational errors: missing flag and unreadable upstream.json throw (CLI exit 2), not a silent plan', () => {
  assert.throws(() => planMain(['--state', 'x']), /missing --out/);
  const w = mkdtempSync(join(tmpdir(), 'plan-'));
  try {
    assert.throws(() => planMain(['--state', join(w, 's.json'), '--upstream', join(w, 'nope.json'), '--index-dir', w, '--candidate-dir', w, '--out', w]), /cannot read .*nope\.json/);
  } finally { rmSync(w, { recursive: true, force: true }); }
});

// Port of increment-0 P4 tests/test_pending.py (5 tests, same fixtures and expectations) + hostile-field,
// validator, fallback-order and error-branch tests. No network: every fetch goes through fixture fetchers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GitHub, InputError, WEB, PREVIOUS, ageBand, buildSnapshot, normalizePr, refreshPending, validSnapshot, serialize, type Reply } from '../../scripts/lib/pending.mts';
import { FetchError, fixtureFetcher } from '../../scripts/lib/fetch.mts';
import { HOSTILE, BASE, OLD, NEW, FIRST, JOB, pr, check, page, baseRoutes, sha } from '../fixtures/external/routes.mts';
import routes from '../fixtures/external/routes.mts';

const NOW = new Date('2026-12-04T12:00:00Z');
const HEAD = 'a'.repeat(40);

/** P4 FixtureGitHub: canned pages, 404 for crate_b's base directory. */
class FixtureGitHub extends GitHub {
  payloads = new Map<string, Reply>();
  requests: string[] = [];
  constructor() { super(async () => { throw new Error('no network in tests'); }, 'fixture-token'); }
  addPage(endpoint: string, payload: unknown, n = 1, more = false) {
    const sep = endpoint.includes('?') ? '&' : '?';
    this.payloads.set(`${endpoint}${sep}per_page=100&page=${n}`, { raw: JSON.stringify(payload), headers: more ? { link: '<https://example.invalid/>; rel="next"' } : {} });
  }
  override async get(endpoint: string): Promise<Reply> {
    this.requests.push(endpoint);
    if (endpoint.startsWith('/contents/index/fi/fixture_crate_b?ref=')) throw new FetchError('HTTP 404', 404);
    if (endpoint === `/contents/index/fi/fixture_crate_a?ref=${BASE}`) return { raw: JSON.stringify([{ path: OLD, type: 'file' }]), headers: {} };
    if (endpoint === `/contents/${OLD}?ref=${BASE}`) {
      return { raw: JSON.stringify({ encoding: 'base64', content: Buffer.from('maintainers-logins = ["fixture-user-1"]').toString('base64') }), headers: {} };
    }
    const hit = this.payloads.get(endpoint);
    if (!hit) throw new Error(`unexpected request ${endpoint}`);
    return hit;
  }
  addFiles(n: number, status: string, ...names: string[]) { this.addPage(`/pulls/${n}/files`, names.map((f) => ({ filename: f, status, patch: HOSTILE }))); }
  addChecks(checks: unknown[], n = 1, more = false) { this.addPage(`/commits/${HEAD}/check-runs?filter=latest`, { check_runs: checks }, n, more); }
}
const p4pr = (n: number, c: Record<string, unknown> = {}) => pr(n, { head: { sha: HEAD, ref: HOSTILE }, ...c });
const p4check = (c: Record<string, unknown> = {}) => check(HEAD, c);

test('P4 1: paginated snapshot and hostile fields', async () => {
  const api = new FixtureGitHub();
  const ep = '/pulls?state=open&sort=created&direction=asc';
  const c = (n: number, extra = {}) => p4pr(n, { created_at: '2026-12-03T08:00:00Z', ...extra });
  api.addPage(ep, [c(1), c(2), c(3)], 1, true);
  api.addPage(ep, [c(3), c(4, { user: { login: 'fixture-user-2' } }), c(5)], 2);
  api.addFiles(1, 'added', FIRST);
  api.addFiles(2, 'added', `docs/${HOSTILE}`);
  api.addPage('/pulls/3/files', [{ filename: OLD, status: 'modified' }], 1, true);
  api.addPage('/pulls/3/files', [{ filename: NEW, status: 'added' }], 2);
  api.addFiles(4, 'added', NEW);
  api.addFiles(5, 'added', 'index/fi/fixture_crate_a/fixture_crate_c-1.0.0.toml');
  api.addChecks([p4check({ html_url: 'https://example.invalid/' })], 1, true);
  api.addChecks([p4check()], 2);

  const snapshot = await buildSnapshot(api, NOW);
  assert.equal(snapshot.rows.length, 1);
  assert.deepEqual(snapshot.rows[0], {
    crate: 'fixture_crate_b', version: '1.0.0', kind: 'new-crate', age_band: '1–7 d', state: 'failed', who_acts: 'Author',
    failing_platforms: ['Windows'], failing_job_url: JOB, pr_number: 1, pr_url: `${WEB}/pull/1`,
  });
  assert.equal(snapshot.other_open_count, 4);
  assert.ok(!JSON.stringify(snapshot).includes(HOSTILE));
  assert.equal(validSnapshot(snapshot, NOW), true);
  assert.equal(snapshot.snapshot_at, '2026-12-04T12:00:00Z', 'P4: snapshot_at = the fetch instant');
});

test('P4 2: states follow precedence and only known labels', async () => {
  const L = (...n: string[]) => ({ labels: n.map((name) => ({ name })) });
  const cases: [string, Record<string, unknown>, unknown[], unknown[]][] = [
    ['draft', { draft: true }, [p4check()], []],
    ['running', L('auto-merge: pending'), [p4check(), p4check({ name: 'native / macos-15', status: 'in_progress', conclusion: null })], []],
    ['failed', L('auto-merge: cooling'), [p4check({ details_url: 'https://example.invalid/' })], []],
    ['cooling', L('auto-merge: pending', 'auto-merge: cooling'), [], []],
    ['auto-merge-pending', L('auto-merge: pending'), [], []],
    ['review', L('auto-merge: manual', 'auto-merge: veto'), [], []],
    ['changes-requested', L('auto-merge: veto'), [], []],
    ['changes-requested', {}, [], [{ user: { id: 8, login: HOSTILE }, state: 'CHANGES_REQUESTED' }]],
    ['unknown', {}, [], [{ user: { id: 8 }, state: 'CHANGES_REQUESTED' }, { user: { id: 8 }, state: 'DISMISSED' }]],
  ];
  for (const [expected, fields, checks, reviews] of cases) {
    const api = new FixtureGitHub();
    api.addFiles(1, 'modified', OLD);
    api.addChecks(checks);
    api.addPage('/pulls/1/reviews', reviews);
    const row = await normalizePr(api, p4pr(1, { created_at: '2026-12-03T08:00:00Z', ...fields }), NOW);
    assert.equal(row!.kind, 'modification', expected);
    assert.equal(row!.state, expected, expected);
    assert.equal(row!.failing_job_url, null, expected);
  }
});

test('P4 3: age bands', () => {
  const cases: Record<string, string> = {
    '2026-12-04T11:00:00Z': '< 1 d', '2026-12-03T12:00:00Z': '1–7 d', '2026-11-27T12:00:00Z': '7–30 d',
    '2026-11-04T12:00:00Z': '7–30 d', '2026-11-04T11:59:59Z': '> 30 d',
  };
  for (const [when, band] of Object.entries(cases)) assert.equal(ageBand(when, NOW), band, when);
  assert.throws(() => ageBand('2026-12-05T12:00:00Z', NOW), /future/);
  assert.throws(() => ageBand('2026-02-30T00:00:00Z', NOW), /invalid timestamp/);
  assert.throws(() => ageBand('2026-12-03 08:00:00', NOW), /invalid timestamp/);
});

const previous = '{"schema_version":1,"snapshot_at":"2026-12-04T01:00:00Z","rows":[],"other_open_count":2}\n';

test('P4 4: unavailable API keeps the exact deployed snapshot (no cache)', async () => {
  const seen: string[] = [];
  const fetcher = async (url: string) => {
    seen.push(url);
    if (url === PREVIOUS) return { status: 200, headers: {}, body: previous };
    throw new FetchError('fixture unavailable');
  };
  const r = await refreshPending({ fetcher, token: 'fixture-read-token', fetchedAt: NOW, cachedRaw: null });
  assert.equal(seen.at(-1), PREVIOUS);
  assert.equal(r.raw, previous);
  assert.equal(r.source, 'previous');
  assert.match(r.reason!, /^refresh unavailable: fixture unavailable$/);
});

test('P4 5: unavailable first snapshot, or invalid public copy => none', async () => {
  const fetcher = async (url: string) => {
    if (url === PREVIOUS) return { status: 200, headers: {}, body: '{"title":"fixture"}' };
    throw new FetchError('fixture unavailable');
  };
  const r = await refreshPending({ fetcher, token: 'fixture-read-token', fetchedAt: NOW, cachedRaw: null });
  assert.deepEqual([r.raw, r.snapshot, r.source], [null, null, 'none']);
  assert.equal(r.reason, 'refresh unavailable: fixture unavailable; deployed snapshot invalid');
  const r2 = await refreshPending({ fetcher: fixtureFetcher({}), fetchedAt: NOW, cachedRaw: null });
  assert.equal(r2.source, 'none');
  assert.equal(r2.reason, 'refresh unavailable: HTTP 404; deployed snapshot unavailable: HTTP 404');
});

// ---- beyond P4 ---------------------------------------------------------------------------------------------

test('fallback order: live > cache (exact bytes) > deployed > none; an invalid cache is skipped with a reason', async () => {
  const down = fixtureFetcher({ [PREVIOUS]: { body: previous } });
  const cached = '{"schema_version":1,"snapshot_at":"2026-12-03T00:00:00Z","rows":[],"other_open_count":0}\n';
  const a = await refreshPending({ fetcher: down, fetchedAt: NOW, cachedRaw: cached });
  assert.deepEqual([a.source, a.raw], ['cache', cached]);
  // P4: a fallback snapshot keeps its OWN snapshot_at; checkedAt is the fetch attempt.
  assert.deepEqual([a.snapshot!.snapshot_at, a.checkedAt], ['2026-12-03T00:00:00Z', '2026-12-04T12:00:00Z']);
  const b = await refreshPending({ fetcher: down, fetchedAt: NOW, cachedRaw: '{"nope":1}' });
  assert.deepEqual([b.source, b.raw], ['previous', previous]);
  assert.deepEqual([b.snapshot!.snapshot_at, b.checkedAt], ['2026-12-04T01:00:00Z', '2026-12-04T12:00:00Z']);
  assert.equal(b.reason, 'refresh unavailable: HTTP 404; cached snapshot invalid');
  const c = await refreshPending({ fetcher: down, fetchedAt: NOW, cachedRaw: 'not json' });
  assert.equal(c.source, 'previous');
  const future = cached.replace('2026-12-03', '2027-12-03');
  assert.equal((await refreshPending({ fetcher: fixtureFetcher({}), fetchedAt: NOW, cachedRaw: future })).source, 'none');
});

test('live refresh over the whole fixture route table: rows, hostile fields never reach the output', async () => {
  const r = await refreshPending({ fetcher: fixtureFetcher(routes), token: undefined, fetchedAt: new Date('2099-01-01T00:00:00Z'), cachedRaw: null });
  assert.equal(r.source, 'api');
  assert.deepEqual(r.snapshot!.rows.map((x) => [x.pr_number, x.crate, x.kind, x.state]), [
    [1, 'fixture_crate_b', 'new-crate', 'failed'], [3, 'fixture_crate_a', 'new-version', 'cooling'],
    [4, 'fixture_crate_a', 'modification', 'draft'], [6, 'fixture_crate_a', 'modification', 'changes-requested'],
  ]);
  assert.equal(r.snapshot!.other_open_count, 3);
  for (const needle of ['img', 'script', 'textarea', 'data:', 'javascript', '{{', 'fixture-user']) assert.ok(!r.raw!.includes(needle), needle);
  assert.equal(r.raw, serialize(r.snapshot!));
  assert.ok(r.raw!.endsWith('}\n'));
});

test('a request with no token sends no Authorization header; with a token it sends Bearer', async () => {
  const seen: Record<string, string>[] = [];
  const f = async (_u: string, o?: { headers?: Record<string, string> }) => { seen.push(o!.headers!); return { status: 200, headers: {}, body: '[]' }; };
  await buildSnapshot(new GitHub(f), NOW);
  await buildSnapshot(new GitHub(f, 'tok'), NOW);
  assert.equal(seen[0]!.Authorization, undefined);
  assert.equal(seen[1]!.Authorization, 'Bearer tok');
});

test('server-supplied URLs are never followed: the Link header only signals "next"', async () => {
  const urls: string[] = [];
  const f = async (u: string) => {
    urls.push(u);
    return { status: 200, headers: urls.length === 1 ? { link: '<https://evil.example/steal>; rel="next"' } : {}, body: '[]' };
  };
  await buildSnapshot(new GitHub(f), NOW);
  assert.ok(urls.every((u) => u.startsWith('https://api.github.com/repos/alire-project/alire-index/')), urls.join());
  assert.equal(urls.length, 2);
});

test('error branches: bad JSON, non-array page, endless pagination, budget; transport errors propagate; bugs are not swallowed', async () => {
  const mk = (body: string, headers: Record<string, string> = {}) => new GitHub(async () => ({ status: 200, headers, body }));
  await assert.rejects(buildSnapshot(mk('{'), NOW), new InputError('invalid JSON'));
  await assert.rejects(buildSnapshot(mk('{"a":1}'), NOW), new InputError('invalid page'));
  await assert.rejects(buildSnapshot(mk('[]', { link: '<x>; rel="next"' }), NOW), new InputError('incomplete pagination'));
  await assert.rejects(buildSnapshot(new GitHub(async () => { throw new FetchError('HTTP 403', 403); }), NOW), /HTTP 403/);
  await assert.rejects(buildSnapshot(new GitHub(async () => { throw new RangeError('bug'); }), NOW), RangeError);
  const api = new GitHub(async () => ({ status: 200, headers: {}, body: '[]' }));
  for (let i = 0; i < 750; i++) await api.get('/x');
  await assert.rejects(api.get('/x'), new InputError('request budget reached'));
  // a non-FetchError/InputError inside refresh is a bug: propagates instead of selecting a fallback
  await assert.rejects(refreshPending({ fetcher: async () => { throw new SyntaxError('bug'); }, fetchedAt: NOW, cachedRaw: null }), SyntaxError);
});

test('base directory that is incomplete (>= 1000 entries) or not a list fails the refresh (not counted as "other")', async () => {
  for (const [dir, msg] of [[JSON.stringify(Array.from({ length: 1000 }, (_, i) => ({ path: `x${i}`, type: 'file' }))), 'incomplete base directory'], ['{}', 'invalid base directory']] as const) {
    const api = new FixtureGitHub();
    api.get = async (e: string) => {
      if (e.startsWith('/contents/index/fi/fixture_crate_a?')) return { raw: dir, headers: {} };
      return FixtureGitHub.prototype.get.call(api, e);
    };
    api.addFiles(1, 'modified', OLD);
    await assert.rejects(normalizePr(api, p4pr(1, { created_at: '2026-12-03T08:00:00Z' }), NOW), new InputError(msg));
  }
});

test('data errors inside one PR count it as other: bad base manifest, bad SHA, non-boolean draft', async () => {
  const ep = '/pulls?state=open&sort=created&direction=asc';
  const api = new FixtureGitHub();
  const c = (n: number, extra = {}) => p4pr(n, { created_at: '2026-12-03T08:00:00Z', ...extra });
  api.addPage(ep, [c(1, { draft: 'yes' }), c(2, { base: { sha: 'nope' } }), c(3, { base: undefined }), c(4, { user: { login: 'someone-else' } })]);
  for (const n of [1, 2, 3, 4]) api.addFiles(n, 'modified', OLD);
  const s = await buildSnapshot(api, NOW);
  assert.deepEqual([s.rows.length, s.other_open_count], [0, 4]);
});

test('validSnapshot rejects hostile or inconsistent data', () => {
  const row = { crate: 'a_b', version: '1.0.0', kind: 'new-crate', age_band: '< 1 d', state: 'review', who_acts: 'A reviewer', failing_platforms: [], failing_job_url: null, pr_number: 5, pr_url: `${WEB}/pull/5` };
  const snap = (r: Record<string, unknown>[] = [row], extra: Record<string, unknown> = {}) => ({ schema_version: 1, snapshot_at: '2026-12-04T01:00:00Z', rows: r, other_open_count: 0, ...extra });
  assert.equal(validSnapshot(snap(), NOW), true);
  const bad: [string, unknown][] = [
    ['not an object', []], ['extra key', snap([row], { x: 1 })], ['schema 2', snap([row], { schema_version: 2 })],
    ['future', snap([row], { snapshot_at: '2026-12-04T12:00:01Z' })], ['negative other', snap([row], { other_open_count: -1 })],
    ['crate html', snap([{ ...row, crate: '<img src=x>' }])], ['version html', snap([{ ...row, version: '1.0.0"><script>' }])],
    ['kind', snap([{ ...row, kind: 'x' }])], ['band', snap([{ ...row, age_band: 'x' }])],
    ['state unknown', snap([{ ...row, state: '__proto__' }])], ['actor mismatch', snap([{ ...row, who_acts: 'Bot' }])],
    ['pr_url', snap([{ ...row, pr_url: 'https://evil.example/pull/5' }])], ['dup pr', snap([row, row])],
    ['platforms without failed', snap([{ ...row, failing_platforms: ['Linux'] }])],
    ['unordered platforms', snap([{ ...row, state: 'failed', who_acts: 'Author', failing_platforms: ['Windows', 'Linux'] }])],
    ['job url on non-failed', snap([{ ...row, failing_job_url: JOB }])],
    ['job url foreign', snap([{ ...row, state: 'failed', who_acts: 'Author', failing_platforms: ['Linux'], failing_job_url: 'https://evil.example/job' }])],
    ['too many', snap([row], { other_open_count: 3000 })], ['missing key', snap([{ ...row, pr_url: undefined }])],
  ];
  for (const [why, s] of bad) assert.equal(validSnapshot(s, NOW), false, why);
});

test('baseRoutes/page helpers stay consistent with the real URL builder', () => {
  assert.ok(Object.keys(baseRoutes()).every((k) => k.startsWith('https://api.github.com/repos/alire-project/alire-index/contents/')));
  assert.equal(page('/pulls?a=1', 2), 'https://api.github.com/repos/alire-project/alire-index/pulls?a=1&per_page=100&page=2');
  assert.equal(sha(3).length, 40);
});

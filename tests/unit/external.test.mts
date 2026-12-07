import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, existsSync, writeFileSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadExternal, pendingFetchClock, parseState, isIsoSeconds, type StateFs } from '../../scripts/lib/external.mts';
import { fixtureFetcher, type Route } from '../../scripts/lib/fetch.mts';
import routes, { FETCHED_AT, page, pr } from '../fixtures/external/routes.mts';
import { STALE_AFTER_MS, humanUtc, staleAt, stateText, UNKNOWN_STATE_TEXT } from '../../src/lib/pending.ts';

const F = FETCHED_AT; // 2026-01-07T12:00:00Z; fixture PRs created 2026-01-01T08:00:00Z => "1–7 d"
const at = (iso: string, deltaMs = 0) => () => new Date(Date.parse(iso) + deltaMs);
const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');
const down = fixtureFetcher({});
const H6 = STALE_AFTER_MS;

test('live fetch writes the cache; later outages serve it with its OWN snapshot_at, stale only > 6 h after it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'));
  try {
    const a = await loadExternal({ fetcher: fixtureFetcher(routes), cacheDir: dir, fetchClock: at(F) });
    assert.equal(a.install.status, 'ok');
    assert.deepEqual(a.pending.status, { ok: true, source: 'api' });
    assert.deepEqual([a.pending.snapshot!.snapshot_at, a.pending.checked_at, a.pending.stale], [F, F, false]);
    assert.ok(existsSync(join(dir, 'alr-releases.json')) && existsSync(join(dir, 'pending.json')));
    assert.equal(readFileSync(join(dir, 'pending.json'), 'utf8'), a.pending.raw);
    assert.ok(a.degraded.every((d) => d.feature === 'install' && /^dropped /.test(d.reason)), 'only the hostile asset links are degraded');
    assert.ok(a.degraded.length > 0 && a.degraded.every((d) => d.since === F), 'a dropped asset is dated by the fetch instant (published in meta.json), never by the build clock');

    // exactly 6 h after the snapshot: not stale (strict ">", P4)
    const b = await loadExternal({ fetcher: down, cacheDir: dir, fetchClock: at(F, H6) });
    assert.equal(b.install.status, 'cached');
    assert.equal(b.install.as_of, F, 'the cache is dated by its FETCH instant');
    assert.deepEqual(b.pending.status, { ok: false, source: 'cache' });
    assert.equal(b.pending.raw, a.pending.raw);
    assert.deepEqual([b.pending.snapshot!.snapshot_at, b.pending.checked_at, b.pending.stale], [F, iso(Date.parse(F) + H6), false]);
    const features = b.degraded.filter((d) => !d.reason.startsWith('dropped'));
    assert.deepEqual(features.map((d) => [d.feature, d.since]), [['install', iso(Date.parse(F) + H6)], ['pending', iso(Date.parse(F) + H6)]], 'since = first failed fetch, not the last good fetch');
    assert.match(features[1]!.reason, /^refresh unavailable: HTTP 404; source cache$/);

    // one second later: the cached fallback is stale (server-side banner)
    const c = await loadExternal({ fetcher: down, cacheDir: dir, fetchClock: at(F, H6 + 1000) });
    assert.deepEqual([c.pending.status.source, c.pending.snapshot!.snapshot_at, c.pending.stale], ['cache', F, true]);
    assert.equal(c.pending.raw, a.pending.raw, 'the fallback bytes are the cached bytes (own snapshot_at kept)');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('outage without cache => unavailable; pending "checked" at the fetch attempt (an input), never the build time', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'));
  try {
    const r = await loadExternal({ fetcher: down, cacheDir: dir, fetchClock: at(F) });
    assert.deepEqual(r.install, { status: 'unavailable', as_of: F.slice(0, 10), releases: [] });
    assert.deepEqual(r.pending, { snapshot: null, raw: null, status: { ok: false, source: 'none' }, checked_at: F, stale: false });
    assert.deepEqual(r.degraded.map((d) => [d.feature, d.since]), [['install', F], ['pending', F]], 'no cache: `since` is the fetch instant (an input), not the build clock');
    assert.ok(!existsSync(join(dir, 'pending.json')), 'nothing cached from a failure');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a corrupt cache file is ignored, not trusted; cacheDir null touches no disk', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'));
  try {
    writeFileSync(join(dir, 'alr-releases.json'), '{broken');
    writeFileSync(join(dir, 'pending.json'), '{"schema_version":1}');
    const r = await loadExternal({ fetcher: down, cacheDir: dir, fetchClock: at(F) });
    assert.equal(r.install.status, 'unavailable');
    assert.equal(r.pending.status.source, 'none');
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const n = await loadExternal({ fetcher: fixtureFetcher(routes), cacheDir: null, fetchClock: at(F) });
  assert.equal(n.install.status, 'ok');
});

test('presentation helpers: state texts, unknown state, staleAt edges', () => {
  assert.equal(humanUtc('2026-12-04T12:34:56Z'), '2026-12-04 12:34 UTC');
  assert.equal(stateText('review'), 'Waiting for a reviewer');
  assert.equal(stateText('constructor'), UNKNOWN_STATE_TEXT);
  assert.equal(staleAt(F, F), false);
  assert.equal(staleAt(F, iso(Date.parse(F) + H6)), false);
  assert.equal(staleAt(F, iso(Date.parse(F) + H6 + 1000)), true);
  assert.equal(staleAt('2026-01-01T00:00:00Z', F), true);
  assert.throws(() => staleAt('nope', F), RangeError);
});

test('pending-freshness.js: vanilla; age from the page\'s own <time id="pending-snapshot">, not the build time; only reveals', () => {
  const src = readFileSync(new URL('../../public/assets/pending-freshness.js', import.meta.url), 'utf8');
  const code = src.replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/\b(innerHTML|outerHTML|insertAdjacentHTML|eval|document\.write|Function|fetch|XMLHttpRequest)\b/.test(code));
  assert.ok(!/data-volatile|querySelector/.test(code), 'the build time (status.html) is never read');
  const run = (snapshotIso: string | null, nowMs: number, serverHidden = true) => {
    const banner = { hidden: serverHidden };
    const time = snapshotIso === null ? null : { getAttribute: (n: string) => (n === 'datetime' ? snapshotIso : null) };
    const document = { getElementById: (id: string) => (id === 'pending-snapshot' ? time : id === 'pending-stale' ? banner : null) };
    new Function('document', 'Date', src)(document, { now: () => nowMs, parse: Date.parse });
    return banner.hidden;
  };
  const t = Date.parse(F);
  assert.equal(run(F, t), true, 'fresh snapshot: hidden');
  assert.equal(run(F, t + H6), true, 'exactly 6 h: hidden');
  assert.equal(run(F, t + H6 + 1), false, 'older than 6 h: revealed');
  // a cached fallback fetched days before a fresh rebuild: stale for the reader whatever the build time
  assert.equal(run('2026-01-01T00:00:00Z', t), false);
  assert.equal(run(F, t, false), false, 'a server-visible banner is never hidden by the client');
  assert.equal(run('2026-01-07 12:00:00', t + 99 * 3600e3), true, 'malformed datetime: left as rendered');
  assert.equal(run(null, t + 99 * 3600e3), true, 'no snapshot time: left as rendered');
});

test('cache write failure is not swallowed: the build fails loudly instead of silently running without a cache', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'));
  try {
    const blocker = join(dir, 'not-a-dir');
    writeFileSync(blocker, 'x');
    await assert.rejects(loadExternal({ fetcher: fixtureFetcher(routes), cacheDir: blocker, fetchClock: at(F) }), (e: NodeJS.ErrnoException) => e.code === 'ENOTDIR' || e.code === 'EEXIST');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('D15: same responses + same fetch instant at different build clocks => identical bytes, also across an age-band and the 6 h edge', async () => {
  const run = (builtAt: string) => loadExternal({ fetcher: fixtureFetcher(routes), builtAt, cacheDir: null, fetchClock: at(F) } as Parameters<typeof loadExternal>[0]); // builtAt is not an input: ignored
  // pair 1 straddles the 7 d threshold of the fixture PRs (created 2026-01-01T08:00:00Z) if ages followed the build
  // clock; pair 2 straddles snapshot_at + 6 h; pair 3 is far apart.
  const clocks = ['2026-01-08T07:59:59Z', '2026-01-08T08:00:01Z', '2026-01-07T17:59:59Z', '2026-01-07T18:00:01Z', '2099-01-01T03:17:41Z'];
  const results = await Promise.all(clocks.map(run));
  const ref = results[0]!;
  for (const [i, r] of results.entries()) {
    assert.equal(r.pending.raw, ref.pending.raw, clocks[i]);
    assert.equal(JSON.stringify(r.pending), JSON.stringify(ref.pending), clocks[i]);
    assert.equal(JSON.stringify(r.install), JSON.stringify(ref.install), clocks[i]);
  }
  assert.equal(ref.pending.snapshot!.snapshot_at, F);
  assert.deepEqual([...new Set(ref.pending.snapshot!.rows.map((x) => x.age_band))], ['1–7 d']);
  assert.equal(ref.pending.stale, false);
  for (const c of clocks) assert.ok(!ref.pending.raw!.includes(c.slice(0, 13)), `no build clock in the published snapshot (${c})`);
});

test('age band = f(created_at, snapshot_at) at every threshold edge (built through the real fetch path)', async () => {
  const t = Date.parse(F);
  const D = 86_400_000;
  const list = '/pulls?state=open&sort=created&direction=asc';
  const band = async (createdMs: number, builtAt: string) => {
    const table: Record<string, Route> = { ...routes, [page(list)]: { body: JSON.stringify([pr(1, { created_at: iso(createdMs) })]), headers: {} } };
    const r = await loadExternal({ fetcher: fixtureFetcher(table), builtAt, cacheDir: null, fetchClock: at(F) });
    return r.pending.snapshot!.rows[0]?.age_band ?? `other:${r.pending.snapshot!.other_open_count}`;
  };
  const edges: [number, string][] = [
    [0, '< 1 d'], [D - 1000, '< 1 d'], [D, '1–7 d'], [7 * D - 1000, '1–7 d'], [7 * D, '7–30 d'],
    [30 * D, '7–30 d'], [30 * D + 1000, '> 30 d'], [-1000, 'other:1'],
  ];
  for (const [age, expected] of edges) {
    // the build clock is a year later: it must not move any band
    assert.equal(await band(t - age, '2027-01-07T12:00:00Z'), expected, `age ${age} ms`);
  }
});

test('snapshot_at of a live fetch = the fetch instant truncated to the second, even with no open PR', async () => {
  const { buildSnapshot, GitHub } = await import('../../scripts/lib/pending.mts');
  const mk = (body: unknown) => new GitHub(async () => ({ status: 200, headers: {}, body: JSON.stringify(body) }));
  assert.equal((await buildSnapshot(mk([]), new Date('2026-01-07T12:00:00.987Z'))).snapshot_at, F);
  const junk = [{ number: 1, updated_at: 'yesterday' }, { number: 2, updated_at: '2100-01-01T00:00:00Z' }, { number: 3 }, null];
  const s = await buildSnapshot(mk(junk), new Date(F));
  assert.deepEqual([s.snapshot_at, s.rows.length, s.other_open_count], [F, 0, 4]);
  await assert.rejects(buildSnapshot(mk([]), new Date(Number.NaN)), RangeError);
});

test('pendingFetchClock: wall clock when live, pinned in fixture mode (env over fixture), refused otherwise', () => {
  const before = Date.now();
  const live = pendingFetchClock({ fixture: false, env: undefined, fixtureFetchedAt: undefined })().getTime();
  assert.ok(live >= before && live <= Date.now());
  assert.throws(() => pendingFetchClock({ fixture: false, env: F, fixtureFetchedAt: undefined }), /only accepted with ALIRE_FETCH_FIXTURE/);
  assert.equal(pendingFetchClock({ fixture: true, env: undefined, fixtureFetchedAt: F })().toISOString(), '2026-01-07T12:00:00.000Z');
  assert.equal(pendingFetchClock({ fixture: true, env: '2026-02-15T00:00:00Z', fixtureFetchedAt: F })().toISOString(), '2026-02-15T00:00:00.000Z');
  for (const bad of [undefined, '', '2026-02-30T00:00:00Z', '2026-01-07T12:00:00.000Z', '2026-01-07 12:00:00', 42]) {
    assert.throws(() => pendingFetchClock({ fixture: true, env: undefined, fixtureFetchedAt: bad }), /RFC 3339/, String(bad));
  }
});

const readAll = (dir: string) => Object.fromEntries(readdirSync(dir).sort().map((f) => [f, readFileSync(join(dir, f), 'utf8')]));

test('F1: an outage spanning 3 builds keeps the FIRST since; a success clears it; the next outage gets a new since', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'));
  const T = (n: number) => iso(Date.parse(F) + n * 3_600_000);
  const sinces = (r: Awaited<ReturnType<typeof loadExternal>>) => r.degraded.filter((d) => !d.reason.startsWith('dropped')).map((d) => [d.feature, d.since]);
  try {
    await loadExternal({ fetcher: fixtureFetcher(routes), cacheDir: dir, fetchClock: at(F) }); // good build, cache filled
    const o1 = await loadExternal({ fetcher: down, cacheDir: dir, fetchClock: at(T(1)) });
    const o2 = await loadExternal({ fetcher: down, cacheDir: dir, fetchClock: at(T(2)) });
    const o3 = await loadExternal({ fetcher: down, cacheDir: dir, fetchClock: at(T(3)) });
    for (const o of [o1, o2, o3]) assert.deepEqual(sinces(o), [['install', T(1)], ['pending', T(1)]]);
    const ok = await loadExternal({ fetcher: fixtureFetcher(routes), cacheDir: dir, fetchClock: at(T(4)) });
    assert.deepEqual(sinces(ok), []);
    assert.ok(!JSON.stringify(JSON.parse(readFileSync(join(dir, 'degraded-state.json'), 'utf8'))).includes('outage'), 'state cleared by the success');
    const again = await loadExternal({ fetcher: down, cacheDir: dir, fetchClock: at(T(5)) });
    assert.deepEqual(sinces(again), [['install', T(5)], ['pending', T(5)]]);
    // no cache at all: a sustained outage keeps its first since too (not a new one every build)
    const d2 = mkdtempSync(join(tmpdir(), 'ext-'));
    try {
      const a = await loadExternal({ fetcher: down, cacheDir: d2, fetchClock: at(F) });
      const b = await loadExternal({ fetcher: down, cacheDir: d2, fetchClock: at(T(7)) });
      assert.deepEqual(sinces(a), sinces(b));
      assert.deepEqual(sinces(b), [['install', F], ['pending', F]]);
    } finally { rmSync(d2, { recursive: true, force: true }); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('F1: a dropped asset keeps its own since while it stays dropped', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'));
  try {
    const a = await loadExternal({ fetcher: fixtureFetcher(routes), cacheDir: dir, fetchClock: at(F) });
    const b = await loadExternal({ fetcher: fixtureFetcher(routes), cacheDir: dir, fetchClock: at(iso(Date.parse(F) + 86_400_000)) });
    assert.ok(a.degraded.length > 0);
    assert.deepEqual(b.degraded, a.degraded);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('F2: the build clock never reaches any cache file or published value: different builtAt, same fetch instants => identical cache bytes and results', async () => {
  const run = async (builtAt: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'ext-'));
    try {
      const args = (fetcher: ReturnType<typeof fixtureFetcher>, clock: string) => ({ fetcher, builtAt, cacheDir: dir, fetchClock: at(clock) } as Parameters<typeof loadExternal>[0]);
      const r1 = await loadExternal(args(fixtureFetcher(routes), F));
      const r2 = await loadExternal(args(down, iso(Date.parse(F) + 3_600_000)));
      const none = mkdtempSync(join(tmpdir(), 'ext-'));
      try {
        const r3 = await loadExternal({ fetcher: down, builtAt, cacheDir: none, fetchClock: at(F) } as Parameters<typeof loadExternal>[0]);
        return JSON.stringify({ files: readAll(dir), r1, r2, r3, noCacheFiles: readAll(none) });
      } finally { rmSync(none, { recursive: true, force: true }); }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  const a = await run('2026-01-08T07:59:59Z'), b = await run('2099-12-31T23:59:59Z');
  assert.equal(a, b);
  for (const c of ['2026-01-08T07', '2099-12-31']) assert.ok(!a.includes(c), 'build clock text absent: ' + c);
});

test('F1: a corrupt degraded-state.json (truncated, wrong types, one bad entry among good) is moved aside, warned about, published as a degradation; since restarts; valid state is untouched', async () => {
  const T = (n: number) => iso(Date.parse(F) + n * 3_600_000);
  const good = JSON.stringify({ 'install:outage': T(-5), 'pending:outage': T(-5) });
  const cases: [string, string][] = [
    ['truncated JSON', '{"install:outage":"2026-01-0'],
    ['empty file', ''],
    ['array', '[]'],
    ['null', 'null'],
    ['wrong value type', JSON.stringify({ 'install:outage': 5 })],
    ['not an instant', JSON.stringify({ 'install:outage': 'yesterday' })],
    ['impossible date', JSON.stringify({ 'install:outage': '2026-02-30T00:00:00Z' })],
    ['impossible month/day (Date.parse NaN)', JSON.stringify({ 'install:outage': '2026-99-99T00:00:00Z' })],
    ['impossible hour (Date.parse NaN)', JSON.stringify({ 'install:outage': '2026-01-01T25:00:00Z' })],
    ['leap second (Date.parse NaN)', JSON.stringify({ 'install:outage': '2026-01-01T23:59:60Z' })],
    ['24:00 (parses, does not round-trip)', JSON.stringify({ 'install:outage': '2026-01-01T24:00:00Z' })],
    ['impossible date after a good entry', JSON.stringify({ 'install:outage': T(-5), 'pending:outage': '2026-99-99T00:00:00Z' })],
    ['one bad entry among good ones', JSON.stringify({ 'install:outage': T(-5), 'pending:outage': 'soon' })],
  ];
  const warn = console.warn; const warnings: string[] = [];
  console.warn = (...a: unknown[]) => { warnings.push(a.join(' ')); };
  try {
    for (const [name, content] of cases) {
      const dir = mkdtempSync(join(tmpdir(), 'ext-'));
      try {
        writeFileSync(join(dir, 'degraded-state.json'), content);
        warnings.length = 0;
        const r = await loadExternal({ fetcher: down, cacheDir: dir, fetchClock: at(F) });
        assert.deepEqual(r.degraded.filter((d) => d.feature === 'degraded-state'), [{ feature: 'degraded-state', reason: 'degradation state file was corrupt; since values restarted', since: F }], name);
        assert.equal(readFileSync(join(dir, `degraded-state.json.corrupt-${F}`), 'utf8'), content, name + ': original kept aside');
        assert.ok(warnings.some((w) => /corrupt/.test(w) && w.includes(F)), name + ': loud warning');
        assert.deepEqual(r.degraded.filter((d) => d.feature !== 'degraded-state').map((d) => d.since), [F, F], name + ': since restarted, none of the old values survive');
        assert.deepEqual(JSON.parse(readFileSync(join(dir, 'degraded-state.json'), 'utf8')), { 'install:outage': F, 'pending:outage': F }, name + ': fresh valid state written');
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }
    const dir = mkdtempSync(join(tmpdir(), 'ext-'));
    try {
      writeFileSync(join(dir, 'degraded-state.json'), good);
      warnings.length = 0;
      const r = await loadExternal({ fetcher: down, cacheDir: dir, fetchClock: at(F) });
      assert.ok(!r.degraded.some((d) => d.feature === 'degraded-state') && warnings.length === 0);
      assert.deepEqual(r.degraded.map((d) => d.since), [T(-5), T(-5)]);
      assert.ok(!readdirSync(dir).some((f) => f.includes('corrupt')));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  } finally { console.warn = warn; }
});

test('R3-1: state validation is total: impossible but pattern-matching instants (and anything else) are corrupt, never a throw', () => {
  for (const v of ['2026-99-99T00:00:00Z', '2026-02-30T00:00:00Z', '2026-01-01T25:00:00Z', '2026-01-01T23:59:60Z', '2026-01-01T24:00:00Z', '2026-13-01T00:00:00Z', '2026-00-10T00:00:00Z']) {
    assert.equal(isIsoSeconds(v), false, v);
    assert.doesNotThrow(() => parseState(JSON.stringify({ k: v })), v);
    assert.equal(parseState(JSON.stringify({ k: v })), null, v);
  }
  assert.equal(isIsoSeconds('2024-02-29T23:59:59Z'), true);
  assert.deepEqual(parseState('{"k":"2024-02-29T23:59:59Z"}'), { k: '2024-02-29T23:59:59Z' });
  for (const raw of ['', 'x', '{"k":1}', '{"__proto__":"2026-99-99T00:00:00Z"}', '"2026-01-01T00:00:00Z"', '1']) assert.doesNotThrow(() => parseState(raw), raw);
  assert.throws(() => pendingFetchClock({ fixture: true, env: '2026-99-99T00:00:00Z', fixtureFetchedAt: undefined }), /RFC 3339/);
});

async function withWarnings<T>(fn: (warnings: string[]) => Promise<T>): Promise<T> {
  const warn = console.warn; const warnings: string[] = [];
  console.warn = (...a: unknown[]) => { warnings.push(a.join(' ')); };
  try { return await fn(warnings); } finally { console.warn = warn; }
}
const STATE_DEGRADED = { feature: 'degraded-state', reason: 'degradation state file was corrupt; since values restarted', since: F };

test('R3-2: recoveries at the same fetch instant never overwrite an earlier backup: .corrupt-<instant>, -2, -3 each keep their original bytes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'));
  try {
    await withWarnings(async (warnings) => {
      const contents = ['{"install:outage":"2026-99-99T00:00:00Z"}', 'truncated {', Buffer.from([0x7b, 0xff, 0xfe, 0x7d]).toString('latin1')];
      const names = [`degraded-state.json.corrupt-${F}`, `degraded-state.json.corrupt-${F}-2`, `degraded-state.json.corrupt-${F}-3`];
      for (const [i, content] of contents.entries()) {
        writeFileSync(join(dir, 'degraded-state.json'), Buffer.from(content, 'latin1'));
        warnings.length = 0;
        const r = await loadExternal({ fetcher: down, cacheDir: dir, fetchClock: at(F) });
        assert.deepEqual(r.degraded.filter((d) => d.feature === 'degraded-state'), [STATE_DEGRADED], `recovery ${i + 1}`);
        assert.ok(warnings.some((w) => /corrupt/.test(w) && w.includes(names[i])), `recovery ${i + 1}: warning names its backup`);
        for (let j = 0; j <= i; j++) assert.deepEqual(readFileSync(join(dir, names[j])), Buffer.from(contents[j], 'latin1'), `after recovery ${i + 1}: backup ${j + 1} has its original bytes`);
        assert.deepEqual(JSON.parse(readFileSync(join(dir, 'degraded-state.json'), 'utf8')), { 'install:outage': F, 'pending:outage': F });
      }
      assert.equal(readdirSync(dir).filter((f) => f.includes('corrupt')).length, 3);
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('R3-2: move-aside failure (injected fs): warning + degradation, original kept byte for byte and not rewritten, build continues', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'));
  try {
    const content = '{"install:outage":"2026-02-30T00:00:00Z"}';
    writeFileSync(join(dir, 'degraded-state.json'), content);
    const failing: Partial<StateFs> = {
      createExclusive: () => { throw Object.assign(new Error('EROFS: read-only file system'), { code: 'EROFS' }); },
      unlink: () => { throw new Error('unlink must not be called when no backup exists'); },
    };
    await withWarnings(async (warnings) => {
      const r = await loadExternal({ fetcher: down, cacheDir: dir, fetchClock: at(F), stateFs: failing });
      assert.deepEqual(r.degraded.filter((d) => d.feature === 'degraded-state'), [STATE_DEGRADED]);
      assert.deepEqual(r.degraded.filter((d) => d.feature !== 'degraded-state').map((d) => d.since), [F, F], 'since restarted');
      assert.ok(warnings.some((w) => /corrupt/.test(w) && /could NOT be moved aside/.test(w) && /EROFS/.test(w)), 'loud warning');
    });
    assert.equal(readFileSync(join(dir, 'degraded-state.json'), 'utf8'), content, 'original kept in place, not overwritten');
    assert.deepEqual(readdirSync(dir).sort(), ['degraded-state.json']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('R3-2: move-aside failure (read-only cache dir): warning + degradation, original kept, build continues', { skip: process.getuid?.() === 0 ? 'root ignores directory permissions (covered by the injected-fs test)' : false }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'));
  const content = '{"pending:outage":"2026-01-01T25:00:00Z"}';
  writeFileSync(join(dir, 'degraded-state.json'), content);
  chmodSync(dir, 0o555);
  try {
    await withWarnings(async (warnings) => {
      const r = await loadExternal({ fetcher: down, cacheDir: dir, fetchClock: at(F) });
      assert.deepEqual(r.degraded.filter((d) => d.feature === 'degraded-state'), [STATE_DEGRADED]);
      assert.ok(warnings.some((w) => /could NOT be moved aside/.test(w)), 'loud warning');
    });
    assert.equal(readFileSync(join(dir, 'degraded-state.json'), 'utf8'), content, 'original kept');
    assert.deepEqual(readdirSync(dir), ['degraded-state.json']);
  } finally { chmodSync(dir, 0o755); rmSync(dir, { recursive: true, force: true }); }
});

test('R4: backup written but the original cannot be removed => move-aside failed: warning + degradation, original intact, backup kept as extra copy, no state rewrite, build continues', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'));
  try {
    const content = '{"install:outage":"2026-99-99T00:00:00Z"}';
    const sPath = join(dir, 'degraded-state.json');
    writeFileSync(sPath, content);
    const writes: string[] = [];
    const fs: Partial<StateFs> = {
      unlink: () => { throw Object.assign(new Error('EPERM: operation not permitted (sticky dir)'), { code: 'EPERM' }); },
      writeAtomic: (p) => { writes.push(p); throw new Error('state must not be rewritten after a failed move-aside'); },
    };
    await withWarnings(async (warnings) => {
      const r = await loadExternal({ fetcher: down, cacheDir: dir, fetchClock: at(F), stateFs: fs });
      assert.deepEqual(r.degraded.filter((d) => d.feature === 'degraded-state'), [STATE_DEGRADED]);
      assert.deepEqual(r.degraded.filter((d) => d.feature !== 'degraded-state').map((d) => d.since), [F, F], 'since restarted');
      assert.ok(warnings.some((w) => /could NOT be moved aside/.test(w) && /cannot remove the original/.test(w) && /EPERM/.test(w)), 'loud warning with the error');
    });
    assert.deepEqual(writes, [], 'no state rewrite');
    assert.equal(readFileSync(sPath, 'utf8'), content, 'original intact');
    assert.equal(readFileSync(join(dir, `degraded-state.json.corrupt-${F}`), 'utf8'), content, 'backup kept as an extra copy');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('R4: a failing end-of-build state write never stops the build: warning + degradation, previous state intact', async () => {
  const T5 = new Date(Date.parse(F) - 5 * 3_600_000).toISOString().replace('.000Z', 'Z');
  for (const [name, content] of [['valid state', JSON.stringify({ 'install:outage': T5, 'pending:outage': T5 })], ['no state file', null], ['corrupt state moved aside', '{"x":"2026-01-01T25:00:00Z"}']] as const) {
    const dir = mkdtempSync(join(tmpdir(), 'ext-'));
    try {
      const sPath = join(dir, 'degraded-state.json');
      if (content !== null) writeFileSync(sPath, content);
      const fs: Partial<StateFs> = { writeAtomic: () => { throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' }); } };
      await withWarnings(async (warnings) => {
        const r = await loadExternal({ fetcher: down, cacheDir: dir, fetchClock: at(F), stateFs: fs });
        const writeFail = { feature: 'degraded-state', reason: 'degradation state file could not be written: EACCES: permission denied; since values will restart', since: F };
        assert.deepEqual(r.degraded.filter((d) => d.feature === 'degraded-state'), name === 'corrupt state moved aside' ? [STATE_DEGRADED, writeFail] : [writeFail], name);
        assert.deepEqual(r.degraded.filter((d) => d.feature !== 'degraded-state').map((d) => d.since), name === 'valid state' ? [T5, T5] : [F, F], name + ': since values of this build unaffected');
        assert.ok(warnings.some((w) => /could NOT be written/.test(w) && /EACCES/.test(w)), name + ': loud warning');
      });
      if (name === 'valid state') assert.equal(readFileSync(sPath, 'utf8'), content, name + ': previous state intact');
      if (name === 'no state file') assert.equal(existsSync(sPath), false, name);
      if (name === 'corrupt state moved aside') assert.equal(readFileSync(join(dir, `degraded-state.json.corrupt-${F}`), 'utf8'), content, name + ': backup kept');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});

test('R4: an unreadable state file never stops the build: warning + degradation, left in place, not rewritten', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'));
  try {
    const sPath = join(dir, 'degraded-state.json');
    writeFileSync(sPath, '{}');
    const writes: string[] = [];
    const fs: Partial<StateFs> = {
      read: () => { throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' }); },
      writeAtomic: (p) => { writes.push(p); },
    };
    await withWarnings(async (warnings) => {
      const r = await loadExternal({ fetcher: down, cacheDir: dir, fetchClock: at(F), stateFs: fs });
      assert.deepEqual(r.degraded.filter((d) => d.feature === 'degraded-state'), [{ feature: 'degraded-state', reason: 'degradation state file was unreadable; since values restarted', since: F }]);
      assert.deepEqual(r.degraded.filter((d) => d.feature !== 'degraded-state').map((d) => d.since), [F, F]);
      assert.ok(warnings.some((w) => /could NOT be read/.test(w) && /EACCES/.test(w)));
    });
    assert.deepEqual(writes, []);
    assert.equal(readFileSync(sPath, 'utf8'), '{}');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

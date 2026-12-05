import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadExternal, pendingFetchClock } from '../../scripts/lib/external.mts';
import { fixtureFetcher, type Route } from '../../scripts/lib/fetch.mts';
import routes, { FETCHED_AT, page, pr } from '../fixtures/external/routes.mts';
import { STALE_AFTER_MS, humanUtc, staleAt, stateText, UNKNOWN_STATE_TEXT } from '../../src/lib/pending.ts';

const BUILT = '2099-01-01T00:00:00Z';
const F = FETCHED_AT; // 2026-01-07T12:00:00Z; fixture PRs created 2026-01-01T08:00:00Z => "1–7 d"
const at = (iso: string, deltaMs = 0) => () => new Date(Date.parse(iso) + deltaMs);
const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');
const down = fixtureFetcher({});
const H6 = STALE_AFTER_MS;

test('live fetch writes the cache; later outages serve it with its OWN snapshot_at, stale only > 6 h after it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'));
  try {
    const a = await loadExternal({ fetcher: fixtureFetcher(routes), builtAt: BUILT, cacheDir: dir, fetchClock: at(F) });
    assert.equal(a.install.status, 'ok');
    assert.deepEqual(a.pending.status, { ok: true, source: 'api' });
    assert.deepEqual([a.pending.snapshot!.snapshot_at, a.pending.checked_at, a.pending.stale], [F, F, false]);
    assert.ok(existsSync(join(dir, 'alr-releases.json')) && existsSync(join(dir, 'pending.json')));
    assert.equal(readFileSync(join(dir, 'pending.json'), 'utf8'), a.pending.raw);
    assert.ok(a.degraded.every((d) => d.feature === 'install' && /^dropped /.test(d.reason)), 'only the hostile asset links are degraded');
    assert.ok(a.degraded.length > 0 && a.degraded.every((d) => d.since === F), 'a dropped asset is dated by the fetch instant (published in meta.json), never by the build clock');

    // exactly 6 h after the snapshot: not stale (strict ">", P4)
    const b = await loadExternal({ fetcher: down, builtAt: '2099-01-02T00:00:00Z', cacheDir: dir, fetchClock: at(F, H6) });
    assert.equal(b.install.status, 'cached');
    assert.equal(b.install.as_of, BUILT);
    assert.deepEqual(b.pending.status, { ok: false, source: 'cache' });
    assert.equal(b.pending.raw, a.pending.raw);
    assert.deepEqual([b.pending.snapshot!.snapshot_at, b.pending.checked_at, b.pending.stale], [F, iso(Date.parse(F) + H6), false]);
    const features = b.degraded.filter((d) => !d.reason.startsWith('dropped'));
    assert.deepEqual(features.map((d) => [d.feature, d.since]), [['install', BUILT], ['pending', F]]);
    assert.match(features[1]!.reason, /^refresh unavailable: HTTP 404; source cache$/);

    // one second later: the cached fallback is stale (server-side banner)
    const c = await loadExternal({ fetcher: down, builtAt: '2099-01-02T00:00:00Z', cacheDir: dir, fetchClock: at(F, H6 + 1000) });
    assert.deepEqual([c.pending.status.source, c.pending.snapshot!.snapshot_at, c.pending.stale], ['cache', F, true]);
    assert.equal(c.pending.raw, a.pending.raw, 'the fallback bytes are the cached bytes (own snapshot_at kept)');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('outage without cache => unavailable; pending "checked" at the fetch attempt (an input), never the build time', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'));
  try {
    const r = await loadExternal({ fetcher: down, builtAt: BUILT, cacheDir: dir, fetchClock: at(F) });
    assert.deepEqual(r.install, { status: 'unavailable', as_of: '2099-01-01', releases: [] });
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
    const r = await loadExternal({ fetcher: down, builtAt: BUILT, cacheDir: dir, fetchClock: at(F) });
    assert.equal(r.install.status, 'unavailable');
    assert.equal(r.pending.status.source, 'none');
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const n = await loadExternal({ fetcher: fixtureFetcher(routes), builtAt: BUILT, cacheDir: null, fetchClock: at(F) });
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

test('pending-freshness.js: vanilla; age from the page\'s own <time id="pending-snapshot">, not the footer; only reveals', () => {
  const src = readFileSync(new URL('../../public/assets/pending-freshness.js', import.meta.url), 'utf8');
  const code = src.replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/\b(innerHTML|outerHTML|insertAdjacentHTML|eval|document\.write|Function|fetch|XMLHttpRequest)\b/.test(code));
  assert.ok(!/data-volatile|querySelector/.test(code), 'the footer build time is never read');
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
    await assert.rejects(loadExternal({ fetcher: fixtureFetcher(routes), builtAt: BUILT, cacheDir: blocker, fetchClock: at(F) }), (e: NodeJS.ErrnoException) => e.code === 'ENOTDIR' || e.code === 'EEXIST');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('D15: same responses + same fetch instant at different build clocks => identical bytes, also across an age-band and the 6 h edge', async () => {
  const run = (builtAt: string) => loadExternal({ fetcher: fixtureFetcher(routes), builtAt, cacheDir: null, fetchClock: at(F) });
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

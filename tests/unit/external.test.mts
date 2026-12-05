import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadExternal } from '../../scripts/lib/external.mts';
import { fixtureFetcher } from '../../scripts/lib/fetch.mts';
import routes, { NOW } from '../fixtures/external/routes.mts';
import { isStale, humanUtc, stateText, UNKNOWN_STATE_TEXT } from '../../src/lib/pending.ts';

const BUILT = '2099-01-01T00:00:00Z';
const down = fixtureFetcher({});

test('live fetch writes the cache; a later outage serves it (dated) and records degradations', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'));
  try {
    const a = await loadExternal({ fetcher: fixtureFetcher(routes), builtAt: BUILT, cacheDir: dir, now: NOW });
    assert.equal(a.install.status, 'ok');
    assert.deepEqual(a.pending.status, { ok: true, source: 'api' });
    assert.ok(existsSync(join(dir, 'alr-releases.json')) && existsSync(join(dir, 'pending.json')));
    assert.equal(readFileSync(join(dir, 'pending.json'), 'utf8'), a.pending.raw);
    assert.ok(a.degraded.every((d) => d.feature === 'install' && /^dropped /.test(d.reason)), 'only the hostile asset links are degraded');

    const later = '2099-01-02T00:00:00Z';
    const b = await loadExternal({ fetcher: down, builtAt: later, cacheDir: dir, now: later });
    assert.equal(b.install.status, 'cached');
    assert.equal(b.install.as_of, BUILT);
    assert.deepEqual(b.pending.status, { ok: false, source: 'cache' });
    assert.equal(b.pending.raw, a.pending.raw);
    assert.equal(b.pending.as_of, NOW);
    const features = b.degraded.filter((d) => !d.reason.startsWith('dropped'));
    assert.deepEqual(features.map((d) => [d.feature, d.since]), [['install', BUILT], ['pending', NOW]]);
    assert.match(features[1]!.reason, /^refresh unavailable: HTTP 404; source cache$/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('outage without cache => unavailable states dated with the build date (never the full build time), degraded since the build time', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'));
  try {
    const r = await loadExternal({ fetcher: down, builtAt: BUILT, cacheDir: dir });
    assert.deepEqual(r.install, { status: 'unavailable', as_of: '2099-01-01', releases: [] });
    assert.deepEqual(r.pending, { snapshot: null, raw: null, status: { ok: false, source: 'none' }, as_of: '2099-01-01' });
    assert.deepEqual(r.degraded.map((d) => [d.feature, d.since]), [['install', BUILT], ['pending', BUILT]]);
    assert.ok(!existsSync(join(dir, 'pending.json')), 'nothing cached from a failure');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a corrupt cache file is ignored, not trusted; cacheDir null touches no disk', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'));
  try {
    writeFileSync(join(dir, 'alr-releases.json'), '{broken');
    writeFileSync(join(dir, 'pending.json'), '{"schema_version":1}');
    const r = await loadExternal({ fetcher: down, builtAt: BUILT, cacheDir: dir });
    assert.equal(r.install.status, 'unavailable');
    assert.equal(r.pending.status.source, 'none');
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const n = await loadExternal({ fetcher: fixtureFetcher(routes), builtAt: BUILT, cacheDir: null, now: NOW });
  assert.equal(n.install.status, 'ok');
});

test('presentation helpers: stale after 6 h at build time, state texts, unknown state', () => {
  assert.equal(isStale('2026-12-04T00:00:00Z', '2026-12-04T06:00:00Z'), false);
  assert.equal(isStale('2026-12-04T00:00:00Z', '2026-12-04T06:00:01Z'), true);
  assert.equal(humanUtc('2026-12-04T12:34:56Z'), '2026-12-04 12:34 UTC');
  assert.equal(stateText('review'), 'Waiting for a reviewer');
  assert.equal(stateText('constructor'), UNKNOWN_STATE_TEXT);
});

test('pending-freshness.js: vanilla, no innerHTML/eval, strict RFC 3339 check, reveals only after 6 h', () => {
  const src = readFileSync(new URL('../../public/assets/pending-freshness.js', import.meta.url), 'utf8');
  assert.ok(!/\b(innerHTML|outerHTML|insertAdjacentHTML|eval|document\.write|Function|fetch|XMLHttpRequest)\b/.test(src.replace(/^\s*\/\/.*$/gm, '')));
  const run = (iso: string | null, nowMs: number) => {
    const banner = { hidden: true };
    const time = iso === null ? null : { getAttribute: () => iso };
    const document = { getElementById: (id: string) => (id === 'pending-snapshot' ? time : banner) };
    new Function('document', 'Date', src)(document, { now: () => nowMs, parse: Date.parse });
    return banner.hidden;
  };
  const at = Date.parse('2026-12-04T00:00:00Z');
  assert.equal(run('2026-12-04T00:00:00Z', at + 6 * 3600e3), true);
  assert.equal(run('2026-12-04T00:00:00Z', at + 6 * 3600e3 + 1), false);
  assert.equal(run('2026-12-04 00:00:00', at + 99 * 3600e3), true);
  assert.equal(run(null, at + 99 * 3600e3), true);
});

test('cache write failure is not swallowed: the build fails loudly instead of silently running without a cache', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'));
  try {
    const blocker = join(dir, 'not-a-dir');
    writeFileSync(blocker, 'x');
    await assert.rejects(loadExternal({ fetcher: fixtureFetcher(routes), builtAt: BUILT, cacheDir: blocker, now: NOW }), (e: NodeJS.ErrnoException) => e.code === 'ENOTDIR' || e.code === 'EEXIST');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// README step of the data build (R4-R8): cache = raw bytes + sha256 + status (never HTML), every build re-sanitizes, tombstoned
// entries are deleted, kill switch and per-crate override, bounded + throttled fetch, every negative status recorded and warned,
// one README never fails the build, deterministic output. Synthetic crates and routes only (D-J14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseManifest } from '../../scripts/lib/manifest.mts';
import { buildCrates } from '../../scripts/lib/model.mts';
import { ReadmeCache, ReadmeFetchError, README_MAX_BYTES, type RawFetcher } from '../../scripts/lib/readme.mts';
import { buildReadmes, loadReadmeConfig, parseReadmeConfig, readmeCandidates, type ReadmeConfig } from '../../scripts/lib/readme-build.mts';
import { RenderPool, type RenderJob, type RenderResult } from '../../scripts/lib/readme-render.mts';
import { readmeView } from '../../src/lib/readme.ts';
import { BENIGN_MD, HOSTILE_MD, NESTED_MD, TEXT_README } from '../fixtures/readme/docs.mts';
import { root } from './helpers.mts';

const sha = (n: number) => String(n).padStart(40, 'a').slice(-40).replace(/[^0-9a-f]/g, 'a');
const manifest = (crate: string, version: string, url: string | null, commit: string | null, extra = '') =>
  parseManifest(`${crate}-${version}.toml`, crate, version,
    `name = "${crate}"\nversion = "${version}"\n${extra}${url ? `[origin]\nurl = "${url}"\n${commit ? `commit = "${commit}"\n` : ''}` : ''}`, crate.slice(0, 2));
const gh = (repo: string) => `git+https://github.com/o/${repo}`;
const rawUrl = (repo: string, commit: string, file = 'README.md') => `https://raw.githubusercontent.com/o/${repo}/${commit}/${file}`;

interface Rig { calls: string[]; fetch: RawFetcher; routes: Record<string, { status?: number; body?: string; error?: string; headers?: Record<string, string> }> }
function rig(routes: Rig['routes'] = {}): Rig {
  const calls: string[] = [];
  const r: Rig = {
    calls, routes,
    fetch: async (url) => {
      calls.push(url);
      const t = routes[url];
      if (!t) return { status: 404, headers: {}, body: new Uint8Array() };
      if (t.error) throw new ReadmeFetchError('failed', t.error);
      const body = Buffer.from(t.body ?? '');
      if (body.length > README_MAX_BYTES) throw new ReadmeFetchError('too_large', `decoded body over ${README_MAX_BYTES} bytes`);
      return { status: t.status ?? 200, headers: t.headers ?? {}, body };
    },
  };
  return r;
}
/** Records every job; renders `<p>` + text (the real renderer is exercised by readme-render.test.mts and the last tests here). */
function fakePool(fail?: (j: RenderJob) => RenderResult | 'throw' | null) {
  const jobs: RenderJob[] = [];
  return {
    jobs,
    render: async (j: RenderJob): Promise<RenderResult> => {
      jobs.push(j);
      const f = fail?.(j);
      if (f === 'throw') throw new Error('pool exploded');
      return f ?? { html: `<p>${j.kind}:${j.text}</p>` };
    },
  };
}
const ON: ReadmeConfig = { render: true, linkOnly: [] };
const tmp = () => mkdtempSync(join(tmpdir(), 'readme-test-'));
const base = (over: Partial<Parameters<typeof buildReadmes>[0]> & Pick<Parameters<typeof buildReadmes>[0], 'crates' | 'rawFetch' | 'pool'>) =>
  ({ config: ON, cache: null, maxFetch: 1000, delayMs: 0, sleep: async () => {}, ...over }) as Parameters<typeof buildReadmes>[0];

test('R4 cache holds raw bytes + sha256 + status, never HTML; a second build re-sanitizes from the cache without any request', async () => {
  const dir = tmp();
  try {
    const crates = buildCrates([manifest('aa', '1.0.0', gh('aa'), sha(1))]);
    const t = rig({ [rawUrl('aa', sha(1))]: { body: BENIGN_MD } });
    const pool1 = fakePool();
    const r1 = await buildReadmes(base({ crates, rawFetch: t.fetch, pool: pool1, cache: new ReadmeCache(dir) }));
    assert.equal(r1.status.aa!.status, 'rendered');
    assert.equal(t.calls.length, 1);
    const entry = join(dir, 'readme', 'aa', sha(1));
    assert.deepEqual(readdirSync(entry).sort(), ['meta.json', 'raw']);
    assert.equal(readFileSync(join(entry, 'raw'), 'utf8'), BENIGN_MD, 'the cache is the raw bytes');
    const meta = JSON.parse(readFileSync(join(entry, 'meta.json'), 'utf8'));
    assert.equal(meta.status, 'ok');
    assert.equal(meta.file, 'README.md');
    assert.equal(meta.sha256, createHash('sha256').update(BENIGN_MD).digest('hex'));
    assert.equal(meta.bytes, Buffer.byteLength(BENIGN_MD));
    for (const f of readdirSync(entry)) assert.ok(!/<p>|markdown:/.test(readFileSync(join(entry, f), 'utf8')), `${f} holds no rendered HTML`);

    const t2 = rig({}); // the network is gone: everything comes from the cache
    const pool2 = fakePool();
    const r2 = await buildReadmes(base({ crates, rawFetch: t2.fetch, pool: pool2, cache: new ReadmeCache(dir) }));
    assert.deepEqual(t2.calls, []);
    assert.equal(pool1.jobs.length, 1);
    assert.equal(pool2.jobs.length, 1, 'every build sanitizes again');
    assert.deepEqual(r2.pages, r1.pages, 'R8: same inputs, same output (no clock in the entries)');
    assert.deepEqual(r2.status, r1.status);
    assert.equal(r1.pages.get('aa')![sha(1)]!.html, `<p>markdown:${BENIGN_MD}</p>`);
    assert.equal(r1.pages.get('aa')![sha(1)]!.sha256, meta.sha256);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('R4 a sanitizer change shows without any refetch: the cached bytes are rendered by whatever pool the build has', async () => {
  const dir = tmp();
  try {
    const crates = buildCrates([manifest('aa', '1.0.0', gh('aa'), sha(1))]);
    await buildReadmes(base({ crates, rawFetch: rig({ [rawUrl('aa', sha(1))]: { body: '# x' } }).fetch, pool: fakePool(), cache: new ReadmeCache(dir) }));
    const newer = fakePool(() => ({ html: '<p>sanitizer v2</p>' }));
    const r = await buildReadmes(base({ crates, rawFetch: rig().fetch, pool: newer, cache: new ReadmeCache(dir) }));
    assert.equal(r.pages.get('aa')![sha(1)]!.html, '<p>sanitizer v2</p>');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('R4 every negative status is recorded in the cache and warned about; final ones are never refetched, fetch_failed waits for its retry delay', async () => {
  const dir = tmp();
  try {
    const crates = buildCrates([
      manifest('nf', '1.0.0', gh('nf'), sha(1)), manifest('big', '1.0.0', gh('big'), sha(2)), manifest('bad', '1.0.0', gh('bad'), sha(3)),
      manifest('xhost', '1.0.0', gh('xhost'), sha(4)), manifest('sym', '1.0.0', gh('sym'), sha(5)), manifest('boom', '1.0.0', gh('boom'), sha(6)),
    ]);
    const routes: Rig['routes'] = {
      [rawUrl('big', sha(2))]: { body: 'x'.repeat(README_MAX_BYTES + 1) },
      [rawUrl('bad', sha(3))]: { status: 500 },
      [rawUrl('xhost', sha(4))]: { status: 302, headers: { location: 'https://evil.example/README.md' } },
      [rawUrl('sym', sha(5))]: { body: 'docs/README.md' },
      [rawUrl('boom', sha(6))]: { error: 'ECONNRESET' },
    };
    const warnings: string[] = [];
    let now = Date.parse('2026-03-01T00:00:00Z');
    const run = (t: Rig) => buildReadmes(base({ crates, rawFetch: t.fetch, pool: fakePool(), cache: new ReadmeCache(dir), warn: (m) => warnings.push(m), now: () => new Date(now) }));
    const t1 = rig(routes);
    const r1 = await run(t1);
    const got = Object.fromEntries(Object.entries(r1.status).map(([k, v]) => [k, [v.status, v.reason]]));
    assert.deepEqual(got, {
      bad: ['fetch_failed', 'README.md: HTTP 500'],
      big: ['too_large', 'README.md: decoded body over 524288 bytes'],
      boom: ['fetch_failed', 'README.md: ECONNRESET'],
      nf: ['not_found', 'README: HTTP 404'],
      sym: ['not_found', 'README: HTTP 404'],
      xhost: ['fetch_failed', 'README.md: redirect to https://evil.example refused (same host only)'],
    });
    assert.deepEqual(r1.counts, { rendered: 0, not_found: 2, too_large: 1, sanitizer_rejected: 0, fetch_failed: 3, pending: 0, untrusted_host: 0, no_git_origin: 0, link_only: 0, disabled: 0 });
    assert.equal(warnings.filter((w) => /README (not_found|too_large|fetch_failed)/.test(w)).length, 6, 'one warning per recorded negative status');
    for (const [c, s] of [['nf', 'not_found'], ['big', 'too_large'], ['bad', 'fetch_failed'], ['xhost', 'fetch_failed'], ['sym', 'not_found'], ['boom', 'fetch_failed']] as const) {
      const commit = Object.values(r1.status).find((_, i) => Object.keys(r1.status)[i] === c)!.commit!;
      assert.equal(JSON.parse(readFileSync(join(dir, 'readme', c, commit, 'meta.json'), 'utf8')).status, s, c);
      assert.ok(!existsSync(join(dir, 'readme', c, commit, 'raw')), `${c}: no raw bytes for a negative status`);
    }

    // second build, 1 h later: nothing is requested (not_found / too_large are final, fetch_failed is not due yet)
    now += 3600_000;
    const t2 = rig(routes);
    const r2 = await run(t2);
    assert.deepEqual(t2.calls, []);
    assert.deepEqual(r2.status, r1.status, 'the recorded statuses are published as they were');
    // 25 h after the failures: the three fetch_failed are retried, the final ones still are not
    now += 24 * 3600_000;
    const t3 = rig({ ...routes, [rawUrl('bad', sha(3))]: { body: '# fixed' } });
    const r3 = await run(t3);
    assert.deepEqual(t3.calls.sort(), [rawUrl('bad', sha(3)), rawUrl('boom', sha(6)), rawUrl('xhost', sha(4))].sort());
    assert.equal(r3.status.bad!.status, 'rendered');
    assert.equal(r3.status.nf!.status, 'not_found');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('R4/R5 README_FETCH_MAX: at most N crates per build in crate order, the rest are pending and picked up later; requests are throttled', async () => {
  const dir = tmp();
  try {
    const crates = buildCrates(['cc', 'aa', 'bb'].map((n, i) => manifest(n, '1.0.0', gh(n), sha(i + 1))));
    const routes: Rig['routes'] = Object.fromEntries(['aa', 'bb', 'cc'].map((n) => [rawUrl(n, sha(['cc', 'aa', 'bb'].indexOf(n) + 1)), { body: `# ${n}` }]));
    const sleeps: number[] = [];
    const t = rig(routes);
    const r1 = await buildReadmes(base({ crates, rawFetch: t.fetch, pool: fakePool(), cache: new ReadmeCache(dir), maxFetch: 2, delayMs: 1000, sleep: async (ms) => { sleeps.push(ms); } }));
    assert.deepEqual(Object.entries(r1.status).map(([k, v]) => [k, v.status]), [['aa', 'rendered'], ['bb', 'rendered'], ['cc', 'pending']]);
    assert.equal(t.calls.length, 2);
    assert.deepEqual(sleeps, [1000], 'one pause between the two requests, none before the first');
    const t2 = rig(routes);
    const r2 = await buildReadmes(base({ crates, rawFetch: t2.fetch, pool: fakePool(), cache: new ReadmeCache(dir), maxFetch: 2 }));
    assert.deepEqual(t2.calls, [rawUrl('cc', sha(1))], 'only the missing one is fetched');
    assert.deepEqual(Object.values(r2.status).map((v) => v.status), ['rendered', 'rendered', 'rendered']);
    // maxFetch 0: nothing is fetched at all, everything missing is pending
    const none = await buildReadmes(base({ crates, rawFetch: rig(routes).fetch, pool: fakePool(), maxFetch: 0 }));
    assert.equal(none.counts.pending, 3);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('R4 fetch order inside one crate: README.md, README.markdown, README.rst, README.txt, README; the first hit wins; .rst/.txt are text', async () => {
  const crates = buildCrates([manifest('aa', '1.0.0', gh('aa'), sha(1))]);
  const t = rig({ [rawUrl('aa', sha(1), 'README.rst')]: { body: TEXT_README }, [rawUrl('aa', sha(1), 'README.txt')]: { body: 'never fetched' } });
  const pool = fakePool();
  const r = await buildReadmes(base({ crates, rawFetch: t.fetch, pool }));
  assert.deepEqual(t.calls, ['README.md', 'README.markdown', 'README.rst'].map((f) => rawUrl('aa', sha(1), f)));
  assert.equal(r.status.aa!.status, 'rendered');
  assert.equal(r.pages.get('aa')![sha(1)]!.kind, 'text');
  assert.equal(pool.jobs[0]!.kind, 'text');
  assert.equal(pool.jobs[0]!.base, `https://github.com/o/aa/blob/${sha(1)}/`, 'relative links resolve under the pinned commit');
});

test('R4 circuit breaker: consecutive transport failures stop the fetch phase for this build (the rest stays pending, warned)', async () => {
  const names = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'];
  const crates = buildCrates(names.map((n, i) => manifest(n, '1.0.0', gh(n), sha(i + 1))));
  const routes: Rig['routes'] = Object.fromEntries(names.map((n, i) => [rawUrl(n, sha(i + 1)), { error: 'ENOTFOUND' }]));
  const t = rig(routes);
  const warnings: string[] = [];
  const r = await buildReadmes(base({ crates, rawFetch: t.fetch, pool: fakePool(), breaker: 5, warn: (m) => warnings.push(m) }));
  assert.equal(t.calls.length, 5);
  assert.deepEqual(r.counts.fetch_failed, 5);
  assert.deepEqual(r.counts.pending, 2);
  assert.ok(warnings.includes('README fetch stopped after 5 consecutive transport failures; the remaining crates stay pending'));
});

test('R4 a damaged cache entry (bytes do not match their sha256, or meta missing) is deleted, warned about and fetched again', async () => {
  const dir = tmp();
  try {
    const crates = buildCrates([manifest('aa', '1.0.0', gh('aa'), sha(1)), manifest('bb', '1.0.0', gh('bb'), sha(2))]);
    const routes: Rig['routes'] = { [rawUrl('aa', sha(1))]: { body: '# a' }, [rawUrl('bb', sha(2))]: { body: '# b' } };
    await buildReadmes(base({ crates, rawFetch: rig(routes).fetch, pool: fakePool(), cache: new ReadmeCache(dir) }));
    writeFileSync(join(dir, 'readme', 'aa', sha(1), 'raw'), '# tampered');
    rmSync(join(dir, 'readme', 'bb', sha(2), 'meta.json'));
    const warnings: string[] = [];
    const t = rig(routes);
    const r = await buildReadmes(base({ crates, rawFetch: t.fetch, pool: fakePool(), cache: new ReadmeCache(dir), warn: (m) => warnings.push(m) }));
    assert.deepEqual(t.calls.sort(), [rawUrl('aa', sha(1)), rawUrl('bb', sha(2))]);
    assert.ok(warnings.some((w) => w.startsWith(`cache entry aa/${sha(1)} was damaged (the raw bytes do not match their sha256)`)), warnings.join('\n'));
    assert.ok(warnings.some((w) => w.startsWith(`cache entry bb/${sha(2)} was damaged (meta.json unreadable`)));
    assert.equal(r.pages.get('aa')![sha(1)]!.html, '<p>markdown:# a</p>');
    assert.equal(readFileSync(join(dir, 'readme', 'aa', sha(1), 'raw'), 'utf8'), '# a');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('R4 tombstoned / removed entries are deleted: removed crate, removed release, link-only crate, junk; kept: every existing release', async () => {
  const dir = tmp();
  try {
    const v1 = manifest('aa', '1.0.0', gh('aa'), sha(1)), v2 = manifest('aa', '2.0.0', gh('aa'), sha(2));
    const both = buildCrates([v1, v2, manifest('bb', '1.0.0', gh('bb'), sha(3))]);
    const routes: Rig['routes'] = { [rawUrl('aa', sha(2))]: { body: '# a2' }, [rawUrl('bb', sha(3))]: { body: '# b' } };
    const cache = new ReadmeCache(dir);
    cache.write('aa', sha(1), { status: 'ok', file: 'README.md', fetched_at: '2026-03-01T00:00:00.000Z', reason: null }, Buffer.from('# a1'));
    cache.write('gone', sha(9), { status: 'ok', file: 'README.md', fetched_at: '2026-03-01T00:00:00.000Z', reason: null }, Buffer.from('# removed crate'));
    cache.write('aa', sha(8), { status: 'not_found', file: null, fetched_at: '2026-03-01T00:00:00.000Z', reason: null });
    writeFileSync(join(dir, 'readme', 'stray.txt'), 'junk');
    const warnings: string[] = [];
    const r = await buildReadmes(base({ crates: both, rawFetch: rig(routes).fetch, pool: fakePool(), cache, warn: (m) => warnings.push(m) }));
    assert.deepEqual(r.purged, ['aa/' + sha(8), 'gone', 'stray.txt']);
    assert.deepEqual(readdirSync(join(dir, 'readme')).sort(), ['aa', 'bb']);
    assert.deepEqual(readdirSync(join(dir, 'readme', 'aa')).sort(), [sha(1), sha(2)].sort(), 'an older release that still exists keeps its entry');
    // both releases of aa have a README on their own page, only the latest was fetched
    assert.deepEqual(Object.keys(r.pages.get('aa')!).sort(), [sha(1), sha(2)].sort());
    assert.equal(r.status.aa!.commit, sha(2));
    assert.equal(warnings.filter((w) => w.endsWith('deleted (release or crate gone, or link-only)')).length, 3);
    // the release that was removed from the index takes its entry with it
    const only2 = buildCrates([v2, manifest('bb', '1.0.0', gh('bb'), sha(3))]);
    const r2 = await buildReadmes(base({ crates: only2, rawFetch: rig().fetch, pool: fakePool(), cache }));
    assert.deepEqual(r2.purged, ['aa/' + sha(1)]);
    assert.deepEqual(Object.keys(r2.pages.get('aa')!), [sha(2)]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('R5 kill switch: readme_render = false gives link-only for every crate in one build: no request, no render, no cache read', async () => {
  const dir = tmp();
  try {
    const crates = buildCrates([manifest('aa', '1.0.0', gh('aa'), sha(1)), manifest('bb', '1.0.0', 'https://example.org/x.tgz', null), manifest('cc', '1.0.0', 'git+https://evil.example/o/cc', sha(3))]);
    const routes: Rig['routes'] = { [rawUrl('aa', sha(1))]: { body: '# a' } };
    const cache = new ReadmeCache(dir);
    const on = await buildReadmes(base({ crates, rawFetch: rig(routes).fetch, pool: fakePool(), cache }));
    assert.deepEqual(Object.values(on.status).map((v) => v.status), ['rendered', 'no_git_origin', 'untrusted_host']);
    const t = rig(routes);
    const pool = fakePool();
    const off = await buildReadmes(base({ crates, rawFetch: t.fetch, pool, cache, config: { render: false, linkOnly: [] } }));
    assert.deepEqual(t.calls, []);
    assert.deepEqual(pool.jobs, []);
    assert.equal(off.pages.size, 0, 'no README reaches any page');
    assert.deepEqual(Object.values(off.status).map((v) => v.status), ['disabled', 'disabled', 'disabled']);
    assert.equal(off.counts.disabled, 3);
    assert.ok(existsSync(join(dir, 'readme', 'aa', sha(1))), 'the cache is kept: turning the switch back on is instant');
    assert.equal(readmeView(null, null), 'none');
    // flipping it back on needs no refetch
    const back = await buildReadmes(base({ crates, rawFetch: rig().fetch, pool: fakePool(), cache }));
    assert.equal(back.status.aa!.status, 'rendered');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('R5 per-crate override: a link-only crate is neither fetched nor rendered, its cache entry is deleted, the others are untouched', async () => {
  const dir = tmp();
  try {
    const crates = buildCrates([manifest('aa', '1.0.0', gh('aa'), sha(1)), manifest('bb', '1.0.0', gh('bb'), sha(2))]);
    const routes: Rig['routes'] = { [rawUrl('aa', sha(1))]: { body: '# a' }, [rawUrl('bb', sha(2))]: { body: '# b' } };
    const cache = new ReadmeCache(dir);
    await buildReadmes(base({ crates, rawFetch: rig(routes).fetch, pool: fakePool(), cache }));
    const t = rig(routes);
    const warnings: string[] = [];
    const r = await buildReadmes(base({ crates, rawFetch: t.fetch, pool: fakePool(), cache, config: { render: true, linkOnly: ['aa', 'zz_unknown'] }, warn: (m) => warnings.push(m) }));
    assert.deepEqual(r.status.aa, { status: 'link_only', commit: null, reason: 'per-crate override' });
    assert.equal(r.status.bb!.status, 'rendered');
    assert.deepEqual([...r.pages.keys()], ['bb']);
    assert.ok(!existsSync(join(dir, 'readme', 'aa')), 'takedown: the cache entry is gone');
    assert.deepEqual(t.calls, []);
    assert.ok(warnings.includes('readme_link_only lists "zz_unknown", which is not a source crate of this index'));
    // the override stays in force: no fetch later, no entry recreated
    const again = rig(routes);
    await buildReadmes(base({ crates, rawFetch: again.fetch, pool: fakePool(), cache, config: { render: true, linkOnly: ['aa'] } }));
    assert.deepEqual(again.calls, []);
    assert.ok(!existsSync(join(dir, 'readme', 'aa')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('R6 origins that are not fetchable: untrusted host and non-git origins are link-only, nothing is requested', async () => {
  const crates = buildCrates([
    manifest('aa', '1.0.0', 'git+https://github.com@evil.tld/o/aa', sha(1)),
    manifest('bb', '1.0.0', 'git+https://github.com.evil.tld/o/bb', sha(2)),
    manifest('cc', '1.0.0', 'git+https://bitbucket.org/o/cc', sha(3)),
    manifest('dd', '1.0.0', 'https://example.org/dd.tgz', null),
    manifest('ee', '1.0.0', null, null),
    manifest('ff', '1.0.0', gh('ff'), 'main'),
  ]);
  const t = rig();
  const r = await buildReadmes(base({ crates, rawFetch: t.fetch, pool: fakePool() }));
  assert.deepEqual(Object.fromEntries(Object.entries(r.status).map(([k, v]) => [k, v.status])), {
    aa: 'untrusted_host', bb: 'untrusted_host', cc: 'untrusted_host', dd: 'no_git_origin', ee: 'no_git_origin', ff: 'no_git_origin',
  });
  assert.deepEqual(t.calls, []);
  assert.deepEqual(readmeCandidates(crates), []);
});

test('R7 no single README fails the build: a rejecting or throwing sanitizer, a throwing fetcher; rejection is not cached', async () => {
  const dir = tmp();
  try {
    const crates = buildCrates([manifest('aa', '1.0.0', gh('aa'), sha(1)), manifest('bb', '1.0.0', gh('bb'), sha(2)), manifest('cc', '1.0.0', gh('cc'), sha(3)), manifest('dd', '1.0.0', gh('dd'), sha(4))]);
    const routes: Rig['routes'] = {
      [rawUrl('aa', sha(1))]: { body: 'reject me' }, [rawUrl('bb', sha(2))]: { body: 'please explode now' }, [rawUrl('cc', sha(3))]: { body: '# fine' }, [rawUrl('dd', sha(4))]: { body: 'a\u0000b binary' },
    };
    const pool = fakePool((j) => (j.text === 'reject me' ? { error: 'timeout after 5000 ms' } : j.text === 'please explode now' ? 'throw' : null));
    const warnings: string[] = [];
    const cache = new ReadmeCache(dir);
    const unexpected: RawFetcher = async (url) => { if (url.includes('/o/dd/')) throw new TypeError('not a ReadmeFetchError'); return rig(routes).fetch(url); };
    const r = await buildReadmes(base({ crates, rawFetch: unexpected, pool, cache, warn: (m) => warnings.push(m) }));
    assert.deepEqual(Object.fromEntries(Object.entries(r.status).map(([k, v]) => [k, [v.status, v.reason]])), {
      aa: ['sanitizer_rejected', 'timeout after 5000 ms'],
      bb: ['sanitizer_rejected', 'Error: pool exploded'],
      cc: ['rendered', null],
      dd: ['fetch_failed', 'README.md: not a ReadmeFetchError'],
    });
    assert.deepEqual([...r.pages.keys()], ['cc']);
    assert.ok(warnings.some((w) => w.startsWith(`aa@${sha(1).slice(0, 12)}: README sanitizer_rejected (timeout after 5000 ms)`)));
    assert.equal(JSON.parse(readFileSync(join(dir, 'readme', 'aa', sha(1), 'meta.json'), 'utf8')).status, 'ok', 'the raw bytes stay cached: a sanitizer fix renders them without a refetch');
    const fixed = await buildReadmes(base({ crates, rawFetch: rig().fetch, pool: fakePool(), cache }));
    assert.equal(fixed.status.aa!.status, 'rendered');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('R7 a cache directory that cannot be written does not fail the build either', async () => {
  const dir = tmp();
  try {
    writeFileSync(join(dir, 'readme'), 'a file where the cache directory should be');
    const crates = buildCrates([manifest('aa', '1.0.0', gh('aa'), sha(1))]);
    const warnings: string[] = [];
    const r = await buildReadmes(base({ crates, rawFetch: rig({ [rawUrl('aa', sha(1))]: { body: '# a' } }).fetch, pool: fakePool(), cache: new ReadmeCache(dir), warn: (m) => warnings.push(m) }));
    assert.equal(r.status.aa!.status, 'rendered', 'the README that was just fetched still renders');
    assert.ok(warnings.some((w) => /cache/.test(w)), warnings.join('\n'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('R3/R7 end to end with the real worker pool: hostile -> inert, nested -> sanitizer_rejected, text -> preformatted, benign -> rendered', async () => {
  const names = ['aa', 'bb', 'cc', 'dd'];
  const crates = buildCrates(names.map((n, i) => manifest(n, '1.0.0', gh(n), sha(i + 1))));
  const routes: Rig['routes'] = {
    [rawUrl('aa', sha(1))]: { body: HOSTILE_MD }, [rawUrl('bb', sha(2))]: { body: NESTED_MD },
    [rawUrl('cc', sha(3), 'README.txt')]: { body: TEXT_README }, [rawUrl('dd', sha(4))]: { body: BENIGN_MD },
  };
  const pool = new RenderPool();
  try {
    const r = await buildReadmes(base({ crates, rawFetch: rig(routes).fetch, pool }));
    assert.deepEqual(Object.values(r.status).map((v) => v.status), ['rendered', 'sanitizer_rejected', 'rendered', 'rendered']);
    const hostile = r.pages.get('aa')![sha(1)]!.html;
    assert.ok(!/<(script|svg|iframe)/i.test(hostile) && !/javascript:|onerror|&#x3C;|&lt;/i.test(hostile));
    assert.deepEqual((hostile.match(/<img [^>]*>/g) ?? []).map((i) => /src="([^"]*)"/.exec(i)![1]), [`https://github.com/o/aa/raw/${sha(1)}/x`, 'https://img.shields.io/badge/verified%20by-Alire-green', 'https://img.shields.io/x.svg'], 'the one relative image points at the forge raw url; the two shields.io badges are images (owner feedback #3); the tracker pixels are not');
    assert.ok(r.pages.get('cc')![sha(3)]!.html.startsWith('<pre class="readme-text">'));
    assert.ok(r.pages.get('dd')![sha(4)]!.html.includes('<table tabindex="0" aria-label="Table, scrollable">'));
  } finally { await pool.close(); }
});

test('R5 config: thresholds.toml keys are validated; the repository file parses', () => {
  assert.deepEqual(parseReadmeConfig('readme_render = true\nreadme_link_only = ["b", "a", "a"]'), { render: true, linkOnly: ['a', 'b'] });
  for (const bad of ['readme_link_only = []', 'readme_render = "yes"\nreadme_link_only = []', 'readme_render = true', 'readme_render = true\nreadme_link_only = "x"', 'readme_render = true\nreadme_link_only = ["Bad-Name"]', 'readme_render = true\nreadme_link_only = [1]']) {
    assert.throws(() => parseReadmeConfig(bad), /thresholds\.toml/, bad);
  }
  const real = loadReadmeConfig(join(root, 'config/thresholds.toml'));
  assert.equal(typeof real.render, 'boolean');
  assert.ok(Array.isArray(real.linkOnly));
});

test('R6 fallback chain (D-J36): long description > rendered README > nothing (the pinned-commit link is on the page in every case)', () => {
  const entry = { repository: 'https://github.com/o/r', commit: sha(1), file: 'README.md', kind: 'markdown', sha256: 'x', bytes: 1, html: '<p>x</p>' } as const;
  assert.equal(readmeView(entry, 'long'), 'long');
  assert.equal(readmeView(entry, null), 'readme');
  assert.equal(readmeView(null, 'long'), 'long');
  assert.equal(readmeView(null, null), 'none');
});

// ---- review R1 -----------------------------------------------------------------------------------------------------
test('F3 a damaged cache entry that cannot even be deleted does not abort the build: warned, fetched again, README still rendered', async (t) => {
  if (process.getuid?.() === 0) return t.skip('root ignores directory permissions');
  const { chmodSync, mkdirSync } = await import('node:fs');
  const dir = tmp();
  const crateDir = join(dir, 'readme', 'aa');
  try {
    mkdirSync(join(crateDir, sha(1)), { recursive: true });
    writeFileSync(join(crateDir, sha(1), 'meta.json'), '{ not json');
    chmodSync(crateDir, 0o555); // the damaged entry cannot be removed
    const crates = buildCrates([manifest('aa', '1.0.0', gh('aa'), sha(1))]);
    const warnings: string[] = [];
    const r = await buildReadmes(base({ crates, rawFetch: rig({ [rawUrl('aa', sha(1))]: { body: '# a' } }).fetch, pool: fakePool(), cache: new ReadmeCache(dir), warn: (m) => warnings.push(m) }));
    assert.equal(r.status.aa!.status, 'rendered');
    assert.ok(warnings.some((w) => w.startsWith(`cache entry aa/${sha(1)} was damaged (meta.json unreadable`) && w.includes('could not be deleted')), warnings.join('\n'));
  } finally { const { chmodSync: c } = await import('node:fs'); c(crateDir, 0o755); rmSync(dir, { recursive: true, force: true }); }
});

test('F3 a cache whose read throws (not a ReadmeCache failure mode we know) is a corrupt entry, not a failed build', async () => {
  const crates = buildCrates([manifest('aa', '1.0.0', gh('aa'), sha(1))]);
  const cache = { read() { throw new Error('EIO'); }, write() {}, purge: () => [] } as unknown as ReadmeCache;
  const warnings: string[] = [];
  const r = await buildReadmes(base({ crates, rawFetch: rig({ [rawUrl('aa', sha(1))]: { body: '# a' } }).fetch, pool: fakePool(), cache, warn: (m) => warnings.push(m) }));
  assert.equal(r.status.aa!.status, 'rendered');
  assert.ok(warnings.includes(`cache entry aa/${sha(1)} was damaged (Error: EIO); deleted, fetched again`));
});

test('F4 an entry whose fetched_at is not a real instant is corrupt (refetched), so a fetch_failed can never be stuck', async () => {
  for (const bad of ['garbage', '', '2026-13-45T00:00:00.000Z', '2026-03-01', '2026-03-01T00:00:00Z ']) {
    const dir = tmp();
    try {
      const crates = buildCrates([manifest('aa', '1.0.0', gh('aa'), sha(1))]);
      new ReadmeCache(dir).write('aa', sha(1), { status: 'fetch_failed', file: 'README.md', fetched_at: bad, reason: 'HTTP 500' });
      const t = rig({ [rawUrl('aa', sha(1))]: { body: '# a' } });
      const warnings: string[] = [];
      const r = await buildReadmes(base({ crates, rawFetch: t.fetch, pool: fakePool(), cache: new ReadmeCache(dir), warn: (m) => warnings.push(m) }));
      assert.equal(r.status.aa!.status, 'rendered', JSON.stringify(bad));
      assert.equal(t.calls.length, 1, JSON.stringify(bad));
      assert.ok(warnings.some((w) => w.includes('meta.json is not a valid entry')), JSON.stringify(bad));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  // an instant as written by this code (toISOString) is accepted
  const dir = tmp();
  try {
    const c = new ReadmeCache(dir);
    c.write('aa', sha(1), { status: 'not_found', file: null, fetched_at: '2026-03-01T00:00:00.123Z', reason: null });
    assert.equal(c.read('aa', sha(1)).state, 'ok');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('F5 the throttle applies to every raw request, redirect hops included (fake clock: sleep and fetch are interleaved)', async () => {
  const crates = buildCrates([manifest('aa', '1.0.0', gh('aa'), sha(1)), manifest('bb', '1.0.0', gh('bb'), sha(2))]);
  const U1 = rawUrl('aa', sha(1)), U2 = `${U1}?r1`, U3 = `${U1}?r2`;
  const routes: Rig['routes'] = {
    [U1]: { status: 302, headers: { location: U2 } }, [U2]: { status: 301, headers: { location: U3 } }, [U3]: { body: '# a after two redirects' },
    [rawUrl('bb', sha(2))]: { body: '# b' },
  };
  const log: string[] = [];
  const inner = rig(routes);
  const rawFetch: RawFetcher = async (u) => { log.push(`fetch ${u.replace(/^.*\/(README\.md.*)$/, '$1')} ${u.includes('/o/aa/') ? 'aa' : 'bb'}`); return inner.fetch(u); };
  const r = await buildReadmes(base({ crates, rawFetch, pool: fakePool(), delayMs: 1000, sleep: async (ms) => { log.push(`sleep ${ms}`); } }));
  assert.deepEqual(log, ['fetch README.md?r0 aa'.replace('?r0', ''), 'sleep 1000', 'fetch README.md?r1 aa', 'sleep 1000', 'fetch README.md?r2 aa', 'sleep 1000', 'fetch README.md bb']);
  assert.equal(r.requests, 4);
  assert.equal(r.status.aa!.status, 'rendered');
});

test('F1/F2 the README fixture is synthetic: one fixed github.com crate per scenario, whatever the live index holds', async () => {
  const { readmeManifests, readmeFixture, README_SCENARIOS, readmeCrateName } = await import('../fixtures/external/routes.mts');
  const crates = buildCrates(readmeManifests());
  const cands = readmeCandidates(crates);
  assert.deepEqual(cands.map((c) => c.crate).sort(), Object.keys(README_SCENARIOS).map(readmeCrateName).sort());
  for (const c of cands) assert.equal(c.repo.host, 'github.com');
  const fx = readmeFixture(cands);
  assert.equal(Object.keys(fx.scenarios).length, Object.keys(README_SCENARIOS).length);
  assert.equal(fx.scenarios[readmeCrateName('benign')], 'benign');
  assert.ok(fx.routes[cands.find((c) => c.crate === readmeCrateName('benign'))!.urls[0]!]);
});

test('D-J28 the render job carries the forge raw prefix at the pinned commit (relative images are rewritten under it)', async () => {
  const crates = buildCrates([manifest('aa', '1.0.0', gh('aa'), sha(1))]);
  const pool = fakePool();
  await buildReadmes(base({ crates, rawFetch: rig({ [rawUrl('aa', sha(1))]: { body: '# a' } }).fetch, pool }));
  assert.equal(pool.jobs.length, 1);
  assert.equal(pool.jobs[0]!.imageBase, `https://github.com/o/aa/raw/${sha(1)}/`);
  assert.equal(pool.jobs[0]!.base, `https://github.com/o/aa/blob/${sha(1)}/`);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedDownloadUrl, normalizeReleases, loadInstall, classify, RELEASES_URL } from '../../scripts/lib/install.mts';
import { fixtureFetcher } from '../../scripts/lib/fetch.mts';
import { releases, json } from '../fixtures/external/routes.mts';

const OK = 'https://github.com/alire-project/alire/releases/download/v2.1.1/alr-2.1.1-bin-x86_64-linux.zip';

test('allowlist accepts the real download URL shape', () => {
  assert.equal(isAllowedDownloadUrl(OK), true);
  assert.equal(isAllowedDownloadUrl('https://github.com/alire-project/alire/releases/download/nightly/alr-nightly-x86_64.AppImage'), true);
});

test('allowlist rejects look-alike hosts, http, other org, /releases/tag/, tricks, non-strings', () => {
  const bad = [
    'https://github.com.evil/alire-project/alire/releases/download/v1/a.zip',
    'https://github.com.evil.example/alire-project/alire/releases/download/v1/a.zip',
    'https://evil.com/github.com/alire-project/alire/releases/download/v1/a.zip',
    'https://github.com@evil.example/alire-project/alire/releases/download/v1/a.zip',
    'https://user@github.com/alire-project/alire/releases/download/v1/a.zip',
    'http://github.com/alire-project/alire/releases/download/v1/a.zip',
    'https://github.com/evil-org/alire/releases/download/v1/a.zip',
    'https://github.com/alire-project/alire-index/releases/download/v1/a.zip',
    'https://github.com/alire-project/alire/releases/tag/v1',
    'https://github.com/alire-project/alire/releases/download/',
    'https://github.com/alire-project/alire/releases/download/v1/../../../evil',
    'https://github.com/alire-project/alire/releases/download/%2e%2e/%2e%2e/other',
    'https://github.com/alire-project/alire/releases/download/%2E%2E/%2E%2E/other',
    'https://github.com/alire-project/alire/releases/download/.%2e/other',
    'https://github.com/alire-project/alire/releases/download/%2e./other',
    'https://github.com/alire-project/alire/releases/download/v1%2f..%2f..%2fother',
    'https://github.com/alire-project/alire/releases/download/v1%2F..%2Fother',
    'https://github.com/alire-project/alire/releases/download/v1%5c..%5cother',
    'https://github.com/alire-project/alire/releases/download/v1\\..\\other',
    'https://github.com/alire-project/alire/releases/download/./other',
    'https://github.com/alire-project/alire/releases/download/v1/a.zip?x=1',
    'https://github.com/alire-project/alire/releases/download/v1/a.zip#f',
    'https://github.com/alire-project/alire/releases/download/v1/a b.zip',
    'https://github.com/alire-project/alire/releases/download/v1/a.zip\n',
    ' https://github.com/alire-project/alire/releases/download/v1/a.zip',
    'HTTPS://github.com/alire-project/alire/releases/download/v1/a.zip',
    'javascript:alert(1)', '', null, undefined, 42,
  ];
  for (const u of bad) assert.equal(isAllowedDownloadUrl(u), false, String(u));
});

test('normalizeReleases: stable only, newest first, bad links dropped and reported, checksum only when well-formed', () => {
  const { releases: rel, dropped } = normalizeReleases(releases);
  assert.deepEqual(rel.map((r) => r.version), ['2.1.1', '2.1.0']);
  const names = rel[0]!.assets.map((a) => a.name);
  assert.deepEqual(names, ['alr-2.1.1-bin-aarch64-macos.zip', 'alr-2.1.1-bin-x86_64-linux.zip', 'alr-2.1.1-bin-x86_64-windows.zip']);
  assert.deepEqual(rel[0]!.assets.map((a) => a.sha256), [null, '09c66bcd8c35dd4b97b72c3d9b76e44caa6964a2db35aba069f396f00f1f64c7', null]);
  assert.deepEqual(dropped.map((d) => `${d.asset}: ${d.reason}`), [
    'evil-host.zip: download URL outside the allowlist', 'evil-http.zip: download URL outside the allowlist',
    'evil-org.zip: download URL outside the allowlist', 'evil-tag.zip: download URL outside the allowlist',
    '<img src=x onerror=alert(1)>.zip: invalid asset name',
  ]);
  assert.deepEqual(normalizeReleases({ not: 'an array' }), { releases: [], dropped: [] });
});

test('normalizeReleases ignores a release with a bad date or tag', () => {
  const r = { draft: false, prerelease: false, assets: [] };
  assert.deepEqual(normalizeReleases([{ ...r, tag_name: 'v1.0.0', published_at: 'yesterday' }, { ...r, tag_name: 'v1.0', published_at: '2026-01-01T00:00:00Z' }]).releases, []);
});

test('classify labels the platforms', () => {
  assert.equal(classify('alr-2.1.1-bin-x86_64-windows.zip'), 'Windows x86_64 (zip)');
  assert.equal(classify('alr-2.1.1-installer-x86_64-windows.exe'), 'Windows x86_64 (installer)');
  assert.equal(classify('whatever.bin'), 'Other');
});

const routes = () => ({ [RELEASES_URL]: json(releases) });
test('loadInstall: live data => ok, nothing dated in the output, slim copy for the cache', async () => {
  const r = await loadInstall({ fetcher: fixtureFetcher(routes()), fetchedAt: '2026-12-05T10:00:00Z', cache: null });
  assert.equal(r.data.status, 'ok');
  assert.equal(r.data.as_of, null);
  assert.equal(r.reason, null);
  assert.ok(r.slim && !JSON.stringify(r.slim).includes('body'));
});

test('loadInstall: API failure => cached copy (dated, re-validated through the allowlist)', async () => {
  const fetcher = fixtureFetcher({ [RELEASES_URL]: { error: 'down' } });
  const poisoned = JSON.parse(JSON.stringify(releases));
  poisoned.find((x: any) => x.tag_name === 'v2.1.1').assets[0].browser_download_url = 'https://github.com.evil/x/y.zip';
  const r = await loadInstall({ fetcher, fetchedAt: '2026-12-05T10:00:00Z', cache: { fetched_at: '2026-12-01T00:00:00Z', releases: poisoned } });
  assert.equal(r.data.status, 'cached');
  assert.equal(r.data.as_of, '2026-12-01T00:00:00Z');
  assert.equal(r.reason, 'down');
  assert.ok(!JSON.stringify(r.data).includes('evil'));
  assert.ok(r.dropped.some((d) => d.asset === 'alr-2.1.1-bin-x86_64-linux.zip'));
});

test('loadInstall: failure and no (usable) cache => explicit unavailable state dated with the fetch date', async () => {
  const down = fixtureFetcher({});
  const a = await loadInstall({ fetcher: down, fetchedAt: '2026-12-05T10:00:00Z', cache: null });
  assert.deepEqual(a.data, { status: 'unavailable', as_of: '2026-12-05', releases: [] });
  assert.equal(a.reason, 'HTTP 404');
  const b = await loadInstall({ fetcher: down, fetchedAt: '2026-12-05T10:00:00Z', cache: { fetched_at: '2026-12-01T00:00:00Z', releases: [] } });
  assert.equal(b.data.status, 'unavailable');
  assert.equal(b.reason, 'HTTP 404; cached data unusable');
});

test('loadInstall: malformed or empty API answers are failures, not empty pages', async () => {
  for (const [body, why] of [['not json', 'invalid JSON'], ['{"a":1}', 'unexpected response shape'], ['[]', 'no stable release found']] as const) {
    const r = await loadInstall({ fetcher: fixtureFetcher({ [RELEASES_URL]: { body } }), fetchedAt: '2026-12-05T10:00:00Z', cache: null });
    assert.equal(r.data.status, 'unavailable');
    assert.equal(r.reason, why);
  }
});

test('loadInstall: a non-fetch error is a bug and propagates', async () => {
  await assert.rejects(loadInstall({ fetcher: async () => { throw new TypeError('bug'); }, fetchedAt: '2026-12-05T10:00:00Z', cache: null }), TypeError);
});

test('loadInstall: a cache dated in the future of the fetch, or not a real instant, is not a last-good copy -> unavailable (never a throw)', async () => {
  const down = fixtureFetcher({});
  const releases = [{ tag_name: 'v2.1.0', draft: false, prerelease: false, published_at: '2026-05-29T06:06:40Z', assets: [] }];
  for (const fetched_at of ['2026-12-05T10:00:01Z', '2026-13-45T00:00:00Z', '2026-02-30T00:00:00Z']) {
    const r = await loadInstall({ fetcher: down, fetchedAt: '2026-12-05T10:00:00Z', cache: { fetched_at, releases } });
    assert.equal(r.data.status, 'unavailable', fetched_at);
    assert.equal(r.data.as_of, '2026-12-05');
    assert.match(r.reason!, /cached copy rejected/);
  }
  const ok = await loadInstall({ fetcher: down, fetchedAt: '2026-12-05T10:00:00Z', cache: { fetched_at: '2026-12-05T10:00:00Z', releases } });
  assert.equal(ok.data.status, 'cached', 'equal to the fetch instant is allowed');
});

test('N1: install dates go through the shared round-trip check (impossible calendar dates rejected, real leap day kept)', async () => {
  const down = fixtureFetcher({});
  const releases = [{ tag_name: 'v2.1.0', draft: false, prerelease: false, published_at: '2024-02-29T00:00:00Z', assets: [] }];
  const bad = await loadInstall({ fetcher: down, fetchedAt: '2026-12-05T10:00:00Z', cache: { fetched_at: '2025-02-29T00:00:00Z', releases } });
  assert.equal(bad.data.status, 'unavailable', '2025 is not a leap year');
  assert.match(bad.reason!, /cached copy rejected/);
  const leap = await loadInstall({ fetcher: down, fetchedAt: '2026-12-05T10:00:00Z', cache: { fetched_at: '2024-02-29T00:00:00Z', releases } });
  assert.equal(leap.data.status, 'cached');
  assert.equal(leap.data.as_of, '2024-02-29T00:00:00Z');
  // a release published on an impossible date is ignored like any other bad date; a real leap day is kept
  const r = { draft: false, prerelease: false, assets: [] };
  assert.deepEqual(normalizeReleases([
    { ...r, tag_name: 'v1.0.0', published_at: '2026-02-30T00:00:00Z' },
    { ...r, tag_name: 'v1.0.1', published_at: '2025-02-29T00:00:00Z' },
    { ...r, tag_name: 'v1.0.2', published_at: '2024-02-29T00:00:00Z' },
  ]).releases.map((x) => x.version), ['1.0.2']);
});

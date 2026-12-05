import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalizeDependencies, normalizeOrigin } from '../../scripts/lib/deps.mts';
import { parseManifest, readIndex } from '../../scripts/lib/manifest.mts';
import { buildCrates } from '../../scripts/lib/model.mts';
import { classifyFreshness } from '../../scripts/lib/git.mts';
import { real, cloneDir } from './helpers.mts';

const crate = (n: string) => real().crates.find((c) => c.name === n)!;

test('depends-on with case(os) block (real manifest ada_caser)', () => {
  assert.deepEqual(crate('ada_caser').dependencies, [
    { name: 'gnatcoll', version: '^25.0.0' },
    { name: 'libadalang', version: '^25.0.0' },
    { name: 'langkit_support', version: '^25.0.0' },
    { name: 'vss', version: '^25.0.0' },
    { name: 'exsytrawo', version: '^1.2.0', condition: [{ on: 'os', is: 'macos' }] },
  ]);
});
test('case-only depends-on table and nested case', () => {
  assert.deepEqual(
    normalizeDependencies({ 'case(os)': { windows: { aws: '^23.0.0' }, '...': { 'case(host-arch)': { 'x86-64': { a: '1' } } } } }),
    [
      { name: 'aws', version: '^23.0.0', condition: [{ on: 'os', is: 'windows' }] },
      { name: 'a', version: '1', condition: [{ on: 'os', is: '...' }, { on: 'host-arch', is: 'x86-64' }] },
    ],
  );
  assert.deepEqual(normalizeDependencies(undefined), []);
  assert.deepEqual(normalizeDependencies({ x: { odd: 1 } }), [{ name: 'x', version: null, raw: { odd: 1 } }]);
});
test('dependents reverse index over latest releases', () => {
  assert.ok(crate('gnatcoll').dependents.includes('ada_caser'));
  assert.deepEqual(crate('ada_caser').dependents.filter((d) => d === 'ada_caser'), []);
  const syn = buildCrates([
    parseManifest('a', 'a', '1.0.0', 'name="a"\nversion="1.0.0"\n[[depends-on]]\nb="*"\n'),
    parseManifest('a2', 'a', '0.9.0', 'name="a"\nversion="0.9.0"\n[[depends-on]]\nc="*"\n'),
    parseManifest('b', 'b', '1.0.0', 'name="b"\nversion="1.0.0"\n'),
    parseManifest('c', 'c', '1.0.0', 'name="c"\nversion="1.0.0"\n'),
  ]);
  assert.deepEqual(syn.map((c) => [c.name, c.dependents]), [['a', []], ['b', ['a']], ['c', []]]);
});
test('latest version and prerelease order on real data', () => {
  assert.equal(crate('gnat_native').version, '16.2.0-pre0');
  assert.equal(crate('ada_gui').version, '20240224.0.1');
  assert.equal(crate('hal').versions[0]!.version, '1.0.0');
});
test('origins: git/github pin, git elsewhere, archive, platform-specific', () => {
  const gh = normalizeOrigin({ url: 'git+https://github.com/o/r.git', commit: 'abc' })!;
  assert.equal(gh.kind, 'git'); assert.equal(gh.source_link, 'https://github.com/o/r/tree/abc');
  const other = normalizeOrigin({ url: 'git+https://example.org/r.git', commit: 'abc' })!;
  assert.equal(other.source_link, 'git+https://example.org/r.git');
  const ar = normalizeOrigin({ url: 'https://x.org/a.tgz', hashes: ['sha512:1'], 'archive-name': 'a.tgz' })!;
  assert.deepEqual([ar.kind, ar.hashes, ar.archive_name, ar.source_link], ['archive', ['sha512:1'], 'a.tgz', 'https://x.org/a.tgz']);
  const ps = normalizeOrigin({ 'case(os)': { linux: { url: 'https://x/y' } } })!;
  assert.equal(ps.kind, 'platform-specific'); assert.ok(ps.raw);
  assert.equal(normalizeOrigin(undefined), null);
});
test('externals: curl is external-only, no version, no release', () => {
  const c = crate('curl');
  assert.equal(c.external, true); assert.equal(c.version, null); assert.deepEqual(c.versions, []);
  assert.ok(c.externals.length >= 1); assert.equal(c.description, 'Command-line tool for transferring data with URL syntax');
});
test('missing fields do not crash; unknown fields preserved raw', () => {
  const [c] = buildCrates([parseManifest('f', 'z', '1.0.0', 'name="z"\nversion="1.0.0"\nfuture-key = {a=[1,2]}\n')]);
  assert.equal(c!.description, null); assert.deepEqual(c!.tags, []); assert.equal(c!.website, null);
  assert.deepEqual(c!.versions[0]!.extra, { 'future-key': { a: [1, 2] } });
  assert.equal(c!.docs_url, 'https://docs.ada.dev/z/');
});
test('freshness: boundary commit => outside-window, null date', () => {
  const sh = new Set(['aaa']);
  assert.deepEqual(classifyFreshness('aaa 2026-01-01T00:00:00Z', sh), { last_modified: null, freshness: 'outside-window' });
  assert.deepEqual(classifyFreshness('bbb 2026-01-01T00:00:00Z', sh), { last_modified: '2026-01-01T00:00:00Z', freshness: 'in-window' });
  assert.deepEqual(classifyFreshness('', sh), { last_modified: null, freshness: 'untracked' });
});
test('malformed manifest fails with the file path (temp dir, clone untouched)', () => {
  const d = mkdtempSync(join(tmpdir(), 'idx-'));
  try {
    mkdirSync(join(d, 'ba', 'bad'), { recursive: true });
    const f = join(d, 'ba', 'bad', 'bad-1.0.0.toml');
    writeFileSync(f, 'name = "bad"\nversion = \n');
    assert.throws(() => readIndex(d), (e: Error) => e.message.startsWith(f) && /invalid TOML/.test(e.message));
    writeFileSync(f, 'name = "other"\nversion = "1.0.0"\n');
    assert.throws(() => readIndex(d), (e: Error) => e.message.startsWith(f) && /does not match crate/.test(e.message));
    writeFileSync(f, 'name = "bad"\nversion = "2.0.0"\n');
    assert.throws(() => readIndex(d), (e: Error) => e.message.startsWith(f) && /file name version/.test(e.message));
  } finally { rmSync(d, { recursive: true, force: true }); }
});
test('long-description byte-identical between TOML and API JSON', async () => {
  const { buildOutputs } = await import('../../scripts/lib/emit.mts');
  const out = buildOutputs(real().crates, { commit: 'x', committed_at: 'y', branch: 'z' });
  let n = 0;
  for (const name of ['hal', 'aunit', 'gnatcoll']) {
    const m = real().manifests.filter((x) => x.crate === name && !x.external).sort((a, b) => 0)[0]!;
    const latest = crate(name);
    const mm = real().manifests.find((x) => x.crate === name && x.version === latest.version)!;
    const tomlText = readFileSync(mm.file, 'utf8');
    const api = JSON.parse(out.api.get(`crates/${name}.json`)!);
    assert.equal(api.long_description, mm.data['long-description'] ?? null);
    if (api.long_description !== null) { n++; assert.ok(m); }
  }
  // hal's literal text, including trailing blank line, round-trips unchanged
  const hal = JSON.parse(out.api.get('crates/hal.json')!);
  assert.ok(hal.long_description.startsWith('# hal\n\nHardware Abstraction Layer') && hal.long_description.endsWith('repo.\n\n'));
  assert.ok(n >= 1);
  void cloneDir;
});

test('safeUrl: http(s) only, bare host upgraded, vcs prefix stripped, everything hostile -> null', async () => {
  const { safeUrl } = await import('../../scripts/lib/url.mts');
  assert.equal(safeUrl('https://example.org/a?b=1#c'), 'https://example.org/a?b=1#c');
  assert.equal(safeUrl('http://example.org'), 'http://example.org/'); // normalised (URL.href)
  assert.equal(safeUrl('adabots.net'), 'https://adabots.net/');
  assert.equal(safeUrl('adabots.net/x'), 'https://adabots.net/x');
  assert.equal(safeUrl('git+https://github.com/a/b.git'), 'https://github.com/a/b');
  assert.equal(safeUrl('hg+https://h.org/r'), 'https://h.org/r');
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<b>x</b>', '  https://x', 'https://x ',
    'ftp://x', 'git+ftp://x/y', 'git+javascript:alert(1)', '//evil.example', '/relative', 'plainword', '', 'https://', 'https://a b.c',
    'java\tscript:alert(1)', 'https://x"onmouseover="y', null, undefined, 42]) {
    assert.equal(safeUrl(bad as any), null, String(bad));
  }
});

test('safeUrl: .git stripped from the path end only; credentials rejected; output normalised', async () => {
  const { safeUrl } = await import('../../scripts/lib/url.mts');
  assert.equal(safeUrl('git+https://github.com/a/b.git?x=y.git'), 'https://github.com/a/b?x=y.git');
  assert.equal(safeUrl('https://h.org/a.github/b.git#f.git'), 'https://h.org/a.github/b#f.git');
  assert.equal(safeUrl('https://h.org/x.git/y'), 'https://h.org/x.git/y');
  assert.equal(safeUrl('https://repo.git/x'), 'https://repo.git/x'); // host untouched
  assert.equal(safeUrl('https://EXAMPLE.org:443/a b'.replace(' ', '%20')), 'https://example.org/a%20b');
  for (const bad of ['https://user@example.org/', 'https://user:pw@example.org/', 'git+https://tok:x-oauth-basic@github.com/a/b.git', 'user@example.org/x']) {
    assert.equal(safeUrl(bad), null, bad);
  }
});

test('data layer: *_href companions are safe while raw fields are kept', () => {
  const o = normalizeOrigin({ url: 'git+https://example.org/r.git', commit: 'abc' })!;
  assert.equal(o.source_link, 'git+https://example.org/r.git');
  assert.equal(o.source_href, 'https://example.org/r');
  assert.equal(o.repository_href, 'https://example.org/r');
  assert.equal(normalizeOrigin({ url: 'javascript:alert(1)' })!.source_href, null);
  for (const c of real().crates) {
    assert.ok(c.website_href === null || /^https?:\/\//.test(c.website_href), c.name);
    for (const v of c.versions) assert.ok(!v.origin?.source_href || /^https?:\/\//.test(v.origin.source_href), c.name);
  }
  assert.equal(real().crates.find((c) => c.website === 'adabots.net')?.website_href, 'https://adabots.net/');
});

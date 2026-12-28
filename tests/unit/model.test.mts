import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalizeDependencies, normalizeOrigin } from '../../scripts/lib/deps.mts';
import { parseManifest, readIndex } from '../../scripts/lib/manifest.mts';
import { buildCrates } from '../../scripts/lib/model.mts';
import { classifyFreshness, readIndexGit } from '../../scripts/lib/git.mts';
import { execFileSync } from 'node:child_process';
import { real, cloneDir } from './helpers.mts';

const crate = (n: string) => real().crates.find((c) => c.name === n)!;

// Synthetic copy of the external-only manifest shape (no release), as the curl entry has it.
const CURL_EXTERNAL = `name = "curl"
description = "Command-line tool for transferring data with URL syntax"

[[external]]
kind = "system"
[external.origin."case(distribution)"]
"..." = ["curl"]

[[external]]
kind = "version-output"
version-command = ["curl", "--version"]
version-regexp  = '^curl ([\\d\\.?]+).*'
`;
// Synthetic copy of the shape of a real manifest with a case(os) dependency block (the live index moves on).
const CASE_OS_DEPENDS = `name = "ada_caser"
version = "0.1.0"

[[depends-on]]
gnatcoll = "^25.0.0"
libadalang = "^25.0.0"
langkit_support = "^25.0.0"
vss = "^25.0.0"

[depends-on.'case(os)'.macos]
exsytrawo = "^1.2.0"
`;
test('depends-on with case(os) block (manifest shape of ada_caser)', () => {
  const [c] = buildCrates([parseManifest('ada_caser-0.1.0.toml', 'ada_caser', '0.1.0', CASE_OS_DEPENDS)]);
  assert.deepEqual(c!.dependencies, [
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
  const byName = new Map(real().crates.map((c) => [c.name, c] as const));
  for (const c of real().crates) {
    assert.ok(!c.dependents.includes(c.name), `${c.name} is not its own dependent`);
    for (const d of c.dependencies) {
      const dep = byName.get(d.name);
      if (dep && d.name !== c.name) assert.ok(dep.dependents.includes(c.name), `${c.name} -> ${d.name}`);
    }
  }
  const syn = buildCrates([
    parseManifest('a', 'a', '1.0.0', 'name="a"\nversion="1.0.0"\n[[depends-on]]\nb="*"\n'),
    parseManifest('a2', 'a', '0.9.0', 'name="a"\nversion="0.9.0"\n[[depends-on]]\nc="*"\n'),
    parseManifest('b', 'b', '1.0.0', 'name="b"\nversion="1.0.0"\n'),
    parseManifest('c', 'c', '1.0.0', 'name="c"\nversion="1.0.0"\n'),
  ]);
  assert.deepEqual(syn.map((c) => [c.name, c.dependents]), [['a', []], ['b', ['a']], ['c', []]]);
});
test('latest version is the first of versions, prerelease ordered below its release (synthetic)', () => {
  const [c] = buildCrates([
    parseManifest('v-16.1.0.toml', 'v', '16.1.0', 'name = "v"\nversion = "16.1.0"\n'),
    parseManifest('v-16.2.0-pre0.toml', 'v', '16.2.0-pre0', 'name = "v"\nversion = "16.2.0-pre0"\n'),
    parseManifest('v-9.0.0.toml', 'v', '9.0.0', 'name = "v"\nversion = "9.0.0"\n'),
  ]);
  assert.deepEqual(c!.versions.map((v) => v.version), ['16.2.0-pre0', '16.1.0', '9.0.0']);
  assert.equal(c!.version, '16.2.0-pre0');
});
test('latest version is versions[0] for every live crate', () => {
  for (const c of real().crates) assert.equal(c.version, c.versions[0]?.version ?? null, c.name);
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
test('externals: an external-only crate has no version and no release (synthetic curl shape)', () => {
  const [c] = buildCrates([parseManifest('curl-external.toml', 'curl', null, CURL_EXTERNAL)]);
  assert.equal(c!.external, true); assert.equal(c!.version, null); assert.deepEqual(c!.versions, []);
  assert.ok(c!.externals.length >= 1); assert.equal(c!.description, 'Command-line tool for transferring data with URL syntax');
});
test('every live external-only crate has no version and no release', () => {
  for (const c of real().crates.filter((x) => x.external && x.versions.length === 0)) assert.equal(c.version, null, c.name);
});
test('missing fields do not crash; unknown fields preserved raw', () => {
  const [c] = buildCrates([parseManifest('f', 'z', '1.0.0', 'name="z"\nversion="1.0.0"\nfuture-key = {a=[1,2]}\n')]);
  assert.equal(c!.description, null); assert.deepEqual(c!.tags, []); assert.equal(c!.website, null);
  assert.deepEqual(c!.versions[0]!.extra, { 'future-key': { a: [1, 2] } });
  assert.equal(c!.docs_url, 'https://docs.ada.dev/z/');
});
test('readIndexGit: the head commit date is UTC "…Z" even when the commit carries a local offset (the status page validates Z only)', () => {
  const d = mkdtempSync(join(tmpdir(), 'gitdate-'));
  try {
    const date = '2026-12-24T10:21:56+01:00';
    const env = { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.org', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.org' };
    execFileSync('git', ['init', '-q', '-b', 'stable-1.4.0', d]);
    writeFileSync(join(d, 'f'), 'x');
    execFileSync('git', ['-C', d, 'add', 'f']);
    execFileSync('git', ['-C', d, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'c'], { env });
    assert.equal(readIndexGit(d).committed_at, '2026-12-24T09:21:56Z');
  } finally { rmSync(d, { recursive: true, force: true }); }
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
  for (const c of real().crates) {
    if (c.version === null) continue;
    const mm = real().manifests.find((x) => x.crate === c.name && x.version === c.version && !x.external)!;
    const api = JSON.parse(out.api.get(`crates/${c.name}.json`)!);
    assert.equal(api.long_description, mm.data['long-description'] ?? null, c.name);
  }
  // A literal text, including its trailing blank line, round-trips unchanged (synthetic manifest).
  const text = '# lib\n\nLibrary long text.\n\nSecond paragraph.\n\n';
  const syn = buildOutputs(buildCrates([parseManifest('lib-1.0.0.toml', 'lib', '1.0.0', `name = "lib"\nversion = "1.0.0"\nlong-description = """${text}"""\n`)]), { commit: 'x', committed_at: 'y', branch: 'z' });
  assert.equal(JSON.parse(syn.api.get('crates/lib.json')!).long_description, text);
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
  const [w] = buildCrates([parseManifest('w-1.0.0.toml', 'w', '1.0.0', 'name = "w"\nversion = "1.0.0"\nwebsite = "adabots.net"\n')]);
  assert.equal(w!.website_href, 'https://adabots.net/');
});

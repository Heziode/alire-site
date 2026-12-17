// Lot F2-1: which release origins the Code tab can read (src/lib/code-browser/source.ts, codeSourceOf), on the URL shapes of the frozen index
// (2026-12-04): git+https with and without `.git`, GitLab sub-groups, `origin.subdir` forms, GitHub snapshot archives (`archive/<ref>.zip`,
// `archive/refs/tags/<tag>.zip`, `archive/<ref>/<name>.zip`), Codeberg and GitLab snapshots; and the shapes that are NOT readable (release
// assets, other hosts, bzip2, short commits, external origins).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeSourceOf, compactOrigin, describeSource, fileWebUrl, fromCompact, normalizeSubdir, parseSnapshotUrl, type OriginLike } from '../../src/lib/code-browser/source.ts';

const SHA = '084c64129b8993181d4078397bf022c7ea886c79';
const git = (url: string, extra: Partial<OriginLike> = {}): OriginLike => ({ kind: 'git', url, commit: SHA, subdir: null, ...extra });
const archive = (url: string, extra: Partial<OriginLike> = {}): OriginLike => ({ kind: 'archive', url, commit: null, subdir: null, archive_name: null, ...extra });

test('git on GitHub (hal): forge, project, the commit as ref, the tree and zip links', () => {
  const s = codeSourceOf(git('git+https://github.com/Fabien-Chouteau/hal.git'))!;
  assert.deepEqual(s, {
    forge: 'github', owner: 'Fabien-Chouteau', repo: 'hal', projectPath: 'Fabien-Chouteau/hal', ref: SHA, subdir: '', sourceKind: 'git',
    webUrl: `https://github.com/Fabien-Chouteau/hal/tree/${SHA}`, archiveUrl: null, archiveName: null,
    downloadUrl: `https://github.com/Fabien-Chouteau/hal/archive/${SHA}.zip`,
  });
  assert.equal(fileWebUrl(s, 'src/hal.ads'), `https://github.com/Fabien-Chouteau/hal/blob/${SHA}/src/hal.ads`);
});

test('git URL without `.git` nor `git+` (nstd), subdir "./nstd/" → "nstd" in the tree link', () => {
  const s = codeSourceOf(git('https://github.com/Nikokrock/nstd', { subdir: './nstd/' }))!;
  assert.equal(s.projectPath, 'Nikokrock/nstd');
  assert.equal(s.subdir, 'nstd');
  assert.equal(s.webUrl, `https://github.com/Nikokrock/nstd/tree/${SHA}/nstd`);
});

test('git on GitLab with sub-groups (mqttlib): owner = the namespace, project path kept whole', () => {
  const s = codeSourceOf(git('git+https://gitlab.com/ada23/bindings/adamosquitto.git', { subdir: './mqttlib/' }))!;
  assert.equal(s.forge, 'gitlab');
  assert.equal(s.owner, 'ada23/bindings');
  assert.equal(s.repo, 'adamosquitto');
  assert.equal(s.projectPath, 'ada23/bindings/adamosquitto');
  assert.equal(s.webUrl, `https://gitlab.com/ada23/bindings/adamosquitto/-/tree/${SHA}/mqttlib`);
  assert.equal(s.downloadUrl, `https://gitlab.com/ada23/bindings/adamosquitto/-/archive/${SHA}/adamosquitto-${SHA}.zip`);
});

test('git on Codeberg: tree link names the commit', () => {
  const s = codeSourceOf(git('git+https://codeberg.org/someone/thing.git'))!;
  assert.equal(s.forge, 'codeberg');
  assert.equal(s.webUrl, `https://codeberg.org/someone/thing/src/commit/${SHA}`);
});

test('git origins that are not readable: other hosts, short or missing commit, http, credentials, port, odd paths', () => {
  for (const o of [
    git('git+https://git.savannah.nongnu.org/git/ada-bar.git'),
    git('git+https://git.code.sf.net/p/x/code'),
    git('git+https://github.com/o/r.git', { commit: '084c641' }),
    git('git+https://github.com/o/r.git', { commit: null }),
    git('git+http://github.com/o/r.git'),
    git('git+https://user:pw@github.com/o/r.git'),
    git('git+https://github.com:8443/o/r.git'),
    git('git+https://github.com/o/r/extra.git'),
    git('git+https://github.com/o.git'),
    git('git+https://gitlab.com/g/-/tree/main'),
    git('git+https://github.com/o/r.git', { subdir: '../escape' }),
  ]) assert.equal(codeSourceOf(o), null, JSON.stringify(o));
});

test('GitHub snapshot archives: archive/<ref>.zip, refs/tags/<tag>, <ref>/<name>.zip, tar.gz; the archive name and a tag tree link', () => {
  const cases: [string, string][] = [
    ['https://github.com/medsec/ada-fuse/archive/v1.0.1.zip', 'v1.0.1'],
    ['https://github.com/AdaCore/gnatcoll-core/archive/refs/tags/v26.0.0.zip', 'v26.0.0'],
    ['https://github.com/flottokarotto/AdaModbus/archive/refs/tags/v1.0.1.tar.gz', 'v1.0.1'],
    ['https://github.com/AdaCore/xdiff/archive/v26.0.0/xdiff-26.0.0.zip', 'v26.0.0'],
    ['https://github.com/reznikmm/ada-pretty/archive/1.0.0.tar.gz', '1.0.0'],
    ['https://github.com/persan/zeromq-Ada/archive/4.1.5-20200330.tar.gz', '4.1.5-20200330'],
    ['https://github.com/alire-project/xmlezout/archive/alr-1.6.tar.gz', 'alr-1.6'],
  ];
  for (const [url, ref] of cases) {
    const s = codeSourceOf(archive(url));
    assert.ok(s, url);
    assert.equal(s.ref, ref, url);
    assert.equal(s.sourceKind, 'archive-snapshot');
    assert.equal(s.archiveUrl, url);
    assert.equal(s.downloadUrl, url);
  }
  const fuse = codeSourceOf(archive('https://github.com/medsec/ada-fuse/archive/v1.0.1.zip'))!;
  assert.equal(fuse.archiveName, 'v1.0.1.zip');
  assert.equal(fuse.webUrl, 'https://github.com/medsec/ada-fuse/tree/v1.0.1');
  assert.equal(codeSourceOf(archive('https://github.com/medsec/ada-fuse/archive/v1.0.1.zip', { archive_name: 'ada_fuse-1.0.1.zip' }))!.archiveName, 'ada_fuse-1.0.1.zip');
});

test('Codeberg and GitLab snapshots (GitLab sub-groups, ref with a slash); Codeberg tree link names a tag', () => {
  const wren = codeSourceOf(archive('https://codeberg.org/Ada_Xerxes/Wren/archive/0.1.0.tar.gz'))!;
  assert.deepEqual([wren.forge, wren.projectPath, wren.ref, wren.webUrl], ['codeberg', 'Ada_Xerxes/Wren', '0.1.0', 'https://codeberg.org/Ada_Xerxes/Wren/src/tag/0.1.0']);
  assert.deepEqual(parseSnapshotUrl('https://gitlab.com/g/sub/proj/-/archive/v1.2/proj-v1.2.tar.gz'), { forge: 'gitlab', owner: 'g/sub', repo: 'proj', ref: 'v1.2' });
  assert.deepEqual(parseSnapshotUrl('https://gitlab.com/g/proj/-/archive/release/1.0/proj-release-1.0.zip'), { forge: 'gitlab', owner: 'g', repo: 'proj', ref: 'release/1.0' });
});

test('archives that are not readable: release assets, other hosts, bzip2, .tgz, odd refs', () => {
  for (const url of [
    'https://github.com/AdaCore/aws/releases/download/v25.2.0/aws-25.2.0-with-templates-parser.zip',
    'https://codeberg.org/vimacs/ssh_protocol-ada/releases/download/0.0.2-alire/ssh_protocol-0.0.2.tgz',
    'https://git.sr.ht/~nytpu/uri-mime-ada/archive/v1.4.0.tar.gz',
    'https://raw.githubusercontent.com/o/r/main/x-1.0.tar.bz2',
    'https://downloads.sourceforge.net/project/x/x-1.0.tgz',
    'https://github.com/charlie5/lace-alire/archive/v0.1.0.tgz',
    'https://github.com/o/r/archive/..%2Fx.zip',
    'https://github.com/o/r/archive/v1/sub/x.zip',
    'https://github.com/o/r/archive/v1.zip?token=1',
  ]) assert.equal(codeSourceOf(archive(url)), null, url);
});

test('origins without a readable kind: external, platform-specific, hg, svn, no URL', () => {
  for (const kind of ['platform-specific', 'hg', 'svn', 'unknown']) assert.equal(codeSourceOf({ kind, url: 'https://github.com/o/r', commit: SHA, subdir: null }), null, kind);
  assert.equal(codeSourceOf({ kind: 'git', url: null, commit: SHA, subdir: null }), null);
  assert.equal(codeSourceOf(null), null);
});

test('normalizeSubdir: the forms of the index, and a path that leaves the root', () => {
  assert.equal(normalizeSubdir(null), '');
  assert.equal(normalizeSubdir('./aaa_base/'), 'aaa_base');
  assert.equal(normalizeSubdir('client'), 'client');
  assert.equal(normalizeSubdir('./3-mid/physics/implement/box2d/'), '3-mid/physics/implement/box2d');
  assert.equal(normalizeSubdir('./.alire/unit/'), '.alire/unit');
  assert.equal(normalizeSubdir('a/../../b'), null);
});

test('compact origins round-trip through codeSourceOf; an unreadable release stays in the list with source null', () => {
  const o = git('git+https://github.com/Fabien-Chouteau/hal.git', { subdir: './x/' });
  assert.deepEqual(fromCompact(compactOrigin('1.0.0', o)), { version: '1.0.0', source: codeSourceOf(o) });
  const sr = archive('https://git.sr.ht/~nytpu/uri-mime-ada/archive/v1.4.0.tar.gz');
  assert.deepEqual(fromCompact(compactOrigin('1.4.0', sr)), { version: '1.4.0', source: null });
});

test('describeSource: the provenance sentence (git) and the archive note on the hash', () => {
  const g = describeSource(codeSourceOf(git('git+https://github.com/Fabien-Chouteau/hal.git'))!, 'hal', '1.0.0');
  assert.deepEqual(g, { line: 'hal 1.0.0: git commit 084c64129b89 of Fabien-Chouteau/hal on GitHub.', note: null });
  const a = describeSource(codeSourceOf(archive('https://github.com/medsec/ada-fuse/archive/v1.0.1.zip', { subdir: './lib/' }))!, 'ada_fuse', '1.0.1');
  assert.equal(a.line, 'ada_fuse 1.0.1: source archive v1.0.1.zip, read from medsec/ada-fuse on GitHub at v1.0.1, folder lib.');
  assert.match(a.note!, /not checked against that hash/);
});

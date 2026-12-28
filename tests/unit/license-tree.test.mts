// Lot F3: the declared-license tree (scripts/lib/license-tree.mts). Exact results for each constraint operator and each branch of the
// resolver and of the license analysis, then the three manual computations of the study (etude-licences-2026-12-17.md) on the frozen index.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseManifest, type Manifest } from '../../scripts/lib/manifest.mts';
import { analyseLicense, buildLicenseGraph, dependencyLicenses, licenseTree, ownLicenseTerms, parseConstraint, satisfies, NO_LICENSE, type LicenseNode } from '../../scripts/lib/license-tree.mts';
import { real } from './helpers.mts';
import { rawCrates } from '../support/live-index.mts';

const sat = (c: string, v: string) => satisfies(parseConstraint(c)!, v);

// ---- constraints

test('constraint operators: = (and a bare version), /=, >, >=, <, <=', () => {
  assert.equal(sat('=1.2.0', '1.2.0'), true);
  assert.equal(sat('1.2', '1.2.0'), true); // bare version = exact, "1.2" == "1.2.0"
  assert.equal(sat('1.2', '1.2.1'), false);
  assert.equal(sat('/=1.2.0', '1.2.0'), false);
  assert.equal(sat('/=1.2.0', '1.2.1'), true);
  assert.equal(sat('>1.0', '1.0.0'), false);
  assert.equal(sat('>1.0', '1.0.1'), true);
  assert.equal(sat('>=1.0', '1.0.0'), true);
  assert.equal(sat('<2', '2.0.0'), false);
  assert.equal(sat('<2', '1.99.0'), true);
  assert.equal(sat('<=2', '2.0.0'), true);
  assert.equal(sat('≥3', '3.0.0'), true); // Unicode relationals
  assert.equal(sat('≠3', '3.0.0'), false);
});

test('caret: same major, not lower; NO special case for 0.x (catalog-format-spec)', () => {
  assert.equal(sat('^1.2.3', '1.9.0'), true);
  assert.equal(sat('^1.2.3', '1.2.2'), false);
  assert.equal(sat('^1.2.3', '2.0.0'), false);
  assert.equal(sat('^1.2.3', '2.0.0-rc1'), false);
  assert.equal(sat('^0.2', '0.9.0'), true); // still "below 1.0"
  assert.equal(sat('^0.2', '1.0.0'), false);
});

test('tilde: same major and minor, not lower', () => {
  assert.equal(sat('~1.2.3', '1.2.9'), true);
  assert.equal(sat('~1.2.3', '1.3.0'), false);
  assert.equal(sat('~0.2', '0.2.5'), true);
  assert.equal(sat('~0.2', '0.3.0'), false);
});

test('any: "*" and "any"', () => {
  assert.equal(sat('*', '0.0.1'), true);
  assert.equal(sat('any', '42.0.0'), true);
});

test('& and | with parentheses (index forms)', () => {
  assert.equal(sat('>=12 & <=2000', '13.2.0'), true);
  assert.equal(sat('>=12 & <=2000', '2021.0.0'), false);
  assert.equal(sat('(>=7 & <9) | >=2018', '8.0.0'), true);
  assert.equal(sat('(>=7 & <9) | >=2018', '10.0.0'), false);
  assert.equal(sat('(>=7 & <9) | >=2018', '2020.0.0'), true);
  assert.equal(sat('^1.2|^2.0', '2.3.0'), true);
  assert.equal(sat('<3 & (<1 | >2)', '2.5.0'), true);
  assert.equal(sat('<3 & (<1 | >2)', '1.5.0'), false);
});

test('a constraint that is not understood is null', () => {
  for (const bad of ['', '>=', 'foo', '(>=1', '>=1 &', '1.*', '>=1 )']) assert.equal(parseConstraint(bad), null, bad);
});

// ---- graph and tree on synthetic manifests

const M = (crate: string, version: string | null, toml: string): Manifest => parseManifest(`${crate}-${version ?? 'external'}.toml`, crate, version, toml);
const shape = (n: LicenseNode): any => [`${n.crate}${n.version ? '@' + n.version : ''}`, n.status, n.ref ?? undefined, n.condition ?? undefined, n.children.map(shape)].filter((x) => x !== undefined);

test('resolution: the newest satisfying release, pre-releases included (as alr); a withdrawn release never', () => {
  const g = buildLicenseGraph([
    M('app', '1.0.0', 'name="app"\nversion="1.0.0"\nlicenses="MIT"\n[[depends-on]]\nlib="^1"\nbeta="*"\n'),
    M('lib', '1.1.0', 'name="lib"\nversion="1.1.0"\nlicenses="MIT"\n'),
    M('lib', '1.3.0', 'name="lib"\nversion="1.3.0"\nlicenses="MIT"\navailable=false\n'),
    M('lib', '1.2.0', 'name="lib"\nversion="1.2.0"\nlicenses="MIT"\n'),
    M('lib', '2.0.0', 'name="lib"\nversion="2.0.0"\nlicenses="MIT"\n'),
    M('beta', '1.0.0', 'name="beta"\nversion="1.0.0"\nlicenses="MIT"\n'),
    M('beta', '2.0.0-rc1', 'name="beta"\nversion="2.0.0-rc1"\nlicenses="MIT"\n'),
  ]);
  assert.deepEqual(g.releases['app@1.0.0']!.deps.map((d) => d.target), [
    { kind: 'release', crate: 'lib', version: '1.2.0' },
    { kind: 'release', crate: 'beta', version: '2.0.0-rc1' }, // newer than 1.0.0: alr would pick it too (gnat_native 16.2.0-pre0)
  ]);
});

test('a pre-release below the newest stable is not chosen (plain version order)', () => {
  const g = buildLicenseGraph([
    M('app', '1.0.0', 'name="app"\nversion="1.0.0"\nlicenses="MIT"\n[[depends-on]]\nbeta="*"\n'),
    M('beta', '2.0.0', 'name="beta"\nversion="2.0.0"\nlicenses="MIT"\n'),
    M('beta', '2.0.0-rc1', 'name="beta"\nversion="2.0.0-rc1"\nlicenses="MIT"\n'),
  ]);
  assert.deepEqual(g.releases['app@1.0.0']!.deps[0]!.target, { kind: 'release', crate: 'beta', version: '2.0.0' });
});

test('cycle and repeated node: the second occurrence is a reference, never expanded; a cycle is flagged', () => {
  const g = buildLicenseGraph([
    M('a', '1.0.0', 'name="a"\nversion="1.0.0"\nlicenses="MIT"\n[[depends-on]]\nb="*"\nc="*"\n'),
    M('b', '1.0.0', 'name="b"\nversion="1.0.0"\nlicenses="MIT"\n[[depends-on]]\nc="*"\na="*"\n'),
    M('c', '1.0.0', 'name="c"\nversion="1.0.0"\nlicenses="ISC"\n'),
  ]);
  const t = licenseTree(g, 'a', '1.0.0');
  assert.deepEqual(shape(t.root), ['a@1.0.0', 'declared', [
    ['b@1.0.0', 'declared', [['c@1.0.0', 'declared', []], ['a@1.0.0', 'declared', 'lic-1', []]]],
    ['c@1.0.0', 'declared', 'lic-3', []],
  ]]);
  assert.equal(t.root.children[0]!.children[1]!.cycle, true);
  assert.equal(t.root.children[1]!.cycle, false); // c is repeated, not a cycle
  assert.equal(t.nodes, 3);
  assert.equal(t.depth, 2);
  assert.deepEqual(t.licenses, [{ license: 'MIT', count: 2, status: 'declared' }, { license: 'ISC', count: 1, status: 'declared' }]);
});

test('case(): every branch is kept, labelled by its condition (no platform chosen)', () => {
  const g = buildLicenseGraph([
    M('app', '1.0.0', 'name="app"\nversion="1.0.0"\nlicenses="MIT"\n[[depends-on]]\n[depends-on."case(os)".linux]\nlx="*"\n[depends-on."case(os)".windows]\nwin="*"\n'),
    M('lx', '1.0.0', 'name="lx"\nversion="1.0.0"\nlicenses="MIT"\n'),
    M('win', '1.0.0', 'name="win"\nversion="1.0.0"\nlicenses="MIT"\n'),
  ]);
  const t = licenseTree(g, 'app', '1.0.0');
  assert.deepEqual(t.root.children.map((c) => [c.crate, c.condition]), [['lx', 'os = linux'], ['win', 'os = windows']]);
  assert.equal(t.conditional, true);
});

test('virtual name, several providers: one virtual node, each provider an alternative (external providers included, by name)', () => {
  const g = buildLicenseGraph([
    M('app', '1.0.0', 'name="app"\nversion="1.0.0"\nlicenses="MIT"\n[[depends-on]]\ngnat=">=12"\nsub="*"\n'),
    M('sub', '1.0.0', 'name="sub"\nversion="1.0.0"\nlicenses="MIT"\n[[depends-on]]\ngnat=">=13"\n'),
    M('gnat_native', '13.2.0', 'name="gnat_native"\nversion="13.2.0"\nlicenses="GPL-3.0-or-later"\nprovides=["gnat=13.2.0"]\n'),
    M('gnat_native', '11.0.0', 'name="gnat_native"\nversion="11.0.0"\nlicenses="GPL-3.0-or-later"\nprovides=["gnat=11.0.0"]\n'),
    M('gnat_arm_elf', '12.1.0', 'name="gnat_arm_elf"\nversion="12.1.0"\nlicenses="GPL-3.0-or-later"\nprovides=["gnat=12.1.0"]\n'),
    M('gnat_external', null, 'name="gnat_external"\n[[external]]\nkind="version-output"\nprovides="gnat"\n'),
  ]);
  const t = licenseTree(g, 'app', '1.0.0');
  assert.deepEqual(shape(t.root.children[0]!), ['gnat', 'virtual', [
    ['gnat_arm_elf@12.1.0', 'declared', []], ['gnat_external', 'external', []], ['gnat_native@13.2.0', 'declared', []],
  ]]);
  // >=13 leaves out gnat_arm_elf 12.1.0: other providers, so a full virtual node whose alternatives refer to the first ones
  const second = t.root.children[1]!.children[0]!;
  assert.deepEqual([second.status, second.ref], ['virtual', null]);
  assert.deepEqual(second.children.map((c) => [c.crate, c.ref]), [['gnat_external', 'lic-4'], ['gnat_native', 'lic-5']]);
});

test('virtual node with the same providers as one already shown: a reference with its own reason', () => {
  const g = buildLicenseGraph([
    M('app', '1.0.0', 'name="app"\nversion="1.0.0"\nlicenses="MIT"\n[[depends-on]]\ngnat=">=12"\nsub="*"\n'),
    M('sub', '1.0.0', 'name="sub"\nversion="1.0.0"\nlicenses="MIT"\n[[depends-on]]\ngnat="/=2020"\n'),
    M('gnat_native', '13.2.0', 'name="gnat_native"\nversion="13.2.0"\nlicenses="GPL-3.0-or-later"\nprovides=["gnat=13.2.0"]\n'),
  ]);
  const t = licenseTree(g, 'app', '1.0.0');
  const again = t.root.children[1]!.children[0]!;
  assert.deepEqual([again.status, again.ref, again.children.length, again.reason], ['virtual', 'lic-2', 0, 'Virtual crate: the same 1 provider as above']);
});

test('external, unsatisfiable, unknown, removed, not understood: explicit nodes with their reasons, counted to verify', () => {
  const g = buildLicenseGraph([
    M('app', '1.0.0', 'name="app"\nversion="1.0.0"\nlicenses="MIT"\n[[depends-on]]\nlibfoo="*"\nlib="^9"\nnope="*"\ngone="*"\nlib2=">=x"\n'),
    M('libfoo', null, 'name="libfoo"\n[[external]]\nkind="system"\n'),
    M('lib', '1.0.0', 'name="lib"\nversion="1.0.0"\nlicenses="MIT"\n'),
  ], new Set(['gone']));
  const t = licenseTree(g, 'app', '1.0.0');
  assert.deepEqual(t.root.children.map((c) => [c.crate, c.status, c.reason]), [
    ['libfoo', 'external', 'Found on the system (external definition): the index declares no license for it'],
    ['lib', 'unresolved', 'No release of lib in the index satisfies ^9'],
    ['nope', 'unresolved', 'nope is not a crate of the index'],
    ['gone', 'unresolved', 'gone was removed from the index'],
    ['lib2', 'unresolved', 'Constraint not understood: >=x'],
  ]);
  assert.equal(t.toVerify, 5);
  assert.deepEqual(t.licenses, [{ license: 'MIT', count: 1, status: 'declared' }]);
});

test('crate names are case-insensitive (alr): "unixODBC" resolves to the crate unixodbc; the edge keeps the name as written', () => {
  const g = buildLicenseGraph([
    M('app', '1.0.0', 'name="app"\nversion="1.0.0"\nlicenses="MIT"\n[[depends-on]]\nunixODBC="^2.3"\nGnat=">=1"\n'),
    M('unixodbc', null, 'name="unixodbc"\n[[external]]\nkind="system"\n'),
    M('gnat_native', '13.2.0', 'name="gnat_native"\nversion="13.2.0"\nlicenses="GPL-3.0-or-later"\nprovides=["GNAT=13.2.0"]\n'),
  ]);
  const deps = g.releases['app@1.0.0']!.deps;
  assert.deepEqual(deps.map((d) => [d.name, d.target]), [
    ['unixODBC', { kind: 'external', crate: 'unixodbc' }],
    ['Gnat', { kind: 'virtual', providers: [{ kind: 'release', crate: 'gnat_native', version: '13.2.0' }] }],
  ]);
});

test('a release that is not in the graph throws (the data step and the page disagree)', () => {
  assert.throws(() => licenseTree({ releases: {}, externals: [] }, 'x', '1.0.0'), /license-graph.json has no release x@1.0.0/);
});

// ---- licenses

test('license absent: the node is to verify, the summary says "No license declared"', () => {
  const g = buildLicenseGraph([M('h', '1.0.0', 'name="h"\nversion="1.0.0"\n')]);
  const t = licenseTree(g, 'h', '1.0.0');
  assert.deepEqual([t.root.status, t.root.reason, t.toVerify], ['to-verify', 'No license in the manifest', 1]);
  assert.deepEqual(t.licenses, [{ license: NO_LICENSE, count: 1, status: 'to-verify' }]);
});

test('SPDX: OR / AND with parentheses, WITH kept with its license, -only / -or-later / + kept as written', () => {
  const l = analyseLicense('(MIT OR Apache-2.0) AND GPL-3.0-or-later WITH GCC-exception-3.1');
  assert.deepEqual([l.status, l.terms], ['declared', ['MIT', 'Apache-2.0', 'GPL-3.0-or-later WITH GCC-exception-3.1']]);
  assert.deepEqual(analyseLicense('GPL-2.0+').terms, ['GPL-2.0+']);
  assert.deepEqual(analyseLicense('GPL-3.0-only').terms, ['GPL-3.0-only']);
  assert.ok(l.tokens && l.tokens.some((t) => t.kind === 'exception' && t.text === 'GCC-exception-3.1'));
});

test('LicenseRef: to verify (no reviewed rule)', () => {
  const l = analyseLicense('LicenseRef-Custom');
  assert.deepEqual([l.status, l.reason], ['to-verify', 'Custom license reference LicenseRef-Custom (no reviewed rule)']);
});

test('unknown exception: to verify, reason names it', () => {
  const l = analyseLicense('MIT WITH Foo-exception');
  assert.deepEqual([l.status, l.spdx, l.reason], ['to-verify', null, 'Unknown license exception (not in the SPDX list)']);
});

test('free text: to verify, kept as written in the summary', () => {
  const g = buildLicenseGraph([M('o', '1.0.0', 'name="o"\nversion="1.0.0"\nlicenses=["GPL 3.0"]\n')]);
  const t = licenseTree(g, 'o', '1.0.0');
  assert.deepEqual([t.root.status, t.root.reason], ['to-verify', 'Not an SPDX expression (free text)']);
  assert.deepEqual(t.licenses, [{ license: 'GPL 3.0', count: 1, status: 'to-verify' }]);
});

test('no compatibility verdict: the tree has no assessment', () => {
  const g = buildLicenseGraph([M('o', '1.0.0', 'name="o"\nversion="1.0.0"\nlicenses="MIT"\n')]);
  assert.equal('assessment' in licenseTree(g, 'o', '1.0.0'), false);
});

// ---- the three manual computations of the study, on SYNTHETIC copies of the crates they studied
// The study (etude-licences-2026-12-17.md) was computed on the index of that day; frozen() used to read the LIVE index, so a valid
// upstream change (a crate removed, a release added, a licence corrected) broke these tests without any regression. The manifests
// below reproduce the shapes the study walked (licences, constraints, the virtual gnat, a case() branch, a crate without licence),
// and they run through the same production path (parseManifest -> buildLicenseGraph -> licenseTree). The live index is checked by
// the properties at the end (every latest release of the index files has a tree rooted at it; the graph is deterministic).
const STUDY: Manifest[] = [
  M('mathpaqs', '20260205.0.0', 'name = "mathpaqs"\nversion = "20260205.0.0"\nlicenses = "MIT"\n[[depends-on]]\napdf = ">=9.0.0"\n'),
  M('apdf', '8.0.0', 'name = "apdf"\nversion = "8.0.0"\nlicenses = "MIT"\n'),
  M('apdf', '9.0.0', 'name = "apdf"\nversion = "9.0.0"\nlicenses = "MIT"\n[[depends-on]]\ngid = ">=13.0.1"\n'),
  M('gid', '13.0.1', 'name = "gid"\nversion = "13.0.1"\nlicenses = "MIT"\n'),
  M('gid', '14.0.0', 'name = "gid"\nversion = "14.0.0"\nlicenses = "MIT"\n'),
  M('ashell', '3.0.0', 'name = "ashell"\nversion = "3.0.0"\nlicenses = "ISC"\n[[depends-on]]\nflorist_blady = ">=6.1.0"\ngnat = ">=12.1.0"\n'),
  M('florist_blady', '6.1.0', 'name = "florist_blady"\nversion = "6.1.0"\nlicenses = "GPL-3.0-only"\n'),
  M('gnat_native', '14.2.1', 'name = "gnat_native"\nversion = "14.2.1"\nlicenses = "GPL-3.0-or-later"\nprovides = ["gnat=14.2.1"]\n'),
  M('hangman', '1.0.0', 'name = "hangman"\nversion = "1.0.0"\n'),
  M('termicap', '1.0.1', 'name = "termicap"\nversion = "1.0.1"\nlicenses = "MIT"\n[[depends-on]]\nsparklib = "*"\n[[depends-on]]\n[depends-on."case(os)".windows]\nwin32ada = "*"\n'),
  M('sparklib', '15.1.0', 'name = "sparklib"\nversion = "15.1.0"\nlicenses = "Apache-2.0 WITH LLVM-exception"\n'),
  M('win32ada', '26.0.0', 'name = "win32ada"\nversion = "26.0.0"\n'),
];
let graph: ReturnType<typeof buildLicenseGraph> | undefined;
const frozen = () => (graph ??= buildLicenseGraph(STUDY));

// Lot T2: the README line names the dependencies' licenses only (the root release's own contribution taken out of the tally).
test('dependencyLicenses: the tally without the root release (study 1: MIT x2 left; study 2: ISC gone; study 3: no dependency, nothing)', () => {
  const g = frozen();
  const t1 = licenseTree(g, 'mathpaqs', '20260205.0.0');
  assert.deepEqual(ownLicenseTerms(t1.root), ['MIT']);
  assert.deepEqual(dependencyLicenses(t1), [{ license: 'MIT', count: 2, status: 'declared' }]);
  const t2 = licenseTree(g, 'ashell', '3.0.0');
  assert.deepEqual(ownLicenseTerms(t2.root), ['ISC']);
  assert.equal(dependencyLicenses(t2).some((l) => l.license === 'ISC'), false);
  assert.deepEqual(dependencyLicenses(t2), t2.licenses.filter((l) => l.license !== 'ISC'));
  const t3 = licenseTree(g, 'hangman', '1.0.0');
  assert.deepEqual(ownLicenseTerms(t3.root), [NO_LICENSE]);
  assert.deepEqual([t3.licenses.length, dependencyLicenses(t3)], [1, []]);
});

test('study 1: mathpaqs 20260205.0.0 -> apdf 9.0.0 -> gid 14.0.0, three MIT declarations', () => {
  const t = licenseTree(frozen(), 'mathpaqs', '20260205.0.0');
  assert.deepEqual(shape(t.root), ['mathpaqs@20260205.0.0', 'declared', [['apdf@9.0.0', 'declared', [['gid@14.0.0', 'declared', []]]]]]);
  assert.equal(t.root.children[0]!.constraint, '>=9.0.0');
  assert.equal(t.root.children[0]!.children[0]!.constraint, '>=13.0.1');
  assert.deepEqual(t.licenses, [{ license: 'MIT', count: 3, status: 'declared' }]);
  assert.equal(t.toVerify, 0);
});

test('study 2: ashell 3.0.0 (ISC) -> florist_blady 6.1.0 (GPL-3.0-only, leaf) and the virtual gnat >=12.1.0', () => {
  const t = licenseTree(frozen(), 'ashell', '3.0.0');
  assert.deepEqual(t.root.licenses.map((l) => l.text), ['ISC']);
  const [fb, gnat] = t.root.children;
  assert.deepEqual([fb!.crate, fb!.version, fb!.constraint, fb!.licenses.map((l) => l.text), fb!.children.length], ['florist_blady', '6.1.0', '>=6.1.0', ['GPL-3.0-only'], 0]);
  assert.deepEqual([gnat!.crate, gnat!.status, gnat!.constraint], ['gnat', 'virtual', '>=12.1.0']);
  assert.ok(gnat!.children.some((c) => c.crate === 'gnat_native'));
});

test('study 3: hangman 1.0.0, no dependency and no license: the root alone, to verify', () => {
  const t = licenseTree(frozen(), 'hangman', '1.0.0');
  assert.deepEqual(shape(t.root), ['hangman@1.0.0', 'to-verify', []]);
  assert.deepEqual([t.toVerify, t.nodes, t.depth], [1, 1, 0]);
});

test('study copy: the contract reference crate termicap 1.0.1 has a case() branch and one node to verify (win32ada, no license)', () => {
  const t = licenseTree(frozen(), 'termicap', '1.0.1');
  assert.deepEqual(t.root.children.map((c) => [c.crate, c.version, c.condition, c.status]), [
    ['sparklib', '15.1.0', null, 'declared'], ['win32ada', '26.0.0', 'os = windows', 'to-verify'],
  ]);
  assert.equal(t.toVerify, 1);
});

// ---- the live index: properties over every crate of the index FILES (no crate or count pinned)
let liveGraph: ReturnType<typeof buildLicenseGraph> | undefined;
const live = () => (liveGraph ??= buildLicenseGraph(real().manifests));

test('live index: the graph is deterministic (two builds, same JSON)', () => {
  assert.equal(JSON.stringify(buildLicenseGraph(real().manifests)), JSON.stringify(live()));
});

test('live index: every latest release of the index files has a tree rooted at it, with its own declared licence', () => {
  for (const r of rawCrates(real().manifests)) {
    if (r.versions.length === 0) continue; // external-only: no release, no tree
    const t = licenseTree(live(), r.name, r.versions[0]!);
    assert.equal(`${t.root.crate}@${t.root.version}`, `${r.name}@${r.versions[0]}`);
    const lic = (Array.isArray(r.data.licenses) ? r.data.licenses : [r.data.licenses]).filter((x) => typeof x === 'string' && x.trim() !== '');
    if (lic.length > 0) assert.ok(t.root.licenses.length > 0, `${r.name}: its ${JSON.stringify(lic)} is on the root`);
    else assert.equal(t.root.status, 'to-verify', `${r.name}: no licence in its manifest, so the root is to verify`);
  }
});

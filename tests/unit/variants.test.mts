// Crate-page variant data (system packages, toolchains, install flavour, SPARK, maintainers, README link).
// Exact values are asserted on SYNTHETIC manifests that copy the shape of real ones; the real index (which moves
// upstream) is only checked against properties that hold for any index.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { systemPackages, targetFromName, toolchainInfo, providedNames } from '../../scripts/lib/variants.mts';
import { normalizeOrigin } from '../../scripts/lib/deps.mts';
import { parseManifest } from '../../scripts/lib/manifest.mts';
import { buildCrates } from '../../scripts/lib/model.mts';
import { buildDependents, buildViaProvides } from '../../scripts/lib/dependents.mts';
import { real } from './helpers.mts';
import { rawCrates } from '../support/live-index.mts';

const live = () => real().crates;
const latestManifest = (c: { name: string; version: string | null }) =>
  c.version === null ? undefined : real().manifests.find((x) => x.crate === c.name && x.version === c.version && !x.external);

// Synthetic copy of the external-only curl shape (no release).
const CURL_EXTERNAL = `name = "curl"
description = "Command-line tool for transferring data with URL syntax"

[[external]]
kind = "system"
[external.origin."case(distribution)"]
"..." = ["curl"]

[[external]]
kind = "version-output"
version-command = [ "curl", "--version" ]
version-regexp  = '^curl ([\\d\\.?]+).*'
`;

test('system package: external-only crate has distro package names and no release', () => {
  const [c] = buildCrates([parseManifest('curl-external.toml', 'curl', null, CURL_EXTERNAL)]);
  assert.equal(c!.variant, 'system');
  assert.deepEqual(c!.versions, []);
  assert.deepEqual(c!.system_packages, [{ on: 'distribution', branch: '...', packages: ['curl'] }]);
  assert.equal(c!.toolchain, null);
});

// Synthetic copy of the libgmp external's shape: the live index edits its distro keys (upstream 12f7439 changed
// "fedora|rhel|suse" to "fedora|rhel|suse|centos"), so the per-distro mapping is pinned here, not on the real index.
const LIBGMP_EXTERNAL = `name = "libgmp"
version = "6.3.0"

[[external]]
kind = "system"
[external.origin."case(distribution)"]
"debian|ubuntu" = ["libgmp-dev"]
arch = ["gmp"]
"homebrew|macports" = ["gmp"]
"fedora|rhel|suse" = ["gmp-devel"]
gentoo = ["dev-libs/gmp"]

[[external]]
kind = "version-output"
version-command = [ "pkg-config", "--modversion", "gmp" ]
version-regexp = "([\\\\d\\\\.]+)"
available = false
`;

test('system package: per-distro names kept verbatim (libgmp), version-output externals contribute none', () => {
  const [gmp] = buildCrates([parseManifest('libgmp-external.toml', 'libgmp', null, LIBGMP_EXTERNAL)]);
  const sp = gmp!.system_packages;
  assert.deepEqual(sp.find((p) => p.branch === 'debian|ubuntu'), { on: 'distribution', branch: 'debian|ubuntu', packages: ['libgmp-dev'] });
  assert.deepEqual(sp.find((p) => p.branch === 'fedora|rhel|suse')!.packages, ['gmp-devel']);
  assert.deepEqual(systemPackages([{ kind: 'version-output', provides: 'gnat' }, { kind: 'hint' }, null, 7]), []);
  assert.deepEqual(systemPackages([{ kind: 'system', origin: ['a', 'b'] }]), [{ on: 'any', branch: '...', packages: ['a', 'b'] }]);
  assert.deepEqual(systemPackages([{ kind: 'system', origin: { 'case(os)': { macos: ['x'], linux: 'y', bad: 5 } } }]), [
    { on: 'os', branch: 'macos', packages: ['x'] }, { on: 'os', branch: 'linux', packages: ['y'] },
  ]);
});

// Synthetic crate with a release AND an external part (the shape of ncursesada and gprbuild).
test('crates with BOTH releases and an external keep both parts', () => {
  const [c] = buildCrates([
    parseManifest('both-1.0.0.toml', 'both', '1.0.0', 'name = "both"\nversion = "1.0.0"\n'),
    parseManifest('both-external.toml', 'both', null, 'name = "both"\n[[external]]\nkind = "system"\n[external.origin."case(distribution)"]\n"debian|ubuntu" = ["libboth-dev"]\n'),
  ]);
  assert.equal(c!.variant, 'source');
  assert.equal(c!.versions.length, 1);
  assert.ok(c!.externals.length > 0);
  assert.ok(c!.system_packages.length > 0);
});

// Synthetic toolchains and non-toolchain, following the rule of variants.mts toolchainInfo.
const TC_NATIVE = `name = "gnat_native"
version = "13.1.0"
provides = ["gnat=13.1.0"]

[origin."case(os)".linux]
url = "https://x.org/a.tgz"

[origin."case(os)".macos]
url = "https://x.org/b.tgz"
`;
const TC_RISCV = `name = "gnat_riscv64_elf"\nversion = "13.1.0"\nprovides = ["gnat=13.1.0"]\n`;
const TC_EXTERNAL = `name = "gnat_external"\n\n[[external]]\nkind = "version-output"\nprovides = "gnat"\n`;
const TC_GPRBUILD = `name = "gprbuild"\nversion = "26.0.1"\n`;
const NOT_TOOLCHAIN = `name = "gnatcoll"\nversion = "25.0.0"\n`;

test('toolchain rule: provides gnat, or the gprbuild name; everything else is no toolchain', () => {
  const crates = buildCrates([
    parseManifest('gnat_native-13.1.0.toml', 'gnat_native', '13.1.0', TC_NATIVE),
    parseManifest('gnat_riscv64_elf-13.1.0.toml', 'gnat_riscv64_elf', '13.1.0', TC_RISCV),
    parseManifest('gnat_external-external.toml', 'gnat_external', null, TC_EXTERNAL),
    parseManifest('gprbuild-26.0.1.toml', 'gprbuild', '26.0.1', TC_GPRBUILD),
    parseManifest('gnatcoll-25.0.0.toml', 'gnatcoll', '25.0.0', NOT_TOOLCHAIN),
  ]);
  const by = new Map(crates.map((c) => [c.name, c] as const));
  assert.deepEqual(crates.filter((c) => c.variant === 'toolchain').map((c) => c.name).sort(), ['gnat_external', 'gnat_native', 'gnat_riscv64_elf', 'gprbuild']);
  assert.equal(by.get('gnatcoll')!.variant, 'source');
  assert.equal(by.get('gnatcoll')!.toolchain, null);
  assert.ok(by.get('gnat_external')!.toolchain!.provides.includes('gnat'), 'external-only compiler detector provides gnat');
  assert.deepEqual(by.get('gnat_external')!.versions, []);
});

test('every live toolchain provides gnat or is gprbuild; variant and toolchain agree', () => {
  for (const c of live()) {
    assert.equal(c.variant === 'toolchain', c.toolchain !== null, c.name);
    if (c.toolchain) assert.ok(c.toolchain.provides.includes('gnat') || c.name === 'gprbuild', c.name);
  }
});

test('toolchain: "provided to" = dependents of it or of what it provides (gnat), never itself; no toolchain = none', () => {
  const crates = buildCrates([
    parseManifest('gnat_native-13.1.0.toml', 'gnat_native', '13.1.0', TC_NATIVE),
    parseManifest('gprbuild-26.0.1.toml', 'gprbuild', '26.0.1', TC_GPRBUILD),
    parseManifest('app-1.0.0.toml', 'app', '1.0.0', 'name = "app"\nversion = "1.0.0"\n[[depends-on]]\ngnat = "^13.1"\n'),
    parseManifest('user-1.0.0.toml', 'user', '1.0.0', 'name = "user"\nversion = "1.0.0"\n[[depends-on]]\ngnat_native = "*"\n'),
    parseManifest('app2-1.0.0.toml', 'app2', '1.0.0', 'name = "app2"\nversion = "1.0.0"\n[[depends-on]]\ngprbuild = "*"\n'),
  ]);
  const by = new Map(crates.map((c) => [c.name, c] as const));
  // consumers of the virtual crate "gnat" count for gnat_native; gprbuild provides nothing virtual: direct dependents only
  assert.deepEqual(by.get('gnat_native')!.provided_to, ['app', 'user']);
  assert.deepEqual(by.get('gprbuild')!.provided_to, ['app2']);
  assert.deepEqual(by.get('app')!.provided_to, [], 'non-toolchains carry no provided_to');
});

test('provided_to of every live toolchain = its dependents plus consumers of what it provides, minus itself; non-toolchains: none', () => {
  const consumers = (v: string) => live().filter((c) => c.dependencies.some((d) => d.name === v)).map((c) => c.name);
  for (const c of live()) {
    if (!c.toolchain) { assert.deepEqual(c.provided_to, [], c.name); continue; }
    const expected = new Set([...c.dependents, ...c.toolchain.provides.flatMap(consumers)]);
    expected.delete(c.name);
    assert.deepEqual(c.provided_to, [...expected].sort(), c.name);
  }
});

// Lot F6 (one source of truth): provided_to is the disjoint union of the Dependents data: direct + via provides + unmet constraint.
// The split is checked for EVERY toolchain of the index files (which crates are toolchains comes from the files, so a lost
// toolchain fails), with no count of the live index pinned (the old literal split was the frozen index a690a2d's).
test('toolchain: provided_to = direct + via provides + unmet of dependents.mts, a disjoint split, for every toolchain', () => {
  const crates = real().crates;
  const direct = buildDependents(crates);
  const via = buildViaProvides(crates, direct);
  assert.deepEqual(crates.filter((c) => c.toolchain).map((c) => c.name), rawCrates(real().manifests).filter((r) => r.variant === 'toolchain').map((r) => r.name), 'toolchains = those of the index files');
  for (const c of crates.filter((x) => x.toolchain)) {
    const gs = via.get(c.name)?.groups ?? [];
    const parts = [direct.get(c.name)!.direct, gs.flatMap((g) => g.dependents), gs.flatMap((g) => g.unmet.map((u) => u.name))];
    assert.deepEqual(c.provided_to, [...new Set(parts.flat())].sort(), `${c.name}: provided_to is the union`);
    assert.equal(parts.flat().length, c.provided_to.length, `${c.name}: the three parts are disjoint`);
  }
});

test('toolchain targets derive from the gnat_<target> convention only', () => {
  assert.equal(targetFromName('gnat_arm_elf'), 'arm-elf');
  assert.equal(targetFromName('gnat_x86_64_elf'), 'x86_64-elf');
  assert.equal(targetFromName('gnat_xtensa_esp32_elf'), 'xtensa-esp32-elf');
  assert.equal(targetFromName('gnat_native'), 'native (host)');
  assert.equal(targetFromName('gnat_external'), null);
  assert.equal(targetFromName('gprbuild'), null);
  const crates = buildCrates([
    parseManifest('gnat_riscv64_elf-13.1.0.toml', 'gnat_riscv64_elf', '13.1.0', TC_RISCV),
    parseManifest('gprbuild-26.0.1.toml', 'gprbuild', '26.0.1', TC_GPRBUILD),
    parseManifest('gnat_native-13.1.0.toml', 'gnat_native', '13.1.0', TC_NATIVE),
  ]);
  const by = new Map(crates.map((c) => [c.name, c] as const));
  assert.deepEqual(by.get('gnat_riscv64_elf')!.toolchain!.targets, ['riscv64-elf']);
  assert.deepEqual(by.get('gprbuild')!.toolchain!.targets, []);
  assert.deepEqual(by.get('gnat_native')!.toolchain!.hosts, ['linux', 'macos'], 'hosts = case(os) keys of the latest origin');
  assert.deepEqual(providedNames(['gnat=13.1.0', 'florist^2']), ['gnat', 'florist']);
  assert.equal(toolchainInfo('hal', { provides: ['x=1'] }, []), null);
});

test('live toolchains: targets follow the name convention, hosts are the case(os) keys of the latest origin', () => {
  for (const c of live().filter((x) => x.toolchain)) {
    const t = targetFromName(c.name);
    assert.deepEqual(c.toolchain!.targets, t ? [t] : [], c.name);
    const m = latestManifest(c);
    const cos = m?.data.origin?.['case(os)'];
    if (cos && typeof cos === 'object') assert.deepEqual(c.toolchain!.hosts, Object.keys(cos), c.name);
  }
});

test('install flavour: executables of the latest release (library -> [], binary -> names)', () => {
  const crates = buildCrates([
    parseManifest('lib1-1.0.0.toml', 'lib1', '1.0.0', 'name = "lib1"\nversion = "1.0.0"\n'),
    parseManifest('bin1-1.0.0.toml', 'bin1', '1.0.0', 'name = "bin1"\nversion = "1.0.0"\nexecutables = ["bin1", "bin1_helper"]\n'),
  ]);
  assert.deepEqual(crates.find((c) => c.name === 'lib1')!.executables, []);
  assert.deepEqual(crates.find((c) => c.name === 'bin1')!.executables, ['bin1', 'bin1_helper']);
});

test('live executables equal the latest release manifest (none = library)', () => {
  for (const c of live()) {
    const m = latestManifest(c);
    assert.deepEqual(c.executables, (m?.data.executables as string[] | undefined) ?? [], c.name);
  }
});

test('SPARK is just the spark tag (no dedicated manifest field, no model flag)', () => {
  assert.ok(live().every((c) => !('uses_spark_declared' in c)), 'the special flag is gone from the model');
  const [c] = buildCrates([parseManifest('f', 'z', '1.0.0', 'name="z"\nversion="1.0.0"\ntags=["SPARK"]\n'), ]);
  assert.deepEqual(c!.tags, ['spark'], 'case-folded tag');
  // no manifest anywhere declares SPARK through a dedicated top-level key
  for (const m of real().manifests) assert.ok(!Object.keys(m.data).some((k) => /^spark/i.test(k)), `${m.file}: ${Object.keys(m.data)}`);
});

test('maintainer count = max(#maintainers, #logins) of the latest release', () => {
  const [c] = buildCrates([parseManifest('f', 'z', '1.0.0', 'name="z"\nversion="1.0.0"\nmaintainers=["a <a@x.org>","b <b@x.org>"]\nmaintainers-logins=["a"]\n')]);
  assert.equal(c!.maintainer_count, 2);
  for (const c of live()) assert.ok(c.maintainer_count >= c.maintainers_logins.length, c.name);
});

test('README link: pinned commit on github/gitlab only, via safeUrl; nothing for other hosts/archives', () => {
  const gh = normalizeOrigin({ url: 'git+https://github.com/o/r.git', commit: 'abc123' })!;
  assert.equal(gh.readme_href, 'https://github.com/o/r/tree/abc123');
  assert.equal(normalizeOrigin({ url: 'git+https://gitlab.com/o/r', commit: 'abc' })!.readme_href, 'https://gitlab.com/o/r/tree/abc');
  assert.equal(normalizeOrigin({ url: 'git+https://example.org/r.git', commit: 'abc' })!.readme_href, null);
  assert.equal(normalizeOrigin({ url: 'git+https://github.com/o/r.git' })!.readme_href, null, 'no commit, no pin');
  assert.equal(normalizeOrigin({ url: 'https://x.org/a.tgz' })!.readme_href, null);
  assert.equal(normalizeOrigin({ url: 'git+https://user:pw@github.com/o/r.git', commit: 'abc' })!.readme_href, null, 'credentials rejected');
  for (const c of live()) {
    const o = c.versions[0]?.origin;
    if (o?.readme_href) assert.equal(o.readme_href, `${o.repository}/tree/${o.commit}`, c.name);
  }
});

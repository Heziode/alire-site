// Crate-page variant data on the REAL index (system packages, toolchains, install flavour, SPARK, maintainers).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { systemPackages, targetFromName, toolchainInfo, providedNames } from '../../scripts/lib/variants.mts';
import { normalizeOrigin } from '../../scripts/lib/deps.mts';
import { parseManifest } from '../../scripts/lib/manifest.mts';
import { buildCrates } from '../../scripts/lib/model.mts';
import { buildDependents, buildViaProvides } from '../../scripts/lib/dependents.mts';
import { real } from './helpers.mts';

const crate = (n: string) => real().crates.find((c) => c.name === n)!;

test('system package: curl (external-only) has distro package names and no release', () => {
  const c = crate('curl');
  assert.equal(c.variant, 'system');
  assert.deepEqual(c.versions, []);
  assert.deepEqual(c.system_packages, [{ on: 'distribution', branch: '...', packages: ['curl'] }]);
  assert.equal(c.toolchain, null);
});

test('system package: per-distro names kept verbatim (libgmp), version-output externals contribute none', () => {
  const sp = crate('libgmp').system_packages;
  assert.deepEqual(sp.find((p) => p.branch === 'debian|ubuntu'), { on: 'distribution', branch: 'debian|ubuntu', packages: ['libgmp-dev'] });
  assert.deepEqual(sp.find((p) => p.branch === 'fedora|rhel|suse')!.packages, ['gmp-devel']);
  assert.deepEqual(systemPackages([{ kind: 'version-output', provides: 'gnat' }, { kind: 'hint' }, null, 7]), []);
  assert.deepEqual(systemPackages([{ kind: 'system', origin: ['a', 'b'] }]), [{ on: 'any', branch: '...', packages: ['a', 'b'] }]);
  assert.deepEqual(systemPackages([{ kind: 'system', origin: { 'case(os)': { macos: ['x'], linux: 'y', bad: 5 } } }]), [
    { on: 'os', branch: 'macos', packages: ['x'] }, { on: 'os', branch: 'linux', packages: ['y'] },
  ]);
});

test('crates with BOTH releases and an external keep both parts (ncursesada, gprbuild)', () => {
  for (const n of ['ncursesada', 'gprbuild']) {
    assert.ok(crate(n).versions.length > 0, n);
    assert.ok(crate(n).externals.length > 0, n);
  }
  assert.equal(crate('ncursesada').variant, 'source');
  assert.ok(crate('ncursesada').system_packages.length > 0);
});

test('toolchain rule: provides gnat, or gprbuild; exact set on the real index', () => {
  const names = real().crates.filter((c) => c.variant === 'toolchain').map((c) => c.name);
  assert.deepEqual(names, ['gnat_aarch64_elf', 'gnat_arm_elf', 'gnat_avr_elf', 'gnat_external', 'gnat_native', 'gnat_riscv64_elf', 'gnat_x86_64_elf', 'gnat_xtensa_esp32_elf', 'gprbuild']);
  for (const n of ['gnatprove', 'gnatcov', 'gnatcoll', 'hal', 'curl']) assert.notEqual(crate(n).variant, 'toolchain', n);
  assert.ok(crate('gnat_external').toolchain!.provides.includes('gnat'), 'external-only compiler detector provides gnat');
  assert.deepEqual(crate('gnat_external').versions, []);
});

test('toolchain: provided_to = dependents of it or of what it provides (gnat), never itself', () => {
  const gnat = new Set(real().crates.filter((c) => c.dependencies.some((d) => d.name === 'gnat')).map((c) => c.name));
  const n = crate('gnat_native');
  const expected = new Set([...n.dependents, ...gnat]);
  expected.delete('gnat_native');
  assert.deepEqual(n.provided_to, [...expected].sort());
  assert.ok(n.provided_to.length > 50, `only ${n.provided_to.length}`);
  assert.deepEqual(crate('hal').provided_to, [], 'non-toolchains carry no provided_to');
  // gprbuild provides nothing virtual: only direct dependents count
  assert.deepEqual(crate('gprbuild').provided_to, crate('gprbuild').dependents.filter((d) => d !== 'gprbuild'));
});

// Lot F6 (one source of truth): provided_to is the disjoint union of the Dependents data: direct + via provides + unmet constraint.
// Exact values on the frozen index a690a2d.
test('toolchain: provided_to = direct + via provides + unmet of dependents.mts, exact split per toolchain', () => {
  const crates = real().crates;
  const direct = buildDependents(crates);
  const via = buildViaProvides(crates, direct);
  const split = Object.fromEntries(crates.filter((c) => c.toolchain).map((c) => {
    const gs = via.get(c.name)?.groups ?? [];
    const parts = [direct.get(c.name)!.direct, gs.flatMap((g) => g.dependents), gs.flatMap((g) => g.unmet.map((u) => u.name))];
    assert.deepEqual(c.provided_to, [...new Set(parts.flat())].sort(), `${c.name}: provided_to is the union`);
    assert.equal(parts.flat().length, c.provided_to.length, `${c.name}: the three parts are disjoint`);
    return [c.name, [c.provided_to.length, ...parts.map((p) => p.length)]];
  }));
  assert.deepEqual(split, {
    gnat_aarch64_elf: [117, 1, 111, 5], gnat_arm_elf: [154, 38, 115, 1], gnat_avr_elf: [119, 3, 113, 3], gnat_external: [116, 0, 116, 0],
    gnat_native: [117, 1, 115, 1], gnat_riscv64_elf: [116, 0, 115, 1], gnat_x86_64_elf: [116, 0, 111, 5], gnat_xtensa_esp32_elf: [116, 0, 112, 4],
    gprbuild: [1, 1, 0, 0],
  });
});

test('toolchain targets derive from the gnat_<target> convention only', () => {
  assert.equal(targetFromName('gnat_arm_elf'), 'arm-elf');
  assert.equal(targetFromName('gnat_x86_64_elf'), 'x86_64-elf');
  assert.equal(targetFromName('gnat_xtensa_esp32_elf'), 'xtensa-esp32-elf');
  assert.equal(targetFromName('gnat_native'), 'native (host)');
  assert.equal(targetFromName('gnat_external'), null);
  assert.equal(targetFromName('gprbuild'), null);
  assert.deepEqual(crate('gnat_riscv64_elf').toolchain!.targets, ['riscv64-elf']);
  assert.deepEqual(crate('gprbuild').toolchain!.targets, []);
  const nat = real().manifests.find((x) => x.crate === 'gnat_native' && x.version === crate('gnat_native').version)!;
  assert.deepEqual(crate('gnat_native').toolchain!.hosts, Object.keys(nat.data.origin['case(os)']), 'hosts = case(os) keys of the latest origin');
  assert.ok(crate('gnat_native').toolchain!.hosts.length > 0);
  assert.deepEqual(providedNames(['gnat=13.1.0', 'florist^2']), ['gnat', 'florist']);
  assert.equal(toolchainInfo('hal', { provides: ['x=1'] }, []), null);
});

test('install flavour: executables of the latest release (library -> [], binary -> names)', () => {
  assert.deepEqual(crate('hal').executables, []);
  const withExe = real().crates.filter((c) => c.executables.length > 0);
  assert.ok(withExe.length > 50);
  const m = real().manifests.find((x) => x.crate === withExe[0]!.name && x.version === withExe[0]!.version)!;
  assert.deepEqual(withExe[0]!.executables, m.data.executables);
});

test('SPARK is just the spark tag (no dedicated manifest field, no model flag)', () => {
  const tagged = real().crates.filter((c) => c.tags.some((t) => t.toLowerCase() === 'spark')).map((c) => c.name);
  assert.ok(tagged.length > 40);
  assert.ok(real().crates.every((c) => !('uses_spark_declared' in c)), 'the special flag is gone from the model');
  const [c] = buildCrates([parseManifest('f', 'z', '1.0.0', 'name="z"\nversion="1.0.0"\ntags=["SPARK"]\n'), ]);
  assert.deepEqual(c!.tags, ['spark'], 'case-folded tag');
  // no manifest anywhere declares SPARK through a dedicated top-level key
  for (const m of real().manifests) assert.ok(!Object.keys(m.data).some((k) => /^spark/i.test(k)), `${m.file}: ${Object.keys(m.data)}`);
});

test('maintainer count = max(#maintainers, #logins) of the latest release', () => {
  const [c] = buildCrates([parseManifest('f', 'z', '1.0.0', 'name="z"\nversion="1.0.0"\nmaintainers=["a <a@x.org>","b <b@x.org>"]\nmaintainers-logins=["a"]\n')]);
  assert.equal(c!.maintainer_count, 2);
  assert.ok(crate('hal').maintainer_count >= 1);
  assert.equal(crate('hal').maintainer_count, crate('hal').maintainers_logins.length);
});

test('README link: pinned commit on github/gitlab only, via safeUrl; nothing for other hosts/archives', () => {
  const gh = normalizeOrigin({ url: 'git+https://github.com/o/r.git', commit: 'abc123' })!;
  assert.equal(gh.readme_href, 'https://github.com/o/r/tree/abc123');
  assert.equal(normalizeOrigin({ url: 'git+https://gitlab.com/o/r', commit: 'abc' })!.readme_href, 'https://gitlab.com/o/r/tree/abc');
  assert.equal(normalizeOrigin({ url: 'git+https://example.org/r.git', commit: 'abc' })!.readme_href, null);
  assert.equal(normalizeOrigin({ url: 'git+https://github.com/o/r.git' })!.readme_href, null, 'no commit, no pin');
  assert.equal(normalizeOrigin({ url: 'https://x.org/a.tgz' })!.readme_href, null);
  assert.equal(normalizeOrigin({ url: 'git+https://user:pw@github.com/o/r.git', commit: 'abc' })!.readme_href, null, 'credentials rejected');
  const hal = crate('hal').versions[0]!.origin!;
  assert.equal(hal.readme_href, `${hal.repository}/tree/${hal.commit}`);
});

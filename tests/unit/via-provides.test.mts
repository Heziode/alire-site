// Lot F6: dependents via provides (scripts/lib/dependents.mts buildViaProvides), the constraint check (semver.mts satisfies), the provided
// names and versions (model.mts CrateRecord.provided) and the non-regression of every existing count (direct dependents only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDependents, buildViaProvides, VIA_PROVIDES_METHOD } from '../../scripts/lib/dependents.mts';
import { satisfies } from '../../scripts/lib/semver.mts';
import { providedPairs } from '../../scripts/lib/variants.mts';
import { buildCrates } from '../../scripts/lib/model.mts';
import { parseManifest } from '../../scripts/lib/manifest.mts';
import { buildOutputs } from '../../scripts/lib/emit.mts';
import { homeFacts } from '../../scripts/lib/home.mts';
import { viaProvidesFrom } from '../../src/lib/providers.ts';
import { real } from './helpers.mts';

test('satisfies: the operators of the index, & | and parentheses, semantic comparison', () => {
  const t = (v: string, c: string) => satisfies(v, c);
  assert.equal(t('13.2.1', '>=13'), true);
  assert.equal(t('12.1.2', '>=13'), false);
  assert.equal(t('12.1.2', '>=12 & <2000'), true);
  assert.equal(t('2021.0.0', '>=12 & <2000'), false);
  assert.equal(t('2021.0.0', '>=2021 | (>=12 & <2000)'), true);
  assert.equal(t('12.2.1', '<13.0 | >=13.3'), true);
  assert.equal(t('13.2.1', '<13.0 | >=13.3'), false);
  assert.equal(t('10.3.2', '/=10.3.2'), false);
  assert.equal(t('15.3.1', '/=15.2.1 & /=15.1.2'), true);
  assert.equal(t('13.2.1', '^13.0'), true);
  assert.equal(t('14.1.3', '^13.0'), false);
  // catalog-format-spec (depends-on): "caret and tilde do not have any special behavior for pre-1 versions. This means, for example,
  // that `^0.2` will still mean any release below `1.0`"; "for pre-1 versions you most likely want to use `~0.x` constraints"
  assert.equal(t('0.9.9', '^0.2'), true, '^0.2: any release below 1.0');
  assert.equal(t('0.2.0', '^0.2'), true);
  assert.equal(t('0.1.9', '^0.2'), false, 'not lower');
  assert.equal(t('1.0.0', '^0.2'), false, '1.0 excluded');
  assert.equal(t('0.2.7', '~0.2'), true, '~0.2: within the minor');
  assert.equal(t('0.3.0', '~0.2'), false);
  assert.equal(t('1.2.9', '~1.2.3'), true);
  assert.equal(t('1.3.0', '~1.2.3'), false);
  assert.equal(t('0.1.0', '0.1.0'), true, 'bare version = exactly it');
  assert.equal(t('22.0', '22.0.0'), true, 'semantic equality');
  assert.equal(t('8.0.0', '> 7.5'), true, 'space after the operator');
  assert.equal(t('2019.0.0', '=2019'), true);
  assert.equal(t('1.0.0', '*'), true);
  assert.equal(t('1.0.0', 'any'), true);
  assert.equal(t('2.0.0-rc1', '^1.0'), false, 'a prerelease of the next major is outside ^');
  for (const bad of ['', '>=', '(>=1', '>=1 &', '>=1 | | <2', 'foo', '>=1 <2', ')']) assert.equal(t('1.0.0', bad), null, `unparsable: ${JSON.stringify(bad)}`);
  assert.equal(t('not-a-version', '>=1'), null);
});

test('providedPairs: only name=version declares a version', () => {
  assert.deepEqual(providedPairs(['gnat=13.2.1', 'florist', 'x^1', ' y = 2.0 ']), [['gnat', '13.2.1'], ['florist', null], ['x', null], ['y', '2.0']]);
  assert.deepEqual(providedPairs('gnat'), [['gnat', null]]);
  assert.deepEqual(providedPairs(undefined), []);
});

const man = (n: string, v: string, body: string) => parseManifest(`${n}-${v}`, n, v, `name="${n}"\nversion="${v}"\n${body}`);
const synthetic = () => {
  const crates = buildCrates([
    man('prov', '2.0.0', 'provides=["virt=2.0.0"]\n'),
    man('prov', '1.0.0', 'provides=["virt=1.0.0"]\n'),
    man('a', '1.0.0', '[[depends-on]]\nvirt="^1"\n'), // met by 1.0.0 (an older release of prov)
    man('b', '1.0.0', '[[depends-on]]\nvirt="^3"\n'), // no provided version meets it
    man('c', '1.0.0', '[[depends-on]]\nprov="*"\nvirt="*"\n'), // already a direct dependent: not repeated
    man('d', '1.0.0', "[depends-on.'case(os)'.linux]\nvirt=\"^5\"\n[depends-on.'case(os)'.macos]\nvirt=\"^2\"\n"), // one branch met
    man('e', '1.0.0', '[[depends-on]]\nvirt=">=1 <2"\n'), // unparsable constraint: listed, unchecked
    man('f', '2.0.0', ''), // an older release depended on virt: the latest does not
    man('f', '1.0.0', '[[depends-on]]\nvirt="*"\n'),
    man('bare', '1.0.0', 'provides=["virt"]\n'), // provides the name without a version
    man('lonely', '1.0.0', 'provides=["nobody=1.0"]\n'),
    man('selfp', '1.0.0', 'provides=["selfp=1.0"]\n'),
    man('plain', '1.0.0', ''),
  ]);
  return { crates, via: buildViaProvides(crates, buildDependents(crates)) };
};

test('synthetic: met, unmet, already direct, case() branches, unparsable, latest release only', () => {
  const { crates, via } = synthetic();
  assert.deepEqual(crates.find((c) => c.name === 'prov')!.provided, [{ name: 'virt', versions: ['2.0.0', '1.0.0'] }]);
  assert.deepEqual(via.get('prov'), {
    groups: [{ name: 'virt', versions: ['2.0.0', '1.0.0'], dependents: ['a', 'd', 'e'], unchecked: ['e'], unmet: [{ name: 'b', constraint: '^3' }] }],
    total: 3,
  });
});

test('synthetic: a name provided without a version lists every consumer as unchecked', () => {
  const { via } = synthetic();
  assert.deepEqual(via.get('bare'), {
    // c depends on prov directly, not on bare: for bare it is a consumer of virt like the others
    groups: [{ name: 'virt', versions: [], dependents: ['a', 'b', 'c', 'd', 'e'], unchecked: ['a', 'b', 'c', 'd', 'e'], unmet: [] }],
    total: 5,
  });
});

test('synthetic: no consumer -> a group with empty lists; own name -> no group; no provides -> no entry', () => {
  const { via } = synthetic();
  assert.deepEqual(via.get('lonely'), { groups: [{ name: 'nobody', versions: ['1.0'], dependents: [], unchecked: [], unmet: [] }], total: 0 });
  assert.deepEqual(via.get('selfp'), { groups: [], total: 0 });
  assert.equal(via.has('plain'), false);
  assert.deepEqual([...via.keys()], ['bare', 'lonely', 'prov', 'selfp']);
});

test('synthetic: a crate depending on two provided names counts once in total', () => {
  const crates = buildCrates([
    man('two', '1.0.0', 'provides=["p1=1.0.0", "p2=1.0.0"]\n'),
    man('x', '1.0.0', '[[depends-on]]\np1="*"\np2="^1"\n'),
    man('y', '1.0.0', '[[depends-on]]\np2="1.0.0"\n'),
  ]);
  const v = buildViaProvides(crates, buildDependents(crates)).get('two')!;
  assert.deepEqual(v.groups.map((g) => [g.name, g.dependents]), [['p1', ['x']], ['p2', ['x', 'y']]]);
  assert.equal(v.total, 2);
});

test('synthetic: several unmet declarations (case() branches) are merged into one constraint; identical ones once', () => {
  const crates = buildCrates([
    man('prov', '1.0.0', 'provides=["virt=1.0.0"]\n'),
    man('two', '1.0.0', "[depends-on.'case(os)'.linux]\nvirt=\"^3\"\n[depends-on.'case(os)'.macos]\nvirt=\">=4 & <5\"\n"),
    man('same', '1.0.0', "[depends-on.'case(os)'.linux]\nvirt=\"^3\"\n[depends-on.'case(os)'.macos]\nvirt=\"^3\"\n"),
    man('mixed', '1.0.0', "[depends-on.'case(os)'.linux]\nvirt=\"^3\"\n[depends-on.'case(os)'.macos]\nvirt=\"(\"\n"), // unmet + unparsable
  ]);
  const g = buildViaProvides(crates, buildDependents(crates)).get('prov')!.groups[0]!;
  assert.deepEqual(g.unmet, [{ name: 'same', constraint: '^3' }, { name: 'two', constraint: '(^3) | (>=4 & <5)' }]);
  assert.deepEqual([g.dependents, g.unchecked], [['mixed'], ['mixed']], 'one unparsable branch: not provably unmet, listed unchecked');
});

test('viaProvidesFrom (crate-view viaProvidesOf): entry, no provides, own name only, and the exact error of a missing entry', () => {
  const entry = { groups: [{ name: 'gnat' }], total: 3 };
  assert.equal(viaProvidesFrom({ gnat_native: entry }, { name: 'gnat_native', provided: [{ name: 'gnat' }] }), entry);
  assert.deepEqual(viaProvidesFrom({}, { name: 'tzif', provided: [] }), { groups: [], total: 0 });
  assert.deepEqual(viaProvidesFrom(undefined, { name: 'tzif' }), { groups: [], total: 0 });
  assert.deepEqual(viaProvidesFrom({}, { name: 'selfp', provided: [{ name: 'selfp' }] }), { groups: [], total: 0 });
  assert.throws(() => viaProvidesFrom({ other: entry }, { name: 'gnat_native', provided: [{ name: 'gnat' }] }), {
    message: 'dependents.json has no via_provides entry for "gnat_native", which provides a name: the data step and the page disagree',
  });
});

// Real index (a690a2d, 2026-12-04): exact values. A newer index may change them: update the numbers, never the rule.
const realVia = () => buildViaProvides(real().crates, buildDependents(real().crates));

test('real: gnat_native provides gnat; 115 via provides, asis (=2019) apart, nothing dropped', () => {
  const v = realVia().get('gnat_native')!;
  assert.equal(v.groups.length, 1);
  const g = v.groups[0]!;
  assert.equal(g.name, 'gnat');
  assert.equal(g.versions.length, 18);
  assert.deepEqual([g.versions[0], g.versions.at(-1)], ['16.2.0-pre0', '10.3.1']);
  assert.equal(g.dependents.length, 115);
  assert.equal(v.total, 115);
  assert.deepEqual(g.unchecked, []);
  assert.deepEqual(g.unmet, [{ name: 'asis', constraint: '=2019' }]);
  assert.ok(g.dependents.includes('vss'), 'vss: gnat = ">=12 & <=2000"');
  // coap_spark depends on gnat_native by name (Direct) and not on gnat: absent here. No real crate is both (the synthetic test
  // 'already direct' covers the rule).
  assert.deepEqual(buildDependents(real().crates).get('gnat_native')!.direct, ['coap_spark']);
  assert.ok(!g.dependents.includes('coap_spark'));
  // every consumer of gnat (latest release) is either listed or apart (unmet): nothing is dropped
  const gnatUsers = real().crates.filter((c) => c.name !== 'gnat_native' && c.dependencies.some((d) => d.name === 'gnat')).map((c) => c.name).sort();
  assert.deepEqual([...g.dependents, ...g.unmet.map((u) => u.name)].sort(), gnatUsers);
});

test('real: gnat_external declares no gnat version: every consumer listed and unchecked', () => {
  const g = realVia().get('gnat_external')!.groups[0]!;
  assert.deepEqual([g.name, g.versions, g.unmet], ['gnat', [], []]);
  assert.equal(g.dependents.length, 116);
  assert.deepEqual(g.unchecked, g.dependents);
});

test('real: ppag provides gnoga_ppag that nobody uses; a0b timer: a crate per provided name; tzif and hal provide nothing', () => {
  const via = realVia();
  assert.deepEqual(via.get('ppag'), { groups: [{ name: 'gnoga_ppag', versions: ['2.2.3'], dependents: [], unchecked: [], unmet: [] }], total: 0 });
  assert.deepEqual(via.get('a0b_armv7m_systick_clock_timer')!.groups.map((g) => [g.name, g.versions, g.dependents.length]), [
    ['a0b_time_platform', ['0.1.0'], 1], ['a0b_timer_platform', ['0.1.0'], 1],
  ]);
  assert.equal(via.has('tzif'), false);
  assert.equal(via.has('hal'), false);
  assert.deepEqual([...via.keys()].length, 17);
});

const git = { commit: 'a'.repeat(40), committed_at: '2026-12-04T01:13:55Z', branch: 'stable-1.4.0' };
test('dependents.json: via_provides keys are additive, deterministic and equal buildViaProvides', () => {
  const a = buildOutputs(real().crates, git).api.get('dependents.json')!;
  assert.equal(a, buildOutputs(real().crates, git).api.get('dependents.json'));
  const j = JSON.parse(a);
  assert.deepEqual(Object.keys(j), ['schema_version', 'method', 'crates', 'via_provides_method', 'via_provides']);
  assert.equal(j.via_provides_method, VIA_PROVIDES_METHOD);
  assert.deepEqual(j.via_provides, Object.fromEntries(realVia()));
});

// F6-3 non-regression: the existing counts stay the DIRECT dependents. Values recorded on themes/base (f4a0617) with the same index.
test('non-regression: Used by (tzif, hal), search `used`, home Most used are the direct counts of themes/base', () => {
  const out = buildOutputs(real().crates, git);
  const dep = JSON.parse(out.api.get('dependents.json')!).crates;
  assert.equal(dep.tzif.direct.length, 1);
  assert.equal(dep.hal.direct.length, 30);
  assert.equal(dep.gnat_native.direct.length, 1, 'gnat_native: Used by stays 1, the 115 via gnat are apart');
  const home = homeFacts(real().crates, git, []);
  assert.deepEqual(home.most_used_crates.map((c) => [c.name, c.dependents]), [
    ['gnat_arm_elf', 38], ['gnatcoll', 31], ['hal', 30], ['matreshka_league', 27], ['utilada', 24], ['rp2040_hal', 19], ['a0b_base', 17], ['pico_bsp', 17],
  ]);
  const ms = JSON.parse(out.api.get('search-minisearch.json')!);
  const stored = ms.storedFields as Record<string, { used?: number; name?: string }>;
  const usedOf = (n: string) => Object.values(stored).find((s) => s.name === n)?.used;
  assert.deepEqual([usedOf('tzif'), usedOf('hal'), usedOf('gnat_native')], [1, 30, 1]);
});

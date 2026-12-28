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
import { depsOf, rawCrates } from '../support/live-index.mts';
import { sortVersionsDesc } from '../../scripts/lib/semver.mts';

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

// The live index: every provider of the index FILES, checked against an oracle read from the files themselves (the provided names
// and versions of every release, the consumers' depends-on constraints of their latest manifest, checked with satisfies). No crate,
// count or version of the live index is pinned (the old tests froze a690a2d's gnat_native / gnat_external / ppag / a0b figures),
// and which crates must have an entry comes from the files, so a lost entry or group fails.
const realVia = () => buildViaProvides(real().crates, buildDependents(real().crates));
const files = rawCrates(real().manifests);
const latestDeps = new Map(files.map((r) => [r.name, r.versions.length > 0 ? depsOf(r.data) : []] as const));
/** name -> versions it is provided at, per provider, from every manifest of the files (release provides + external provides). */
const providedFromFiles = () => {
  const out = new Map<string, Map<string, Set<string>>>();
  for (const m of real().manifests) {
    const raw = m.external ? (Array.isArray(m.data.external) ? m.data.external : []).flatMap((e: any) => providedPairs(e?.provides)) : providedPairs(m.data.provides);
    for (const [name, version] of raw) {
      const p = out.get(m.crate) ?? new Map<string, Set<string>>();
      const s = p.get(name) ?? new Set<string>();
      if (version) s.add(version);
      p.set(name, s);
      out.set(m.crate, p);
    }
  }
  return out;
};

test('real: the via-provides entries are exactly the providers of the index files, each group the oracle of the files', () => {
  const via = realVia();
  const provided = providedFromFiles();
  assert.deepEqual([...via.keys()].sort(), [...provided.keys()].sort(), 'an entry per crate whose manifests provide a name');
  for (const [p, names] of provided) {
    const v = via.get(p)!;
    const own = [...names.keys()].filter((n) => n !== p).sort();
    assert.deepEqual(v.groups.map((g) => g.name).sort(), own, `${p}: a group per provided name other than its own`);
    const directOfP = new Set(files.filter((r) => r.name !== p && latestDeps.get(r.name)!.some(([n]) => n === p)).map((r) => r.name));
    for (const g of v.groups) {
      assert.deepEqual(g.versions, sortVersionsDesc([...names.get(g.name)!]), `${p}/${g.name}: provided versions, newest first`);
      const consumers = files.filter((r) => r.name !== p && !directOfP.has(r.name) && latestDeps.get(r.name)!.some(([n]) => n === g.name)).map((r) => r.name).sort();
      assert.deepEqual([...g.dependents, ...g.unmet.map((u) => u.name)].sort(), consumers, `${p}/${g.name}: every consumer listed or apart, nothing dropped`);
      assert.equal(g.dependents.length + g.unmet.length, consumers.length, `${p}/${g.name}: listed and apart are disjoint`);
      assert.ok(g.unchecked.every((n) => g.dependents.includes(n)), `${p}/${g.name}: unchecked are listed`);
      if (g.versions.length === 0) assert.deepEqual([g.unchecked, g.unmet], [g.dependents, []], `${p}/${g.name}: no version declared, so every consumer is listed unchecked`);
      const cons = (n: string) => latestDeps.get(n)!.filter(([d]) => d === g.name).map(([, c]) => c);
      for (const u of g.unmet) for (const c of cons(u.name)) assert.ok(g.versions.every((ver) => satisfies(ver, c) === false), `${p}/${g.name}: ${u.name} "${c}" is met by no provided version`);
      for (const d of g.dependents.filter((n) => !g.unchecked.includes(n))) assert.ok(cons(d).some((c) => g.versions.some((ver) => satisfies(ver, c) === true)), `${p}/${g.name}: ${d} is met`);
    }
    assert.equal(v.total, new Set(v.groups.flatMap((g) => g.dependents)).size, `${p}: total = distinct listed dependents`);
  }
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

// F6-3 non-regression: the existing counts stay the DIRECT dependents (by name, latest release), for EVERY crate, the oracle read
// from the index files (the old test pinned tzif / hal / gnat_native and the home list of one index).
test('non-regression: Used by, search `used` and home Most used are the direct counts, for every crate of the index files', () => {
  const out = buildOutputs(real().crates, git);
  const dep = JSON.parse(out.api.get('dependents.json')!).crates as Record<string, { direct: string[] }>;
  const directFiles = (x: string) => files.filter((r) => r.name !== x && latestDeps.get(r.name)!.some(([n]) => n === x)).map((r) => r.name).sort();
  assert.deepEqual(Object.keys(dep).sort(), files.map((r) => r.name));
  for (const r of files) assert.deepEqual([...dep[r.name]!.direct].sort(), directFiles(r.name), `${r.name}: Used by = direct dependents (via provides apart)`);
  const ms = JSON.parse(out.api.get('search-minisearch.json')!);
  const stored = Object.values(ms.storedFields as Record<string, { used?: number; name?: string }>);
  assert.equal(stored.length, files.length);
  for (const s of stored) assert.equal(s.used, directFiles(s.name!).length, `${s.name}: search used`);
  const home = homeFacts(real().crates, git, []);
  const most = home.most_used_crates.map((c) => [c.name, c.dependents] as const);
  for (const [n, d] of most) assert.equal(d, directFiles(n).length, `home: ${n}`);
  for (let i = 1; i < most.length; i++) assert.ok(most[i - 1]![1] >= most[i]![1], 'home: most used first');
  const shown = new Set(most.map(([n]) => n));
  const floor = most.at(-1)?.[1] ?? 0;
  for (const r of files) if (!shown.has(r.name)) assert.ok(directFiles(r.name).length <= floor || most.length === 0, `home: ${r.name} is not more used than the list`);
  if (files.some((r) => directFiles(r.name).length > 0)) assert.ok(most.length > 0, 'home: a crate of the files has dependents, so the list is not empty');
});

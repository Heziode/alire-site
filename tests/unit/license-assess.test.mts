// Lot L5: level 1 (copyleft alerts) and level 2 (OSADL verdicts) on small synthetic graphs, and the three calculations of the study
// (etude-licences-2026-12-17.md, "Trois calculs manuels"). The matrix is a mini export with the same shape as data/osadl/matrix.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { licenseTree, type GraphEdge, type LicenseGraph } from '../../scripts/lib/license-tree.mts';
import { assessTree, indexOsadl, isToolCrate, type OsadlExport } from '../../scripts/lib/license-assess.mts';

/** rows: distribution -> { incoming: OSADL value }. */
function matrixOf(rows: Record<string, Record<string, string>>, timestamp = '2026-10-22T15:26:00+0000') {
  const x: OsadlExport = {
    timestamp,
    licenses: Object.entries(rows).map(([name, cols]) => ({
      name,
      compatibilities: Object.entries(cols).map(([n, c]) => ({ name: n, compatibility: c, explanation: `explained ${c}` })),
    })),
  };
  return indexOsadl(x);
}
const M = matrixOf({
  MIT: { MIT: 'Same', 'GPL-3.0-or-later': 'No', 'GPL-3.0-only': 'No', 'GPL-2.0-only WITH Classpath-exception-2.0': 'No', 'Apache-2.0': 'Yes', 'Check dependency': 'Check dependency' },
  'GPL-3.0-or-later': { MIT: 'Yes', 'GPL-3.0-or-later': 'Same' },
  ISC: { ISC: 'Same', 'GPL-3.0-only': 'No', MIT: 'Yes' },
  // no row for 'Apache-1.0': a distribution outside the matrix is unknown
});

type Dep = { name: string; condition?: GraphEdge['condition'] };
/** A synthetic graph: `crate@version` -> its licenses and dependencies (each dependency is a release `name@version`). */
function graphOf(rels: Record<string, { licenses: string[]; deps?: Dep[] }>): LicenseGraph {
  const releases: LicenseGraph['releases'] = {};
  for (const [key, r] of Object.entries(rels)) {
    releases[key] = {
      licenses: r.licenses,
      deps: (r.deps ?? []).map((d): GraphEdge => {
        const [crate, version] = d.name.split('@') as [string, string];
        return { name: crate, constraint: '*', condition: d.condition ?? [], target: { kind: 'release', crate, version } };
      }),
    };
  }
  return { releases, externals: [] };
}
const assess = (g: LicenseGraph, key: string) => {
  const [crate, version] = key.split('@') as [string, string];
  return assessTree(licenseTree(g, crate, version), M);
};

test('study calculation: [MIT][GPL-3.0-or-later] = No gives an incompatible release and a level 1 alert', () => {
  const g = graphOf({ 'app@1.0.0': { licenses: ['MIT'], deps: [{ name: 'gpllib@1.0.0' }] }, 'gpllib@1.0.0': { licenses: ['GPL-3.0-or-later'] } });
  const a = assess(g, 'app@1.0.0').release;
  assert.equal(a.level2.verdict, 'incompatible');
  assert.deepEqual(a.level2.refusals.map((r) => `${r.crate}@${r.version}/${r.distribution}`), ['gpllib@1.0.0/MIT']);
  assert.equal(a.level1.status, 'alert');
  assert.deepEqual(a.level1.alerts.map((x) => x.path.map((h) => h.crate)), [['app', 'gpllib']]);
  assert.equal(a.exportDate, '2026-10-22');
});

test('study calculation: [GPL-3.0-or-later][MIT] = Yes gives a compatible release and no alert under a non-permissive root', () => {
  const g = graphOf({ 'app@1.0.0': { licenses: ['GPL-3.0-or-later'], deps: [{ name: 'mitlib@1.0.0' }] }, 'mitlib@1.0.0': { licenses: ['MIT'] } });
  const a = assess(g, 'app@1.0.0').release;
  assert.equal(a.level2.verdict, 'compatible');
  assert.equal(a.level1.status, 'not-applicable');
  assert.deepEqual(a.level1.alerts, []);
});

test('study calculation: [ISC][GPL-3.0-only] = No gives an alert and an incompatible release', () => {
  const g = graphOf({ 'ashell@3.0.0': { licenses: ['ISC'], deps: [{ name: 'florist_blady@6.1.0' }] }, 'florist_blady@6.1.0': { licenses: ['GPL-3.0-only'] } });
  const a = assess(g, 'ashell@3.0.0').release;
  assert.equal(a.level2.verdict, 'incompatible');
  assert.equal(a.level1.status, 'alert');
  assert.equal(a.level1.alerts[0]!.crate, 'florist_blady');
});

test('study calculation: MIT-only chain (Same and Yes) is compatible with no alert', () => {
  const g = graphOf({ 'mathpaqs@1.0.0': { licenses: ['MIT'], deps: [{ name: 'apdf@9.0.0' }] }, 'apdf@9.0.0': { licenses: ['MIT'], deps: [{ name: 'gid@14.0.0' }] }, 'gid@14.0.0': { licenses: ['MIT'] } });
  const a = assess(g, 'mathpaqs@1.0.0').release;
  assert.equal(a.level2.verdict, 'compatible');
  assert.equal(a.level1.status, 'none');
});

test('a root without license has no level 1 check and its level 2 is check', () => {
  const g = graphOf({ 'hangman@1.0.0': { licenses: [] } });
  const a = assess(g, 'hangman@1.0.0').release;
  assert.equal(a.level1.status, 'unknown');
  assert.equal(a.level2.verdict, 'check');
  assert.equal(a.level2.refusals.length, 0);
});

test('OR at the root: one distribution option that every component passes makes the release compatible', () => {
  // MIT OR GPL-3.0-or-later with a GPL dependency: MIT refuses it (No), GPL passes it (Same): compatible under GPL.
  const g = graphOf({ 'app@1.0.0': { licenses: ['MIT OR GPL-3.0-or-later'], deps: [{ name: 'gpllib@1.0.0' }] }, 'gpllib@1.0.0': { licenses: ['GPL-3.0-or-later'] } });
  const a = assess(g, 'app@1.0.0').release;
  assert.deepEqual(a.distributions, ['MIT', 'GPL-3.0-or-later']);
  assert.equal(a.level2.verdict, 'compatible');
  assert.deepEqual(a.level2.refusals, []); // refusals are reported only for an incompatible release
  const t = licenseTree(g, 'app', '1.0.0');
  const child = assessTree(t, M).nodes.get(t.root.children[0]!.id)!;
  assert.deepEqual(child.byDistribution.map((b) => [b.distribution, b.verdict]), [['MIT', 'no'], ['GPL-3.0-or-later', 'yes']]);
  // The MIT branch is permissive: the GPL component is still an alert (a permissive choice exists).
  assert.equal(a.level1.status, 'alert');
});

test('OR at the root with no passing option: check when an option is unknown, incompatible when every option refuses', () => {
  // ISC OR Apache-1.0 (no row for Apache-1.0) with a GPL-3.0-only dependency: ISC refuses, Apache-1.0 is unknown: check.
  const g = graphOf({ 'app@1.0.0': { licenses: ['ISC OR Apache-1.0'], deps: [{ name: 'florist_blady@6.1.0' }] }, 'florist_blady@6.1.0': { licenses: ['GPL-3.0-only'] } });
  assert.equal(assess(g, 'app@1.0.0').release.level2.verdict, 'check');
  // MIT OR ISC with the same dependency: both options refuse it.
  const h = graphOf({ 'app@1.0.0': { licenses: ['MIT OR ISC'], deps: [{ name: 'florist_blady@6.1.0' }] }, 'florist_blady@6.1.0': { licenses: ['GPL-3.0-only'] } });
  assert.equal(assess(h, 'app@1.0.0').release.level2.verdict, 'incompatible');
});

test('OR in a dependency: one branch that avoids the copyleft is not an alert and is a yes', () => {
  const g = graphOf({ 'app@1.0.0': { licenses: ['MIT'], deps: [{ name: 'dual@1.0.0' }] }, 'dual@1.0.0': { licenses: ['GPL-3.0-or-later OR MIT'] } });
  const a = assess(g, 'app@1.0.0').release;
  assert.equal(a.level1.status, 'none');
  assert.equal(a.level2.verdict, 'compatible');
});

test('OR in a dependency where every branch is strong copyleft is an alert', () => {
  const g = graphOf({ 'app@1.0.0': { licenses: ['MIT'], deps: [{ name: 'dual@1.0.0' }] }, 'dual@1.0.0': { licenses: ['GPL-3.0-or-later OR GPL-3.0-only'] } });
  assert.equal(assess(g, 'app@1.0.0').release.level1.status, 'alert');
});

test('WITH exception: a weak condition, not an alert; the matrix cell of the pair decides level 2', () => {
  const g = graphOf({ 'app@1.0.0': { licenses: ['MIT'], deps: [{ name: 'rt@1.0.0' }] }, 'rt@1.0.0': { licenses: ['GPL-2.0-only WITH Classpath-exception-2.0'] } });
  const a = assess(g, 'app@1.0.0').release;
  assert.equal(a.level1.status, 'conditions');
  assert.equal(a.level1.alerts.length, 0);
  assert.equal(a.level1.conditions[0]!.crate, 'rt');
  assert.equal(a.level2.verdict, 'incompatible');
});

test('weak copyleft (LGPL) under a permissive root is a condition, not an alert', () => {
  const g = graphOf({ 'app@1.0.0': { licenses: ['MIT'], deps: [{ name: 'lib@1.0.0' }] }, 'lib@1.0.0': { licenses: ['LGPL-3.0-only'] } });
  assert.equal(assess(g, 'app@1.0.0').release.level1.status, 'conditions');
});

test('tool crates are excluded from both levels and listed', () => {
  assert.ok(isToolCrate('gnat'));
  assert.ok(isToolCrate('gnat_aarch64_elf'), 'a GNAT cross toolchain is a tool');
  assert.ok(!isToolCrate('gnatcoll'), 'a GNAT library is not a tool');
  assert.ok(!isToolCrate('gnat_util'), 'an unlisted gnat_ name is not a tool');
  const g = graphOf({ 'app@1.0.0': { licenses: ['MIT'], deps: [{ name: 'gprbuild@1.0.0' }] }, 'gprbuild@1.0.0': { licenses: ['GPL-3.0-or-later'] } });
  const a = assess(g, 'app@1.0.0').release;
  assert.equal(a.level1.status, 'none');
  assert.equal(a.level2.verdict, 'compatible');
  assert.deepEqual(a.tools, ['gprbuild']);
});

test('a root that is not a single SPDX identifier has no distribution option: check', () => {
  const g = graphOf({ 'app@1.0.0': { licenses: ['Some custom text'], deps: [] } });
  const a = assess(g, 'app@1.0.0').release;
  assert.deepEqual(a.distributions, []);
  assert.equal(a.level2.verdict, 'check');
  assert.equal(a.level1.status, 'unknown');
});

test('a LicenseRef component is unknown (no reviewed rule): check, not compatible', () => {
  const g = graphOf({ 'app@1.0.0': { licenses: ['MIT'], deps: [{ name: 'own@1.0.0' }] }, 'own@1.0.0': { licenses: ['LicenseRef-acme'] } });
  const a = assess(g, 'app@1.0.0').release;
  assert.equal(a.level2.verdict, 'check');
  assert.equal(a.level1.status, 'none');
});

test('a case() dependency is still judged (a conditional branch is a component of the tree)', () => {
  const g = graphOf({ 'app@1.0.0': { licenses: ['MIT'], deps: [{ name: 'win@1.0.0', condition: [{ on: 'os', is: 'windows' }] }] }, 'win@1.0.0': { licenses: ['GPL-3.0-only'] } });
  const a = assess(g, 'app@1.0.0').release;
  assert.equal(a.level2.verdict, 'incompatible');
  assert.equal(a.level1.status, 'alert');
});

test('per-node results: the verdict cell and its explanation, and the alert on the node itself', () => {
  const g = graphOf({ 'app@1.0.0': { licenses: ['MIT'], deps: [{ name: 'gpllib@1.0.0' }] }, 'gpllib@1.0.0': { licenses: ['GPL-3.0-or-later'] } });
  const t = licenseTree(g, 'app', '1.0.0');
  const r = assessTree(t, M);
  const child = t.root.children[0]!;
  const n = r.nodes.get(child.id)!;
  assert.equal(n.level1, 'alert');
  assert.equal(n.byDistribution[0]!.verdict, 'no');
  assert.deepEqual(n.byDistribution[0]!.cells, [{ term: 'GPL-3.0-or-later', compatibility: 'No', explanation: 'explained No' }]);
  assert.equal(r.nodes.get(t.root.id)!.level1, null);
});

test('F1: an OR with one compatible branch and a LicenseRef branch is compatible; the LicenseRef leaf alone is the unknown', () => {
  const g = graphOf({ 'app@1.0.0': { licenses: ['MIT'], deps: [{ name: 'dual@1.0.0' }] }, 'dual@1.0.0': { licenses: ['MIT OR LicenseRef-Custom'] } });
  assert.equal(assess(g, 'app@1.0.0').release.level2.verdict, 'compatible');
  const h = graphOf({ 'app@1.0.0': { licenses: ['MIT'], deps: [{ name: 'both@1.0.0' }] }, 'both@1.0.0': { licenses: ['MIT AND LicenseRef-Custom'] } });
  assert.equal(assess(h, 'app@1.0.0').release.level2.verdict, 'check');
});

// F2: a virtual crate's alternative is judged with its incorporated subtree (its transitive dependencies), then the best alternative wins.
function virtualGraph(providers: string[]): LicenseGraph {
  const rel = (k: string) => { const [crate, version] = k.split('@') as [string, string]; return { kind: 'release' as const, crate, version }; };
  return {
    releases: {
      'app@1.0.0': { licenses: ['MIT'], deps: [{ name: 'vname', constraint: '*', condition: [], target: { kind: 'virtual', providers: providers.map(rel).sort((a, b) => (a.crate < b.crate ? -1 : 1)) } }] },
      'alta@1.0.0': { licenses: ['MIT'], deps: [{ name: 'gpl', constraint: '*', condition: [], target: rel('gpl@1.0.0') }] },
      'altb@1.0.0': { licenses: ['MIT'], deps: [] },
      'gpl@1.0.0': { licenses: ['GPL-3.0-only'], deps: [] },
    },
    externals: [],
  };
}
test('F2: a virtual alternative whose transitive dependency is incompatible is not compatible', () => {
  const a = assessTree(licenseTree(virtualGraph(['alta@1.0.0']), 'app', '1.0.0'), M).release;
  assert.equal(a.level2.verdict, 'incompatible');
  assert.deepEqual(a.level2.refusals.map((r) => r.crate), ['vname']); // the virtual node is the refused component (its alternatives are judged inside)
});
test('F2: a virtual with a clean alternative is compatible (the best alternative wins)', () => {
  const a = assessTree(licenseTree(virtualGraph(['alta@1.0.0', 'altb@1.0.0']), 'app', '1.0.0'), M).release;
  assert.equal(a.level2.verdict, 'compatible');
});

test('an absent matrix row is unknown with no explanation, so the release is check', () => {
  const g = graphOf({ 'app@1.0.0': { licenses: ['Apache-1.0'], deps: [{ name: 'mit@1.0.0' }] }, 'mit@1.0.0': { licenses: ['MIT'] } });
  const a = assess(g, 'app@1.0.0').release;
  assert.equal(a.level2.verdict, 'check');
});

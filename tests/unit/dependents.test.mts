import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { computeDependents, buildDependents, DEPENDENTS_METHOD } from '../../scripts/lib/dependents.mts';
import { buildCrates } from '../../scripts/lib/model.mts';
import { parseManifest } from '../../scripts/lib/manifest.mts';
import { buildOutputs } from '../../scripts/lib/emit.mts';
import { real, cloneDir } from './helpers.mts';

const g = (o: Record<string, string[]>) => new Map(Object.entries(o));
const view = (m: ReturnType<typeof computeDependents>) => Object.fromEntries([...m].map(([k, v]) => [k, [v.direct, v.transitive]]));

test('chain a -> b -> c (a depends on b, b on c)', () => {
  assert.deepEqual(view(computeDependents(g({ a: ['b'], b: ['c'], c: [] }))), {
    a: [[], []], b: [['a'], ['a']], c: [['b'], ['a', 'b']],
  });
});
test('diamond: counted once, sorted', () => {
  assert.deepEqual(view(computeDependents(g({ top: ['l', 'r'], r: ['base'], l: ['base'], base: [] }))), {
    base: [['l', 'r'], ['l', 'r', 'top']], l: [['top'], ['top']], r: [['top'], ['top']], top: [[], []],
  });
});
test('cycle a <-> b, c -> a: terminates, never lists a crate under itself', () => {
  assert.deepEqual(view(computeDependents(g({ a: ['b'], b: ['a'], c: ['a'] }))), {
    a: [['b', 'c'], ['b', 'c']], b: [['a'], ['a', 'c']], c: [[], []],
  });
});
test('self-dependency is ignored', () => {
  assert.deepEqual(view(computeDependents(g({ a: ['a'], b: ['a'] }))), { a: [['b'], ['b']], b: [[], []] });
});
test('dependency on an unknown name (removed or virtual crate): no entry, no edge, no crash', () => {
  const m = computeDependents(g({ a: ['gone', 'b'], b: [] }));
  assert.deepEqual([...m.keys()], ['a', 'b']);
  assert.deepEqual(view(m), { a: [[], []], b: [['a'], ['a']] });
});
test('crate with no dependents', () => {
  assert.deepEqual(computeDependents(g({ lone: [] })).get('lone'), { direct: [], transitive: [] });
});

const man = (n: string, v: string, body: string) => parseManifest(`${n}-${v}`, n, v, `name="${n}"\nversion="${v}"\n${body}`);
test('from manifests: latest release only, any version constraint, every case() branch, removed dep', () => {
  const crates = buildCrates([
    man('lib', '2.0.0', ''),
    man('lib', '1.0.0', ''),
    man('old', '1.0.0', '[[depends-on]]\nlib="^1.0"\n'),
    man('new', '1.0.0', '[[depends-on]]\nlib="^2.0"\n'),
    // older release depended on lib, latest does not: not a dependent
    man('dropped', '2.0.0', ''),
    man('dropped', '1.0.0', '[[depends-on]]\nlib="*"\n'),
    // conditional on a branch: counted
    man('cond', '1.0.0', '[depends-on.\'case(os)\'.macos]\nlib="*"\n'),
    // dependency on a name that is not in the index
    man('orphan', '1.0.0', '[[depends-on]]\nremoved_crate="*"\n'),
    man('self', '1.0.0', '[[depends-on]]\nself="*"\n'),
    man('top', '1.0.0', '[[depends-on]]\nnew="*"\n'),
  ]);
  const m = buildDependents(crates);
  assert.deepEqual(m.get('lib'), { direct: ['cond', 'new', 'old'], transitive: ['cond', 'new', 'old', 'top'] });
  assert.deepEqual(m.get('dropped'), { direct: [], transitive: [] });
  assert.ok(!m.has('removed_crate'));
  assert.deepEqual(m.get('self'), { direct: [], transitive: [] });
});

test('dependents.json: deterministic, shape, method sentence, every live crate present', () => {
  const git = { commit: 'a'.repeat(40), committed_at: '2026-12-04T01:13:55Z', branch: 'stable-1.4.0' };
  const a = buildOutputs(real().crates, git).api.get('dependents.json')!;
  assert.equal(a, buildOutputs(real().crates, git).api.get('dependents.json'));
  assert.ok(a.endsWith('}\n') && !a.includes('\n  '));
  const j = JSON.parse(a);
  assert.deepEqual(Object.keys(j), ['schema_version', 'method', 'crates']);
  assert.equal(j.method, DEPENDENTS_METHOD);
  assert.deepEqual(Object.keys(j.crates), real().crates.map((c) => c.name));
  for (const [n, d] of Object.entries<any>(j.crates)) {
    assert.deepEqual(Object.keys(d), ['direct', 'transitive']);
    assert.ok(d.direct.every((x: string) => d.transitive.includes(x)), n);
    assert.ok(!d.transitive.includes(n), n);
  }
});

// Real-index spot check. Numbers obtained by running buildDependents(buildCrates(readIndex(<clone>/index))) on the clone
// at the pinned commit (this test prints the commit it ran against on failure); they are exact for that commit only.
// When the clone moves, refresh the numbers from a fresh run and update PINNED.
const PINNED = 'a690a2df10ef1a5bd8bc613eeb768e65873bac97';
test('real index spot check (gnatcoll 31/59, hal 30/61, xmlada 13/63, aaa 10/11, ada_caser 0/0)', () => {
  const head = execFileSync('git', ['-C', cloneDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  assert.equal(head, PINNED, `index clone moved to ${head}: recompute the spot-check numbers and update PINNED`);
  const m = buildDependents(real().crates);
  const n = (c: string) => [m.get(c)!.direct.length, m.get(c)!.transitive.length];
  assert.deepEqual(n('gnatcoll'), [31, 59]);
  assert.deepEqual(n('hal'), [30, 61]);
  assert.deepEqual(n('xmlada'), [13, 63]);
  assert.deepEqual(n('aaa'), [10, 11]);
  assert.deepEqual(n('ada_caser'), [0, 0]);
  assert.ok(m.get('gnatcoll')!.direct.includes('ada_caser'));
});

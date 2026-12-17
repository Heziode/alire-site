import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson, diffDependencies, diffManifests, isEmptyDiff } from '../../scripts/lib/manifest-diff.mts';

const base = { name: 'x', version: '1.0.0', description: 'A', licenses: 'MIT', tags: ['a', 'b'], 'depends-on': { gnat: '>=11', libfoo: '^1.0' } };

test('canonicalJson ignores key order, keeps array order', () => {
  assert.equal(canonicalJson({ b: 1, a: { d: [2, 1], c: null } }), '{"a":{"c":null,"d":[2,1]},"b":1}');
  assert.equal(canonicalJson({ a: 1, b: 2 }), canonicalJson({ b: 2, a: 1 }));
  assert.notEqual(canonicalJson([1, 2]), canonicalJson([2, 1]));
});

test('identical manifests (version aside) -> empty diff', () => {
  const d = diffManifests(base, { ...base, version: '1.0.1' });
  assert.deepEqual(d, { added: [], removed: [], changed: [], values: { from: {}, to: {} }, dependencies: { added: [], removed: [], changed: [] } });
  assert.equal(isEmptyDiff(d), true);
});

test('added / removed / changed keys, exact output, code-point order', () => {
  const cur = { ...base, version: '1.1.0', description: 'B', tags: ['a', 'b', 'c'], website: 'https://x.example', 'long-description': 'L' } as Record<string, unknown>;
  delete cur.licenses;
  const d = diffManifests({ ...base, 'project-files': ['x.gpr'] }, cur);
  assert.deepEqual(d, {
    added: ['long-description', 'website'],
    removed: ['licenses', 'project-files'],
    changed: [{ key: 'description', from: 'A', to: 'B' }, { key: 'tags', from: ['a', 'b'], to: ['a', 'b', 'c'] }],
    // F5: the values of the keys that appear / disappear, so the page can show them
    values: { from: { licenses: 'MIT', 'project-files': ['x.gpr'] }, to: { 'long-description': 'L', website: 'https://x.example' } },
    dependencies: { added: [], removed: [], changed: [] },
  });
  assert.equal(isEmptyDiff(d), false);
});

test('key order inside objects does not count as a change; array order does', () => {
  const a = { ...base, origin: { url: 'u', commit: 'c' } };
  assert.deepEqual(diffManifests(a, { ...a, origin: { commit: 'c', url: 'u' } }).changed, []);
  assert.equal(diffManifests({ ...base, tags: ['a', 'b'] }, { ...base, tags: ['b', 'a'] }).changed.length, 1);
});

test('dependency changes: added, removed, constraint changed (exact)', () => {
  const d = diffManifests(base, { ...base, version: '2.0.0', 'depends-on': { gnat: '>=12', libbar: '*' } });
  assert.deepEqual(d.dependencies, {
    added: [{ name: 'libbar', version: '*' }],
    removed: [{ name: 'libfoo', version: '^1.0' }],
    changed: [{ name: 'gnat', condition: [], from: '>=11', to: '>=12' }],
  });
  assert.deepEqual(d.changed, [], 'depends-on is reported only in dependencies');
  assert.deepEqual(d.added, []);
});

test('a manifest that gains or loses depends-on entirely', () => {
  const none = { name: 'x', version: '1.0.0' };
  assert.deepEqual(diffManifests(none, base).dependencies.added.map((d) => d.name), ['gnat', 'libfoo']);
  assert.deepEqual(diffManifests(base, none).dependencies.removed.map((d) => d.name), ['gnat', 'libfoo']);
  assert.equal(isEmptyDiff(diffManifests(none, { ...none, version: '1.0.1' })), true);
});

test('conditional dependencies: same name under another condition is a different entry', () => {
  const prev = [{ libc: '*' }];
  const cur = [{ libc: '*', 'case(os)': { linux: { libudev: '^1' } } }];
  const d = diffDependencies(prev, cur);
  assert.deepEqual(d.added, [{ name: 'libudev', version: '^1', condition: [{ on: 'os', is: 'linux' }] }]);
  assert.deepEqual(d.removed, []);
  assert.deepEqual(d.changed, []);
  const e = diffDependencies(cur, [{ libc: '*', 'case(os)': { linux: { libudev: '^2' } } }]);
  assert.deepEqual(e.changed, [{ name: 'libudev', condition: [{ on: 'os', is: 'linux' }], from: '^1', to: '^2' }]);
});

test('non-string constraint (raw) changing keeps both values, canonical (sorted keys), exact', () => {
  const d = diffDependencies({ foo: { z: 1, a: [2] } }, { foo: { z: 2, a: [2], b: 'x' } });
  assert.deepEqual(d.changed, [{ name: 'foo', condition: [], from: '{"a":[2],"z":1}', to: '{"a":[2],"b":"x","z":2}' }]);
  // same raw value, other key order: no change
  assert.deepEqual(diffDependencies({ foo: { z: 1, a: 2 } }, { foo: { a: 2, z: 1 } }).changed, []);
  // string -> raw
  assert.deepEqual(diffDependencies({ foo: '^1' }, { foo: { x: 1 } }).changed, [{ name: 'foo', condition: [], from: '^1', to: '{"x":1}' }]);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { badgeJson } from '../../scripts/lib/badge.mts';
import { buildOutputs } from '../../scripts/lib/emit.mts';
import { real, root } from './helpers.mts';

const git = { commit: 'a'.repeat(40), committed_at: '2026-12-04T01:13:55Z', branch: 'stable-1.4.0' };

test('badges are byte-identical to captured live fixtures', () => {
  const out = buildOutputs(real().crates, git);
  for (const n of ['hal', 'aunit', 'gnatcoll', 'libhello', 'curl']) {
    const fx = readFileSync(join(root, 'tests/fixtures/badges', `${n}.json`));
    assert.ok(Buffer.from(out.badges.get(`${n}.json`)!).equals(fx), n);
  }
  assert.ok(Buffer.from(badgeJson('hal', '1.0.0')).equals(readFileSync(join(root, 'tests/fixtures/badges/hal.json'))));
});
test('index.json: deterministic, minified, trailing newline, stable shape', () => {
  const a = buildOutputs(real().crates, git).api.get('index.json')!;
  const b = buildOutputs(real().crates, git).api.get('index.json')!;
  assert.equal(a, b);
  assert.ok(a.endsWith('}\n') && !a.includes('\n  '));
  const j = JSON.parse(a);
  assert.deepEqual(Object.keys(j), ['schema_version', 'generated_at', 'index_commit', 'index_branch', 'crate_count', 'crates']);
  assert.equal(j.generated_at, git.committed_at);
  assert.equal(j.crate_count, j.crates.length);
  assert.deepEqual(Object.keys(j.crates[0]), ['name', 'version', 'description', 'tags', 'logins']);
});
test('tags, stats, search-index shapes', () => {
  const o = buildOutputs(real().crates, git);
  const tags = JSON.parse(o.api.get('tags.json')!);
  const keys = Object.keys(tags);
  // integer-like tag keys are ordered first by JS objects; the rest must be code-point sorted
  const rest = keys.filter((k) => !/^(0|[1-9]\d*)$/.test(k));
  assert.deepEqual(rest, [...rest].sort());
  const stats = JSON.parse(o.api.get('stats.json')!);
  assert.deepEqual(Object.keys(stats), ['schema_version', 'crates', 'releases', 'maintainers', 'tags']);
  assert.equal(stats.tags, keys.length);
  const si = JSON.parse(o.api.get('search-index.json')!);
  assert.deepEqual(Object.keys(si.docs[0]), ['id', 'name', 'description', 'tags', 'logins', 'version']);
});

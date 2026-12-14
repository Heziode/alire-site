// CDC A8 / A15 (MAJ 2026-12-14): the split of the releases into new crates and updates (src/lib/home-updates.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitReleases, type ReleaseLite } from '../../src/lib/home-updates.ts';

const r = (crate: string, version: string, date: string | null, extra: Partial<ReleaseLite> = {}): ReleaseLite => ({ crate, version, date, ...extra });

test('a crate first release is a new crate; any later release of that crate is an update', () => {
  const { newCrates, updates } = splitReleases([
    r('alpha', '1.0.0', '2026-01-10'),
    r('alpha', '1.1.0', '2026-03-01'),
    r('beta', '0.1.0', '2026-02-01'),
  ]);
  assert.deepEqual(newCrates, [
    { name: 'beta', version: '0.1.0', date: '2026-02-01' },
    { name: 'alpha', version: '1.0.0', date: '2026-01-10' },
  ]);
  assert.deepEqual(updates, [{ name: 'alpha', version: '1.1.0', date: '2026-03-01' }]);
});

test('the first release is the earliest one, whatever the input order', () => {
  const { newCrates, updates } = splitReleases([r('alpha', '2.0.0', '2026-05-01'), r('alpha', '1.0.0', '2026-01-01')]);
  assert.deepEqual(newCrates.map((c) => c.version), ['1.0.0']);
  assert.deepEqual(updates.map((c) => c.version), ['2.0.0']);
});

test('display filters apply after the first release is known: unavailable and undated releases are never listed', () => {
  const { newCrates, updates } = splitReleases([
    r('alpha', '1.0.0-rc1', '2026-01-01', { prerelease: true }),
    r('alpha', '1.0.0', '2026-01-05'),
    r('alpha', '1.0.1', '2026-01-20', { available: false }),
    r('beta', '0.1.0', null),
    r('beta', '0.1.1', 'not a date'),
  ]);
  // alpha's first release is the prerelease: alpha is not new, its stable 1.0.0 is an update (B1b-3)
  assert.deepEqual(newCrates, []);
  assert.deepEqual(updates, [{ name: 'alpha', version: '1.0.0', date: '2026-01-05' }]);
});

test('B1b-3: an undated release in the history means the crate existed before its dated releases: no new crate, its releases are updates', () => {
  const { newCrates, updates } = splitReleases([
    r('alpha', '1.0.0', null),
    r('alpha', '1.1.0', '2026-03-01'),
    r('beta', '0.1.0', '2026-02-01'),
  ]);
  assert.deepEqual(newCrates, [{ name: 'beta', version: '0.1.0', date: '2026-02-01' }]);
  assert.deepEqual(updates, [{ name: 'alpha', version: '1.1.0', date: '2026-03-01' }]);
});

test('B1b-3: a prerelease-first history: the prerelease is the first release, the stable one is an update', () => {
  const { newCrates, updates } = splitReleases([
    r('gamma', '2.0.0-beta1', '2026-04-01', { prerelease: true }),
    r('gamma', '2.0.0', '2026-04-20'),
    r('gamma', '2.0.1', '2026-05-01'),
  ]);
  assert.deepEqual(newCrates, []);
  assert.deepEqual(updates.map((u) => u.version), ['2.0.1', '2.0.0']);
});

test('each list is capped to the limit, newest first', () => {
  const input = ['a', 'b', 'c'].map((n, i) => r(n, '1.0.0', `2026-01-0${i + 1}`));
  assert.deepEqual(splitReleases(input, 2).newCrates.map((c) => c.name), ['c', 'b']);
});

test('ties on the date are ordered by name, so the list is the same on every build', () => {
  const same = splitReleases([r('b', '1.0.0', '2026-01-01'), r('a', '1.0.0', '2026-01-01')]);
  assert.deepEqual(same.newCrates.map((c) => c.name), ['a', 'b']);
});

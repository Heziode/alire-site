import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, sortVersionsDesc, sameVersion, isPrerelease } from '../../scripts/lib/semver.mts';

test('prerelease sorts below its release, numerically not lexically', () => {
  assert.deepEqual(
    sortVersionsDesc(['1.0.0-rc1', '1.0.0', '1.0.10', '1.0.9', '0.9.0', '1.0.0-rc.10', '1.0.0-rc.2', '1.0.0-alpha']),
    ['1.0.10', '1.0.9', '1.0.0', '1.0.0-rc1', '1.0.0-rc.10', '1.0.0-rc.2', '1.0.0-alpha', '0.9.0'],
  );
});
test('prerelease of a higher version beats lower release (gnat_native case)', () => {
  assert.equal(sortVersionsDesc(['16.1.0', '16.2.0-pre0'])[0], '16.2.0-pre0');
});
test('short versions, equality and unparsable', () => {
  assert.ok(sameVersion('20240224', '20240224.0.0'));
  assert.ok(!sameVersion('1.0', 'x'));
  assert.ok(compareVersions('1.2', '1.10') < 0);
  assert.ok(compareVersions('weird', '0.0.1') < 0);
  assert.ok(isPrerelease('1.0.0-rc1') && !isPrerelease('1.0.0+b1'));
});

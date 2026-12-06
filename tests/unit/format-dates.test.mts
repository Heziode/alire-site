import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compactCount } from '../../src/lib/format.ts';
import { timeAttrs, utcTitle } from '../../src/lib/dates.ts';

// Prototype rule (StatsDisplay.vue:22-29): Intl compact 'en'; "+" iff the suffix is K/M/B/T and value % 1000 !== 0.
test('compactCount: boundaries', () => {
  const want: [number, string][] = [
    [0, '0'], [1, '1'], [999, '999'], [1000, '1K'], [1001, '1K+'], [1049, '1K+'], [1050, '1.1K+'], [1234, '1.2K+'],
    [2000, '2K'], [999999, '1M+'], [1e6, '1M'], [1234567, '1.2M+'], [2e9, '2B'],
  ];
  for (const [v, s] of want) assert.equal(compactCount(v), s, String(v));
});

test('compactCount: "+" exactly when a suffix is present and the value is not a multiple of 1000; small numbers unchanged', () => {
  for (let v = 0; v <= 5000; v += 7) {
    const s = compactCount(v);
    const suffixed = /[KMBT]\+?$/.test(s);
    assert.equal(s.endsWith('+'), suffixed && v % 1000 !== 0, `${v} -> ${s}`);
    if (v < 1000) assert.equal(s, String(v));
  }
});

test('utcTitle: absolute UTC for instants and bare days, null for anything else', () => {
  assert.equal(utcTitle('2026-12-05T10:01:02Z'), '2026-12-05 10:01:02 UTC');
  assert.equal(utcTitle('2026-12-05'), '2026-12-05 (UTC date)');
  // an offset instant (the index's git dates) gets its UTC equivalent, day boundary included; a calendar-impossible one gets none
  assert.equal(utcTitle('2026-12-05T09:00:00+01:00'), '2026-12-05 08:00:00 UTC');
  assert.equal(utcTitle('2026-12-05T00:30:00+02:00'), '2026-12-04 22:30:00 UTC');
  assert.equal(utcTitle('2026-12-05T23:30:00-03:00'), '2026-12-06 02:30:00 UTC');
  for (const bad of ['2026-02-30', '2026-02-30T10:00:00+01:00', '2026-12-05T10:00:00+24:00', '2026-12-05T10:00:00+01:60', '2026-12-05T10:00:00.5Z', 'soon', '', null, undefined]) assert.equal(utcTitle(bad as any), null, String(bad));
});

test('timeAttrs: datetime always kept, title only when derivable', () => {
  assert.deepEqual(timeAttrs('2026-12-05T10:01:02Z'), { datetime: '2026-12-05T10:01:02Z', title: '2026-12-05 10:01:02 UTC' });
  assert.deepEqual(timeAttrs('x'), { datetime: 'x' });
});

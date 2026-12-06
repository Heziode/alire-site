// Runs in the 'oracle-escapes' project, which depends on 'site': by now every browser request of the run
// has been seen. The servers count only requests tagged with this run's x-oracle-run marker.
// Serial: the positive control (last) deliberately sends a marked out-of-prefix request, so the emptiness checks run first.
import { test, expect } from '@playwright/test';
import { SUB, ROOT, FIX, FIX_PAGES, escapesRecordedByServer } from './helpers';

test.describe.configure({ mode: 'serial' });

for (const [label, base] of [['subpath /alire/preview/v2/', SUB], ['root /', ROOT], ['fixture site /', FIX], ['fixture site under its SITE_URL path /preview/', FIX_PAGES]] as const) {
  test(`${label}: server recorded no marked request outside the prefix`, async () => {
    expect(await escapesRecordedByServer(base)).toEqual([]);
  });
}

// Positive control: proves the oracle can fail. An unmarked probe must stay invisible, a marked one must be recorded.
test('positive control: a marked out-of-prefix probe appears in /__escapes (the check above is not vacuous)', async () => {
  const origin = new URL(SUB).origin;
  const marker = process.env.ORACLE_RUN!;
  expect(marker).toBeTruthy();
  const unmarked = await fetch(`${origin}/outside-prefix-unmarked-probe`);
  expect(unmarked.status).toBe(404);
  const marked = await fetch(`${origin}/outside-prefix-marked-probe`, { headers: { 'x-oracle-run': marker } });
  expect(marked.status).toBe(404);
  const seen = await escapesRecordedByServer(SUB);
  expect(seen.filter((s) => s.includes('/outside-prefix-marked-probe'))).toHaveLength(1);
  expect(seen.some((s) => s.includes('unmarked'))).toBe(false);
});

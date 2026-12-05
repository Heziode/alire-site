// Runs in the 'oracle-escapes' project, which depends on 'site': by now every browser request of the run
// has been seen. The servers count only requests tagged with this run's x-oracle-run marker.
import { test, expect } from '@playwright/test';
import { SUB, ROOT, escapesRecordedByServer } from './helpers';

for (const [label, base] of [['subpath /alire/preview/v2/', SUB], ['root /', ROOT]] as const) {
  test(`${label}: server recorded no marked request outside the prefix`, async () => {
    expect(await escapesRecordedByServer(base)).toEqual([]);
  });
}

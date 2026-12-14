// The CI card of a crate page (aside, every tab), asserted against the data that same build rendered: ci.json (the snapshot) and
// ci/<crate>.json (the results). Shared by aria.spec.ts (the live site, whose synced crate-CI tree varies) and crate-ci.spec.ts
// (the fixture site, one synthetic state per synthetic crate), so both states of the card are proven, and each run pins the one it
// means to prove instead of accepting either.
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { CI_CAVEAT, CI_MENTION } from '../../src/lib/ci.ts';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
interface CiMeta { snapshot_at: string | null }
interface CiCrate { releases: { version: string; results: { stale: boolean; status: string }[] }[] }
export interface CiCardOptions { base: string; crate: string; version: string; expectState?: 'recent' | 'none' }

/** A fresh, tested result of the latest release means 'recent'; anything else (no ci file, only stale or untested entries, no
 *  snapshot at all) means 'none'. This mirrors CiSummary.astro without importing it: the state, the wording it implies, the link
 *  name and href, the whole mention and caveat, and the snapshot <time> (absent only when the build has no snapshot) are checked. */
export async function assertCiCard(page: Page, request: APIRequestContext, o: CiCardOptions): Promise<void> {
  const metaRes = await request.get(`${o.base}api/v1/ci.json`);
  expect(metaRes.status(), `${o.base}api/v1/ci.json`).toBe(200);
  const meta = await metaRes.json() as CiMeta;
  // 404 is the endpoint's own "no results for this crate"; every other status is a defect of the build and must fail here,
  // never be read as "no recent data" (which would make a broken endpoint look like a valid 'none' card).
  const res = await request.get(`${o.base}api/v1/ci/${o.crate}.json`);
  expect([200, 404], `${o.base}api/v1/ci/${o.crate}.json status`).toContain(res.status());
  const mine = res.status() === 200 ? await res.json() as CiCrate : null;
  const fresh = meta.snapshot_at === null || mine === null ? 0
    : (mine.releases.find((r) => r.version === o.version)?.results ?? []).filter((r) => !r.stale && r.status !== 'untested').length;
  const expected = fresh > 0 ? 'recent' : 'none';
  if (o.expectState) expect(expected, `ci data of ${o.crate} ${o.version}`).toBe(o.expectState);
  // The card now sits on the crate's Builds tab (CDC C26; the aside card was retired, C27). Its state follows CiMatrix: 'recent' with a
  // fresh result, 'stale' with dated results all older than the threshold, 'none' otherwise.
  const cells = mine === null ? 0 : (mine.releases.find((r) => r.version === o.version)?.results ?? []).length;
  const state = expected === 'recent' ? 'recent' : meta.snapshot_at !== null && cells > 0 ? 'stale' : 'none';
  await expect(page.locator('h1')).toHaveText(o.crate);
  const ci = page.getByRole('region', { name: 'Crate-CI results' });
  await expect(ci).toHaveAttribute('data-ci-state', state);
  if (expected === 'recent') {
    await expect(ci.locator('[data-ci-empty]')).toHaveCount(0);
    await expect(ci.locator('[data-ci-summary]')).toHaveText(new RegExp(`^\\d+ pass, \\d+ fail.*across \\d+ recent results?`));
  } else {
    await expect(ci.locator('[data-ci-summary]')).toHaveCount(0);
    await expect(ci.locator('[data-ci-empty]')).toHaveText(new RegExp(`^No recent CI data for ${esc(o.crate)} ${esc(o.version)}\\.`));
  }
  await expect(ci.getByRole('link', { name: /CI (results|summary) JSON/ })).toHaveCount(1);
  // The whole mention and caveat, never a fragment, and the snapshot date as an accessible <time>.
  const mention = ci.locator('[data-ci-mention]');
  await expect(mention).toContainText(CI_MENTION);
  await expect(mention).toContainText(CI_CAVEAT);
  if (meta.snapshot_at === null) await expect(mention.locator('time')).toHaveCount(0);
  else {
    await expect(mention.locator('time')).toHaveAttribute('datetime', meta.snapshot_at);
    await expect(mention.locator('time')).not.toBeEmpty();
  }
}

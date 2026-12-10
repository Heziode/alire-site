// /status.html (sitemap P12) on the subpath site (SUB) and on the fixture site (FIX: pinned fetch instant, canned upstreams),
// plus the staleness banner's independence from /api/v1/meta.json (the banner, on this page only since D-J45, reads the page's own
// built time, doc 11:235; it never requests meta.json: an unreachable or lying meta.json cannot change it, and cannot make noise).
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import AxeBuilder from '@axe-core/playwright';
import { FIX, SUB, onSite, watch } from './helpers';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const FETCHED_AT = '2026-01-07T12:00:00Z'; // tests/fixtures/external/routes.mts FETCHED_AT
const H = 3600_000;
const D = 24 * H;

test('status.html: reachable from the footer on the subpath, structure, no console noise', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB);
  await page.locator('footer').getByRole('link', { name: 'Site status', exact: true }).click();
  await expect(page).toHaveURL(SUB + 'status.html');
  await expect(page.getByRole('heading', { level: 1, name: 'Site status' })).toBeVisible();
  await expect(page.locator('main')).toMatchAriaSnapshot(`
    - heading "Site status" [level=1]
    - paragraph
    - region "This build":
      - heading "This build" [level=2]
      - term: Built
      - term: Index synced
    - region "Index":
      - heading "Index" [level=2]
      - term: Branch
      - term: Head commit
      - term: Head commit date
      - term: Crates
    - region "Data sources":
      - heading "Data sources" [level=2]
      - table "Data sources of this build":
        - rowgroup:
          - row "Source State Data from Age when fetched"
        - rowgroup:
          - row /Alire index/
          - row /Pending submissions/
          - row /alr releases/
    - region "Degraded features":
      - heading "Degraded features" [level=2]
    - region "Operations":
      - heading "Operations" [level=2]
      - term: Median age of open alerts
      - definition: /Not available/
      - term: Active operators
      - definition: /Not available/
  `);
  // every link stays under the mount point
  for (const href of await page.locator('main a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href))) {
    expect(href.startsWith(SUB) || href.startsWith('https://github.com/'), href).toBe(true);
  }
  w.assertClean();
});

test('status.html (no JS needed): the index row carries a date and an age at the fetch instant', async ({ page }) => {
  await page.goto(SUB + 'status.html');
  const row = page.locator('main tbody tr').nth(0);
  await expect(row.locator('time')).toHaveAttribute('datetime', /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  await expect(row.locator('td').nth(2)).toHaveText(/^(less than 1 min|\d+ (min|h|d)|unavailable \(date invalid or in the future\))$/);
});

test.describe('no JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('every build-time figure is in the HTML; the page ships no script of its own', async ({ page }) => {
    await page.goto(FIX + 'status.html');
    const rows = page.locator('main tbody tr');
    await expect(rows).toHaveCount(4);
    // the index head commit is newer than the fixture's pinned fetch instant: an explicit unavailable state, not a made-up age
    await expect(rows.nth(0)).toContainText('Alire index');
    await expect(rows.nth(0).locator('td').nth(2)).toHaveText('unavailable (date invalid or in the future)');
    await expect(rows.nth(1)).toContainText('Pending submissions');
    await expect(rows.nth(1)).toContainText('Live: fetched from the GitHub API during this build');
    await expect(rows.nth(1).locator('time')).toHaveAttribute('datetime', FETCHED_AT);
    await expect(rows.nth(1).locator('td').nth(2)).toHaveText('less than 1 min');
    await expect(rows.nth(2)).toContainText('alr releases');
    await expect(rows.nth(2).locator('time')).toHaveAttribute('datetime', FETCHED_AT);
    await expect(rows.nth(3)).toContainText('Crate CI results');
    await expect(rows.nth(3).locator('time')).toHaveAttribute('datetime', '2026-01-05T00:00:00Z'); // tests/fixtures/crates-ci/make.mjs SNAPSHOT_AT
    await expect(rows.nth(3).locator('td').nth(2)).toHaveText('2 d');
    await expect(page.getByTestId('status-alerts')).toContainText('Not available');
    await expect(page.getByTestId('status-operators')).toContainText('Not available');
    // only the sitewide scripts: the external theme bootstrap and assets/site.js (no inline script)
    expect(await page.locator('script').evaluateAll((s) => s.map((x) => x.getAttribute('src') ?? 'inline'))).toEqual(['./assets/theme-init.js', './assets/site.js']);
    await expect(page.locator('#freshness-banner')).toBeHidden();
  });
});

for (const theme of ['light', 'dark'] as const) {
  test(`axe: status.html, ${theme} theme`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('alire-theme', t), theme);
    await page.goto(SUB + 'status.html', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const res = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    const summary = res.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' ;; ')}`);
    expect(summary, summary.join('\n')).toEqual([]);
  });
}

// ---- the banner does not depend on meta.json --------------------------------------------------------------------
async function builtAt(page: Page): Promise<string> {
  return (await (await page.request.get(SUB + 'api/v1/meta.json')).json()).built_at;
}

for (const [label, age, level] of [['amber', 40 * H, 'amber'], ['red', 8 * D, 'red']] as const) {
  test(`banner (${label}): meta.json unreachable (aborted) or claiming "fresh": same banner, no request, no console error`, async ({ page }) => {
    const w = watch(page, SUB);
    const hits: string[] = [];
    await page.route(onSite(SUB, /\/api\/v1\/meta\.json$/), (route) => { hits.push(route.request().url()); return route.abort('failed'); });
    await page.clock.setFixedTime(new Date(Date.parse(await builtAt(page)) + age));
    await page.goto(SUB + 'status.html');
    await expect(page.locator('#freshness-banner')).toBeVisible();
    await expect(page.locator('#freshness-banner')).toHaveAttribute('data-level', level);
    await expect(page.locator('#freshness-banner')).toHaveAttribute('role', 'status');
    expect(hits, 'the banner never asks for meta.json').toEqual([]);
    w.assertClean();
  });
}

test('banner: a mocked fresh meta.json (built now) does not hide the banner of an old page', async ({ page }) => {
  const built = await builtAt(page);
  const now = new Date(Date.parse(built) + 8 * D);
  await page.route(onSite(SUB, /\/api\/v1\/meta\.json$/), (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ built_at: now.toISOString().replace(/\.\d{3}Z$/, 'Z') }) }));
  await page.clock.setFixedTime(now);
  await page.goto(SUB + 'status.html');
  await expect(page.locator('#freshness-banner')).toHaveAttribute('data-level', 'red');
});

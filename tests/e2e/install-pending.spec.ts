// /install.html and /publish/pending.html on the FIXTURE site (port 4323, scripts/build-fixture.mjs): its external
// data comes from tests/fixtures/external/routes.mts: hostile PR fields, look-alike download URLs, pinned clock.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { FIX, SUB, watch } from './helpers';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const PREFIX = 'https://github.com/alire-project/alire/releases/download/';
const SNAPSHOT_AT = '2026-01-07T12:00:00Z'; // tests/fixtures/external/routes.mts FETCHED_AT

test('install.html: allowlisted download links only, dates in <time>, checksums, no hostile payload', async ({ page }) => {
  const w = watch(page, FIX);
  await page.goto(FIX + 'install.html');
  await expect(page.getByRole('heading', { level: 1, name: 'Install Alire' })).toBeVisible();
  const hrefs = await page.locator('main table a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  expect(hrefs.length).toBe(4); // 3 for 2.1.1 (5 hostile ones dropped) + 1 for 2.1.0
  for (const h of hrefs) expect(h!.startsWith(PREFIX), h!).toBe(true);
  const html = await page.content();
  for (const bad of ['evil', 'onerror', 'http://github.com']) expect(html).not.toContain(bad);
  await expect(page.locator('main time[datetime]').first()).toHaveAttribute('datetime', '2026-05-29T06:06:40Z');
  await expect(page.locator('main code', { hasText: '09c66bcd8c35dd4b97b72c3d9b76e44caa6964a2db35aba069f396f00f1f64c7' })).toHaveCount(1);
  await expect(page.getByText('not published').first()).toBeVisible();
  await expect(page.getByTestId('install-unavailable')).toHaveCount(0);
  w.assertClean();
});

test('pending.html: rows, states, escaped PR-derived data, snapshot fetch time, no hostile markup', async ({ page }) => {
  const w = watch(page, FIX);
  await page.clock.setFixedTime(new Date(Date.parse(SNAPSHOT_AT) + 5 * 3600e3)); // D-J33: dates read relative; freeze "now"
  await page.goto(FIX + 'publish/pending.html');
  await expect(page.getByRole('heading', { level: 1, name: 'Pending submissions' })).toBeVisible();
  // snapshot_at = the fixture's pinned fetch instant (FETCHED_AT), shown as <time>; ages are relative to it
  await expect(page.locator('#pending-snapshot')).toHaveAttribute('datetime', SNAPSHOT_AT);
  await expect(page.locator('#pending-snapshot')).toHaveText('5 hours ago'); // D-J33 (was the absolute date)
  await expect(page.locator('#pending-snapshot')).toHaveAttribute('title', '2026-01-07 12:00:00 UTC');
  const rows = page.locator('main tbody tr');
  await expect(rows).toHaveCount(4);
  for (let i = 0; i < 4; i++) await expect(rows.nth(i).locator('td').nth(1)).toHaveText('1–7 d');
  await expect(rows.nth(0)).toContainText('fixture_crate_b 1.0.0');
  await expect(rows.nth(0)).toContainText('New crate');
  await expect(rows.nth(0)).toContainText('Build failed on Windows');
  await expect(rows.nth(0).getByRole('link', { name: /Failing job log/ })).toHaveAttribute('href', 'https://github.com/alire-project/alire-index/actions/runs/10/job/20');
  await expect(rows.nth(1)).toContainText('Eligible for auto-merge');
  await expect(rows.nth(2)).toContainText('Draft');
  await expect(rows.nth(3)).toContainText('Vetoed / changes requested');
  await expect(page.getByText('3 other open PRs')).toBeVisible();
  const hrefs = await page.locator('main a').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
  for (const h of hrefs) expect(h.startsWith('https://github.com/alire-project/alire-index/'), h).toBe(true);
  const html = await page.content();
  for (const bad of ['onerror', '<img', 'textarea', 'data:text/html', 'javascript:', 'fixture-user', '{{']) expect(html).not.toContain(bad);
  expect(await page.locator('main [onclick],main [onerror],main img,main iframe,main object').count()).toBe(0);
  w.assertClean();
});

test('pending.html: the staleness banner measures from the snapshot fetch time, not the build time', async ({ page }) => {
  const w = watch(page, FIX);
  const snap = Date.parse(SNAPSHOT_AT);
  await page.clock.install({ time: new Date(snap + 5.9 * 3600e3) });
  await page.goto(FIX + 'publish/pending.html');
  await expect(page.locator('#pending-stale')).toBeHidden(); // fresh snapshot
  await page.clock.setFixedTime(new Date(snap + 6.1 * 3600e3));
  await page.reload();
  await expect(page.locator('#pending-stale')).toBeVisible();
  await expect(page.locator('#pending-stale')).toContainText('more than 6 hours old');
  // R2: one minute after the (much later) build, the old snapshot is still reported stale
  const built = Date.parse((await page.locator('footer time[data-volatile="built"]').getAttribute('datetime'))!);
  expect(built - snap).toBeGreaterThan(6 * 3600e3);
  await page.clock.setFixedTime(new Date(built + 60e3));
  await page.reload();
  await expect(page.locator('#pending-stale')).toBeVisible();
  w.assertClean();
});

test.describe('no JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('pending.html: server-rendered banner state = stale at fetch time (a live fixture fetch is not)', async ({ page }) => {
    await page.goto(FIX + 'publish/pending.html');
    await expect(page.locator('#pending-snapshot')).toHaveAttribute('datetime', SNAPSHOT_AT);
    await expect(page.locator('#pending-stale')).toHaveAttribute('hidden', '');
  });
});

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`axe fixture data, ${scheme}`, () => {
    test.use({ colorScheme: scheme });
    for (const path of ['install.html', 'publish/pending.html']) {
      test(path, async ({ page }) => {
        const w = watch(page, FIX);
        await page.goto(FIX + path, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
        const res = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        const summary = res.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' ;; ')}`);
        expect(summary, summary.join('\n')).toEqual([]);
        w.assertClean();
      });
    }
  });
}

test('keyboard: Tab reaches the theme toggle and then a download link (install) / the PR links (pending)', async ({ page }) => {
  for (const [path, probe] of [['install.html', (h: string) => h.startsWith(PREFIX)], ['publish/pending.html', (h: string) => /\/pull\/1$/.test(h)]] as const) {
    await page.goto(FIX + path);
    const seen: string[] = [];
    let hit = false;
    for (let i = 0; i < 60 && !hit; i++) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const e = document.activeElement as HTMLElement | null;
        return { toggle: !!e?.hasAttribute('data-theme-toggle'), href: e?.getAttribute('href') ?? '' };
      });
      seen.push(info.toggle ? 'toggle' : info.href);
      hit = probe(info.href);
    }
    expect(hit, `${path}: ${seen.join(' | ')}`).toBe(true);
    expect(seen).toContain('toggle');
    await expect(page.locator(':focus')).toBeVisible();
  }
});

test('crates.html links to the pending page (relative, works under a subpath)', async ({ page }) => {
  for (const base of [FIX, SUB]) {
    await page.goto(base + 'crates.html');
    await page.getByRole('link', { name: 'Pending submissions' }).click();
    await expect(page).toHaveURL(base + 'publish/pending.html');
    await expect(page.getByRole('heading', { level: 1, name: 'Pending submissions' })).toBeVisible();
  }
});

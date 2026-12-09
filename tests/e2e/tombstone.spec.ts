// Tombstone variant on the FIXTURE site (synthetic [[tombstone]] entries, see scripts/build-fixture.mjs).
import { test, expect } from './base';
import AxeBuilder from '@axe-core/playwright';
import { FIX, watch } from './helpers';

test('tombstone page: HTTP 200, noindex, removal date, incident link, INCIDENTS guidance, no install, no badge', async ({ page }) => {
  const w = watch(page, FIX);
  const res = await page.goto(FIX + 'crates/fixture_removed_crate.html');
  expect(res!.status()).toBe(200);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(page.getByText(/^Removed by index maintainers on .+\.$/)).toBeVisible(); // the date reads relative with JS (D-J33), see relative-dates.spec.ts
  await expect(page.locator('main time')).toHaveAttribute('datetime', '2025-03-14');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('fixture_removed_crate');
  const incident = page.getByRole('link', { name: 'https://github.com/alire-project/alire-index/issues/1' });
  await expect(incident).toHaveAttribute('rel', 'nofollow ugc noopener noreferrer');
  await expect(page.getByRole('link', { name: 'INCIDENTS.md' })).toHaveAttribute('href', 'https://github.com/alire-project/alire-index/blob/stable-1.4.0/INCIDENTS.md');
  await expect(page.getByText('Fixture: withdrawn for the tombstone page test')).toBeVisible();
  // nothing installable, no badge copy
  await expect(page.locator('code.prompt')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Install' })).toHaveCount(0);
  // the page body (the CSP <meta> names badge image hosts, owner feedback #3)
  expect(await page.locator('body').innerHTML()).not.toMatch(/alr (with|get|install)|\/badges\/|badge/i);
  w.assertClean();
});

test('tombstone without reason/incident link still renders the maintainers\' guidance', async ({ page }) => {
  const res = await page.goto(FIX + 'crates/fixture_removed_plain.html');
  expect(res!.status()).toBe(200);
  await expect(page.getByText(/^Removed by index maintainers on .+\.$/)).toBeVisible(); // relative with JS (D-J33)
  await expect(page.locator('main time')).toHaveAttribute('datetime', '2024-01-02');
  await expect(page.getByRole('link', { name: 'INCIDENTS.md' })).toBeVisible();
  await expect(page.locator('main a[data-user-link]')).toHaveCount(0);
});

test('extension-less stub of a tombstone redirects to its page', async ({ page }) => {
  await page.goto(FIX + 'crates/fixture_removed_plain/');
  await page.waitForURL(FIX + 'crates/fixture_removed_plain.html');
});

test('removed badge: live byte format, message "removed"; JSON lists; purged from search index and lists', async ({ request }) => {
  const badge = await (await request.get(FIX + 'badges/fixture_removed_crate.json')).text();
  const live = await (await request.get(FIX + 'badges/hal.json')).text();
  expect(badge).toBe(live.replace('"label": "hal"', '"label": "fixture_removed_crate"').replace(/"message": "[^"]*"/, '"message": "removed"'));
  const t = await (await request.get(FIX + 'api/v1/tombstones.json')).json();
  // the two synthetic fixtures + the 6 crates the real index deleted in 2021 ("Rename GNAT crates #302", visible only with full history)
  expect(t.tombstones.map((x: { name: string }) => x.name)).toEqual([
    'fixture_removed_crate', 'fixture_removed_plain', 'gnat', 'gnat_arm', 'gnat_linux64', 'gnat_macos64', 'gnat_riscv64', 'gnat_windows64',
  ]);
  for (const f of ['api/v1/index.json', 'api/v1/search-index.json', 'api/v1/tags.json', 'crates.html', 'crates/page-2.html']) {
    expect(await (await request.get(FIX + f)).text(), f).not.toContain('fixture_removed');
  }
  expect((await request.get(FIX + 'api/v1/crates/fixture_removed_crate.json')).status()).toBe(404);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`axe: tombstone page (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(FIX + 'crates/fixture_removed_crate.html', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    const summary = res.violations.map((v) => `${v.id}: ${v.nodes.map((x) => x.target.join(' ')).join(' ;; ')}`);
    expect(summary, summary.join('\n')).toEqual([]);
  });
}

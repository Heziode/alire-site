import { test, expect } from '@playwright/test';
import { SUB, ROOT, watch, escapesRecordedByServer, hydrated, sparkEmbeddedCount } from './helpers';

for (const [label, base] of [['subpath /alire/preview/v2/', SUB], ['root /', ROOT]] as const) {
  test.describe(label, () => {
    for (const path of ['', 'crates.html', 'crates/hal.html', 'tags.html']) {
      test(`loads ${path || 'home'} with no escapes, 4xx/5xx or console errors`, async ({ page }) => {
        const w = watch(page, base);
        const res = await page.goto(base + path, { waitUntil: 'networkidle' });
        expect(res?.status()).toBe(200);
        // styles really applied from the (relative) external stylesheet
        const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        expect(bg).not.toBe('rgba(0, 0, 0, 0)');
        w.assertClean();
      });
    }

    test('missing page: 404 status, 404.html content, assets still load', async ({ page }) => {
      const missing = base + 'does-not-exist.html';
      const w = watch(page, base, [missing]);
      const res = await page.goto(missing, { waitUntil: 'networkidle' });
      expect(res?.status()).toBe(404);
      await expect(page.locator('h1')).toBeVisible();
      w.assertClean();
    });

    test('island hydrates; typing shows option; tag query matches home stat', async ({ page }) => {
      const w = watch(page, base);
      const expected = await sparkEmbeddedCount(page, base);
      expect(expected).toBeGreaterThan(0);
      await page.goto(base + 'crates.html');
      const box = await hydrated(page);
      await box.fill('hal');
      await expect(page.getByRole('option', { name: /^hal\b/ }).first()).toBeVisible();

      await page.goto(base + 'crates.html?q=%23spark%20%23embedded');
      await hydrated(page);
      await expect(page.getByTestId('result-count')).toHaveText(new RegExp(`^${expected} crates?$`));
      expect(await page.getByTestId('results').locator('> li').count()).toBeGreaterThan(0);
      w.assertClean();
    });

    test('server recorded no request outside the prefix', async () => {
      expect(await escapesRecordedByServer(base)).toEqual([]);
    });
  });
}

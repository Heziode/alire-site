import { test, expect } from './base';
import { SUB, ROOT, watch, hydrated, sparkEmbeddedCount, onSite } from './helpers';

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
  });
}

// GitHub Pages ignores _headers: the same policy rides in a <meta> tag. Strip the header so ONLY the meta policy is in force.
test('meta CSP alone (no CSP header): page loads and hydrates with no CSP violation', async ({ page }) => {
  const w = watch(page, SUB);
  const violations: string[] = [];
  page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text().slice(0, 300)); });
  await page.route(onSite(SUB, /.*/), async (route) => {
    const res = await route.fetch();
    const headers = { ...res.headers() };
    delete headers['content-security-policy'];
    await route.fulfill({ response: res, headers });
  });
  const res = await page.goto(SUB + 'crates.html', { waitUntil: 'networkidle' });
  expect(res?.headers()['content-security-policy']).toBeUndefined();
  const meta = await page.locator('head > meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(meta).toContain("default-src 'self'");
  expect(meta).not.toMatch(/frame-ancestors|report-uri|report-to|sandbox/);
  const box = await hydrated(page);
  await box.fill('hal');
  await expect(page.getByRole('option', { name: /^hal\b/ }).first()).toBeVisible();
  expect(violations).toEqual([]);
  w.assertClean();
});

// Page-specific checks under both mounts (subpath and root): the home search island and the stat-to-search link. The transversal checks
// (routes, 404, CSP) are in theme-transversal.spec.ts, which runs for every theme; this spec is bound to Home and CratesIndex in the
// scope table (tests/e2e/theme-scope.ts).
import { test, expect } from './base';
import { SUB, ROOT, watch, hydrated, sparkEmbeddedCount } from './helpers';
import { homeHas } from './theme';

for (const [label, base] of [['subpath /alire/preview/v2/', SUB], ['root /', ROOT]] as const) {
  test.describe(label, () => {
    test('island hydrates; typing shows option', async ({ page }) => {
      const w = watch(page, base);
      await page.goto(base); // the home box keeps the suggestion dropdown (the crates page has none)
      const box = page.getByRole('combobox', { name: 'Search crates' });
      await expect(box).toBeVisible();
      await box.fill('hal');
      await expect(page.getByRole('option', { name: /^hal\b/ }).first()).toBeVisible();
      w.assertClean();
    });

    test('tag query matches home stat', async ({ page }) => {
      test.skip(!homeHas('stats'), 'theme: layout.home.sections has no stats');
      const w = watch(page, base);
      const expected = await sparkEmbeddedCount(page, base);
      expect(expected).toBeGreaterThan(0);
      await page.goto(base + 'crates.html?q=%23spark%20%23embedded');
      await hydrated(page);
      await expect(page.getByTestId('result-count')).toHaveText(new RegExp(`^${expected} crates?$`));
      expect(await page.getByTestId('results').locator('> li').count()).toBeGreaterThan(0);
      w.assertClean();
    });
  });
}

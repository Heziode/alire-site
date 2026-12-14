// CDC R9 (MAJ 2026-12-14): the cards / table switch of /crates.html has table semantics in BOTH views, from the same DOM
// (src/components/crates/StaticList.astro; the search island src/components/search/CrateSearch.svelte sets the same roles on the rows it moves).
import { test, expect } from './base';
import { SUB } from './helpers';

const COLUMNS = ['Crate', 'Version', 'Description, tags and maintainers'];

test.describe('crates list: table semantics in both views (R9)', () => {
  test('a screen reader sees one captioned table with three column headers and one row per crate, in cards and in table view', async ({ page }) => {
    await page.goto(`${SUB}crates.html`);
    const table = page.getByRole('table', { name: 'Crates' });
    await expect(table).toHaveCount(1);
    const crates = await page.locator('[data-testid="results"] > li').count();
    expect(crates).toBeGreaterThan(0);
    for (const view of ['Cards', 'Table']) {
      await page.getByRole('radio', { name: view }).check();
      await expect(table.getByRole('columnheader')).toHaveText(COLUMNS);
      await expect(table.getByRole('row')).toHaveCount(crates + 1); // the header row and one row per crate
    }
  });

  test('the live search keeps the table roles on the rows it moves', async ({ page }) => {
    await page.goto(`${SUB}crates.html`);
    await page.waitForSelector('[data-testid="result-count"]:not([aria-busy="true"])');
    const first = await page.locator('[data-testid="results"] > li').first().getAttribute('data-name');
    expect(first).not.toBeNull();
    await page.fill('input[name="q"]', first!);
    const shown = await page.locator('[data-testid="results"] > li').count();
    expect(shown).toBeGreaterThan(0);
    const table = page.getByRole('table', { name: 'Crates' });
    await expect(table.getByRole('row')).toHaveCount(shown + 1);
    await expect(page.locator('[data-testid="results"] > li[role="row"]')).toHaveCount(shown);
    await expect(table.getByRole('columnheader')).toHaveText(COLUMNS);
  });
});

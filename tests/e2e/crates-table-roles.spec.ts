// CDC R9 (MAJ 2026-12-14): the cards / table switch of /crates.html has table semantics in BOTH views, from the same DOM
// (src/components/crates/StaticList.astro; the search island src/components/search/CrateSearch.svelte sets the same roles on the rows it moves).
// B1b-1: every row is exactly three cells (name, version, description + chips), in the header's order, in both views, after filtering,
// and for a row the island builds itself (a crate missing from the server HTML).
import { test, expect, type Page } from './base';
import { SUB } from './helpers';

const COLUMNS = ['Crate', 'Version', 'Description, tags and maintainers'];

// Cells per row of the results list: one count per row, read from the DOM (role=cell children of each role=row).
async function rowCellCounts(page: Page): Promise<number[]> {
  return page.locator('[data-testid="results"] > li[role="row"]').evaluateAll((rows) =>
    rows.map((row) => [...row.children].filter((c) => c.getAttribute('role') === 'cell').length),
  );
}

// Three cells per row in the accessibility tree too, under the three column headers.
async function expectThreeCellRows(page: Page, rows: number) {
  const counts = await rowCellCounts(page);
  expect(counts).toHaveLength(rows);
  expect(counts.every((n) => n === 3)).toBe(true);
  const table = page.getByRole('table', { name: 'Crates' });
  await expect(table.getByRole('columnheader')).toHaveText(COLUMNS);
  await expect(table.getByRole('row')).toHaveCount(rows + 1); // header row + one per crate
  const dataRows = table.locator('[role="row"]:not(:has([role="columnheader"]))');
  await expect(dataRows).toHaveCount(rows);
  for (let i = 0; i < rows; i++) await expect(dataRows.nth(i).getByRole('cell')).toHaveCount(3);
}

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
      await expectThreeCellRows(page, crates);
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

  test('after filtering, each shown row keeps three cells under the three headers, in both views', async ({ page }) => {
    await page.goto(`${SUB}crates.html`);
    await page.waitForSelector('[data-testid="result-count"]:not([aria-busy="true"])');
    const first = await page.locator('[data-testid="results"] > li').first().getAttribute('data-name');
    await page.fill('input[name="q"]', first!);
    const shown = await page.locator('[data-testid="results"] > li').count();
    for (const view of ['Cards', 'Table']) {
      await page.getByRole('radio', { name: view }).check();
      await expectThreeCellRows(page, shown);
    }
  });

  test('a row the island builds itself (missing from the server HTML) has the same three cells, in both views', async ({ page }) => {
    // Drop one crate from the server-rendered list so that the search island has to build its row (makeRow in CrateSearch.svelte).
    let missing: string | null = null;
    await page.route('**/crates.html*', async (route) => {
      const response = await route.fetch();
      let body = await response.text();
      if (missing === null) missing = body.match(/<li role="row" data-name="([^"]+)"/)?.[1] ?? null;
      if (missing) body = body.replace(new RegExp(`<li role="row" data-name="${missing}">[\\s\\S]*?</li>`), '');
      // explicit status/type/body: the original response's content-length would not match the edited body
      await route.fulfill({ status: response.status(), contentType: 'text/html; charset=utf-8', body });
    });
    await page.goto(`${SUB}crates.html`);
    await page.waitForSelector('[data-testid="result-count"]:not([aria-busy="true"])');
    expect(missing).not.toBeNull();
    // The server HTML lacks the row, so the row that is in the list now was built by the island from the index (makeRow), on load.
    const built = page.locator(`[data-testid="results"] > li[role="row"][data-name="${missing}"]`);
    await expect(built).toHaveCount(1);
    await expect(built.locator('xpath=./*[@role="cell"]')).toHaveCount(3);
    await page.fill('input[name="q"]', missing!);
    await expect(page.locator(`[data-testid="results"] > li[data-name="${missing}"]`)).toHaveCount(1);
    const shown = await page.locator('[data-testid="results"] > li').count();
    for (const view of ['Cards', 'Table']) {
      await page.getByRole('radio', { name: view }).check();
      await expectThreeCellRows(page, shown);
    }
  });
});

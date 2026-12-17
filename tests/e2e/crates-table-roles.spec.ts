// CDC R9 (MAJ 2026-12-14): the cards / table switch of /crates.html has table semantics in BOTH views, from the same DOM
// (src/components/crates/StaticList.astro; the search island src/components/search/CrateSearch.svelte sets the same roles on the rows it moves).
// B1b-1: every row is exactly three cells (name, version, description + chips), in the header's order, in both views, after filtering,
// and for a row the island builds itself (a crate missing from the server HTML). B1b-r2-4: the contents of each cell, by position.
// B1b-r2-3: a long unbroken crate name does not make the page or the row wider than a narrow screen.
import { test, expect, type Locator, type Page } from './base';
import { SUB } from './helpers';
import { manifest } from './theme';

const COLUMNS = ['Crate', 'Version', 'Description, tags and maintainers'];
// B3-1 / B3-2: with search.cardMeta 'dependents' every row has a fourth cell (the count, empty when the crate has none) under a fourth header.
const DEPENDENTS = manifest.search.cardMeta.includes('dependents');
const COLUMNS_ALL = DEPENDENTS ? [...COLUMNS, 'Direct dependents'] : COLUMNS;
const CELLS = DEPENDENTS ? 4 : 3;
const ROWS = '[data-testid="results"] > li[role="row"]';

interface RowCells {
  name: string;
  cells: string[]; // the text of each cell, by position: name, version, description + chips
  cellCount: number;
}

/** Each row of the results list: its data-name and the text of its three cells, in order. */
async function rowsOf(page: Page): Promise<RowCells[]> {
  return page.locator(ROWS).evaluateAll((rows) =>
    rows.map((row) => {
      const cells = [...row.children].filter((c) => c.getAttribute('role') === 'cell');
      return {
        name: (row as HTMLElement).dataset.name ?? '',
        cells: cells.map((c) => (c.textContent ?? '').replace(/\s+/g, ' ').trim()),
        cellCount: cells.length,
      };
    }),
  );
}

/** Une seule évaluation (pas un aller-retour Playwright par ligne) : les lignes de données qui n'ont pas exactement `expected`
 * cellules visibles (role="cell", comme getByRole). Renvoie le nom de chaque ligne fautive avec son décompte. */
async function rowsWithWrongCellCount(dataRows: Locator, expected: number): Promise<string[]> {
  return dataRows.evaluateAll((rows, n) =>
    rows.flatMap((row) => {
      const name = (row as HTMLElement).dataset.name ?? '(sans data-name)';
      const count = [...row.querySelectorAll<HTMLElement>('[role="cell"]')].filter(
        (c) => c.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) !== false,
      ).length;
      return count === n ? [] : [`${name} (${count} cellule(s) au lieu de ${n})`];
    }), expected);
}

// Three cells per row in the accessibility tree too, under the three column headers.
async function expectThreeCellRows(page: Page, rows: number) {
  const table = page.getByRole('table', { name: 'Crates' });
  await expect(table.getByRole('columnheader')).toHaveText(COLUMNS_ALL);
  await expect(table.getByRole('row')).toHaveCount(rows + 1); // header row + one per crate
  const dataRows = table.locator('[role="row"]:not(:has([role="columnheader"]))');
  await expect(dataRows).toHaveCount(rows);
  const defauts = await rowsWithWrongCellCount(dataRows, CELLS);
  expect(defauts, `lignes sans ${CELLS} cellules : ${defauts.join(' ; ') || 'aucune'}`).toEqual([]);
  const all = await rowsOf(page);
  expect(all).toHaveLength(rows);
  for (const r of all) expect(r.cellCount, `row ${r.name}`).toBe(CELLS);
}

/** Position by position: the name cell is the crate's name, the version cell its version (never empty), the third cell the description
 * and tags (an empty description leaves the cell empty, the cell stays). */
function expectContents(all: RowCells[]) {
  for (const r of all) {
    expect(r.cells[0], `name cell of ${r.name}`).toBe(r.name);
    // a version starts with a digit; a crate without one in the index (a system package) keeps an empty cell
    expect(r.cells[1], `version cell of ${r.name}`).toMatch(/^(\d\S*)?$/);
  }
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
      await expect(table.getByRole('columnheader')).toHaveText(COLUMNS_ALL);
      await expect(table.getByRole('row')).toHaveCount(crates + 1); // the header row and one row per crate
      await expectThreeCellRows(page, crates);
      expectContents(await rowsOf(page));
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
    await expect(table.getByRole('columnheader')).toHaveText(COLUMNS_ALL);
  });

  test('after filtering, each shown row keeps three cells under the three headers, with their contents, in both views', async ({ page }) => {
    await page.goto(`${SUB}crates.html`);
    await page.waitForSelector('[data-testid="result-count"]:not([aria-busy="true"])');
    const first = await page.locator('[data-testid="results"] > li').first().getAttribute('data-name');
    await page.fill('input[name="q"]', first!);
    const shown = await page.locator('[data-testid="results"] > li').count();
    for (const view of ['Cards', 'Table']) {
      await page.getByRole('radio', { name: view }).check();
      await expectThreeCellRows(page, shown);
      expectContents(await rowsOf(page));
    }
  });

  test('a row the island builds itself (missing from the server HTML) has the same three cells and contents as the server row, in both views', async ({ page }) => {
    // 1. the server rows, as rendered (no route yet)
    await page.goto(`${SUB}crates.html`);
    await page.waitForSelector('[data-testid="result-count"]:not([aria-busy="true"])');
    const server = await rowsOf(page);
    expect(server.length).toBeGreaterThan(0);
    // prefer a crate with an empty description: its third cell must stay, empty
    const pick = server.find((r) => r.cells[2] === '') ?? server[0]!;
    const missing = pick.name;
    // 2. drop that crate from the server-rendered list: the search island has to build its row (makeRow in CrateSearch.svelte)
    await page.route('**/crates.html*', async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(new RegExp(`<li role="row" data-name="${missing}">[\\s\\S]*?</li>`), '');
      await route.fulfill({ status: response.status(), contentType: 'text/html; charset=utf-8', body });
    });
    await page.goto(`${SUB}crates.html`);
    await page.waitForSelector('[data-testid="result-count"]:not([aria-busy="true"])');
    // the row in the list now was built by the island from the index, on load
    const built = page.locator(`${ROWS}[data-name="${missing}"]`);
    await expect(built).toHaveCount(1);
    const got = (await rowsOf(page)).find((r) => r.name === missing)!;
    expect(got.cellCount).toBe(CELLS);
    expect(got.cells, 'island-built row contents = server row contents').toEqual(pick.cells);
    // and after a search for it
    await page.fill('input[name="q"]', missing);
    await expect(page.locator(`[data-testid="results"] > li[data-name="${missing}"]`)).toHaveCount(1);
    const shown = await page.locator('[data-testid="results"] > li').count();
    for (const view of ['Cards', 'Table']) {
      await page.getByRole('radio', { name: view }).check();
      await expectThreeCellRows(page, shown);
      expectContents(await rowsOf(page));
    }
  });
});

test.describe('crates list: a long unbroken name on a narrow screen (B1b-r2-3)', () => {
  const LONG = 'cre8or_generic_image_handling_example';
  for (const width of [320, 390]) {
    test(`at ${width} px the page and the row stay within the screen, in cards and in table view`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`${SUB}crates.html`);
      await page.waitForSelector('[data-testid="result-count"]:not([aria-busy="true"])');
      await page.fill('input[name="q"]', LONG);
      const row = page.locator(`${ROWS}[data-name="${LONG}"]`);
      await expect(row).toHaveCount(1);
      for (const view of ['Cards', 'Table']) {
        await page.getByRole('radio', { name: view }).check();
        const fit = await page.evaluate((name) => {
          const root = document.documentElement;
          const li = document.querySelector<HTMLElement>(`[data-testid="results"] > li[data-name="${name}"]`)!;
          const cell = li.firstElementChild as HTMLElement;
          // the elements that stick out past the viewport (diagnosis: which box overflows)
          // visible boxes only: an sr-only element (the header in cards) is clipped to 1 px on purpose
          const offenders = [...document.querySelectorAll<HTMLElement>('body *')]
            .filter((el) => {
              const r = el.getBoundingClientRect();
              // the column header in cards is a 1 px clip box: its cells are not visible
              const head = el.closest<HTMLElement>('.crate-table-head');
              if (head && head.getBoundingClientRect().width <= 1) return false;
              // lot F1: what an ancestor clips (overflow not visible, e.g. the coloured copy of the search text, which scrolls with
              // the input) is not drawn past its edge: the right edge that counts is the clipped one
              let right = r.right;
              for (let a = el.parentElement; a; a = a.parentElement) if (getComputedStyle(a).overflowX !== 'visible') right = Math.min(right, a.getBoundingClientRect().right);
              return el.closest('.sr-only') === null && r.width > 1 && right > window.innerWidth + 1;
            })
            .slice(0, 6)
            .map((el) => `${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 40)}" in <${el.parentElement?.tagName.toLowerCase()} class="${String(el.parentElement?.className).slice(0, 50)}"> right=${Math.round(el.getBoundingClientRect().right)}`);
          return {
            pageOverflow: root.scrollWidth - root.clientWidth,
            rowRight: Math.round(li.getBoundingClientRect().right),
            cellRight: Math.round(cell.getBoundingClientRect().right),
            viewport: window.innerWidth,
            offenders,
          };
        }, LONG);
        expect(fit.offenders, `${view}: elements past the viewport`).toEqual([]);
        expect(fit.pageOverflow, `${view}: page overflow`).toBeLessThanOrEqual(0);
        expect(fit.rowRight, `${view}: row right edge`).toBeLessThanOrEqual(fit.viewport);
        expect(fit.cellRight, `${view}: name cell right edge`).toBeLessThanOrEqual(fit.viewport);
      }
    });
  }
});

// H-A review r1 (P3): a row the search island builds itself (missing from the server HTML) has the SAME dependents cell as the server row
// (CrateSearch.svelte makeRow vs src/components/crates/CrateCard.astro): role=cell, data-meta="dependents", data-one only for a count of 1,
// and the same text. Runs only on a theme that shows the dependents column (search.cardMeta 'dependents', e.g. 99-smoke); skipped elsewhere.
import { test, expect } from './base';
import { SUB } from './helpers';
import { manifest } from './theme';

const DEPENDENTS = manifest.search.cardMeta.includes('dependents');
const ROWS = '[data-testid="results"] > li[role="row"]';

interface CellInfo { attrs: [string, string | null][]; text: string }

test('a dependents cell rebuilt by the island has the same role, attributes and text as the server cell', async ({ page }) => {
  test.skip(!DEPENDENTS, 'this theme shows no dependents column (search.cardMeta)');
  // 1. the server rows: pick a crate whose dependents cell is marked by the server
  await page.goto(`${SUB}crates.html`);
  await page.waitForSelector('[data-testid="result-count"]:not([aria-busy="true"])');
  const cellOf = (name: string) => page.locator(`[data-testid="results"] > li[data-name="${name}"] > [data-meta="dependents"]`);
  const names = await page.locator(`${ROWS}`).evaluateAll((rows) => rows.map((r) => r.getAttribute('data-name') ?? ''));
  let pick = '';
  for (const n of names) if ((await cellOf(n).count()) === 1) { pick = n; break; }
  expect(pick, 'a server row with a dependents cell').not.toBe('');
  const describe = (loc: ReturnType<typeof cellOf>): Promise<CellInfo> => loc.evaluate((el) => ({
    attrs: el.getAttributeNames().sort().map((a) => [a, el.getAttribute(a)] as [string, string | null]),
    text: (el.textContent ?? '').trim(),
  }));
  const server = await describe(cellOf(pick));
  // 2. drop that crate from the server HTML: the island builds its row. The served body must really lack the server row, or the
  //    island would reuse it and this test would compare the cell with itself (checked below).
  const served = { rowRemoved: false, served: false };
  await page.route('**/crates.html*', async (route) => {
    const response = await route.fetch();
    const original = await response.text();
    const body = original.replace(new RegExp(`<li role="row" data-name="${pick}">[\\s\\S]*?</li>`), '');
    served.rowRemoved = body !== original && !body.includes(`data-name="${pick}"`);
    served.served = true;
    await route.fulfill({ status: response.status(), contentType: 'text/html; charset=utf-8', body });
  });
  await page.goto(`${SUB}crates.html`);
  await page.waitForSelector('[data-testid="result-count"]:not([aria-busy="true"])');
  expect(served.served, 'the list page was served through the route').toBe(true);
  expect(served.rowRemoved, `the server row of "${pick}" was removed from the served HTML`).toBe(true);
  await expect(page.locator(`${ROWS}[data-name="${pick}"]`)).toHaveCount(1);
  const built = await describe(cellOf(pick));
  expect(built.attrs, 'island-built dependents cell: same attributes as the server cell').toEqual(server.attrs);
  expect(built.text, 'island-built dependents cell: same text as the server cell').toBe(server.text);
});

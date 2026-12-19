// Site chrome + crate list feedback (owner list 2026-12-09, items 4, 11, 13): the top menu (Docs, Install, Crates, Explore (lot F4), Tags, Publish with
// aria-current), the one-page crate list without suggestion dropdown (the header search keeps its dropdown), old paginated URLs, and the
// legacy `is:spark-declared` URL meaning #spark.
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import { SUB, hydrated, watch } from './helpers';
import { THEME } from './theme';
import { gzipSync } from 'node:zlib';

const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const results = (page: Page) => page.locator('[data-testid="results"] > li a.crate-name');
const sortedNames = async (page: Page) => (await results(page).allTextContents()).map((t) => t.trim()).sort() // textContent (off-screen rows were content-visibility:auto, whose innerText was empty, until the lot M escalation; kept);
let all: string[] = [];
test.beforeAll(async ({ request }) => {
  const idx = await (await request.get(SUB + 'api/v1/index.json')).json();
  all = idx.crates.map((c: { name: string }) => c.name).sort();
});

test.describe('top menu', () => {
  const CURRENT: [string, string | null][] = [
    ['', null],
    ['docs/', 'Docs'],
    ['docs/getting-started.html', 'Docs'],
    ['install.html', 'Install'],
    ['crates.html', 'Crates'],
    ['crates/hal.html', null],
    ['explore.html', 'Explore'], // lot F4 (C41)
    ['explore/embedded.html', 'Explore'],
    ['tags.html', 'Tags'],
    ['docs/publishing.html', 'Publish'],
    ['publish/pending.html', 'Publish'],
  ];
  for (const [path, current] of CURRENT) {
    test(`/${path}: ${current ?? 'no item'} is the current page (aria-current), and only that one`, async ({ page }) => {
      await page.goto(SUB + path);
      const nav = mainNav(page);
      await expect(nav.getByRole('link')).toHaveText(['Docs', 'Install', 'Crates', 'Explore', 'Tags', 'Publish']); // lot F4: Explore after Crates (C41)
      const cur = nav.locator('[aria-current="page"]');
      if (current === null) await expect(cur).toHaveCount(0);
      else await expect(cur).toHaveText(current);
      if (current !== null) await expect(cur).toHaveCount(1);
    });
  }

  test('links point at pages that exist (relative to the page, from the root and from a nested page)', async ({ page, request }) => {
    for (const [path, up] of [['', './'], ['docs/getting-started.html', '../']] as const) {
      await page.goto(SUB + path);
      const hrefs = await mainNav(page).getByRole('link').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
      // B7-7: Docs is the file docs/index.html (a folder URL 404s in `astro preview` with trailingSlash 'never')
      expect(hrefs).toEqual([`${up}docs/index.html`, `${up}install.html`, `${up}crates.html`, `${up}explore.html`, `${up}tags.html`, `${up}docs/publishing.html`]);
      for (const a of await mainNav(page).getByRole('link').all()) {
        const res = await request.get((await a.evaluate((e) => (e as HTMLAnchorElement).href)));
        expect(res.status(), await a.innerText()).toBe(200);
      }
    }
  });

  test('responsive: the menu fits a 320 px viewport (wraps, no horizontal scroll) and a link is reachable by keyboard', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(SUB + 'docs/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    for (const l of await mainNav(page).getByRole('link').all()) await expect(l).toBeVisible();
    await mainNav(page).getByRole('link', { name: 'Docs' }).focus();
    await expect(mainNav(page).getByRole('link', { name: 'Docs' })).toBeFocused();
  });
});

test.describe('crate list page', () => {
  test('every crate on ONE page (no pagination); the in-page box opens no crate suggestion list', async ({ page }) => {
    const w = watch(page, SUB);
    await page.goto(SUB + 'crates.html');
    const box = await hydrated(page);
    // lot F1: a combobox (term suggestions inside a #tag or @login term only, tests/e2e/f1-search.spec.ts), collapsed for plain text
    await expect(box).toHaveAttribute('role', 'combobox');
    await expect(box).toHaveAttribute('aria-expanded', 'false');
    expect(await sortedNames(page)).toEqual(all);
    await expect(page.getByTestId('result-count')).toHaveText(`${all.length} crates`);
    await expect(page.getByRole('navigation', { name: 'Pagination' })).toHaveCount(0);
    await expect(page.locator('#crates-static [data-testid="results"]')).toBeVisible(); // JS adopted the server-rendered list (no second list)
    // typing filters the list below; no popup of any kind
    await box.focus();
    await page.keyboard.type('hal');
    await expect(page.getByTestId('result-count')).not.toHaveText(`${all.length} crates`);
    const got = await sortedNames(page);
    expect(got.length).toBeGreaterThan(0);
    expect(got.length).toBeLessThan(all.length);
    await expect(page).toHaveURL(SUB + 'crates.html?q=hal');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(page.getByRole('option', { name: /^hal\b/ })).toHaveCount(0);
    await box.press('ArrowDown');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    // clearing the filter brings every crate back, still on one page
    await page.getByRole('button', { name: 'Clear search' }).click();
    expect(await sortedNames(page)).toEqual(all);
    w.assertClean();
  });

  test('the header search of a reading page keeps its suggestion dropdown', async ({ page }) => {
    await page.goto(SUB + 'crates/hal.html');
    await page.locator('[data-site-search]').click();
    const box = page.locator('header').getByRole('combobox', { name: 'Search crates (header)' });
    await expect(box).toBeFocused();
    await box.pressSequentially('hal', { delay: 10 });
    await expect(page.locator('header').getByRole('listbox', { name: 'Crate suggestions' })).toBeVisible();
    await expect(page.locator('header').getByRole('option').first()).toBeVisible();
  });

  test('old paginated URLs: ?page=N shows the whole list; crates/page-N.html redirects to it (no 404)', async ({ page }) => {
    await page.goto(SUB + 'crates.html?page=3');
    await hydrated(page);
    expect(await sortedNames(page)).toEqual(all);
    await page.goto(SUB + 'crates/page-2.html');
    await page.waitForURL(SUB + 'crates.html');
    await hydrated(page);
    expect(await sortedNames(page)).toEqual(all);
    const pages = Math.ceil(all.length / 50);
    for (const n of [2, pages]) expect((await page.request.get(SUB + `crates/page-${n}.html`)).status(), `page-${n}`).toBe(200);
    // the stub range is fixed (write-stubs.mjs), not tied to today's crate count
    expect((await page.request.get(SUB + `crates/page-${pages + 1}.html`)).status(), 'a page from a larger registry still resolves').toBe(200);
    expect((await page.request.get(SUB + 'crates/page-41.html')).status(), 'beyond the fixed bound').toBe(404);
  });

  test.describe('no JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('the full list is rendered at build time (every crate once, A-Z), page weight stays small', async ({ page, request }) => {
      await page.goto(SUB + 'crates.html');
      const names = (await page.locator('#crates-static [data-testid="results"] > li a.crate-name').allTextContents()).map((t) => t.trim()); // textContent (rows were content-visibility:auto until the lot M escalation; kept: independent of layout)
      expect(names).toEqual(all);
      await expect(page.locator('#crates-static')).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'Pagination' })).toHaveCount(0);
      const html = await (await request.get(SUB + 'crates.html')).body();
      // The official page-weight budget is the transferred byte (CDC §5, measured by theme-contract.spec.ts). Under 00-base the raw HTML
      // is also guarded internally (an orchestrator choice at lot B3, not an owner decision): 550 000 B. The guard was 450 000 B; lot B5
      // (review r2) raised it to 500 000 B because R10 (CAHIER: each version of a row is a link to its release page) adds ~36 KB of
      // version links (about 870 rows). The markup of the list is not reduced. R9 table semantics add ~41 KB raw on top.
      // 2026-12-17 (lot F4, orchestrator decision): raised to 550 000 B. Lot F1 renders the search facets at build time (16 values per
      // group, unchanged) plus the syntax help, which brought the page to 499 374 B, leaving only 626 B under 500 000 B. This remains an
      // internal guard, not an owner decision: the crate list page is exempt from the transferred-byte budget.
      // Decision of the owner (2026-12-16): the crate list is an exception to the 160 KiB ceiling. For every other theme its gzip weight
      // is measured and written to the test output, not asserted (theme-contract.spec.ts does the same).
      if (THEME === '00-base') {
        expect(html.length, 'raw HTML of the crate list (00-base)').toBeLessThan(550_000);
      } else {
        const gz = gzipSync(html).length;
        console.log(`[weight] ${THEME} crates list (gzip): ${gz} B = ${(gz / 1024).toFixed(1)} KiB (measured only)`);
      }
    });
    test('an old page URL still lands on the list (meta refresh works without JS)', async ({ page }) => {
      await page.goto(SUB + 'crates/page-2.html');
      await page.waitForURL(SUB + 'crates.html');
      await expect(page.locator('#crates-static')).toBeVisible();
    });
  });
});

test.describe('SPARK is the #spark tag', () => {
  for (const path of ['crates.html']) {
    test(`${path}?q=is:spark-declared (old URL) lists exactly the #spark crates`, async ({ page }) => {
      await page.goto(SUB + path + '?q=%23spark');
      await hydrated(page);
      const spark = await sortedNames(page);
      expect(spark.length).toBeGreaterThan(0);
      await page.goto(SUB + path + '?q=is%3Aspark-declared');
      await hydrated(page);
      expect(await sortedNames(page)).toEqual(spark);
      await page.goto(SUB + path + '?q=is%3Aspark');
      await hydrated(page);
      expect(await sortedNames(page)).toEqual(spark);
    });
  }
});

// 11:200-202: /crates.html?page=N, 50 per page, with and without JS (page 2 boundary items).
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import AxeBuilder from '@axe-core/playwright';
import { SUB, hydrated, watch } from './helpers';

const PAGE = 50;
let names: string[] = [];
test.beforeAll(async ({ request }) => {
  const idx = await (await request.get(SUB + 'api/v1/index.json')).json();
  names = idx.crates.map((c: { name: string }) => c.name).sort((a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0));
});
const slice = (n: number) => names.slice((n - 1) * PAGE, n * PAGE);
const shownNames = (page: Page) => page.locator('[data-testid="results"] > li a.text-lg').allInnerTexts();
const pagination = (page: Page) => page.getByRole('navigation', { name: 'Pagination' });

test('island: default page is 1 with 50 items and a labelled pagination nav', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'crates.html');
  await hydrated(page);
  expect(await shownNames(page)).toEqual(slice(1));
  await expect(pagination(page)).toBeVisible();
  await expect(pagination(page).getByRole('link', { name: 'Page 1', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(pagination(page).getByText('Previous')).toHaveAttribute('aria-disabled', 'true');
  w.assertClean();
});

test('island: ?page=2 renders items 51-100 (boundary items correct) and keeps the URL', async ({ page }) => {
  await page.goto(SUB + 'crates.html?page=2');
  await hydrated(page);
  const got = await shownNames(page);
  expect(got).toHaveLength(PAGE);
  expect(got[0]).toBe(names[PAGE]);
  expect(got.at(-1)).toBe(names[2 * PAGE - 1]);
  expect(got).not.toContain(names[PAGE - 1]);
  await expect(pagination(page).getByRole('link', { name: 'Page 2', exact: true })).toHaveAttribute('aria-current', 'page');
  expect(page.url()).toBe(SUB + 'crates.html?page=2');
});

test('island: clicking Next/number updates the URL (pushState), the slice, and focus moves to the results', async ({ page }) => {
  await page.goto(SUB + 'crates.html');
  await hydrated(page);
  await pagination(page).getByRole('link', { name: 'Next' }).click();
  await expect(page).toHaveURL(SUB + 'crates.html?page=2');
  expect(await shownNames(page)).toEqual(slice(2));
  await expect(page.getByRole('group', { name: /Results, page 2 of 18/ })).toBeFocused();
  await pagination(page).getByRole('link', { name: 'Page 3', exact: true }).click();
  await expect(page).toHaveURL(SUB + 'crates.html?page=3');
  expect(await shownNames(page)).toEqual(slice(3));
  await pagination(page).getByRole('link', { name: 'Page 1', exact: true }).click();
  await expect(page).toHaveURL(SUB + 'crates.html'); // page 1 has no ?page
  expect(await shownNames(page)).toEqual(slice(1));
  await page.goBack();
  await expect(page).toHaveURL(SUB + 'crates.html?page=3');
  expect(await shownNames(page)).toEqual(slice(3));
});

test('island: last page holds the remainder; beyond the end clamps; junk means page 1', async ({ page }) => {
  const last = Math.ceil(names.length / PAGE);
  await page.goto(SUB + `crates.html?page=${last}`);
  await hydrated(page);
  expect(await shownNames(page)).toEqual(slice(last));
  await expect(pagination(page).getByText('Next')).toHaveAttribute('aria-disabled', 'true');
  await page.goto(SUB + 'crates.html?page=9999');
  await hydrated(page);
  expect(await shownNames(page)).toEqual(slice(last));
  for (const junk of ['abc', '0', '-2', '1.5', '']) {
    await page.goto(SUB + `crates.html?page=${junk}`);
    await hydrated(page);
    expect(await shownNames(page), junk).toEqual(slice(1));
  }
});

test('island: a filtered list is paginated too; a new query resets to page 1', async ({ page }) => {
  await page.goto(SUB + 'crates.html?q=%23embedded&page=2');
  const box = await hydrated(page);
  const count = Number((await page.getByTestId('result-count').innerText()).match(/\d+/)![0]);
  expect(count).toBeGreaterThan(PAGE);
  expect((await shownNames(page)).length).toBe(Math.min(PAGE, count - PAGE));
  await box.fill('hal');
  await expect(page).toHaveURL(/q=hal$/); // no leftover &page=2
  await expect(pagination(page)).toHaveCount(0); // < 50 results: no navigation
});

test('island: sort change resets to page 1 and is reflected in the URL', async ({ page }) => {
  await page.goto(SUB + 'crates.html?page=3');
  await hydrated(page);
  await page.getByLabel('Sort').selectOption('name-desc');
  await expect(page).toHaveURL(SUB + 'crates.html?sort=name-desc');
  expect((await shownNames(page))[0]).toBe(names.at(-1));
});

test.describe('no JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  const items = (page: Page) => page.locator('[data-testid="static-results"] > li > a').allInnerTexts();

  test('crates.html is page 1 (50 items); Next leads to the static page 2 whose boundary items are correct', async ({ page }) => {
    const w = watch(page, SUB);
    await page.goto(SUB + 'crates.html');
    expect(await items(page)).toEqual(slice(1));
    const nav = pagination(page);
    await expect(nav.getByRole('link', { name: 'Page 1', exact: true })).toHaveAttribute('aria-current', 'page');
    await nav.getByRole('link', { name: 'Next' }).click();
    await expect(page).toHaveURL(SUB + 'crates/page-2.html');
    const got = await items(page);
    expect(got).toHaveLength(PAGE);
    expect(got[0]).toBe(names[PAGE]);
    expect(got.at(-1)).toBe(names[2 * PAGE - 1]);
    await expect(pagination(page).getByRole('link', { name: 'Page 2', exact: true })).toHaveAttribute('aria-current', 'page');
    await pagination(page).getByRole('link', { name: 'Previous' }).click();
    await expect(page).toHaveURL(SUB + 'crates.html');
    w.assertClean();
  });

  test('every static page loads with 200 and the last one holds the remainder', async ({ page }) => {
    const last = Math.ceil(names.length / PAGE);
    for (let n = 2; n <= last; n++) {
      const res = await page.goto(SUB + `crates/page-${n}.html`);
      expect(res!.status(), `page ${n}`).toBe(200);
    }
    expect(await items(page)).toEqual(slice(last));
    await expect(pagination(page).getByText('Next')).toHaveAttribute('aria-disabled', 'true');
  });
});

for (const scheme of ['light', 'dark'] as const) {
  test(`axe: crates.html page 2 with pagination (${scheme}), static page 2 (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    for (const [url, ready] of [[SUB + 'crates.html?page=2', true], [SUB + 'crates/page-2.html', false]] as const) {
      await page.goto(url, { waitUntil: 'networkidle' });
      if (ready) await hydrated(page);
      const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      const summary = res.violations.map((v) => `${v.id}: ${v.nodes.map((x) => x.target.join(' ')).join(' ;; ')}`);
      expect(summary, `${url}\n${summary.join('\n')}`).toEqual([]);
    }
  });
}

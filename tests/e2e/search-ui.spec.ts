import { test, expect } from '@playwright/test';
import { SUB, hydrated } from './helpers';

test.describe('no JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('crates.html: static list + plain GET form, no "Loading", no dead combobox', async ({ page }) => {
    await page.goto(SUB + 'crates.html');
    await expect(page.getByText(/Loading crates/)).toHaveCount(0);
    await expect(page.getByRole('combobox')).toHaveCount(0);
    const form = page.locator('main form[method="get"][action$="crates.html"]');
    await expect(form).toHaveCount(1);
    await expect(form.locator('input[name="q"]')).toBeVisible();
    await expect(page.locator('#crates-static')).toBeVisible();
    // page 1 of the static list only (50 per page); the rest is reachable through the numbered navigation
    expect(await page.locator('#crates-static [data-testid="static-results"] > li').count()).toBe(50);
    await expect(page.getByRole('navigation', { name: 'Pagination' })).toBeVisible();
  });
});

test.describe('sort select shows the effective order', () => {
  test('filter-only query: Relevance disabled, A–Z displayed; text query: Relevance selectable', async ({ page }) => {
    await page.goto(SUB + 'crates.html?q=%23spark');
    await hydrated(page);
    const sort = page.getByLabel('Sort');
    const relevance = sort.locator('option[value="relevance"]');
    await expect(sort).toHaveValue('name-asc');
    await expect(relevance).toBeDisabled();

    await page.goto(SUB + 'crates.html');
    await hydrated(page);
    await expect(sort).toHaveValue('name-asc');
    await expect(relevance).toBeDisabled();

    await page.getByRole('combobox', { name: 'Search crates' }).fill('hal');
    await expect(relevance).toBeEnabled();
    await expect(sort).toHaveValue('relevance');

    await sort.selectOption('name-desc');
    await page.getByRole('combobox', { name: 'Search crates' }).fill('#spark');
    await expect(sort).toHaveValue('name-desc');
  });
});

import { test, expect } from './base';
import { SUB, FIX } from './helpers';
import { SEARCH_PREFIX } from '../fixtures/external/routes.mts';

test('header and nav', async ({ page }) => {
  await page.goto(SUB);
  await expect(page.locator('header')).toMatchAriaSnapshot({ name: 'header.aria.yml' });
});

test('home stats', async ({ page }) => {
  await page.goto(SUB);
  await expect(page.getByRole('region', { name: 'Index statistics' })).toMatchAriaSnapshot({ name: 'home-stats.aria.yml' });
});

test('hal facts aside', async ({ page }) => {
  await page.goto(SUB + 'crates/hal.html');
  await expect(page.getByRole('complementary', { name: 'Crate facts' })).toMatchAriaSnapshot({ name: 'hal-facts.aria.yml' });
});

test('search combobox with open listbox', async ({ page }) => {
  await page.goto(FIX); // fixture site home: the suggestions come from the synthetic zzqa_* crates (the crates page has no dropdown)
  const box = page.getByRole('combobox', { name: 'Search crates' });
  await expect(box).toBeVisible();
  await expect(box).toMatchAriaSnapshot({ name: 'combobox-closed.aria.yml' });
  await box.fill(SEARCH_PREFIX);
  await expect(page.getByRole('option').first()).toBeVisible();
  await expect(page.getByRole('listbox', { name: 'Crate suggestions' })).toMatchAriaSnapshot({ name: 'listbox-suggestions.aria.yml' });
});

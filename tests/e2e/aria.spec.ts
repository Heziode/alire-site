import { test, expect } from './base';
import { SUB, FIX } from './helpers';
import { SEARCH_PREFIX } from '../fixtures/external/routes.mts';
import { assertCiCard } from './ci-card';

test('header and nav', async ({ page }) => {
  await page.goto(SUB);
  await expect(page.locator('header')).toMatchAriaSnapshot({ name: 'header.aria.yml' });
});

test('home stats', async ({ page }) => {
  await page.goto(SUB);
  await expect(page.getByRole('region', { name: 'Index statistics' })).toMatchAriaSnapshot({ name: 'home-stats.aria.yml' });
});

test('hal facts aside', async ({ page, request }) => {
  await page.goto(SUB + 'crates/hal.html');
  const aside = page.getByRole('complementary', { name: 'Crate facts' });
  // The CI card depends on the synced crate-CI tree (results, or none), which ci.yml does not sync: the baseline freezes the aside's
  // structure and the CI region with its heading only, and assertCiCard checks the part that varies against the live ci.json.
  await expect(aside).toMatchAriaSnapshot({ name: 'hal-facts.aria.yml' });
  await assertCiCard(page, request, { base: SUB, crate: 'hal', version: '1.0.0' });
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

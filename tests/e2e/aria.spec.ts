import { manifest, homeHas, themeWordmark } from './theme';
import { test, expect } from './base';
import { SUB, FIX } from './helpers';
import { SEARCH_PREFIX } from '../fixtures/external/routes.mts';
import { assertCiCard } from './ci-card';

test('header and nav', async ({ page }) => {
  await page.goto(SUB);
  await expect(page.locator('header')).toMatchAriaSnapshot({ name: 'header.aria.yml' });
});

test('home stats', async ({ page }) => {
  test.skip(!homeHas('stats'), 'theme: layout.home.sections has no stats');
  await page.goto(SUB);
  await expect(page.getByRole('region', { name: 'Index statistics' })).toMatchAriaSnapshot({ name: 'home-stats.aria.yml' });
});

test('hal facts aside', async ({ page, request }) => {
  test.skip(manifest.layout.crate.facts === 'top', 'theme: layout.crate.facts top (the aside is a band; its order and sticky rules are checked in theme-b2.spec.ts)');
  await page.goto(SUB + 'crates/hal.html');
  const aside = page.getByRole('complementary', { name: 'Crate facts' });
  // The facts aside has no CI part any more (CDC C27 retired): the baseline freezes its structure.
  await expect(aside).toMatchAriaSnapshot({ name: 'hal-facts.aria.yml' });
  // The crate-CI card is on the Builds tab (C26); its part that varies is checked against the live ci.json there.
  await page.goto(SUB + 'crates/hal/builds.html');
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

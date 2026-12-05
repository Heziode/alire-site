// T7-logo: the header wordmark folds "alire" -> "alr" while scrolling down and unfolds back at the top (CSS scroll-driven
// animation, no JS). No live data is used: the page is made scrollable by the test itself (D-J14).
import { test, expect, type Page } from '@playwright/test';
import { SUB } from './helpers';

type Win = { __cls: number };
const letterE = (page: Page) => page.locator('header .wm-E');
const opacity = (page: Page) => letterE(page).evaluate((e) => Number(getComputedStyle(e).opacity));
const tall = (page: Page) => page.evaluate(() => { document.body.style.minHeight = '300vh'; });
const scrollTo = (page: Page, y: number) => page.evaluate((v) => window.scrollTo(0, v), y);
const navX = (page: Page) => page.getByRole('navigation', { name: 'Main' }).evaluate((e) => e.getBoundingClientRect().x);
const homeLink = (page: Page) => page.getByRole('banner').getByRole('link', { name: 'Alire home' });

test('header logo: alire at the top, folded to alr when scrolled down, alire again back at the top; name and nav stay put', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(SUB);
  await tall(page);
  await expect(homeLink(page)).toHaveCount(1);
  expect(await opacity(page)).toBe(1);
  const x0 = await navX(page);

  await scrollTo(page, 600);
  await expect.poll(() => opacity(page)).toBe(0);
  await expect(homeLink(page)).toHaveCount(1);
  await expect(homeLink(page)).toBeInViewport(); // sticky header: the folded logo is on screen while scrolled
  expect(await navX(page)).toBe(x0);

  await scrollTo(page, 0);
  await expect.poll(() => opacity(page)).toBe(1);
  expect(await navX(page)).toBe(x0);
  await expect(homeLink(page)).toHaveAccessibleName('Alire home');
});

test('header logo: mid-scroll is a partial fold (scroll-linked, reversible)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(SUB);
  await tall(page);
  await scrollTo(page, 60);
  await expect.poll(async () => { const o = await opacity(page); return o > 0 && o < 1; }).toBe(true);
});

test('header logo: prefers-reduced-motion keeps the static "alire" wordmark (no animation; same path as an unsupported browser)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(SUB);
  await tall(page);
  await scrollTo(page, 600);
  for (const sel of ['.wm-L', '.wm-R', '.wm-I', '.wm-E', '.wm-stem', '.wm-ltip'])
    expect(await page.locator(`header ${sel}`).evaluate((e) => getComputedStyle(e).animationName), sel).toBe('none');
  expect(await opacity(page)).toBe(1);
  await expect(homeLink(page)).toHaveAccessibleName('Alire home');
});

test('header logo: folding and unfolding cause no layout shift', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    (window as unknown as Win).__cls = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) (window as unknown as Win).__cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto(SUB);
  await tall(page);
  await scrollTo(page, 600);
  await expect.poll(() => opacity(page)).toBe(0);
  await scrollTo(page, 0);
  await expect.poll(() => opacity(page)).toBe(1);
  expect(await page.evaluate(() => (window as unknown as Win).__cls)).toBeLessThan(0.01);
});

// T7-logo (L3 logo, owner feedback 2026-12-09 #6): the header wordmark is "Alire" at the top of the page and "alr" once the page is scrolled past 8 px; it
// unfolds only at the real top (hysteresis) and always prints as "alire". Two discrete states switched by
// public/assets/site.js (html.wm-folded) with a CSS transition. No live data is used:
// the page is made scrollable by the test itself (D-J14).
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import { SUB } from './helpers';

type Win = { __cls: number };
const letterE = (page: Page) => page.locator('header .al-e');
const opacity = (page: Page) => letterE(page).evaluate((e) => Number(getComputedStyle(e).opacity));
const tall = (page: Page) => page.evaluate(() => { document.body.style.minHeight = '300vh'; });
// Scrolls, then waits two frames so the (async) scroll event has reached site.js.
const scrollTo = (page: Page, y: number) => page.evaluate((v) => new Promise<void>((r) => {
  window.scrollTo(0, v);
  requestAnimationFrame(() => requestAnimationFrame(() => r()));
}), y);
const isFolded = (page: Page) => page.evaluate(() => document.documentElement.classList.contains('wm-folded'));
const navX = (page: Page) => page.getByRole('navigation', { name: 'Main' }).evaluate((e) => e.getBoundingClientRect().x);
const homeLink = (page: Page) => page.getByRole('banner').getByRole('link', { name: 'Alire home' });
const folded = (page: Page) => expect.poll(() => opacity(page)).toBe(0);
const unfolded = (page: Page) => expect.poll(() => opacity(page)).toBe(1);

test('header logo: alire at the top, alr when scrolled (also stopped at 60px and 300px), alire again only back at the top; name and nav stay put', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(SUB);
  await tall(page);
  await expect(homeLink(page)).toHaveCount(1);
  expect(await opacity(page)).toBe(1);
  const x0 = await navX(page);

  await scrollTo(page, 60); // no intermediate state: fully folded once the transition has run
  await folded(page);
  await scrollTo(page, 600);
  await folded(page);
  await scrollTo(page, 300); // scrolling up but not at the top: still folded
  await page.waitForTimeout(600);
  expect(await opacity(page)).toBe(0);
  await expect(homeLink(page)).toBeInViewport(); // sticky header: the folded logo is on screen while scrolled
  expect(await navX(page)).toBe(x0);

  await scrollTo(page, 0);
  await unfolded(page);
  expect(await navX(page)).toBe(x0);
  await expect(homeLink(page)).toHaveAccessibleName('Alire home');
});

test('header logo: unfolds only at the real top — 4 px stays folded, 7<->9 px jitter never unfolds, 0 unfolds', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(SUB);
  await tall(page);
  await scrollTo(page, 300);
  await folded(page);
  await scrollTo(page, 4); // near the top but not at it: still "alr"
  await page.waitForTimeout(600);
  expect(await isFolded(page)).toBe(true);
  expect(await opacity(page)).toBe(0);
  for (let i = 0; i < 6; i++) { // jitter around the fold threshold
    await scrollTo(page, 7);
    expect(await isFolded(page)).toBe(true);
    await scrollTo(page, 9);
    expect(await isFolded(page)).toBe(true);
  }
  await page.waitForTimeout(600);
  expect(await opacity(page)).toBe(0);
  await scrollTo(page, 0);
  expect(await isFolded(page)).toBe(false);
  await unfolded(page);
});

test('header logo: a page loaded mid-scroll shows "alr"; loaded at the top shows "alire"', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => { document.documentElement.style.minHeight = '300vh'; });
  await page.goto(SUB);
  expect(await isFolded(page)).toBe(false);
  expect(await opacity(page)).toBe(1);
  await scrollTo(page, 600);
  await folded(page);
  await page.reload(); // the browser restores the scroll position on reload
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(8);
  await expect.poll(() => isFolded(page)).toBe(true);
  await folded(page);
});

test('header logo: printing a scrolled page shows the full "alire"', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(SUB);
  await tall(page);
  await scrollTo(page, 600);
  await folded(page);
  await page.emulateMedia({ media: 'print' });
  expect(await isFolded(page)).toBe(true); // state unchanged, the print style overrides it
  await unfolded(page);
  expect(await letterE(page).evaluate((e) => getComputedStyle(e).transform)).toBe('matrix(1, 0, 0, 1, 0, 0)');
  await page.emulateMedia({ media: 'screen' });
  await folded(page);
});

test('header logo: prefers-reduced-motion switches state instantly (no transition)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(SUB);
  await tall(page);
  expect(await letterE(page).evaluate((e) => getComputedStyle(e).transitionDuration)).toBe('0s');
  await scrollTo(page, 600);
  await folded(page);
  await expect(homeLink(page)).toHaveAccessibleName('Alire home');
  await scrollTo(page, 0);
  await unfolded(page);
});

test('header logo: with motion allowed the fold is a transition', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(SUB);
  expect(await letterE(page).evaluate((e) => getComputedStyle(e).transitionDuration)).not.toBe('0s');
});

test.describe('no JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('header logo: stays "alire" with no script, and the name is intact', async ({ page }) => {
    await page.goto(SUB);
    expect(await opacity(page)).toBe(1);
    await expect(homeLink(page)).toHaveAccessibleName('Alire home');
  });
});

test('header logo: folding and unfolding cause no layout shift', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  // Only shifts AFTER the page has settled count: this test is about the fold, not page load. Load-time shifts (web font
  // swap: text moves 1-4px on Linux Chromium, ~0.006-0.014 in total) were summed in before and failed it ~half the time
  // in a Linux container. Filtering by entry startTime (not resetting a counter) also drops load entries delivered late.
  await page.addInitScript(() => {
    const w = window as unknown as Win & { __since: number };
    w.__cls = 0;
    w.__since = Infinity;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean; startTime: number }[]) {
        if (!e.hadRecentInput && e.startTime >= w.__since) w.__cls += e.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto(SUB);
  await tall(page);
  await page.evaluate(() => document.fonts.ready.then(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => {
    (window as unknown as { __since: number }).__since = performance.now();
    r();
  })))));
  await scrollTo(page, 600);
  await folded(page);
  await scrollTo(page, 0);
  await unfolded(page);
  expect(await page.evaluate(() => (window as unknown as Win).__cls)).toBeLessThan(0.01);
});

test('header logo: the page loads the theme bootstrap and the one site script once each, and no other script (no framework JS)', async ({ page }) => {
  await page.goto(SUB + 'status.html');
  expect(await page.locator('script[src]').evaluateAll((s) => s.map((e) => e.getAttribute('src')))).toEqual(['./assets/theme-init.js', './assets/site.js']);
});

import { type Page } from '@playwright/test';
import { test, expect } from './base';
import { SUB } from './helpers';

// Lot HC: the compact theme switch (one icon button opening a menu) and the View Transition of a Light / Dark change.
// The transition is observed through a wrapper installed before the page's scripts: it counts the calls and forwards them.
const trigger = (page: Page) => page.getByRole('button', { name: /^Theme:/ });
const menu = (page: Page) => page.getByRole('menu', { name: 'Theme' });
const choose = async (page: Page, name: string) => {
  if ((await trigger(page).getAttribute('aria-expanded')) !== 'true') await trigger(page).click();
  await menu(page).getByRole('menuitemradio', { name, exact: true }).click();
};
const transitions = (page: Page) => page.evaluate(() => (window as unknown as { __vt: number }).__vt);
const countTransitions = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { __vt: number };
    w.__vt = 0;
    const real = Document.prototype.startViewTransition;
    if (!real) return;
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value(cb: () => void) {
        w.__vt += 1;
        return real.call(document, cb);
      },
    });
  });

test.describe('theme switch: a View Transition on a Light / Dark change (lot HC)', () => {
  test('a change of theme starts a View Transition and ends on the new theme', async ({ page }) => {
    await countTransitions(page);
    await page.goto(SUB + 'crates/hal.html');
    await choose(page, 'Dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await transitions(page)).toBe(1);
  });

  test('with reduced motion no View Transition runs, and the change is still applied at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await countTransitions(page);
    await page.goto(SUB + 'crates/hal.html');
    await choose(page, 'Dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await transitions(page)).toBe(0);
  });

  test('without the API the change is instant and nothing fails', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      Object.defineProperty(document, 'startViewTransition', { configurable: true, value: undefined });
    });
    await page.goto(SUB + 'crates/hal.html');
    await choose(page, 'Dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(trigger(page)).toHaveAttribute('aria-label', 'Theme: Dark');
    expect(errors).toEqual([]);
  });

  test('the socle script starts the transition only behind a reduced-motion guard', async ({ request }) => {
    const js = await (await request.get(SUB + 'assets/site.js')).text();
    expect(js).toContain('startViewTransition');
    expect(js).toContain('prefers-reduced-motion: reduce');
  });
});

test.describe('theme switch: the menu button (lot HC)', () => {
  test('the trigger is an icon button with an accessible name, collapsed by default; the menu is named Theme', async ({ page }) => {
    await page.goto(SUB);
    const t = trigger(page);
    await expect(t).toHaveAttribute('aria-haspopup', 'menu');
    await expect(t).toHaveAttribute('aria-expanded', 'false');
    await expect(t).toHaveAttribute('aria-label', 'Theme: System (light in use)');
    await expect(menu(page)).toBeHidden();
    await t.click();
    await expect(t).toHaveAttribute('aria-expanded', 'true');
    await expect(menu(page)).toBeVisible();
    await expect(menu(page).getByRole('menuitemradio', { name: 'System' })).toHaveAttribute('aria-checked', 'true');
  });

  test('a click outside closes the menu without changing the theme', async ({ page }) => {
    await page.goto(SUB);
    await trigger(page).click();
    await expect(menu(page)).toBeVisible();
    await page.mouse.click(5, 400);
    await expect(menu(page)).toBeHidden();
    await expect(page.locator('html')).toHaveAttribute('data-theme-pref', 'system');
  });

  test('Tab closes the menu and leaves the page order intact', async ({ page }) => {
    await page.goto(SUB);
    await trigger(page).focus();
    await page.keyboard.press('ArrowDown');
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(menu(page)).toBeHidden();
    await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false');
  });

  // F1 (review r1): Tab / Shift+Tab from an OPEN menu must continue from the trigger, exactly as from the trigger itself. A hidden list that
  // still holds the focus made the browser restart from the top of the document.
  test('Tab and Shift+Tab from the open menu go where they go from the trigger (next / previous control)', async ({ page }) => {
    await page.goto(SUB + 'crates/hal.html');
    // H-A: identity of the focused control, not its markup: the header search swaps its plain form for the island on the first focus
    // (B7-1), and with JS its Search button is hidden (owner decision), so the control before the trigger is the field itself.
    const focused = () => page.evaluate(() => {
      const el = document.activeElement;
      return el ? `${el.tagName}|${el.getAttribute('name') ?? el.getAttribute('data-slot') ?? ''}|${el.textContent?.trim() ?? ''}` : '';
    });
    const t = trigger(page);
    await t.focus();
    await page.keyboard.press('Tab');
    const nextFromTrigger = await focused();
    await t.focus();
    await page.keyboard.press('Shift+Tab');
    const prevFromTrigger = await focused();
    expect(nextFromTrigger).not.toBe(prevFromTrigger);
    await t.click();
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(menu(page)).toBeHidden();
    expect(await focused(), 'Tab from the open menu: the control after the trigger').toBe(nextFromTrigger);
    await t.click();
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press('Shift+Tab');
    await expect(menu(page)).toBeHidden();
    expect(await focused(), 'Shift+Tab from the open menu: the control before the trigger').toBe(prevFromTrigger);
  });

  test('the menu items are not in the Tab order (the menu is entered with the trigger)', async ({ page }) => {
    await page.goto(SUB);
    await trigger(page).click();
    const items = page.getByRole('menuitemradio');
    for (const i of [0, 1, 2]) await expect(items.nth(i)).toHaveAttribute('tabindex', '-1');
  });

  test('choosing an item keeps it checked after a reload (persistence)', async ({ page }) => {
    await page.goto(SUB + 'crates/hal.html');
    await choose(page, 'Light');
    await expect(trigger(page)).toHaveAttribute('aria-label', 'Theme: Light');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await trigger(page).click();
    await expect(menu(page).getByRole('menuitemradio', { name: 'Light' })).toHaveAttribute('aria-checked', 'true');
    await expect(menu(page).getByRole('menuitemradio', { name: 'System' })).toHaveAttribute('aria-checked', 'false');
  });
});

test.describe('theme switch: header width (lot HC, before / after)', () => {
  for (const width of [1440, 1280]) {
    test(`header search width at ${width} px is measured (reported, not asserted)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      // the header search is not on the home page nor on the list page (its own search there): a crate page carries it
      await page.goto(SUB + 'crates/hal.html');
      const box = await page.locator('[data-slot="header-search"]').boundingBox();
      const control = await page.locator('[data-slot="theme-toggle"]').boundingBox();
      console.log(`HC-MEASURE width=${width} header-search=${Math.round(box?.width ?? -1)} trigger=${Math.round(control?.width ?? -1)}`);
      expect(box).not.toBeNull();
      // F2: the header search never gets narrower than before the lot (288 px); the freed room goes to it, up to --header-search-max
      expect(box!.width).toBeGreaterThanOrEqual(288);
    });
  }
});

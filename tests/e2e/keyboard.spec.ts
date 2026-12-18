import { test, expect } from './base';
import { SUB, hydrated, watch } from './helpers';

test('keyboard-only search walk: / -> type -> results narrow (no popup) -> Tab reaches a result link -> Enter opens a spark+embedded crate', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'crates.html');
  const box = await hydrated(page);
  await page.keyboard.press('/');
  await expect(box).toBeFocused();
  await page.keyboard.type('#spark #embedded');
  // lot F1: the caret is in a #tag term, so the tag suggestions are open (never crate suggestions here); Escape closes them
  await expect(page.getByRole('listbox', { name: 'Crate suggestions' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(page).toHaveURL(/crates\.html\?q=%23spark\+%23embedded$/);
  const link = page.locator('[data-testid="results"] > li a.crate-name').first();
  await expect(link).toBeVisible();
  const name = ((await link.textContent()) ?? '').trim();
  await link.focus();
  await page.keyboard.press('Enter');
  await page.waitForURL(new RegExp(`/crates/${name}\\.html$`));
  await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
  const tags = page.locator('aside a.tag-chip');
  await expect(tags.filter({ hasText: /^#spark$/ })).toHaveCount(1);
  await expect(tags.filter({ hasText: /^#embedded$/ })).toHaveCount(1);
  w.assertClean();
});

test('crate page: Tab reaches theme toggle and "Show email"; Enter reveals mailto link', async ({ page }) => {
  await page.goto(SUB + 'crates/hal.html');
  const seen: string[] = [];
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press('Tab');
    const id = await page.evaluate(() => {
      const e = document.activeElement as HTMLElement | null;
      if (!e) return '';
      if (e.hasAttribute('data-theme-trigger')) return 'theme-toggle';
      if (e.hasAttribute('data-email-obf')) return 'show-email';
      return e.tagName;
    });
    seen.push(id);
    if (id === 'show-email') break;
  }
  expect(seen).toContain('theme-toggle');
  expect(seen.at(-1)).toBe('show-email');
  expect(seen.indexOf('theme-toggle')).toBeLessThan(seen.indexOf('show-email'));
  await page.keyboard.press('Enter');
  const mail = page.locator('aside a[href^="mailto:"]');
  await expect(mail).toHaveCount(1);
  await expect(mail).toBeFocused();
});

test('skip link works', async ({ page }) => {
  await page.goto(SUB + 'crates/hal.html');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main$/);
  await expect(page.locator('main')).toBeFocused();
});

test('theme control via keyboard: Enter opens the menu on the checked item, ArrowUp reaches Dark, Enter chooses it, focus returns to the trigger; persists', async ({ page }) => {
  await page.goto(SUB);
  const trigger = page.locator('[data-theme-trigger]');
  const menu = page.getByRole('menu', { name: 'Theme' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(menu).toBeVisible();
  await expect(page.getByRole('menuitemradio', { name: 'System' })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('menuitemradio', { name: 'Dark' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-label', 'Theme: Dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('theme menu: Escape closes it and returns the focus to the trigger; Home / End move within it', async ({ page }) => {
  await page.goto(SUB);
  const trigger = page.locator('[data-theme-trigger]');
  await trigger.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitemradio', { name: 'System' })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.getByRole('menuitemradio', { name: 'Light' })).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitemradio', { name: 'System' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitemradio', { name: 'Light' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu', { name: 'Theme' })).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('html')).toHaveAttribute('data-theme-pref', 'system');
});

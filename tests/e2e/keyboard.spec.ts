import { test, expect } from '@playwright/test';
import { SUB, hydrated, watch } from './helpers';

test('keyboard-only search walk: / -> type -> ArrowDown x2 -> Enter lands on a spark+embedded crate', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'crates.html');
  const box = await hydrated(page);
  await page.keyboard.press('/');
  await expect(box).toBeFocused();
  await page.keyboard.type('#spark #embedded');
  await expect(page.getByRole('listbox', { name: 'Crate suggestions' })).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const active = page.getByRole('listbox', { name: 'Crate suggestions' }).getByRole('option', { selected: true });
  await expect(active).toHaveCount(1);
  const name = (await active.locator('span').first().innerText()).trim();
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
      if (e.hasAttribute('data-theme-toggle')) return 'theme-toggle';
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

test('theme toggle via keyboard persists and flips data-theme', async ({ page }) => {
  await page.goto(SUB);
  const toggle = page.locator('[data-theme-toggle]');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

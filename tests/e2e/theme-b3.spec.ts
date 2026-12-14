// Lot B3: what the suite checks on the theme's own options (docs/themes.md). Each block runs on the builds it names; the 00-base default
// (no option set) is checked by the blocks that have no theme condition. Build: `ALIRE_THEME=<id> npm run build`, then the spec.
import { test, expect } from './base';
import { SUB } from './helpers';

const THEME = process.env.ALIRE_THEME || '00-base';

test.describe('header and footer rules (B3-4, --rule-header / --rule-footer)', () => {
  test('the header rule is the 00-base line by default, or the theme value', async ({ page }) => {
    await page.goto(SUB);
    const rule = await page.locator('header.site-header').evaluate((e) => {
      const s = getComputedStyle(e);
      return { width: s.borderBottomWidth, style: s.borderBottomStyle };
    });
    if (THEME === '99-smoke') expect(rule).toEqual({ width: '3px', style: 'double' });
    else expect(rule).toEqual({ width: '1px', style: 'solid' });
  });

  test('the footer rule is the 00-base line by default, or the theme value', async ({ page }) => {
    await page.goto(SUB);
    const rule = await page.locator('footer.site-footer').evaluate((e) => {
      const s = getComputedStyle(e);
      return { width: s.borderTopWidth, style: s.borderTopStyle };
    });
    if (THEME === '99-smoke') expect(rule).toEqual({ width: '1px', style: 'dashed' });
    else expect(rule).toEqual({ width: '1px', style: 'solid' });
  });
});

test.describe('shadow of a card that is a link (B3-7, --shadow-card-interactive)', () => {
  test('a linked stat tile takes the interactive shadow; 00-base has none', async ({ page }) => {
    await page.goto(SUB);
    const shadow = await page.locator('[data-stat]').first().evaluate((e) => getComputedStyle(e).boxShadow);
    if (THEME === '99-smoke') expect(shadow).toContain('3px 3px');
    else expect(shadow).not.toContain('3px');
  });
});

test.describe('home title (B3-5, layout.home.title)', () => {
  test("the h1 is 'alire' (wordmark, 00-base) or the socle's tagline (99-smoke)", async ({ page }) => {
    await page.goto(SUB);
    const h1 = page.locator('#hero-title');
    await expect(h1).toHaveCount(1);
    if (THEME === '99-smoke') await expect(h1).toHaveText('The registry of Ada and SPARK crates');
    else await expect(h1).toHaveAccessibleName(/^alire\s*,\s*the Ada and SPARK package registry$/);
  });
});

test.describe('card meta: dependents (B3-2, search.cardMeta)', () => {
  test('the count is its own cell: never in the link name, labelled "N direct dependents"; 00-base shows none', async ({ page }) => {
    await page.goto(SUB + 'crates.html');
    const meta = page.locator('[data-meta="dependents"]');
    if (THEME !== '99-smoke') {
      await expect(meta).toHaveCount(0);
      return;
    }
    const first = meta.first();
    await expect(first).toHaveText(/^\d+ direct dependents?$/);
    const cell = await first.evaluate((e) => e.getAttribute('role') === 'cell' || e.parentElement?.getAttribute('role') === 'cell' || e.classList.contains('crate-meta'));
    expect(cell).toBe(true);
    const row = first.locator('xpath=ancestor::li[1]');
    const linkName = await row.locator('a.crate-name').first().evaluate((a) => (a as HTMLElement).innerText.trim());
    expect(linkName).not.toMatch(/direct dependent/);
  });
});

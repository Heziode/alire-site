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

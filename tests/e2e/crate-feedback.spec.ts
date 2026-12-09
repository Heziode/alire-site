// Owner feedback on the crate page preview (2026-12-09, alire-ui-redesign/workflow/notes.md), items 1, 2, 3, 6, 7, 8. Live index crates of the
// subpath build (SUB) where the item is about a real page (powerjoular's short long-description), the README fixture build (FIX) otherwise.
import { test, expect } from './base';
import { SUB } from './helpers';

test('#1 no blank band under the header: the tabs start right under the meta line, whatever the README length (1280 and 1440 px)', async ({ page }) => {
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const crate of ['powerjoular', 'hal']) {
      await page.goto(`${SUB}crates/${crate}.html`);
      const meta = (await page.locator('[data-crate-header] [data-meta]').boundingBox())!;
      const tabs = (await page.locator('[data-crate-tabs]').boundingBox())!;
      const aside = (await page.getByRole('complementary', { name: 'Crate facts' }).boundingBox())!;
      // gap-y-6 (24 px) between the header row and the content row, nothing more
      expect(tabs.y - (meta.y + meta.height), `${crate} @${width}`).toBeLessThanOrEqual(32);
      // the aside stays in the right column, its top level with the header
      expect(aside.x, `${crate} @${width}`).toBeGreaterThan(tabs.x + tabs.width);
      expect(Math.abs(aside.y - (await page.locator('[data-crate-header]').boundingBox())!.y)).toBeLessThan(2);
    }
  }
});

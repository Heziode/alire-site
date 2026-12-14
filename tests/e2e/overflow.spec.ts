// Layout regression: no page scrolls sideways at a desktop or a phone width, the crate facts card holds its content, the 404 page is
// styled whatever the depth of the missing URL, and a docs page offers its contents. Runs on the FIXTURE site (FIX): the crate page is
// the synthetic LAYOUT_CRATE (64-character name, long project-file path, long docs.ada.dev link; tests/fixtures/external/routes.mts),
// never a live crate (D-J14). The 404 pages are loaded from FIX_PAGES, the fixture site mounted under the path of its SITE_URL (as on GitHub Pages).
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import { FIX, FIX_PAGES, watch } from './helpers';
import { LAYOUT_CRATE, LAYOUT_PROJECT_FILE } from '../fixtures/external/routes.mts';
import { resolvedRule } from './theme';

const CRATE = `crates/${LAYOUT_CRATE}.html`;
const NESTED_404 = 'crates/does-not-exist';
const PAGES: { name: string; path: string; base?: string }[] = [
  { name: 'crate page (long name)', path: CRATE },
  { name: 'release page (long name)', path: `crates/${LAYOUT_CRATE}/1.0.0.html` },
  { name: 'home', path: '' },
  { name: 'crates list', path: 'crates.html' },
  { name: 'docs page', path: 'docs/private-crates.html' },
  { name: 'status', path: 'status.html' },
  { name: 'install', path: 'install.html' },
  { name: 'nested 404', path: NESTED_404, base: FIX_PAGES },
];
const VIEWPORTS = [{ width: 1440, height: 900 }, { width: 390, height: 844 }];

const noSidewaysScroll = async (page: Page) => {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
  expect(scrollWidth, `document is ${scrollWidth}px wide in a ${innerWidth}px viewport`).toBeLessThanOrEqual(innerWidth);
};

/** The 404 document got its stylesheet: the header is sticky with a bottom border and the wordmark is 24px tall (Tailwind classes). */
const styled = (page: Page) => page.evaluate(() => {
  const header = getComputedStyle(document.querySelector('header')!);
  const logo = document.querySelector('header a[aria-label="Alire home"] svg')!.getBoundingClientRect();
  return { position: header.position, border: header.borderBottomStyle, logoHeight: Math.round(logo.height) };
});

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    for (const p of PAGES) {
      test(`${p.name}: no horizontal overflow`, async ({ page }) => {
        const res = await page.goto((p.base ?? FIX) + p.path, { waitUntil: 'networkidle' });
        expect(res?.status()).toBe(p.path === NESTED_404 ? 404 : 200);
        await noSidewaysScroll(page);
      });
    }

    test('crate page: every box in the facts card stays inside the card; the title and the install block fit the viewport', async ({ page }) => {
      await page.goto(FIX + CRATE, { waitUntil: 'networkidle' });
      const aside = page.getByRole('complementary', { name: 'Crate facts' });
      await expect(aside.getByText(LAYOUT_PROJECT_FILE)).toBeVisible();
      await expect(aside.getByRole('link', { name: `docs.ada.dev/${LAYOUT_CRATE}` })).toBeVisible();
      const out = await aside.evaluate((el) => {
        const card = el.querySelector('dl')!;
        const box = card.getBoundingClientRect();
        // Content scrolled inside a box of the card (the badge Markdown <pre>) is clipped by it: that box is checked, its content not.
        const clipped = (n: Element) => { for (let a = n.parentElement; a && a !== card; a = a.parentElement) if (getComputedStyle(a).overflowX !== 'visible') return true; return false; };
        const bad: string[] = [];
        for (const n of [card, ...card.querySelectorAll('*')]) {
          if (n !== card && clipped(n)) continue;
          const r = n.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          if (r.right > box.right + 1 || r.left < box.left - 1) bad.push(`${n.tagName.toLowerCase()} "${(n.textContent ?? '').trim().slice(0, 40)}" [${Math.round(r.left)}, ${Math.round(r.right)}]`);
        }
        const asideBox = (el.getBoundingClientRect().width > 0 ? el : el.parentElement!).getBoundingClientRect(); // below lg the aside is display: contents (no box): the article is the frame
        if (box.right > asideBox.right + 1) bad.unshift(`card right ${Math.round(box.right)} > aside right ${Math.round(asideBox.right)}`);
        return { bad, cardRight: Math.round(box.right) };
      });
      expect(out.bad, `boxes outside the facts card (right edge ${out.cardRight}px)`).toEqual([]);
      const vw = viewport.width;
      const h1 = await page.getByRole('heading', { level: 1 }).boundingBox();
      expect(h1!.x + h1!.width).toBeLessThanOrEqual(vw);
      for (const cmd of await page.locator('section[aria-labelledby="install"] [data-install-command]').all()) {
        const install = await cmd.boundingBox();
        expect(install!.x + install!.width).toBeLessThanOrEqual(vw);
      }
      expect(await page.locator('section[aria-labelledby="install"] [data-install-command]').count()).toBeGreaterThan(0);
      await noSidewaysScroll(page);
    });

    for (const missing of ['does-not-exist.html', NESTED_404, 'crates/a/b/deeper']) {
      test(`404 at ${missing}: styled, its links lead to the site root`, async ({ page }) => {
        const base = FIX_PAGES;
        const w = watch(page, base, [base + missing]);
        const res = await page.goto(base + missing, { waitUntil: 'networkidle' });
        expect(res?.status()).toBe(404);
        await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
        // the header rule is --rule-header (B3-4): its style as the page resolves the token (no token: solid)
        expect(await styled(page)).toEqual({ position: 'sticky', border: (await resolvedRule(page, '--rule-header')).style, logoHeight: 24 });
        await expect(page.getByRole('link', { name: 'crate list' })).toHaveJSProperty('href', base + 'crates.html');
        await expect(page.getByRole('link', { name: 'Alire home' })).toHaveJSProperty('href', base);
        await noSidewaysScroll(page);
        w.assertClean(); // no 4xx asset (stylesheet, script, icon), no request outside the mount, no console error
      });
    }

    test('docs page: the contents of the page are offered', async ({ page }) => {
      await page.goto(FIX + 'docs/private-crates.html', { waitUntil: 'networkidle' });
      const toc = page.getByRole('navigation', { name: 'Contents of this page' });
      if (viewport.width >= 960) {
        await expect(toc).toBeVisible();
      } else {
        // phone: a closed disclosure above the content; opening it shows the list
        await expect(toc).toBeHidden();
        await page.locator('details.docs-toc-disclosure > summary').click();
        await expect(toc).toBeVisible();
      }
      expect(await toc.getByRole('link').count()).toBeGreaterThan(1);
    });
  });
}

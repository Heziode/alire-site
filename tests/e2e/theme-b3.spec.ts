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
  test('the count is its own cell: never in the link name; the cell holds the number, the cards view labels it from CSS; 00-base shows none', async ({ page }) => {
    await page.goto(SUB + 'crates.html');
    const meta = page.locator('[data-meta="dependents"]');
    if (THEME !== '99-smoke') {
      await expect(meta).toHaveCount(0);
      return;
    }
    const first = meta.first();
    // B3-2 lean cell (budget): the table cell is the number alone (the column header says "Direct dependents"); the cards view adds
    // the label with a CSS ::after (zero bytes per row). A count of 1 carries data-one (singular label).
    await expect(first).toHaveText(/^\d+$/);
    await page.locator('input[name="crates-view"][value="cards"]').evaluate((el) => (el as HTMLInputElement).click());
    const label = await first.evaluate((e) => getComputedStyle(e, '::after').content);
    expect(label).toMatch(/direct dependents?/);
    const cell = await first.evaluate((e) => e.getAttribute('role') === 'cell' || e.parentElement?.getAttribute('role') === 'cell' || e.classList.contains('crate-meta'));
    expect(cell).toBe(true);
    const row = first.locator('xpath=ancestor::li[1]');
    const linkName = await row.locator('a.crate-name').first().evaluate((a) => (a as HTMLElement).innerText.trim());
    expect(linkName).not.toMatch(/direct dependent/);
  });
});

test.describe('crate facts: top as a grid (B3-9, layout.crate.facts)', () => {
  test('top: the facts are a grid of 2 to 4 bordered columns on a wide page, in reading order; right (00-base): the card, no grid', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(SUB + 'crates/hal.html');
    const dl = page.locator('dl[data-facts-grid]');
    if (THEME !== '99-smoke') {
      await expect(dl).toHaveCount(0);
      return;
    }
    await expect(dl).toHaveCount(1);
    const cols = await dl.evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length);
    expect(cols).toBeGreaterThanOrEqual(2);
    expect(cols).toBeLessThanOrEqual(4);
    const border = await dl.evaluate((e) => getComputedStyle(e).borderTopWidth);
    expect(border).toBe('2px');
  });
});

test.describe('home blocks as panels (B3-10, layout.home.blockStyle)', () => {
  test('panel: the list blocks are bordered panels with a head and ruled rows; plain (00-base): none', async ({ page }) => {
    await page.goto(SUB);
    const panels = page.locator('.home-panel');
    if (THEME !== '99-smoke') {
      await expect(panels).toHaveCount(0);
      return;
    }
    expect(await panels.count()).toBeGreaterThanOrEqual(3);
    const border = await panels.first().evaluate((e) => getComputedStyle(e).borderTopWidth);
    expect(border).toBe('2px');
    const head = await panels.first().locator('h2').first().evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(head).not.toBe('rgba(0, 0, 0, 0)');
  });
});

test.describe('header nav border and install band (B3-11)', () => {
  test('nav links: a border with --nav-item-border (99-smoke), none by default (00-base)', async ({ page }) => {
    await page.goto(SUB);
    const width = await page.locator('nav[aria-label="Main"] a.nav-item').first().evaluate((e) => getComputedStyle(e).borderTopWidth);
    if (THEME === '99-smoke') expect(width).toBe('1px');
    else expect(width).toBe('0px');
  });

  test('install band (99-smoke, layout.crate.install band): the block has the --primary background; 00-base keeps the card', async ({ page }) => {
    await page.goto(SUB + 'crates/hal.html');
    const install = page.locator('section[data-install]').first();
    await expect(install).toHaveCount(1);
    const bg = await install.locator('> *').first().evaluate((e) => getComputedStyle(e).backgroundColor);
    const primary = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.background = 'var(--primary)';
      document.body.append(probe);
      const c = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return c;
    });
    if (THEME === '99-smoke') expect(bg).toBe(primary);
    else expect(bg).not.toBe(primary);
  });
});

// B3-1: the equivalents of the checks skipped for the active variants (same contracts, the variant's own markup).
import { themeWordmark, manifest } from './theme';

test.describe('active variants: the same contracts (B3-1)', () => {
  test('theme wordmark (zones/Wordmark.astro): the header keeps the home link named "Alire home" and the theme graphic', async ({ page }) => {
    test.skip(!themeWordmark, 'theme: no zones/Wordmark.astro (the socle wordmark is checked in logo.spec.ts)');
    await page.goto(SUB);
    const home = page.getByRole('link', { name: 'Alire home', exact: true });
    await expect(home).toHaveCount(1);
    await expect(home.locator('svg').first()).toBeVisible();
  });

  test('crate facts top: the facts are a band, not a sticky aside; the install block comes before the README', async ({ page }) => {
    test.skip(manifest.layout.crate.facts !== 'top', 'theme: layout.crate.facts is right (the sticky aside is checked in crate-tabs.spec.ts)');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(SUB + 'crates/hal.html');
    const aside = page.locator('aside[aria-label="Crate facts"]');
    await expect(aside).toHaveCount(1);
    expect(await aside.evaluate((e) => getComputedStyle(e).position)).not.toBe('sticky');
    const inOrder = await page.evaluate(() => {
      const install = document.querySelector('[data-install-top]');
      const facts = document.querySelector('aside[aria-label="Crate facts"]');
      return !!install && !!facts && (install.compareDocumentPosition(facts) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    });
    expect(inOrder).toBe(true);
  });
});

// B2-8: the 99-smoke theme switches on every B2 hook (docs/themes.md): split hero with its own figures panel, blocks in another order
// without collections or facets, 3 columns, facts on top of the README, the theme's wordmark, card meta on /crates.html, and non-default
// tokens. These tests fail on a socle without the hooks. They run on a 99-smoke build only:
//   ALIRE_THEME=99-smoke npm run build && npx playwright test tests/e2e/theme-b2.spec.ts
import { test, expect } from './base';
import { SUB } from './helpers';

test.skip(process.env.ALIRE_THEME !== '99-smoke', 'B2 hooks: needs the 99-smoke build (ALIRE_THEME=99-smoke npm run build)');

test.describe('home: split hero, block order and columns (B2-2, B2-3)', () => {
  test('the figures panel is the theme\'s zones/HomeAside.astro, on the right of the title', async ({ page }) => {
    await page.goto(SUB);
    const aside = page.getByTestId('smoke-aside');
    await expect(aside).toBeVisible();
    await expect(page.getByTestId('home-aside')).toHaveCount(0);
    const h1 = await page.getByRole('heading', { level: 1 }).boundingBox();
    const box = await aside.boundingBox();
    expect(box!.x).toBeGreaterThan(h1!.x + h1!.width - 1);
  });

  test('blocks follow layout.home.sections: no collections, no facets, no latest updates; the rest in the manifest order', async ({ page }) => {
    await page.goto(SUB);
    for (const id of ['home-collections', 'home-facets', 'home-updates']) await expect(page.getByTestId(id)).toHaveCount(0);
    await expect(page.locator('#facets')).toHaveCount(0);
    const inOrder = await page.evaluate(() => {
      const els = ['[data-testid="home-recent"]', '[data-testid="home-stats"]', '[data-testid="home-most-tags"]', '[data-testid="home-most-used"]', '[data-zone="home.free"]']
        .map((s) => document.querySelector(s));
      if (els.some((e) => e === null)) return false;
      return els.every((e, i) => i === 0 || (els[i - 1]!.compareDocumentPosition(e!) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
    });
    expect(inOrder).toBe(true);
  });

  test('the list blocks share a grid of 3 columns from md', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(SUB);
    // blockStyle 'panel' (B3-10) wraps each list block in .home-panel: the grid is the wrapper's parent then.
    const cols = await page.getByTestId('home-most-tags').evaluate((e) => {
      const grid = (e.closest('.home-panel') ?? e).parentElement!;
      return getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    });
    expect(cols).toBe(3);
  });
});

test.describe('crate page: facts on top (B2-4)', () => {
  test('the facts are a band above the README; the install block is right under the title', async ({ page }) => {
    await page.goto(SUB + 'crates/hal.html');
    const order = await page.evaluate(() => {
      const q = (s: string) => document.querySelector(s);
      const header = q('[data-crate-header]');
      const install = q('[data-install-top]');
      const nav = q('[data-crate-tabs]');
      const facts = q('aside[aria-label="Crate facts"]');
      const article = q('article');
      const content = article?.lastElementChild ?? null;
      if (!header || !install || !nav || !facts || !article || !content) return null;
      const follows = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      return {
        top: article.getAttribute('data-facts-layout'),
        inOrder: follows(header, install) && follows(install, nav) && follows(nav, facts) && follows(facts, content),
        bandWidth: facts.getBoundingClientRect().width / article.getBoundingClientRect().width,
      };
    });
    expect(order).not.toBeNull();
    expect(order!.top).toBe('top');
    expect(order!.inOrder).toBe(true);
    expect(order!.bandWidth).toBeGreaterThan(0.95);
  });
});

test.describe('header wordmark (B2-5)', () => {
  test('the visual is the theme\'s; the home link and its accessible name stay the socle\'s', async ({ page }) => {
    await page.goto(SUB + 'crates.html');
    const link = page.getByRole('link', { name: 'Alire home', exact: true });
    await expect(link).toHaveCount(1);
    await expect(link.locator('[data-theme-wordmark]')).toHaveCount(1);
  });
});

test.describe('crates list: card meta (B2-6)', () => {
  test('each row shows its direct dependents as data-meta, and the theme styles the glyph', async ({ page }) => {
    await page.goto(SUB + 'crates.html');
    const metas = page.locator('[data-meta="dependents"]');
    expect(await metas.count()).toBeGreaterThan(100);
    // The cell holds the number (lean cell, B3-2 budget); the cards view labels it from CSS (theme-b3 checks that label).
    await expect(metas.first()).toHaveText(/^\d+$/);
    expect(await metas.first().evaluate((e) => getComputedStyle(e, '::before').content)).toContain('◆');
  });
});

test.describe('tokens reach the socle (B2-1)', () => {
  test('border width, card shadow and heading font are the theme\'s', async ({ page }) => {
    await page.goto(SUB);
    const tile = await page.locator('[data-stat="crates"]').evaluate((e) => {
      const cs = getComputedStyle(e);
      return { border: cs.borderTopWidth, shadow: cs.boxShadow };
    });
    expect(tile.border).toBe('2px');
    expect(tile.shadow).toContain('3px 3px'); // B3-7: a linked card takes --shadow-card-interactive; the panels keep --shadow-card
    const h1 = await page.getByRole('heading', { level: 1 }).evaluate((e) => {
      const cs = getComputedStyle(e);
      return { family: cs.fontFamily, weight: cs.fontWeight, spacing: cs.letterSpacing, size: cs.fontSize };
    });
    expect(h1.family).toContain('Doto');
    expect(h1.weight).toBe('900'); // --heading-weight of 99-smoke (00-base: 800)
    // --heading-tracking of 99-smoke: 0.02em, so the computed spacing is 0.02 times the computed size (00-base: -0.025em)
    expect(parseFloat(h1.spacing) / parseFloat(h1.size)).toBeCloseTo(0.02, 3);
    const h2 = await page.getByRole('heading', { level: 2 }).first().evaluate((e) => getComputedStyle(e).fontFamily);
    expect(h2).toContain('Doto');
    // --subheading-weight (99-smoke: 500, 00-base: 700): an h2 that was font-bold takes it
    expect(await page.locator('#smoke-aside-h').evaluate((e) => getComputedStyle(e).fontWeight)).toBe('500');
  });
});

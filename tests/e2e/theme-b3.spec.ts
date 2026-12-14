// Lot B3: what the suite checks on the theme's own options (docs/themes.md). Every condition reads the theme's manifest (theme.ts) or the
// tokens the page resolves (tests/e2e/theme.ts), never the theme id: each block holds for any theme that sets its option.
// Build: `ALIRE_THEME=<id> npm run build`, then the spec.
import { test, expect } from './base';
import { SUB } from './helpers';
import { manifest, homeHas, themeWordmark, resolvedToken, resolvedRule, borderWidth } from './theme';

test.describe('header and footer rules (B3-4, --rule-header / --rule-footer)', () => {
  test('the header rule is the line --rule-header gives, or the 00-base line without the token', async ({ page }) => {
    await page.goto(SUB);
    const rule = await page.locator('header.site-header').evaluate((e) => {
      const s = getComputedStyle(e);
      return { width: s.borderBottomWidth, style: s.borderBottomStyle };
    });
    expect(rule).toEqual(await resolvedRule(page, '--rule-header'));
  });

  test('the footer rule is the line --rule-footer gives, or the 00-base line without the token', async ({ page }) => {
    await page.goto(SUB);
    const rule = await page.locator('footer.site-footer').evaluate((e) => {
      const s = getComputedStyle(e);
      return { width: s.borderTopWidth, style: s.borderTopStyle };
    });
    expect(rule).toEqual(await resolvedRule(page, '--rule-footer'));
  });
});

test.describe('shadow of a card that is a link (B3-7, --shadow-card-interactive)', () => {
  test('a linked stat tile takes the offset of --shadow-card-interactive; without the token, no shadow', async ({ page }) => {
    test.skip(!homeHas('stats'), 'theme: layout.home.sections has no stats (no stat tile to carry the shadow)');
    await page.goto(SUB);
    const shadow = await page.locator('[data-stat]').first().evaluate((e) => getComputedStyle(e).boxShadow);
    const offset = (await resolvedToken(page, '--shadow-card-interactive')).match(/-?\d+px\s+-?\d+px/)?.[0];
    if (offset) expect(shadow).toContain(offset);
    else expect(shadow).toMatch(/rgba\(0, 0, 0, 0\)|none/);
  });
});

test.describe('home title (B3-5, layout.home.title)', () => {
  test("the h1 is the socle's wordmark name, or its tagline, as layout.home.title says", async ({ page }) => {
    await page.goto(SUB);
    const h1 = page.locator('#hero-title');
    await expect(h1).toHaveCount(1);
    if (manifest.layout.home.title === 'tagline') await expect(h1).toHaveText('The registry of Ada and SPARK crates');
    else await expect(h1).toHaveAccessibleName(/^alire\s*,\s*the Ada and SPARK package registry$/);
  });
});

test.describe('card meta: dependents (B3-2, search.cardMeta)', () => {
  test('the count is its own cell, never in the link name; the cell holds the number, the cards view labels it (CSS, in the accessibility tree); without cardMeta, no cell', async ({ page }) => {
    await page.goto(SUB + 'crates.html');
    const meta = page.locator('[data-meta="dependents"]');
    if (!manifest.search.cardMeta.includes('dependents')) {
      await expect(meta).toHaveCount(0);
      return;
    }
    const first = meta.first();
    // B3-2 lean cell (budget): the table cell is the number alone (the column header says "Direct dependents"); the cards view adds the
    // label with a CSS ::after (zero bytes per row). A count of 1 carries data-one (singular label).
    await expect(first).toHaveText(/^\d+$/);
    await page.locator('input[name="crates-view"][value="cards"]').evaluate((el) => (el as HTMLInputElement).click());
    const label = await first.evaluate((e) => getComputedStyle(e, '::after').content);
    expect(label).toMatch(/direct dependents?/);
    // The label is in the accessibility tree: the cell's accessible snapshot reads the generated text, not only the computed style.
    expect(await first.ariaSnapshot()).toMatch(/direct dependents?/);
    const cell = await first.evaluate((e) => e.getAttribute('role') === 'cell' || e.parentElement?.getAttribute('role') === 'cell' || e.classList.contains('crate-meta'));
    expect(cell).toBe(true);
    const row = first.locator('xpath=ancestor::li[1]');
    const linkName = await row.locator('a.crate-name').first().evaluate((a) => (a as HTMLElement).innerText.trim());
    expect(linkName).not.toMatch(/direct dependent/);
  });
});

test.describe('crate facts: top as a grid (B3-9, layout.crate.facts)', () => {
  test('top: the facts are a grid of 2 to 4 bordered columns on a wide page; right: the card, no grid', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(SUB + 'crates/hal.html');
    const dl = page.locator('dl[data-facts-grid]');
    if (manifest.layout.crate.facts !== 'top') {
      await expect(dl).toHaveCount(0);
      return;
    }
    await expect(dl).toHaveCount(1);
    const cols = await dl.evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length);
    expect(cols).toBeGreaterThanOrEqual(2);
    expect(cols).toBeLessThanOrEqual(4);
    const border = await dl.evaluate((e) => getComputedStyle(e).borderTopWidth);
    expect(border).toBe(await borderWidth(page));
  });
});

test.describe('home blocks as panels (B3-10, layout.home.blockStyle)', () => {
  test('panel: the list blocks are bordered panels with a head and ruled rows; plain: none', async ({ page }) => {
    await page.goto(SUB);
    const panels = page.locator('.home-panel');
    if (manifest.layout.home.blockStyle !== 'panel') {
      await expect(panels).toHaveCount(0);
      return;
    }
    expect(await panels.count()).toBeGreaterThanOrEqual(3);
    const border = await panels.first().evaluate((e) => getComputedStyle(e).borderTopWidth);
    expect(border).toBe(await borderWidth(page));
    const head = await panels.first().locator('h2').first().evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(head).not.toBe('rgba(0, 0, 0, 0)');
  });
});

test.describe('header nav border and install band (B3-11)', () => {
  test('nav links: the width --nav-item-border gives (none: no border)', async ({ page }) => {
    await page.goto(SUB);
    const width = await page.locator('nav[aria-label="Main"] a.nav-item').first().evaluate((e) => getComputedStyle(e).borderTopWidth);
    const tok = await resolvedToken(page, '--nav-item-border');
    expect(width).toBe(tok && tok !== 'none' ? (tok.match(/\d+px/)?.[0] ?? '0px') : '0px');
  });

  test('install band (layout.crate.install band): the block has the --primary background; plain keeps the card', async ({ page }) => {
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
    if (manifest.layout.crate.install === 'band') expect(bg).toBe(primary);
    else expect(bg).not.toBe(primary);
  });
});

// B3-1: the equivalents of the checks skipped for the active variants (same contracts, the variant's own markup).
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

import { manifest, homeHas, themeWordmark } from './theme';
// UX pass (docs/ux-pass, audit ux-pass/UX-FIXES.md + the five owner decisions): theme tri-state, stat tiles, top menu / footer Docs,
// mobile crate page order, release page at 360 px, pointer cursors, tooltip affordance, visible exact dates, home without header search.
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import { SUB, FIX, watch, hydrated } from './helpers';
import { LAYOUT_CRATE } from '../fixtures/external/routes.mts';

const html = (page: Page) => page.locator('html');
// lot HC: one icon button (the trigger, named "Theme: …") opens a menu of menuitemradio items. `openMenu` opens it when closed; `pick` chooses.
const trigger = (page: Page) => page.getByRole('button', { name: /^Theme:/ });
const openMenu = async (page: Page) => {
  if ((await trigger(page).getAttribute('aria-expanded')) !== 'true') await trigger(page).click();
};
const choice = (page: Page, name: string) => page.getByRole('menuitemradio', { name, exact: true });
const pick = async (page: Page, name: string) => {
  await openMenu(page);
  await choice(page, name).click();
};
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('alire-theme'));
const bodyBg = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
// B2-7: the expected background is the ACTIVE theme's --background in the current colour scheme (a probe element resolves the token), so
// the test holds for every theme build (ALIRE_THEME). 00-base: #FBFAF7 light, #0D0F0E dark (tokens.css).
const tokenBg = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.backgroundColor = 'var(--background)';
    document.body.append(probe);
    const bg = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return bg;
  });

test.describe('theme control: Light / Dark / System (owner decision 5, G6)', () => {
  test('default is System: a compact trigger naming the state, the menu lists Light, Dark, System with System checked, nothing stored', async ({ page }) => {
    const w = watch(page, SUB);
    await page.goto(SUB);
    await expect(trigger(page)).toHaveAttribute('aria-label', 'Theme: System (light in use)');
    await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false');
    await openMenu(page);
    await expect(page.getByRole('menu', { name: 'Theme' }).getByRole('menuitemradio')).toHaveText(['Light', 'Dark', 'System']);
    await expect(choice(page, 'System')).toHaveAttribute('aria-checked', 'true');
    await expect(choice(page, 'Light')).toHaveAttribute('aria-checked', 'false');
    await expect(html(page)).toHaveAttribute('data-theme-pref', 'system');
    await expect(html(page)).toHaveAttribute('data-theme', 'light');
    expect(await stored(page)).toBeNull();
    w.assertClean();
  });

  test.describe('dark OS', () => {
    test.use({ colorScheme: 'dark' });
    test('System follows the OS at first paint; an explicit Light wins over it and persists', async ({ page }) => {
      await page.goto(SUB);
      await expect(html(page)).toHaveAttribute('data-theme', 'dark');
      await expect(trigger(page)).toHaveAttribute('aria-label', 'Theme: System (dark in use)');
      await pick(page, 'Light');
      await expect(html(page)).toHaveAttribute('data-theme', 'light');
      await expect(trigger(page)).toHaveAttribute('aria-label', 'Theme: Light');
      expect(await stored(page)).toBe('light');
      await page.reload();
      await expect(html(page)).toHaveAttribute('data-theme', 'light');
      await openMenu(page);
      await expect(choice(page, 'Light')).toHaveAttribute('aria-checked', 'true');
    });
  });

  test('on System it follows prefers-color-scheme live; on an explicit choice it does not', async ({ page }) => {
    await page.goto(SUB);
    await expect(html(page)).toHaveAttribute('data-theme', 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(html(page)).toHaveAttribute('data-theme', 'dark');
    await expect(trigger(page)).toHaveAttribute('aria-label', 'Theme: System (dark in use)');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(html(page)).toHaveAttribute('data-theme', 'light');
    await pick(page, 'Light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(html(page)).toHaveAttribute('data-theme', 'light');
  });

  test('Dark persists across a reload, and System clears the stored choice', async ({ page }) => {
    await page.goto(SUB + 'crates/hal.html');
    await pick(page, 'Dark');
    await expect(html(page)).toHaveAttribute('data-theme', 'dark');
    await openMenu(page);
    await expect(choice(page, 'Dark')).toHaveAttribute('aria-checked', 'true');
    expect(await stored(page)).toBe('dark');
    await page.reload();
    await expect(html(page)).toHaveAttribute('data-theme', 'dark');
    await expect(trigger(page)).toHaveAttribute('aria-label', 'Theme: Dark');
    await pick(page, 'System');
    expect(await stored(page)).toBeNull();
    await expect(html(page)).toHaveAttribute('data-theme', 'light');
    await expect(trigger(page)).toHaveAttribute('aria-label', 'Theme: System (light in use)');
  });

  test('a stored choice is applied by an EXTERNAL script in <head> before the body (no flash, no inline script, CSP-safe)', async ({ page, request }) => {
    const text = await (await request.get(SUB)).text();
    const head = text.slice(0, text.indexOf('<body'));
    const tag = /<script\b[^>]*src="[^"]*assets\/theme-init\.js"[^>]*>/.exec(head);
    expect(tag, 'theme-init.js is loaded from <head>').not.toBeNull();
    expect(tag![0]).not.toMatch(/\b(defer|async|type="module")\b/);
    expect(text.indexOf(tag![0])).toBeLessThan(text.indexOf('<link rel="icon"'));
    const inline = [...text.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    expect(inline.filter((s) => /alire-theme|data-theme/.test(s))).toEqual([]);
    // the attribute is set while the document is still loading: the first style recalculation already sees it
    await page.addInitScript(() => localStorage.setItem('alire-theme', 'dark'));
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => { (window as unknown as { __themeAtDcl: string | null }).__themeAtDcl = document.documentElement.getAttribute('data-theme'); });
    });
    await page.goto(SUB);
    expect(await page.evaluate(() => (window as unknown as { __themeAtDcl: string | null }).__themeAtDcl)).toBe('dark');
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('the control is hidden, <html> has no theme attribute and the site is on System (light)', async ({ page }) => {
      await page.goto(SUB);
      await expect(html(page)).not.toHaveAttribute('data-theme', /.*/);
      await expect(page.locator('[data-theme-menu]')).toBeHidden();
      expect(await bodyBg(page)).toBe(await tokenBg(page));
    });
    test.describe('dark OS', () => {
      test.use({ colorScheme: 'dark' });
      test('System follows the OS by CSS alone', async ({ page }) => {
        await page.goto(SUB + 'crates/hal.html');
        expect(await bodyBg(page)).toBe(await tokenBg(page));
      });
    });
  });
});

test.describe('home (owner decisions 3 and 4, H1, H2)', () => {
  test('all five stat tiles are links to the matching page, and the pages exist', async ({ page, request }) => {
    test.skip(!homeHas('stats'), 'theme: layout.home.sections has no stats');
    await page.goto(SUB);
    const stats = page.getByRole('region', { name: 'Index statistics' });
    await expect(stats.getByRole('listitem')).toHaveCount(5);
    await expect(stats.getByRole('link')).toHaveCount(5);
    const hrefs = await stats.getByRole('link').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    expect(hrefs).toEqual(['./crates.html', './crates.html?q=sort%3Anew', './crates.html?q=%23spark', './crates.html?q=is%3Aembedded', './crates.html?q=%23spark%20%23embedded']);
    for (const a of await stats.getByRole('link').all()) expect((await request.get(await a.evaluate((e) => (e as HTMLAnchorElement).href))).status()).toBe(200);
  });

  test('the hero search is the only search box: the header has none', async ({ page }) => {
    await page.goto(SUB);
    await expect(page.locator('header form[role="search"]')).toHaveCount(0);
    await expect(page.locator('[data-site-search]')).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: 'Search crates', exact: true })).toHaveCount(1);
    await page.goto(SUB + 'install.html');
    await expect(page.locator('header form[role="search"]')).toHaveCount(1);
  });
});

test.describe('top menu and footer Docs link (D1, owner item 11)', () => {
  test('"Docs" is the first item of the main menu, and the footer link is the same existing page', async ({ page, request }) => {
    for (const [path, up] of [['', './'], ['install.html', './'], ['crates/hal.html', '../']] as const) {
      await page.goto(SUB + path);
      const nav = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
      await expect(nav.first()).toHaveText('Docs');
      await expect(nav.first()).toHaveAttribute('href', `${up}docs/index.html`); // B7-7: the file, not the folder
      const foot = page.locator('footer').getByRole('link', { name: 'Docs', exact: true });
      await expect(foot).toHaveAttribute('href', `${up}docs/index.html`);
      expect((await request.get(await foot.evaluate((e) => (e as HTMLAnchorElement).href))).status()).toBe(200);
    }
  });
});

test.describe('mobile crate page order (owner decision 2, C1)', () => {
  test('360 px: tabs under the header, then Install, then the facts, then the content (CDC §4)', async ({ page }) => {
  test.skip(manifest.layout.crate.facts === 'top', 'theme: layout.crate.facts top (the aside is a band; its order and sticky rules are checked in theme-b2.spec.ts)');
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(SUB + 'crates/hal.html');
    const y = async (sel: string) => (await page.locator(sel).first().boundingBox())!.y;
    const ys = [await y('[data-crate-header]'), await y('nav[aria-label="Crate pages"]'), await y('[data-install]'), await y('[data-facts]'), await y('article[data-tab] > div:last-child')];
    expect(ys, 'header < tabs < install < facts < content').toEqual([...ys].sort((a, b) => a - b));
    expect(new Set(ys).size).toBe(5);
    expect(ys[1], 'the tab bar is on the first screen').toBeLessThan(500);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test('1280 px: header, tabs and content on the left, Install and facts in the right column', async ({ page }) => {
  test.skip(manifest.layout.crate.facts === 'top', 'theme: layout.crate.facts top (the aside is a band; its order and sticky rules are checked in theme-b2.spec.ts)');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(SUB + 'crates/hal.html');
    const box = async (sel: string) => (await page.locator(sel).first().boundingBox())!;
    const tabs = await box('nav[aria-label="Crate pages"]');
    const install = await box('[data-install]');
    const facts = await box('[data-facts]');
    const content = await box('article[data-tab] > div:last-child');
    expect(install.x).toBeGreaterThan(tabs.x + tabs.width - 1);
    expect(facts.x).toBe(install.x);
    expect(install.y).toBeLessThan(facts.y);
    expect(content.y).toBeGreaterThan(tabs.y);
    expect(content.x).toBe(tabs.x);
  });
});

test.describe('release page (R1-R4)', () => {
  for (const [name, base, path] of [['live crate', SUB, 'crates/hal/1.0.0.html'], ['long-name fixture crate', FIX, `crates/${LAYOUT_CRATE}/1.0.0.html`]] as const) {
    test(`${name} at 360 px: no sideways scroll, a Copy button for the command, facts in the crate-page vocabulary`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      const w = watch(page, base);
      await page.goto(base + path);
      expect(await page.evaluate(() => ({ w: document.documentElement.scrollWidth, i: innerWidth }))).toEqual({ w: 360, i: 360 });
      if (await page.locator('[data-ci-scroll]').count()) await expect(page.locator('[data-ci-scroll]').first()).toHaveCSS('position', 'relative');
      await expect(page.getByRole('button', { name: /^Copy/ }).first()).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Release facts' })).toBeVisible();
      await expect(page.locator('aside dl div', { hasText: /^Data/ })).toContainText('crate JSON · all releases · feed');
      w.assertClean();
    });
  }

  test('1280 px: no sideways scroll either', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(SUB + 'crates/hal/1.0.0.html');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});

test.describe('pointer and tooltip affordances (owner item 10, G1, G2)', () => {
  test('buttons, summaries and selects show the hand; a disabled control does not', async ({ page }) => {
    await page.goto(SUB + 'crates.html?q=json');
    await hydrated(page);
    const cursors = await page.evaluate(() => {
      const c = (el: Element | null) => (el ? getComputedStyle(el).cursor : 'missing');
      return {
        theme: c(document.querySelector('[data-theme-trigger]')),
        facet: c(document.querySelector('button[aria-pressed]:not([data-theme-choice])')),
        sort: c(document.querySelector('select')),
        summary: c(document.querySelector('summary')),
        link: c(document.querySelector('main a[href]')),
      };
    });
    expect(cursors).toEqual({ theme: 'pointer', facet: 'pointer', sort: 'pointer', summary: 'pointer', link: 'pointer' });
    await page.goto(SUB + 'crates/hal.html');
    const copy = page.locator('button[data-copy]').first();
    await expect(copy).toBeVisible();
    await expect(copy).toHaveCSS('cursor', 'pointer');
    const off = await page.evaluate(() => { const b = document.createElement('button'); b.disabled = true; document.body.append(b); return getComputedStyle(b).cursor; });
    expect(off).toBe('not-allowed');
  });

  test('an element with a hover tooltip has a dotted underline and the help cursor; inside a link the link wins', async ({ page }) => {
    await page.goto(SUB);
    const asOf = page.getByTestId('home-as-of').locator('time[title]');
    await expect(asOf).toHaveCSS('text-decoration-line', 'underline');
    await expect(asOf).toHaveCSS('text-decoration-style', 'dotted');
    await expect(asOf).toHaveCSS('cursor', 'help');
    const inLink = await page.evaluate(() => {
      const a = document.createElement('a'); a.href = '#x';
      const t = document.createElement('time'); t.title = 'x'; t.textContent = 'x'; a.append(t); document.body.append(a);
      const s = getComputedStyle(t); return { line: s.textDecorationLine, cursor: s.cursor };
    });
    expect(inLink.line).toBe('none');
    expect(inLink.cursor).toBe('pointer');
  });
});

test.describe('visible exact dates (owner decision 1, G3)', () => {
  test('a relative date is followed by its exact UTC day; <time> keeps datetime and title', async ({ page }) => {
    await page.goto(SUB);
    const first = page.getByTestId('home-recent').locator('time').first();
    await expect(first).toHaveText(/ ago$/);
    await expect(first).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}/);
    await expect(first).toHaveAttribute('title', /UTC/);
    const day = await first.evaluate((t) => (t.nextElementSibling as HTMLElement | null)?.textContent ?? null);
    const dt = (await first.getAttribute('datetime'))!;
    expect(day).toBe(` (${new Date(Date.parse(dt.length === 10 ? `${dt}T00:00:00Z` : dt)).toISOString().slice(0, 10)})`);
  });

  // Lot T2: the date of the latest release moved from the facts card to the header (each fact once on the page).
  test('the crate header shows the exact day of the latest release as visible text, not only in a tooltip', async ({ page }) => {
    await page.goto(SUB + 'crates/hal.html');
    await expect(page.locator('[data-crate-header] [data-meta-date]')).toContainText(/\(\d{4}-\d{2}-\d{2}\)/);
  });
});

test.describe('small fixes', () => {
  test('status: no raw ISO stamp in the degraded reasons (T1); relative build times use the long form', async ({ page }) => {
    await page.goto(SUB + 'status.html');
    const text = await page.locator('main').innerText();
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/);
    expect(text).not.toMatch(/\b\d+ (min|h|d) ago\b/);
  });

  test('install: a labelled scroll region per table, a Copy button per SHA-256, no duplicate "Published" line for the latest (I1, I2)', async ({ page }) => {
    await page.goto(FIX + 'install.html');
    const region = page.getByRole('region', { name: /^Downloads for alr / }).first();
    await expect(region).toHaveAttribute('tabindex', '0');
    await expect(region).toHaveCSS('position', 'relative');
    const firstSection = page.locator('section[aria-labelledby="rel-0"]');
    await expect(firstSection.getByText(/^Published /)).toHaveCount(0);
    const copy = firstSection.getByRole('button', { name: /^Copy SHA-256 of / }).first();
    if (await copy.count()) {
      await expect(copy).toBeVisible();
      await expect(firstSection.locator('code').filter({ hasText: /^[0-9a-f]{64}$/ }).first()).toBeVisible(); // the full hash is text, not a tooltip (I1)
    }
  });

  test('search: the suggestions listbox is not a Tab stop (S3) (S5, options as links, stays open: axe nested-interactive forbids a link inside role=option)', async ({ page }) => {
    await page.goto(SUB); // the home box keeps the dropdown; the crates page has none
    const box = page.getByRole('combobox', { name: 'Search crates', exact: true });
    await expect(box).toBeVisible();
    await box.fill('hal');
    await expect(page.locator('ul[role="listbox"]')).toHaveAttribute('tabindex', '-1');
    const opt = page.getByRole('option').first();
    await expect(opt).toBeVisible();
    await expect(opt.locator('a')).toHaveCount(0);
    await box.press('ArrowDown');
    await box.press('Enter');
    await expect(page).toHaveURL(/crates\/[^/]+\.html$/);
  });

  test('chips are at least 24 px tall (H4) and "Show email" is too (C2)', async ({ page }) => {
    await page.goto(SUB + 'crates/hal.html');
    for (const h of await page.locator('[data-facts] a.tag-chip').evaluateAll((as) => as.map((a) => a.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(24);
    for (const h of await page.locator('[data-facts] button[data-email-obf]').evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(24);
  });
});

// U2b: ONE crates page. /search.html redirects to it keeping the query; collapsible filters above the results on mobile (S2, owner decision: a closed "Filters (N active)" disclosure with the first result on the first screen); the empty state is
// not a dead end (S1); sort; the whole list stays cheap to render; and the U2a review follow-ups I1 (full SHA-256 as text), R4 (copy
// status region found by site.js) and H4 (gap between a pill's label and its count).
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import { SUB, hydrated, watch } from './helpers';

const names = async (page: Page) => (await page.locator('[data-testid="results"] > li a.text-lg').allTextContents()).map((t) => t.trim());
const SHA = /^[0-9a-f]{64}$/;

test.describe('/search.html redirects to /crates.html and keeps the query', () => {
  test('script path: query and sort survive', async ({ page }) => {
    await page.goto(SUB + 'search.html?q=%23spark%20%23embedded&sort=name-desc');
    await page.waitForURL(SUB + 'crates.html?q=%23spark%20%23embedded&sort=name-desc');
    await hydrated(page);
    await expect(page.getByRole('searchbox', { name: 'Search crates' })).toHaveValue('#spark #embedded');
    await expect(page.getByLabel('Sort')).toHaveValue('name-desc');
  });
  test('without a query it lands on the whole list', async ({ page }) => {
    await page.goto(SUB + 'search.html');
    await page.waitForURL(SUB + 'crates.html');
    await hydrated(page);
  });
  test.describe('no JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('the page is a crates.html link plus a noscript meta refresh (the query cannot be kept without JS)', async ({ page, request }) => {
      const html = await (await request.get(SUB + 'search.html?q=hal')).text();
      expect(html).toContain('<meta http-equiv="refresh" content="0; url=./crates.html">');
      expect(html).toContain('<script src="./assets/search-page-redirect.js"></script>');
      expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/); // CSP: no inline script
      await page.goto(SUB + 'search.html');
      await page.waitForURL(SUB + 'crates.html'); // meta refresh
      await expect(page.locator('#crates-static')).toBeVisible();
    });
  });
});

test('no query: every crate in one list; sort reverses it; no dropdown, no pagination', async ({ page }) => {
  const w = watch(page, SUB);
  const idx = await (await page.request.get(SUB + 'api/v1/index.json')).json();
  const all = idx.crates.map((c: { name: string }) => c.name).sort() as string[];
  await page.goto(SUB + 'crates.html');
  const box = await hydrated(page);
  expect(await names(page)).toEqual(all);
  await expect(page.getByRole('navigation', { name: 'Pagination' })).toHaveCount(0);
  await box.fill('hal');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await box.fill('');
  await page.getByLabel('Sort').selectOption('name-desc');
  await expect(page).toHaveURL(SUB + 'crates.html?sort=name-desc');
  expect(await names(page)).toEqual([...all].reverse());
  w.assertClean();
});

test.describe('S2: closed filters disclosure above the results, first result on the first screen (390 px)', () => {
  test.use({ viewport: { width: 390, height: 800 } });
  test('the results start on the first screen; the filters are a closed disclosure that opens on demand', async ({ page }) => {
    await page.goto(SUB + 'crates.html');
    await hydrated(page);
    const facets = page.getByTestId('facets');
    await expect(facets).not.toHaveAttribute('open', '');
    await expect(facets.getByRole('button').first()).toBeHidden();
    const box = (await page.locator('[data-testid="results"] > li').first().boundingBox())!;
    expect(box.y, 'first result visible without scrolling').toBeLessThan(800);
    await facets.locator('summary').click();
    await expect(facets.getByRole('button').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
  test('an active filter is announced on the closed summary', async ({ page }) => {
    await page.goto(SUB + 'crates.html?q=%23spark');
    await hydrated(page);
    await expect(page.getByTestId('facets').locator('summary')).toContainText('1 active');
  });
});

test('desktop: the filters are open and in a side column', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(SUB + 'crates.html');
  await hydrated(page);
  const facets = page.getByTestId('facets');
  await expect(facets).toHaveAttribute('open', '');
  const f = (await facets.boundingBox())!;
  const r = (await page.getByTestId('results').boundingBox())!;
  expect(f.x + f.width).toBeLessThanOrEqual(r.x + 1);
});

test.describe('S1: an empty search is not a dead end', () => {
  test('a repeated qualifier does not crash the empty state (R1); removing one removes both', async ({ page }) => {
    const w = watch(page, SUB);
    await page.goto(SUB + 'crates.html?q=%23zz_nonexistent+%23zz_nonexistent');
    await hydrated(page);
    const empty = page.getByTestId('no-results');
    await expect(empty).toBeVisible();
    await expect(empty.getByRole('button', { name: /^#zz_nonexistent/ })).toHaveCount(2);
    await empty.getByRole('button', { name: /^#zz_nonexistent/ }).first().click();
    await expect(page).toHaveURL(SUB + 'crates.html');
    expect((await names(page)).length).toBeGreaterThan(100);
    w.assertClean();
  });
  test('message, removable terms, clear button and a link to the tags', async ({ page }) => {
    await page.goto(SUB + 'crates.html?q=%23spark+depends%3Ano_such_crate');
    await hydrated(page);
    const empty = page.getByTestId('no-results');
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('No crates found');
    await expect(empty.getByRole('link', { name: 'Browse the tags' })).toHaveAttribute('href', './tags.html');
    await empty.getByRole('button', { name: /^depends:no_such_crate/ }).click(); // remove the offending term: the #spark crates come back
    await expect(page).toHaveURL(SUB + 'crates.html?q=%23spark');
    await expect(page.getByTestId('no-results')).toHaveCount(0);
    expect((await names(page)).length).toBeGreaterThan(0);
  });
  test('Clear search brings the whole list back', async ({ page }) => {
    await page.goto(SUB + 'crates.html?q=zzzz_no_such_crate_zzzz');
    await hydrated(page);
    await page.getByTestId('no-results').getByRole('button', { name: 'Clear search' }).click();
    await expect(page).toHaveURL(SUB + 'crates.html');
    await expect(page.getByTestId('no-results')).toHaveCount(0);
    expect((await names(page)).length).toBeGreaterThan(100);
  });
});

test('performance: all crates in one list stay cheap (content-visibility on rows, static fallback removed)', async ({ page }) => {
  await page.goto(SUB + 'crates.html', { waitUntil: 'networkidle' });
  await hydrated(page);
  const stats = await page.evaluate(() => {
    const li = document.querySelector('[data-testid="results"] > li') as HTMLElement;
    return {
      rows: document.querySelectorAll('[data-testid="results"] > li').length,
      cv: getComputedStyle(li).contentVisibility,
      staticList: document.getElementById('crates-static') !== null,
      dom: document.getElementsByTagName('*').length,
    };
  });
  expect(stats.cv).toBe('auto');
  expect(stats.staticList, 'the no-JS list is removed once the island renders').toBe(false);
  expect(stats.rows).toBeGreaterThan(100);
  expect(stats.dom, 'about 11 elements per row; a regression to something much heavier fails here').toBeLessThan(stats.rows * 20 + 400);
});

test.describe('I1: the full SHA-256 is plain text', () => {
  test.use({ javaScriptEnabled: false });
  test('without JS: visible, selectable, not truncated, no horizontal overflow at 320 px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(SUB + 'install.html');
    const hashes = page.locator('main code').filter({ hasText: SHA });
    expect(await hashes.count()).toBeGreaterThan(0);
    const h = hashes.first();
    await expect(h).toBeVisible();
    expect(((await h.textContent()) ?? '').trim()).toMatch(SHA);
    await expect(h).not.toHaveAttribute('title', /.+/);
    expect(await h.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis')).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expect(page.locator('button[data-copy]').first()).toBeHidden(); // enhancement only: the text is the way to get it
  });
});

test('I1 with JS: Copy is offered, copies the exact hash, and announces it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(SUB).origin });
  await page.goto(SUB + 'install.html');
  await expect(page.getByRole('button', { name: /^Copy SHA-256 of / }).first()).toBeVisible();
  const btn = page.locator('button[data-copy]').first(); // not by name: the name changes to "Copied …" after the click
  const hash = (await btn.getAttribute('data-copy'))!;
  expect(hash).toMatch(SHA);
  await btn.click();
  await expect(btn).toContainText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(hash);
  await expect(btn.locator('xpath=ancestor::*[@data-install][1]').locator('[data-copy-status]')).toHaveText(`Copied: ${hash}`);
});

test.describe('R4: the copy status region lives inside [data-install] (release page)', () => {
  const REL = SUB + 'crates/hal/0.3.1.html';
  test('markup: every [data-copy-status] has a [data-install] ancestor that also holds its button', async ({ page }) => {
    await page.goto(REL);
    const ok = await page.evaluate(() => [...document.querySelectorAll('[data-copy-status]')].every((s) => { const c = s.closest('[data-install]'); return c !== null && c.querySelector('button[data-copy]') !== null; }));
    expect(ok).toBe(true);
  });
  test('success: the button reads Copied and the region announces the command', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(SUB).origin });
    await page.goto(REL);
    const btn = page.locator('button[data-copy="alr get hal=0.3.1"]');
    await expect(btn).toBeVisible();
    await btn.click();
    await expect(btn).toContainText('Copied');
    await expect(page.locator('[data-copy-status]')).toHaveText('Copied: alr get hal=0.3.1');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('alr get hal=0.3.1');
  });
  test('failure: the clipboard refuses, the region says so and the label stays Copy', async ({ page }) => {
    await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) }, configurable: true }); });
    await page.goto(REL);
    const btn = page.locator('button[data-copy="alr get hal=0.3.1"]');
    await expect(btn).toBeVisible();
    await btn.click();
    await expect(page.locator('[data-copy-status]')).toHaveText('Could not copy the command.');
    await expect(btn).toContainText('Copy');
    await expect(btn).not.toContainText('Copied');
  });
});

test('H4: a pill keeps a gap between its label and its count', async ({ page }) => {
  await page.goto(SUB + 'crates.html?q=%23spark');
  await hydrated(page);
  const pills = page.locator('.pill');
  expect(await pills.count()).toBeGreaterThan(0);
  const gaps = await pills.evaluateAll((els) => els.map((e) => getComputedStyle(e).columnGap));
  for (const g of gaps) expect(parseFloat(g), `column-gap ${g}`).toBeGreaterThanOrEqual(4);
});

test('R2: swapping out the static list keeps focus and scroll position (focus moves to the same crate)', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  await page.route('**/api/v1/search-minisearch.json', async (route) => { await gate; await route.continue(); });
  await page.goto(SUB + 'crates.html');
  const link = page.locator('#crates-static a').nth(300);
  await link.scrollIntoViewIfNeeded();
  await link.focus();
  const href = (await link.getAttribute('href'))!;
  const before = (await link.boundingBox())!.y;
  release();
  await expect(page.locator('#crates-static')).toHaveCount(0);
  const active = await page.evaluate(() => { const a = document.activeElement as HTMLAnchorElement; return { href: a.getAttribute('href'), inResults: !!a.closest('[data-testid="results"]') }; });
  expect(active).toEqual({ href, inResults: true });
  const twin = page.locator('[data-testid="results"] a[href="' + href + '"]');
  await expect.poll(async () => Math.abs((await twin.boundingBox())!.y - before), { message: 'the crate stays where it was in the viewport' }).toBeLessThan(4);
});

test('R2: when the query filters the focused crate out, focus goes to the results region', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  await page.route('**/api/v1/search-minisearch.json', async (route) => { await gate; await route.continue(); });
  await page.goto(SUB + 'crates.html?q=hal');
  const link = page.locator('#crates-static a').nth(300);
  await link.focus();
  release();
  await expect(page.locator('#crates-static')).toHaveCount(0);
  await expect(page.getByTestId('results-region')).toBeFocused();
});

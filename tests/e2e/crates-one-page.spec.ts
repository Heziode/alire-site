// U2b: ONE crates page. /search.html redirects to it keeping the query; collapsible filters above the results on mobile (S2, owner decision: a closed "Filters (N active)" disclosure with the first result on the first screen); the empty state is
// not a dead end (S1); sort; the whole list stays cheap to render; and the U2a review follow-ups I1 (full SHA-256 as text), R4 (copy
// status region found by site.js) and H4 (gap between a pill's label and its count).
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import { SUB, FIX, hydrated, onSite, watch } from './helpers';
import { manifest } from './theme';
import { INSTALL_SHA256 } from '../fixtures/external/routes.mts';

const names = async (page: Page) => (await page.locator('[data-testid="results"] > li a.crate-name').allTextContents()).map((t) => t.trim());
test.describe('/search.html redirects to /crates.html and keeps the query', () => {
  test('script path: query and sort survive (lot F1: the legacy ?sort= becomes a sort: term of the query)', async ({ page }) => {
    await page.goto(SUB + 'search.html?q=%23spark%20%23embedded&sort=name-desc');
    await page.waitForURL(SUB + 'crates.html?q=%23spark+%23embedded+sort%3Aname-desc');
    await hydrated(page);
    await expect(page.getByRole('combobox', { name: 'Search crates' })).toHaveValue('#spark #embedded sort:name-desc');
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
  await expect(page).toHaveURL(SUB + 'crates.html?q=sort%3Aname-desc'); // lot F1: the sort is a term of the query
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

// The list's structure and geometry, NOT its speed (the list page has no ceiling: owner decision 2026-12-16, measured only). Lot M escalation:
// content-visibility was dropped from the rows. Off screen, a row was laid out at its contain-intrinsic-size placeholder while its content was
// taller, so its chips overlapped the next row: axe left ~2 085 list nodes unchecked (bgOverlap) and, with a filled login chip, read it as the
// background of the next row's text. Checked here: one list, the server rows adopted (not duplicated), a bounded DOM per row, and no row
// overflowing its own box (docs/themes.md, lot M).
test('crates list geometry: ONE list of the adopted server rows, a bounded DOM, and no row overflows its box', async ({ page }) => {
  await page.goto(SUB + 'crates.html', { waitUntil: 'networkidle' });
  await hydrated(page);
  const stats = await page.evaluate(() => {
    const all = [...document.querySelectorAll('[data-testid="results"] > li')] as HTMLElement[];
    const li = all[0];
    return {
      rows: all.length,
      lists: document.querySelectorAll('[data-testid="results"]').length,
      overflowing: all.filter((r) => r.scrollHeight > r.clientHeight + 1).map((r) => r.dataset.name).slice(0, 5),
      adopted: !!li.closest('#crates-static'),
      dom: document.getElementsByTagName('*').length,
    };
  });
  expect(stats.overflowing, 'rows whose content overflows their box (it would overlap the next row)').toEqual([]);
  expect(stats.lists, 'one list on the page').toBe(1);
  expect(stats.adopted, 'the rows are the server-rendered ones').toBe(true);
  expect(stats.rows).toBeGreaterThan(100);
  expect(stats.dom, 'about 11 elements per row; a regression to something much heavier fails here').toBeLessThan(stats.rows * 20 + 400);
});

test.describe('I1: the full SHA-256 is plain text', () => {
  // The releases come from the FIXTURE site (tests/fixtures/external/routes.mts), never the network: the live build's /install.html
  // depends on the GitHub releases API, and a build that cannot reach it (HTTP 403 in CI) renders the "unavailable" notice with no
  // checksum at all. Only the data source changes here; every assertion of the original tests is kept.
  test.use({ javaScriptEnabled: false });
  test('without JS: visible, selectable, not truncated, no horizontal overflow at 320 px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(FIX + 'install.html');
    await expect(page.getByTestId('install-unavailable'), 'precondition: the fixture releases are published').toHaveCount(0);
    const h = page.locator('main code', { hasText: INSTALL_SHA256 });
    await expect(h).toHaveCount(1);
    await expect(h).toBeVisible();
    expect(((await h.textContent()) ?? '').trim()).toBe(INSTALL_SHA256); // the whole digest, no truncation of the text itself
    await expect(h).not.toHaveAttribute('title', /.+/);
    expect(await h.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis')).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expect(page.locator('button[data-copy]'), 'the enhancement exists in the markup').toHaveCount(1);
    await expect(page.locator('button[data-copy]')).toBeHidden(); // enhancement only: the text is the way to get it
  });
});

test('I1 with JS: Copy is offered, copies the exact hash, and announces it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(FIX).origin });
  await page.goto(FIX + 'install.html'); // deterministic releases, see the describe above
  await expect(page.getByTestId('install-unavailable')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Copy SHA-256 of / })).toHaveCount(1); // accessible name: the platform and the file
  await expect(page.getByRole('button', { name: /^Copy SHA-256 of / })).toBeVisible();
  const btn = page.locator(`button[data-copy="${INSTALL_SHA256}"]`); // not by name: the name changes to "Copied …" after the click
  await expect(btn).toHaveCount(1);
  const hash = (await btn.getAttribute('data-copy'))!;
  expect(hash).toBe(INSTALL_SHA256); // the fixture's digest: what is copied is pinned, not whatever the data source held
  const card = btn.locator('xpath=ancestor::*[@data-install][1]');
  await expect(card.locator('code')).toHaveText(hash); // the visible text and the copied value are the same
  await btn.click();
  await expect(btn).toContainText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(INSTALL_SHA256);
  const status = card.locator('[data-copy-status]');
  await expect(status).toHaveText(`Copied: ${INSTALL_SHA256}`);
  await expect(status).toHaveAttribute('role', 'status'); // announced: a live region, in the page's accessibility tree
  await expect(status).toHaveAttribute('aria-live', 'polite');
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
  const pills = page.locator('.pill, .crate-rows .chips > a'); // the row chips get `pill` through the .crate-rows stylesheet rule
  expect(await pills.count()).toBeGreaterThan(0);
  const gaps = await pills.evaluateAll((els) => els.map((e) => getComputedStyle(e).columnGap));
  for (const g of gaps) expect(parseFloat(g), `column-gap ${g}`).toBeGreaterThanOrEqual(4);
});

// R2 (review round 2): the island no longer swaps the list: it adopts the server-rendered rows and filters/sorts them in place. Each test holds
// the search index back, acts on the no-JS list, lets the index in, then checks at a settled point (count shown, network idle, two frames)
// and AGAIN later: a time-boxed re-anchoring or a late re-layout would show as a difference between the two readings.
async function holdIndex(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  await page.route(onSite(SUB, /\/api\/v1\/search-minisearch\.json$/), async (route) => { await gate; await route.continue(); });
  return release;
}
const frames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
async function settled(page: Page) {
  await hydrated(page);
  await page.waitForLoadState('networkidle');
  await frames(page);
}
// Where the reader is: scroll offset, the probed row's place in the viewport, and which node has focus.
const place = (page: Page) => page.evaluate(() => {
  const probe = document.querySelector('[data-probe]');
  return {
    scrollY: Math.round(window.scrollY),
    top: probe?.isConnected ? Math.round(probe.getBoundingClientRect().top) : null,
    focus: (document.activeElement as HTMLElement | null)?.dataset.probe ?? (document.activeElement as HTMLElement | null)?.dataset.testid ?? document.activeElement?.tagName ?? null,
  };
});
async function twice(page: Page, check: (p: Awaited<ReturnType<typeof place>>) => void) {
  await settled(page);
  const first = await place(page);
  check(first);
  await page.waitForTimeout(1000); // longer than any re-anchoring window the swap design used (800 ms)
  await frames(page);
  const second = await place(page);
  check(second);
  expect(second, 'stable: nothing moves after the index has settled').toEqual(first);
}
const row = (page: Page, i: number) => page.locator('#crates-static [data-testid="results"] > li').nth(i);

test.describe('R2: the index load keeps the reader\'s place (rows adopted in place, no swap, no timer)', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('no focus, no query: the row at the top of the viewport stays there', async ({ page }) => {
    const release = await holdIndex(page);
    await page.goto(SUB + 'crates.html');
    await expect(page.getByRole('combobox', { name: 'Search crates' })).toBeVisible(); // island mounted, index still held
    const li = row(page, 300);
    // A jump into the list renders the content-visibility rows around the target, whose real heights replace the estimate: jump, let them
    // render, jump again, and check the page is at rest BEFORE the index is let in (otherwise that settling would be blamed on the island).
    await li.evaluate((e) => { e.setAttribute('data-probe', 'row'); e.scrollIntoView({ block: 'start' }); });
    await page.waitForTimeout(500);
    await li.evaluate((e) => e.scrollIntoView({ block: 'start' }));
    await frames(page);
    const before = await place(page);
    expect(before.scrollY).toBeGreaterThan(1000);
    await page.waitForTimeout(500);
    await frames(page);
    expect(await place(page), 'precondition: the page is at rest before the index loads').toEqual(before);
    release();
    await twice(page, (p) => {
      expect(Math.abs((p.top ?? NaN) - (before.top ?? NaN)), 'the row stays where it was in the viewport').toBeLessThanOrEqual(1);
      expect(p.focus).toBe('BODY');
    });
  });

  // The stricter form, on 00-base only: nothing above the list changed height, so no scroll correction was needed. On 99-smoke the rows
  // above change height when the facets column appears (the table description re-wraps) and the scroll follows the reader's row, which
  // the test above checks on every theme.
  test('no focus, no query: no scroll correction is needed when the rows above keep their height', async ({ page }) => {
    // The 4th track of the table view (search.cardMeta) narrows the description, so the rows above re-wrap when the facets column appears.
    test.skip(manifest.search.cardMeta.length > 0, 'theme: search.cardMeta adds a table column that narrows the description; the rows above re-wrap when the facets column appears; the row-stays test is the contract');
    const release = await holdIndex(page);
    await page.goto(SUB + 'crates.html');
    await expect(page.getByRole('combobox', { name: 'Search crates' })).toBeVisible();
    const li = row(page, 300);
    await li.evaluate((e) => { e.setAttribute('data-probe', 'row'); e.scrollIntoView({ block: 'start' }); });
    await page.waitForTimeout(500);
    await li.evaluate((e) => e.scrollIntoView({ block: 'start' }));
    await frames(page);
    const before = await place(page);
    await page.waitForTimeout(500);
    await frames(page);
    release();
    await twice(page, (p) => {
      expect(p.scrollY, 'nothing above the list changed size: no scroll correction was needed').toBe(before.scrollY);
    });
  });

  test('a focused row that survives the query keeps focus (the same node) and stays in view, even when the sort moves it', async ({ page }) => {
    const release = await holdIndex(page);
    await page.goto(SUB + 'crates.html?q=hal');
    await expect(page.getByRole('combobox', { name: 'Search crates' })).toBeVisible();
    const link = page.locator('#crates-static a[href="./crates/hal.html"]');
    await link.evaluate((e) => e.setAttribute('data-probe', 'hal'));
    await link.focus();
    release();
    await twice(page, (p) => expect(p.focus, 'focus is still on the very same link').toBe('hal'));
    await expect(link).toBeInViewport();
    expect((await names(page)).length).toBeLessThan(100); // the query did filter
  });

  test('a focused row filtered out with ZERO results: focus goes to the empty state, which is in view', async ({ page }) => {
    const release = await holdIndex(page);
    await page.goto(SUB + 'crates.html?q=zzzz_no_such_crate_zzzz');
    await expect(page.getByRole('combobox', { name: 'Search crates' })).toBeVisible();
    const link = row(page, 300).locator('a.crate-name');
    await link.focus();
    release();
    await twice(page, (p) => expect(p.focus).toBe('no-results'));
    await expect(page.getByTestId('no-results')).toBeInViewport();
    await expect(page.getByTestId('results-region')).toBeHidden();
  });

  test('a focused row filtered out while others match: focus goes to the results region', async ({ page }) => {
    const release = await holdIndex(page);
    await page.goto(SUB + 'crates.html?q=hal');
    await expect(page.getByRole('combobox', { name: 'Search crates' })).toBeVisible();
    await page.locator('#crates-static a[href="./crates/a0b_armv7m.html"]').focus();
    release();
    await twice(page, (p) => expect(p.focus).toBe('results-region'));
    await expect(page.locator('a[href="./crates/a0b_armv7m.html"]'), 'filtered out').toHaveCount(0);
  });
});

test('R2-2: mounted at mobile width (filters closed), then resized to desktop: the filters open and work; back to mobile they close', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(SUB + 'crates.html');
  await hydrated(page);
  const facets = page.getByTestId('facets');
  await expect(facets).not.toHaveAttribute('open', '');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(facets).toHaveAttribute('open', '');
  const first = facets.getByRole('button', { pressed: false }).first();
  await expect(first).toBeVisible();
  await first.click();
  await expect(page).toHaveURL(/\?q=/);
  await expect(facets.getByRole('button', { pressed: true })).toHaveCount(1);
  await facets.locator('summary').press('Enter'); // from md up the panel cannot be closed (its summary is not clickable there)
  await expect(facets).toHaveAttribute('open', '');
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(facets).not.toHaveAttribute('open', '');
});

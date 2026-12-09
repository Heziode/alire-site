// L6: live autocomplete in the HEADER search box of every page, loaded on the first interaction only.
// Runs on the FIXTURE site (:4323, synthetic zzqa_* crates, D-J14: no live crate named or counted). The oracle is recomputed from the
// fixture's published index with the island's own grammar code.
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { FIX, SUB, onSite, watch } from './helpers';
import { SEARCH_CRATES, SEARCH_PREFIX } from '../fixtures/external/routes.mts';
import { allDocs, loadIndex, search } from '../../src/lib/search/grammar.ts';

const HEADER_MODULE = /\/_astro\/header-search\.[^/]+\.js$/; // routed on the fixture site only (onSite)

const ms = loadIndex(readFileSync('.fixture-build/dist/api/v1/search-minisearch.json', 'utf8'));
const docs = allDocs(ms);
const expectedFor = (q: string) => search(ms, docs, q, 'relevance').slice(0, 8).map((d) => d.name);
const Q = SEARCH_PREFIX;
const NONE = 'zzzzqqqq_no_such_crate';

test.use({ viewport: { width: 1280, height: 900 } });

// Reading pages: no page-level island, so the header owns the shortcut. One path per page type of the spec (H1).
const READING = [
  { name: 'crate', path: `crates/${SEARCH_CRATES[0]}.html` },
  { name: 'release', path: `crates/${SEARCH_CRATES[0]}/1.0.0.html` },
  { name: 'tag', path: `tags/${SEARCH_PREFIX}.html` },
  { name: 'docs', path: 'docs/' },
  { name: 'status', path: 'status.html' },
];
// Pages that already carry an island: it owns the shortcut (H5).
const WITH_ISLAND = [ // (the home page has no header box any more, owner decision 4: tests/e2e/ux-pass.spec.ts)
];
// Pages whose main content IS a search box: no second box in the header (showHeaderSearch={false}).
const SEARCH_PAGES = [
  { name: 'search page', path: 'search.html', role: 'combobox' },
  { name: 'crates page', path: 'crates.html', role: 'searchbox' }, // no suggestion dropdown there: the list below is the result
] as const;

const plain = (page: Page) => page.locator('header form[role="search"]');
const headerBox = (page: Page) => page.locator('header').getByRole('combobox', { name: 'Search crates (header)' });
const headerList = (page: Page) => page.locator('header').getByRole('listbox', { name: 'Crate suggestions' });
const headerOptions = (page: Page) => headerList(page).getByRole('option');
const optionNames = (page: Page) => headerOptions(page).locator('span.font-medium').allInnerTexts();

const SEARCH_INDEX = /search-minisearch\.json/;
const LOADED_ON_INTERACTION = /(\/_astro\/[^/]+\.js|\/assets\/header-search\.js|search-minisearch\.json)(\?|$)/;

test('oracle precondition: the typed query matches 10 fixture crates (more than the 8 shown) and the no-match query none', () => {
  expect(expectedFor(Q).length).toBe(8);
  expect(search(ms, docs, Q, 'relevance').filter((d) => SEARCH_CRATES.includes(d.name)).length).toBe(SEARCH_CRATES.length);
  expect(search(ms, docs, NONE, 'relevance')).toEqual([]);
});

for (const p of READING) {
  test.describe(`header autocomplete on a ${p.name} page`, () => {
    test('H1: type -> top 8 options, arrows wrap, Enter opens the option, Escape closes, Enter with no option goes to search.html?q=', async ({ page }) => {
      const w = watch(page, FIX);
      await page.goto(FIX + p.path);
      await expect(page.getByRole('combobox')).toHaveCount(0); // plain form until the first interaction
      await page.locator('[data-site-search]').click();
      const b = headerBox(page);
      await expect(b).toBeFocused();
      await expect(b).toHaveAttribute('aria-autocomplete', 'list');
      await expect(b).toHaveAttribute('aria-expanded', 'false');
      await b.pressSequentially(Q, { delay: 10 });
      await expect(headerOptions(page).first()).toBeVisible();
      await expect(b).toHaveAttribute('aria-expanded', 'true');
      expect(await optionNames(page)).toEqual(expectedFor(Q));
      expect(await headerOptions(page).count()).toBe(8);
      const listId = await headerList(page).getAttribute('id');
      await expect(b).toHaveAttribute('aria-controls', listId!);
      // arrows wrap: Down x8 lands on the first option again, Up from none lands on the last
      await b.press('ArrowDown');
      await expect(headerOptions(page).nth(0)).toHaveAttribute('aria-selected', 'true');
      await expect(b).toHaveAttribute('aria-activedescendant', (await headerOptions(page).nth(0).getAttribute('id'))!);
      for (let i = 0; i < 7; i++) await b.press('ArrowDown');
      await expect(headerOptions(page).nth(7)).toHaveAttribute('aria-selected', 'true');
      await b.press('ArrowDown');
      await expect(headerOptions(page).nth(0)).toHaveAttribute('aria-selected', 'true');
      await b.press('ArrowUp');
      await expect(headerOptions(page).nth(7)).toHaveAttribute('aria-selected', 'true');
      // Escape closes the list and keeps the text
      await b.press('Escape');
      await expect(b).toHaveAttribute('aria-expanded', 'false');
      await expect(b).toHaveValue(Q);
      // Enter on an option opens that crate page
      await b.press('ArrowDown');
      await expect(headerOptions(page).nth(0)).toHaveAttribute('aria-selected', 'true');
      const first = expectedFor(Q)[0]!;
      await b.press('Enter');
      await expect(page).toHaveURL(new RegExp(`/crates/${first}\\.html$`));
      w.assertClean();
    });

    test('H1: Enter with no option selected goes to search.html?q= with the typed text', async ({ page }) => {
      await page.goto(FIX + p.path);
      await page.locator('[data-site-search]').click();
      const b = headerBox(page);
      await b.pressSequentially('#fixture depends:x', { delay: 10 });
      await b.press('Enter');
      await expect(page).toHaveURL(FIX + 'search.html?q=%23fixture+depends%3Ax');
    });

    test('H1: a query without a match opens no list; Enter still goes to the search page', async ({ page }) => {
      await page.goto(FIX + p.path);
      await page.locator('[data-site-search]').click();
      const b = headerBox(page);
      await b.pressSequentially(NONE, { delay: 10 });
      await expect(b).toHaveAttribute('aria-expanded', 'false');
      await expect(headerOptions(page)).toHaveCount(0);
      await b.press('Enter');
      await expect(page).toHaveURL(`${FIX}search.html?q=${NONE}`);
    });
  });
}

test.describe('H2: nothing is downloaded before the first interaction; typed text and focus survive the upgrade', () => {
  const path = READING[0]!.path;

  test('before any interaction: no island chunk, no svelte runtime, no search index, no header module', async ({ page }) => {
    const seen: string[] = [];
    page.on('request', (r) => { if (LOADED_ON_INTERACTION.test(r.url())) seen.push(r.url()); });
    await page.goto(FIX + path, { waitUntil: 'networkidle' });
    expect(seen).toEqual([]);
    // the document ships no island and no module script either
    const html = await (await page.request.get(FIX + path)).text();
    expect(html).not.toContain('<astro-island');
    expect(html).not.toMatch(/<script[^>]*type="module"/);
    expect(html).not.toMatch(/_astro\/[^"']*\.js/);
  });

  for (const trigger of ['focus', 'pointerdown', 'keydown (Tab to the box)'] as const) {
    test(`first ${trigger} loads module, runtime and index, then suggestions appear`, async ({ page }) => {
      const seen = new Set<string>();
      page.on('request', (r) => { if (LOADED_ON_INTERACTION.test(r.url())) seen.add(new URL(r.url()).pathname.replace(/^.*\/(?=assets|_astro|api)/, '')); });
      await page.goto(FIX + path, { waitUntil: 'networkidle' });
      const input = page.locator('[data-site-search]');
      if (trigger === 'focus') await input.focus();
      else if (trigger === 'pointerdown') await input.click();
      else {
        await page.locator('header nav li:last-child a').focus(); // the last menu link, right before the box
        await page.keyboard.press('Tab'); // Tab moves focus to the box; the keydown happens on the previous element, focusin on the form
        await expect(input).toBeFocused();
      }
      await expect(headerBox(page)).toBeFocused();
      await headerBox(page).fill(Q);
      await expect(headerOptions(page).first()).toBeVisible();
      const all = [...seen];
      expect(all.some((u) => /^_astro\/header-search\.[^/]+\.js$/.test(u)), all.join()).toBe(true);
      expect(all.some((u) => /^_astro\/client\.[^/]+\.js$/.test(u)), all.join()).toBe(true);
      expect(all.some((u) => /^_astro\/CrateSearch\.[^/]+\.js$/.test(u)), all.join()).toBe(true);
      expect(all.some((u) => SEARCH_INDEX.test(u)), all.join()).toBe(true);
    });
  }

  test('text typed fast right after the first focus is kept, the new input keeps focus and the dropdown opens', async ({ page }) => {
    const w = watch(page, FIX);
    await page.goto(FIX + path, { waitUntil: 'networkidle' });
    await page.locator('[data-site-search]').focus();
    await page.keyboard.type(Q, { delay: 0 }); // no waiting for the upgrade
    const b = headerBox(page);
    await expect(b).toHaveValue(Q);
    await expect(b).toBeFocused();
    await expect(headerOptions(page).first()).toBeVisible();
    expect(await optionNames(page)).toEqual(expectedFor(Q));
    // typing continues in the live input
    await page.keyboard.type('_a', { delay: 0 });
    await expect(b).toHaveValue(`${Q}_a`);
    w.assertClean();
  });

  test('text typed BEFORE the upgrade finishes (module import delayed) is carried over with the caret at the end', async ({ page }) => {
    await page.route(onSite(FIX, HEADER_MODULE), async (route) => {
      await new Promise((r) => setTimeout(r, 400));
      await route.continue();
    });
    await page.goto(FIX + path, { waitUntil: 'networkidle' });
    await page.locator('[data-site-search]').focus();
    await page.keyboard.type(Q, { delay: 0 });
    await expect(page.locator('[data-site-search]')).toHaveCount(1);
    await expect(page.getByRole('combobox')).toHaveCount(0); // still the plain form while the module loads
    await expect(page.locator('[data-site-search]')).toHaveValue(Q);
    const b = headerBox(page);
    await expect(b).toHaveValue(Q);
    await expect(b).toBeFocused();
    await page.keyboard.type('x', { delay: 0 });
    await expect(b).toHaveValue(`${Q}x`); // caret was at the end
  });

  test('when the header module cannot load the plain GET form keeps working and says so', async ({ page }) => {
    await page.route(onSite(FIX, HEADER_MODULE), (route) => route.abort());
    await page.goto(FIX + path);
    const input = page.locator('[data-site-search]');
    await input.focus();
    await expect(plain(page)).toHaveAttribute('data-search-error', /.+/);
    await expect(page.getByRole('combobox')).toHaveCount(0);
    await input.fill('abc def');
    await input.press('Enter');
    await expect(page).toHaveURL(FIX + 'search.html?q=abc+def');
  });
});

test.describe('shortcut before the upgrade', () => {
  for (const key of ['Control+/', 'Meta+/']) {
    test(`${key} on a crate page focuses the header box, upgrades it, and the dropdown works`, async ({ page }) => {
      await page.goto(FIX + READING[0]!.path, { waitUntil: 'networkidle' });
      await page.locator('main').click({ position: { x: 5, y: 5 } });
      await page.keyboard.press(key);
      const b = headerBox(page);
      await expect(b).toBeFocused();
      await page.keyboard.type(Q, { delay: 0 });
      await expect(b).toHaveValue(Q);
      await expect(headerOptions(page).first()).toBeVisible();
    });
  }
  test('a bare "/" focuses the box; Control+/ works from inside another field; a bare "/" typed in a field stays text', async ({ page }) => {
    await page.goto(FIX + READING[0]!.path, { waitUntil: 'networkidle' });
    await page.locator('main').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('/');
    await expect(headerBox(page)).toBeFocused();
    await expect(headerBox(page)).toHaveValue('');
    await page.keyboard.type('a/b');
    await expect(headerBox(page)).toHaveValue('a/b'); // inside the box "/" is a character
    await page.keyboard.press('Control+/');
    await expect(headerBox(page)).toBeFocused();
  });
});

for (const p of WITH_ISLAND) {
  test.describe(`H5: ${p.name} has a page island and a header box`, () => {
    const pageBox = (page: Page) => page.getByRole('combobox', { name: p.pageBox, exact: true });

    test('the page island owns the shortcut; the header form stays plain and untouched by it', async ({ page }) => {
      const seen: string[] = [];
      page.on('request', (r) => { if (/header-search\.js/.test(r.url())) seen.push(r.url()); });
      await page.goto(FIX + p.path, { waitUntil: 'networkidle' });
      await expect(pageBox(page)).toBeVisible();
      await page.locator('main').click({ position: { x: 5, y: 5 } });
      for (const key of ['Control+/', 'Meta+/', '/']) {
        await page.locator('main').click({ position: { x: 5, y: 5 } });
        await page.keyboard.press(key);
        await expect(pageBox(page), key).toBeFocused();
      }
      expect(seen).toEqual([]);
      await expect(plain(page)).toBeVisible();
      await expect(headerBox(page)).toHaveCount(0);
      // one handler: the page box gets exactly the shortcut effect (a single focus, select-all), and the text is not duplicated
      await page.keyboard.type(Q, { delay: 0 });
      await page.keyboard.press('Control+/');
      await expect(pageBox(page)).toBeFocused();
      const sel = await pageBox(page).evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd, el.value]);
      expect(sel).toEqual([0, Q.length, Q]);
    });

    test('after the header box upgrades there are two comboboxes with distinct names and listbox ids, and the shortcut still goes to the page box', async ({ page }) => {
      await page.goto(FIX + p.path, { waitUntil: 'networkidle' });
      await expect(pageBox(page)).toBeVisible();
      await plain(page).locator('input').click();
      await expect(headerBox(page)).toBeFocused();
      await headerBox(page).fill(Q);
      await expect(headerOptions(page).first()).toBeVisible();
      await pageBox(page).fill(Q);
      // only the box that has the focus shows its list: the header list closed when the page box took the focus
      await expect(page.getByRole('listbox', { name: 'Crate suggestions' })).toHaveCount(1);
      await expect(headerBox(page)).toHaveAttribute('aria-expanded', 'false');
      await expect(pageBox(page)).toHaveAttribute('aria-expanded', 'true');
      const ids = await page.locator('[role="listbox"]').evaluateAll((els) => els.map((e) => e.id));
      expect(ids).toHaveLength(2);
      expect(new Set(ids).size).toBe(2);
      const opts = await page.locator('[role="option"]').evaluateAll((els) => els.map((e) => e.id));
      expect(new Set(opts).size).toBe(opts.length);
      await expect(page.locator('input[role="combobox"]')).toHaveCount(2); // (the sort select is a combobox too, by role)
      await page.keyboard.press('Control+/');
      await expect(pageBox(page)).toBeFocused();
      await expect(headerBox(page)).not.toBeFocused();
      await page.keyboard.press('Escape');
      await headerBox(page).focus();
      await page.keyboard.press('/'); // a bare "/" inside a field is text, not the shortcut
      await expect(headerBox(page)).toHaveValue(`${Q}/`);
    });
  });
}

for (const p of SEARCH_PAGES) {
  test(`H5: the ${p.name} shows one search box (its own), none in the header`, async ({ page }) => {
    await page.goto(FIX + p.path, { waitUntil: 'networkidle' });
    await expect(page.getByRole(p.role, { name: 'Search crates', exact: true })).toBeVisible();
    await expect(page.locator('header form[role="search"]')).toHaveCount(0);
    await expect(page.locator('header [data-site-search]')).toHaveCount(0);
    await expect(page.locator(`input[role="${p.role}"]`)).toHaveCount(1);
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`H4: axe finds no violation on a crate page with the header dropdown open and an active option (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(FIX + READING[0]!.path, { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    await page.locator('[data-site-search]').click();
    const b = headerBox(page);
    await b.fill(Q);
    await expect(headerList(page)).toBeVisible();
    await b.press('ArrowDown');
    await expect(headerList(page).getByRole('option', { selected: true })).toHaveCount(1);
    const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    const summary = res.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' ;; ')}`);
    expect(summary, summary.join('\n')).toEqual([]);
  });
}

test('H3: with JavaScript off the header is a GET form to search.html?q= and submits', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(FIX + READING[0]!.path);
  const form = plain(page);
  await expect(form).toHaveAttribute('method', 'get');
  await expect(form).toHaveAttribute('action', '../search.html');
  await form.getByRole('searchbox').fill('zzqa depends:hal');
  await form.getByRole('searchbox').press('Enter');
  await expect(page).toHaveURL(FIX + 'search.html?q=zzqa+depends%3Ahal');
  await ctx.close();
});

test.describe('F1: the module URL is content-hashed, written into the page, and importable (also under a subpath)', () => {
  for (const [label, base, path] of [['fixture site (root)', FIX, READING[0]!.path], ['subpath /alire/preview/v2/', SUB, 'crates/hal.html'], ['subpath, a directory page', SUB, 'docs/']] as const) {
    test(label, async ({ page, request }) => {
      await page.goto(base + path);
      const attr = await plain(page).getAttribute('data-search-module');
      expect(attr).toMatch(/^header-search\.[A-Za-z0-9_-]+\.js$/);
      const url = new URL(`../_astro/${attr}`, new URL('assets/site.js', new URL(base)).href).href;
      expect(url.startsWith(base), url).toBe(true);
      expect((await request.get(url)).status()).toBe(200);
      // the upgrade really imports that URL
      const loaded = page.waitForRequest((r) => r.url() === url);
      await page.locator('[data-site-search]').focus();
      await loaded;
      await expect(page.locator('header').getByRole('combobox', { name: 'Search crates (header)' })).toBeFocused();
    });
  }
  test('no built page keeps the placeholder', () => {
    const left: string[] = [];
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.html') && readFileSync(p, 'utf8').includes('__HEADER_SEARCH_MODULE__')) left.push(p);
      }
    };
    walk('.fixture-build/dist');
    expect(left).toEqual([]);
  });
});

test('F2: an IME composition in progress is not discarded: the swap waits for compositionend and keeps the committed value', async ({ page }) => {
  let moduleServed = false;
  await page.route(onSite(FIX, HEADER_MODULE), async (route) => {
    await new Promise((r) => setTimeout(r, 400));
    await route.continue();
    moduleServed = true;
  });
  await page.goto(FIX + READING[0]!.path, { waitUntil: 'networkidle' });
  const input = page.locator('[data-site-search]');
  await input.focus(); // first interaction: the import starts
  await input.evaluate((el: HTMLInputElement) => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    el.value = 'zz'; // uncommitted composition text
  });
  await expect.poll(() => moduleServed).toBe(true);
  await page.waitForTimeout(300); // the import has resolved by now; the swap must still be waiting
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('zz');
  await input.evaluate((el: HTMLInputElement) => {
    el.value = 'zzqa'; // composition committed
    el.setSelectionRange(2, 4);
    el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'zzqa' }));
  });
  const b = headerBox(page);
  await expect(b).toBeFocused();
  await expect(b).toHaveValue('zzqa');
  expect(await b.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([2, 4]);
  await expect(headerOptions(page).first()).toBeVisible();
});

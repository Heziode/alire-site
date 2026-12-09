// L4B: live search autocomplete (the Svelte island) on the home page and the search page.
// Runs on the FIXTURE site (:4323, built by scripts/build-fixture.mjs) which adds ten synthetic crates named zzqa_* (tests/fixtures/external/routes.mts):
// no live crate is named or counted (D-J14). The oracle is recomputed from the fixture's published index with the island's own grammar code.
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import { readFileSync } from 'node:fs';
import { FIX as SUB, watch } from './helpers';
import { SEARCH_CRATES, SEARCH_PREFIX } from '../fixtures/external/routes.mts';
import { allDocs, loadIndex, search } from '../../src/lib/search/grammar.ts';

const ms = loadIndex(readFileSync('.fixture-build/dist/api/v1/search-minisearch.json', 'utf8'));
const docs = allDocs(ms);
const expectedFor = (q: string, sort: 'relevance' | 'name-asc' = 'relevance') => search(ms, docs, q, sort).slice(0, 8).map((d) => d.name);
const Q = SEARCH_PREFIX;
const Q2 = SEARCH_CRATES[1]; // zzqa_beta: a second, narrower query over the same fixture crates (its top differs from Q's, checked below)
const NONE = 'zzzzqqqq_no_such_crate'; // matches nothing (checked below)

test.use({ viewport: { width: 1280, height: 900 } });

const pages = [
  { name: 'home', path: '', compact: true },
  { name: 'search page', path: 'search.html', compact: false },
];

// exact: once the header box has been used (it upgrades on first interaction) it is a second combobox named 'Search crates (header)'.
const box = (page: Page) => page.getByRole('combobox', { name: 'Search crates', exact: true });
const list = (page: Page) => page.getByRole('listbox', { name: 'Crate suggestions' });
const options = (page: Page) => list(page).getByRole('option');
const names = (page: Page) => options(page).locator('span.font-medium').allInnerTexts();

async function ready(page: Page, path: string) {
  await page.goto(SUB + path);
  // The island is live once the combobox exists; the index is loaded once typing produces suggestions (checked per test).
  await expect(box(page)).toBeVisible();
  await expect(box(page)).toHaveAttribute('aria-controls', /./);
  await page.waitForLoadState('networkidle');
}

test('oracle precondition: the fixture crates zzqa_* are in the index and every one of them matches the prefix query (10 > the 8 shown)', () => {
  expect(expectedFor(Q).length).toBe(8);
  expect(search(ms, docs, Q, 'relevance').filter((d) => SEARCH_CRATES.includes(d.name)).length).toBe(SEARCH_CRATES.length);
});

test('oracle precondition: every query typed by this spec matches fixture crates only (never a live crate), Q2 is narrower than Q, NONE matches nothing', () => {
  for (const q of [Q, Q2]) {
    const all = search(ms, docs, q, 'relevance').map((d) => d.name);
    expect(all.length, q).toBeGreaterThan(0);
    expect(all.filter((n) => !SEARCH_CRATES.includes(n)), `${q}: non-fixture matches`).toEqual([]);
  }
  expect(search(ms, docs, Q2, 'relevance').length).toBeLessThan(search(ms, docs, Q, 'relevance').length);
  expect(expectedFor(Q2)).not.toEqual(expectedFor(Q));
  expect(search(ms, docs, NONE, 'relevance')).toEqual([]);
});

for (const p of pages) {
  test.describe(p.name, () => {
    test('ARIA contract: closed state, then open with options; ids wire up; aria-expanded tracks the list', async ({ page }) => {
      const w = watch(page, SUB);
      await ready(page, p.path);
      const b = box(page);
      await expect(b).toHaveAttribute('aria-autocomplete', 'list');
      await expect(b).toHaveAttribute('aria-expanded', 'false');
      await expect(b).not.toHaveAttribute('aria-activedescendant', /./);
      const listId = (await b.getAttribute('aria-controls'))!;
      // aria-controls resolves to the (hidden) listbox even while closed
      expect(await page.evaluate((id) => document.getElementById(id)?.getAttribute('role'), listId)).toBe('listbox');
      await expect(list(page)).toBeHidden();

      await b.pressSequentially(Q, { delay: 20 });
      await expect(options(page).first()).toBeVisible();
      await expect(b).toHaveAttribute('aria-expanded', 'true');
      expect(await list(page).getAttribute('id')).toBe(listId);
      expect(await names(page)).toEqual(expectedFor(Q));
      const n = await options(page).count();
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(8);
      for (let i = 0; i < n; i++) {
        await expect(options(page).nth(i)).toHaveAttribute('aria-selected', 'false');
        await expect(options(page).nth(i)).toHaveAttribute('id', /./);
      }
      await expect(b).not.toHaveAttribute('aria-activedescendant', /./);

      // no matches: aria-expanded goes back to false
      await b.fill(NONE);
      await expect(b).toHaveAttribute('aria-expanded', 'false');
      await expect(list(page)).toBeHidden();
      w.assertClean();
    });

    test('debounce: nothing before 250 ms after the last keystroke, >= 3 options within 500 ms after that', async ({ page }) => {
      await ready(page, p.path);
      await box(page).pressSequentially(Q, { delay: 20 });
      const t0 = Date.now();
      let elapsed = -1;
      while (Date.now() - t0 < 250 + 500) {
        if (await list(page).isVisible()) {
          elapsed = Date.now() - t0;
          break;
        }
        await page.waitForTimeout(10);
      }
      expect(elapsed, 'suggestions never appeared').toBeGreaterThanOrEqual(0);
      expect(elapsed).toBeGreaterThanOrEqual(230); // debounce is not bypassed (250 ms minus polling slack)
      expect(elapsed).toBeLessThanOrEqual(250 + 500);
      expect(await options(page).count()).toBeGreaterThanOrEqual(3);
    });

    test('option content: name, version, description on one truncated line, tags; top 8 at most', async ({ page }) => {
      await ready(page, p.path);
      await box(page).fill(Q);
      await expect(options(page).first()).toBeVisible();
      const top = search(ms, docs, Q, 'relevance').slice(0, 8);
      for (const [i, d] of top.entries()) {
        const o = options(page).nth(i);
        await expect(o).toContainText(d.name);
        await expect(o).toContainText(d.version);
        if (d.description) {
          const line = o.locator('p[data-user-content]');
          await expect(line).toHaveText(d.description);
          const css = await line.evaluate((e) => { const c = getComputedStyle(e); return [c.textOverflow, c.whiteSpace, c.overflow]; });
          expect(css).toEqual(['ellipsis', 'nowrap', 'hidden']);
        }
        for (const t of d.tags.slice(0, 4)) await expect(o).toContainText(`#${t}`);
      }
      expect(await options(page).count()).toBe(top.length);
    });

    test('ArrowDown/ArrowUp move aria-activedescendant and wrap both ways; scrolled into view', async ({ page }) => {
      await ready(page, p.path);
      const b = box(page);
      await b.fill(Q);
      await expect(options(page).first()).toBeVisible();
      const n = await options(page).count();
      const id = (i: number) => options(page).nth(i).getAttribute('id');
      const selected = async () => {
        const s = await options(page).evaluateAll((os) => os.map((o) => o.getAttribute('aria-selected')));
        return s.map((v, i) => (v === 'true' ? i : -1)).filter((i) => i >= 0);
      };

      await b.press('ArrowDown');
      await expect(b).toHaveAttribute('aria-activedescendant', (await id(0))!);
      expect(await selected()).toEqual([0]);
      await b.press('ArrowUp'); // first -> wraps to last
      await expect(b).toHaveAttribute('aria-activedescendant', (await id(n - 1))!);
      expect(await selected()).toEqual([n - 1]);
      await b.press('ArrowDown'); // last -> wraps to first
      await expect(b).toHaveAttribute('aria-activedescendant', (await id(0))!);
      await b.press('ArrowDown');
      await expect(b).toHaveAttribute('aria-activedescendant', (await id(1))!);
      await expect(b).toBeFocused();
      // nothing is typed into the input by the arrows
      await expect(b).toHaveValue(Q);
      // active option is inside the viewport of the scrolling list
      const inView = await options(page).nth(1).evaluate((o) => {
        const r = o.getBoundingClientRect(), l = o.parentElement!.getBoundingClientRect();
        return r.top >= l.top - 1 && r.bottom <= l.bottom + 1;
      });
      expect(inView).toBe(true);
    });

    test('Enter on the active option opens the crate page; focus is still in the input when the page is left', async ({ page }) => {
      const w = watch(page, SUB);
      await ready(page, p.path);
      const b = box(page);
      await b.fill(Q);
      await expect(options(page).first()).toBeVisible();
      await page.evaluate(() => addEventListener('pagehide', () => sessionStorage.setItem('l4b-focus', document.activeElement?.getAttribute('role') ?? 'none')));
      await b.press('ArrowDown');
      await b.press('ArrowDown');
      const name = expectedFor(Q)[1];
      await b.press('Enter');
      await page.waitForURL(`${SUB}crates/${name}.html`);
      expect(await page.evaluate(() => sessionStorage.getItem('l4b-focus'))).toBe('combobox');
      await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
      w.assertClean();
    });

    test('click on an option opens the crate page; mousedown does not take focus from the input', async ({ page }) => {
      await ready(page, p.path);
      const b = box(page);
      await b.fill(Q);
      await expect(options(page).first()).toBeVisible();
      const target = options(page).nth(2);
      await target.hover();
      await page.mouse.down();
      await expect(b).toBeFocused();
      await expect(list(page)).toBeVisible();
      await page.mouse.up();
      await page.waitForURL(`${SUB}crates/${expectedFor(Q)[2]}.html`);
    });

    test('Escape closes the list and keeps the text; a second Escape does not clear (as the prototype)', async ({ page }) => {
      await ready(page, p.path);
      const b = box(page);
      await b.fill(Q);
      await expect(options(page).first()).toBeVisible();
      await b.press('ArrowDown');
      await b.press('Escape');
      await expect(list(page)).toBeHidden();
      await expect(b).toHaveAttribute('aria-expanded', 'false');
      await expect(b).not.toHaveAttribute('aria-activedescendant', /./);
      await expect(b).toHaveValue(Q);
      await b.press('Escape');
      await expect(b).toHaveValue(Q);
      await expect(b).toBeFocused();
      // typing again reopens, with the suggestions of the new text (Q2 = Q + a suffix; fixture crates only)
      await b.pressSequentially(Q2.slice(Q.length));
      await expect(b).toHaveValue(Q2);
      await expect(options(page).first()).toBeVisible();
      expect(await names(page)).toEqual(expectedFor(Q2));
    });

    test('Enter with no active option: encoded query goes to the search page (home) / stays and closes the list (search page)', async ({ page }) => {
      await ready(page, p.path);
      const b = box(page);
      const q = `${Q} #spark & é`;
      await b.fill(q);
      await b.press('Enter');
      if (p.compact) {
        await page.waitForURL(`${SUB}search.html?${new URLSearchParams({ q })}`);
        await expect(box(page)).toHaveValue(q); // the search page reads the same ?q=
      } else {
        await expect(b).toHaveAttribute('aria-expanded', 'false');
        await expect(page).toHaveURL(`${SUB}search.html?${new URLSearchParams({ q })}`);
        await expect(b).toHaveValue(q);
      }
    });

    test('Enter with an empty box does nothing (no navigation)', async ({ page }) => {
      await ready(page, p.path);
      await box(page).press('Enter');
      await page.waitForTimeout(300);
      expect(page.url()).toBe(SUB + p.path);
    });

    test('clear button: accessible name, hides the shortcut hint, empties the box, keeps focus, closes the list', async ({ page }) => {
      await ready(page, p.path);
      const b = box(page);
      const clear = page.getByRole('button', { name: 'Clear search' });
      const hint = page.getByTestId('shortcut-hint');
      await expect(clear).toHaveCount(0);
      await expect(hint).toBeVisible();
      await expect(hint).toHaveText(/^(⌘\/|Ctrl\+\/)$/);
      await b.fill(Q);
      await expect(options(page).first()).toBeVisible();
      await expect(clear).toBeVisible();
      await expect(hint).toBeHidden(); // md:last:inline-flex: the hint gives way to the clear button
      await clear.click();
      await expect(b).toHaveValue('');
      await expect(b).toBeFocused();
      await expect(b).toHaveAttribute('aria-expanded', 'false');
      await expect(list(page)).toBeHidden();
      await expect(clear).toHaveCount(0);
      await expect(hint).toBeVisible();
    });

    test('Ctrl/Cmd+/ focuses the input from the page body and from another field; bare / focuses it from the body', async ({ page }) => {
      await ready(page, p.path);
      const b = box(page);
      await page.locator('h1').first().click();
      await expect(b).not.toBeFocused();
      await page.keyboard.press('ControlOrMeta+/');
      await expect(b).toBeFocused();
      // another field: the sort select (search page). The home page has none: no header box any more (owner decision 4)
      if (!(await page.locator('#site-search, main select').count())) return;
      await page.locator('#site-search, main select').first().focus();
      await expect(b).not.toBeFocused();
      await page.keyboard.press('ControlOrMeta+/');
      await expect(b).toBeFocused();
      await page.locator('h1').first().click();
      await page.keyboard.press('/');
      await expect(b).toBeFocused();
      await expect(b).toHaveValue(''); // the "/" itself is not typed
    });
  });
}

test('home: typing does not touch the URL or history (the box hands over to the search page on Enter only)', async ({ page }) => {
  await ready(page, '');
  const len = await page.evaluate(() => history.length);
  await box(page).pressSequentially(Q, { delay: 20 });
  await expect(options(page).first()).toBeVisible();
  await page.waitForTimeout(400);
  expect(page.url()).toBe(SUB);
  expect(await page.evaluate(() => history.length)).toBe(len);
  // leaving the box (blur) writes nothing either
  await page.locator('h1').first().click();
  expect(page.url()).toBe(SUB);
});

test('home: the Search button hands the query to the search page', async ({ page }) => {
  await ready(page, '');
  await box(page).fill(Q2);
  await page.getByRole('button', { name: 'Search', exact: true }).first().click();
  await page.waitForURL(`${SUB}search.html?q=${Q2}`);
});

test('search page: ?q= is kept in sync (debounced), Back/Forward restores query and suggestions', async ({ page }) => {
  await ready(page, 'search.html');
  const b = box(page);
  await b.pressSequentially(Q, { delay: 20 });
  await expect(page).toHaveURL(`${SUB}search.html?q=${Q}`, { timeout: 250 + 500 });
  await b.press('Enter'); // commit: the typed entry is final
  await b.fill('');
  await b.pressSequentially(Q2, { delay: 20 });
  await expect(page).toHaveURL(`${SUB}search.html?q=${Q2}`, { timeout: 250 + 500 });
  await page.goBack();
  await expect(b).toHaveValue(Q);
  await page.goForward();
  await expect(b).toHaveValue(Q2);
  await b.press('ArrowDown');
  await expect(options(page).first()).toBeVisible();
  expect(await names(page)).toEqual(expectedFor(Q2, 'relevance'));
});

test('search page: ?s= deep link (the prototype parameter) fills the box and the suggestions work', async ({ page }) => {
  await page.goto(`${SUB}search.html?s=${Q}`);
  await expect(box(page)).toHaveValue(Q);
  await page.waitForLoadState('networkidle');
  await box(page).press('ArrowDown');
  await expect(options(page).first()).toBeVisible();
});

test('the header search on a crate page stays a plain GET form with no island', async ({ page }) => {
  const html = await (await page.request.get(`${SUB}crates/${SEARCH_CRATES[0]}.html`)).text();
  expect(html).not.toContain('<astro-island');
  await page.goto(`${SUB}crates/${SEARCH_CRATES[0]}.html`);
  await expect(page.getByRole('combobox')).toHaveCount(0);
  const form = page.locator('header form[role="search"]');
  await expect(form).toHaveAttribute('method', 'get');
  await expect(form).toHaveAttribute('action', '../search.html');
});

test.describe('pages without the island ship no framework JS', () => {
  for (const path of ['install.html', 'tags.html', 'publish/pending.html', 'docs/', `crates/${SEARCH_CRATES[0]}.html`]) {
    test(path, async ({ page }) => {
      const res = await page.request.get(SUB + path);
      expect(res.status()).toBe(200);
      const html = await res.text();
      expect(html).not.toContain('<astro-island');
      expect(html).not.toMatch(/_astro\/[^"']*\.js/);
    });
  }
});

for (const p of pages) {
  test(`${p.name}: a click on a suggestion of the OLD text, made before the debounce fires, opens nothing`, async ({ page }) => {
    await ready(page, p.path);
    const b = box(page);
    await b.fill(Q);
    await expect(options(page).first()).toBeVisible();
    // an option that matches the old text only
    const newQ = Q2;
    const newTop = expectedFor(newQ);
    const oldTop = expectedFor(Q);
    const idx = oldTop.findIndex((n) => !newTop.includes(n));
    expect(idx, 'fixture: some old suggestion must not match the new text').toBeGreaterThanOrEqual(0);
    const oldOnly = oldTop[idx];
    const r = (await options(page).nth(idx).boundingBox())!;
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    // In ONE task (the 250 ms timer cannot fire inside it): change the text, let Svelte flush, then click whatever is under the old option.
    const hit = await page.evaluate(async ({ x, y, v }) => {
      const input = document.querySelector('[role="combobox"]') as HTMLInputElement;
      input.value = v;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
      await new Promise<void>((res) => queueMicrotask(res));
      const el = document.elementFromPoint(x, y);
      const inList = !!el?.closest('[role="option"]');
      (el as HTMLElement | null)?.click();
      return inList;
    }, { x, y, v: newQ });
    expect(hit, 'stale options must not be hit-testable while the text differs from what they were computed for').toBe(false);
    await page.waitForTimeout(600); // debounce fired: the list now belongs to the new text
    expect(page.url()).not.toContain(oldOnly);
    await expect(b).toHaveValue(newQ);
    expect(await names(page)).toEqual(newTop);
  });

  // Keyboard regression only: typing resets the active option (onInput), so this passes with or without the showPanel guard.
  // The guard itself is proven by the stale-click test above and the stale-hover + Enter test below.
  test(`${p.name}: keyboard: ArrowDown, then typing drops the active option, so Enter hands the new text on`, async ({ page }) => {
    await ready(page, p.path);
    const b = box(page);
    await b.fill(Q);
    await expect(options(page).first()).toBeVisible();
    await b.press('ArrowDown');
    await b.evaluate((el: HTMLInputElement, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, Q2);
    await expect(b).not.toHaveAttribute('aria-activedescendant', /./);
    await b.press('Enter'); // no active option for the new text: query handed on, never the old active crate
    await page.waitForTimeout(400);
    expect(page.url()).not.toContain('/crates/');
    await expect(b).toHaveValue(Q2);
  });

  test(`${p.name}: a hover on a suggestion of the OLD text, then Enter, both before the debounce fires, opens nothing`, async ({ page }) => {
    await ready(page, p.path);
    const b = box(page);
    await b.fill(Q);
    await expect(options(page).first()).toBeVisible();
    const newTop = expectedFor(Q2);
    const oldTop = expectedFor(Q);
    const idx = oldTop.findIndex((n) => !newTop.includes(n));
    expect(idx, 'fixture: some old suggestion must not match the new text').toBeGreaterThanOrEqual(0);
    const oldOnly = oldTop[idx];
    const r = (await options(page).nth(idx).boundingBox())!;
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    // In ONE task (the 250 ms timer cannot fire inside it): change the text (which drops the active option), let Svelte
    // flush, move the pointer over whatever is under the old option (a hover makes an option active), flush, press Enter.
    // Without the `query === dropQuery` guard the old list stays shown, the hover re-activates the old option and Enter opens it.
    await page.evaluate(async ({ x, y, v }) => {
      const input = document.querySelector('[role="combobox"]') as HTMLInputElement;
      const flush = async () => { await Promise.resolve(); await new Promise<void>((res) => queueMicrotask(res)); };
      input.value = v;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await flush();
      document.elementFromPoint(x, y)?.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }));
      await flush();
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    }, { x, y, v: Q2 });
    await page.waitForTimeout(600);
    expect(page.url()).not.toContain(oldOnly);
    expect(page.url()).not.toContain('/crates/');
    // what Enter with no active option does: the query goes to the search page (home) / stays there (search page)
    await expect(page).toHaveURL(`${SUB}search.html?q=${Q2}`);
    await expect(box(page)).toHaveValue(Q2);
  });
}

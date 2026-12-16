// R3-1: what the reader does in the server-rendered search box BEFORE the island mounts survives the mount. The island's component module is
// held back with page.route (the island cannot mount without it), the reader focuses and types in the plain box, then the module is let in.
// Focus, value and caret must be kept and the typed text must be the query. The crates page and the home box adopt the server input (same
// node); the header box is upgraded on first interaction (src/lib/header-search.ts) and carries value, selection and focus over.
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import { FIX, SUB, hydrated, onSite } from './helpers';
import { SEARCH_CRATES } from '../fixtures/external/routes.mts';

async function hold(page: Page, base: string, path: RegExp) {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  await page.route(onSite(base, path), async (route) => { await gate; await route.continue(); });
  return release;
}
const ISLAND = /\/_astro\/CrateSearch\.[^/]+\.js$/;
const HEADER_MODULE = /\/_astro\/header-search\.[^/]+\.js$/;
const state = (page: Page) => page.evaluate(() => {
  const a = document.activeElement as HTMLInputElement | null;
  return { probe: a?.dataset.probe ?? null, value: a?.value ?? null, caret: [a?.selectionStart ?? null, a?.selectionEnd ?? null] };
});
const names = async (page: Page) => (await page.locator('[data-testid="results"] > li a.crate-name').allTextContents()).map((t) => t.trim());

test.use({ viewport: { width: 1280, height: 900 } });

test('crates page: typed and focused before the island mounts: the same input keeps focus, value and caret, and the text is the query', async ({ page }) => {
  const expected = await (async () => { // the list for `hal`, from a normal load
    await page.goto(SUB + 'crates.html?q=hal');
    await hydrated(page);
    return names(page);
  })();
  expect(expected.length).toBeGreaterThan(0);
  const release = await hold(page, SUB, ISLAND);
  await page.goto(SUB + 'crates.html', { waitUntil: 'domcontentloaded' });
  const box = page.locator('main input[name="q"]');
  await box.evaluate((e) => e.setAttribute('data-probe', 'server-input'));
  await box.focus();
  await page.keyboard.type('hl');
  await page.keyboard.press('ArrowLeft'); // caret between h and l
  await page.keyboard.type('a');
  expect(await state(page)).toEqual({ probe: 'server-input', value: 'hal', caret: [2, 2] });
  // not mounted yet: no count (B7-2 a: the status line is server-rendered to hold its place, empty until the island mounts)
  await expect(page.getByTestId('result-count')).not.toHaveText(/\d/);
  release();
  await expect(page.getByTestId('result-count')).toHaveText(`${expected.length} ${expected.length === 1 ? 'crate' : 'crates'}`);
  expect(await state(page), 'the very same node, focused, value and caret untouched').toEqual({ probe: 'server-input', value: 'hal', caret: [2, 2] });
  expect(await names(page)).toEqual(expected);
  await page.keyboard.type('x'); // typing goes on where the caret was
  await expect(box).toHaveValue('haxl');
});

test('crates page: a typed text that differs from ?q= wins over ?q= (it is what the reader asked for)', async ({ page }) => {
  await page.goto(SUB + 'crates.html?q=hal');
  await hydrated(page);
  const expected = await names(page);
  const release = await hold(page, SUB, ISLAND);
  await page.goto(SUB + 'crates.html?q=%23spark', { waitUntil: 'domcontentloaded' });
  const box = page.locator('main input[name="q"]');
  await box.focus();
  await page.keyboard.type('hal');
  release();
  await expect(page.getByTestId('result-count')).toHaveText(`${expected.length} ${expected.length === 1 ? 'crate' : 'crates'}`);
  await expect(box).toHaveValue('hal');
  await expect(box).toBeFocused();
  expect(await names(page)).toEqual(expected);
  await box.press('Enter'); // committed like any typed query
  await expect(page).toHaveURL(SUB + 'crates.html?q=hal');
});

test('crates page: nothing typed before the mount: ?q= fills the box as before', async ({ page }) => {
  const release = await hold(page, SUB, ISLAND);
  await page.goto(SUB + 'crates.html?q=%23spark', { waitUntil: 'domcontentloaded' });
  release();
  await hydrated(page);
  await expect(page.getByRole('searchbox', { name: 'Search crates' })).toHaveValue('#spark');
});

test('crates page: typed then erased before the mount: the last edit (empty) wins over ?q=: whole list, q dropped from the URL', async ({ page }) => {
  const total = ((await (await page.request.get(SUB + 'api/v1/index.json')).json()) as { crates: unknown[] }).crates.length;
  const release = await hold(page, SUB, ISLAND);
  await page.goto(SUB + 'crates.html?q=%23spark', { waitUntil: 'domcontentloaded' });
  const box = page.locator('main input[name="q"]');
  await box.focus();
  await page.keyboard.type('ab');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect(box).toHaveValue('');
  release();
  await expect(page.getByTestId('result-count')).toHaveText(`${total} crates`);
  await expect(box).toHaveValue('');
  await expect(box).toBeFocused();
  await expect(page).toHaveURL(SUB + 'crates.html');
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('crates page: no search form (a static page cannot search); a note says so and links to the tags; the list is complete', async ({ page }) => {
    const total = ((await (await page.request.get(SUB + 'api/v1/index.json')).json()) as { crates: unknown[] }).crates.length;
    await page.goto(SUB + 'crates.html?q=hal');
    await expect(page.locator('main form')).toBeHidden();
    await expect(page.locator('main input[name="q"]')).toBeHidden();
    await expect(page.getByRole('searchbox')).toHaveCount(0);
    const note = page.getByText('Search needs JavaScript — browse the list below or by tag');
    await expect(note).toBeVisible();
    await expect(note.getByRole('link', { name: 'by tag' })).toHaveAttribute('href', './tags.html');
    await expect(page.locator('[data-testid="results"] > li')).toHaveCount(total);
  });
});

test('crates page with JavaScript: the form is shown from the first paint (before mount) and the no-JS note is not', async ({ page }) => {
  const release = await hold(page, SUB, ISLAND);
  await page.goto(SUB + 'crates.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('main input[name="q"]')).toBeVisible();
  await expect(page.getByText('Search needs JavaScript')).toBeHidden();
  release();
  await hydrated(page);
  await expect(page.getByText('Search needs JavaScript')).toBeHidden();
});

test('home box: typed and focused before the island mounts: the same input keeps focus, value and caret; Enter opens the crates page', async ({ page }) => {
  const release = await hold(page, SUB, ISLAND);
  await page.goto(SUB, { waitUntil: 'domcontentloaded' });
  const box = page.locator('main input[name="q"]');
  await box.evaluate((e) => e.setAttribute('data-probe', 'server-input'));
  await box.focus();
  await page.keyboard.type('hl');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('a');
  release();
  await expect(page.getByRole('combobox', { name: 'Search crates' })).toBeVisible(); // mounted
  expect(await state(page)).toEqual({ probe: 'server-input', value: 'hal', caret: [2, 2] });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(SUB + 'crates.html?q=hal');
});

test('header box: typed before the upgrade module loads: value, caret and focus are carried over to the upgraded box', async ({ page }) => {
  const release = await hold(page, FIX, HEADER_MODULE);
  await page.goto(FIX + `crates/${SEARCH_CRATES[0]}.html`, { waitUntil: 'networkidle' });
  const plain = page.locator('[data-site-search]');
  await plain.focus();
  await page.keyboard.type('zzqb');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('a'); // zzaqb, caret after the a
  await expect(page.getByRole('combobox')).toHaveCount(0); // still the plain form
  release();
  const b = page.locator('header').getByRole('combobox', { name: 'Search crates (header)' });
  await expect(b).toBeFocused();
  await expect(b).toHaveValue('zzaqb');
  expect((await state(page)).caret).toEqual([3, 3]);
});

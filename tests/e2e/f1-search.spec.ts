// Lot F1 (socle): the search "à la GitHub" on the socle's list page and header. The query is the one source of truth (filters, sort and
// view write it, editing it sets them), the terms are coloured and an invalid one is explained, `#tag` / `@login` terms get suggestions,
// the Filters are in the first HTML, the help is data. The theme-independent part is in theme-contract.spec.ts ("lot F1 search").
import { readFileSync } from 'node:fs';
import { test, expect, type Page } from './base';
import { SUB, hydrated, watch } from './helpers';

const crates: any[] = JSON.parse(readFileSync(new URL('../../src/generated/crates.json', import.meta.url), 'utf8'));
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const tally = (xs: string[]) => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
};
const TAGS = tally(crates.flatMap((c) => [...new Set((c.tags as string[]).map((t) => t.toLowerCase()))]));
const LOGINS = tally(crates.flatMap((c) => [...new Set((c.maintainers_logins as string[]).map((l) => l.toLowerCase()))]));
const SP = TAGS.find(([t]) => t.startsWith('sp'))!;
const LOGIN = LOGINS[0]!; // the maintainer of the most crates
const filters = (page: Page) => page.getByRole('region', { name: 'Filters' });
const names = (page: Page) => page.locator('[data-testid="results"] > li').evaluateAll((lis) => lis.map((li) => (li as HTMLElement).dataset.name ?? ''));

test('F1-1/F1-2 the view is a term: the Table radio writes view:table, typing view:table checks it, Back restores (JS)', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'crates.html');
  const box = await hydrated(page);
  const view = page.getByRole('group', { name: 'View' });
  await view.getByRole('radio', { name: 'Table' }).check({ force: true });
  await expect(box).toHaveValue('view:table');
  await expect(page).toHaveURL(SUB + 'crates.html?q=view%3Atable');
  await view.getByRole('radio', { name: 'Cards' }).check({ force: true });
  await expect(box, 'the default view (the manifest: cards) drops the term').toHaveValue('');
  await expect(page).toHaveURL(SUB + 'crates.html');
  await page.goBack();
  await expect(page).toHaveURL(SUB + 'crates.html?q=view%3Atable');
  await expect(view.getByRole('radio', { name: 'Table' })).toBeChecked();
  await box.fill('hal view:cards');
  await expect(view.getByRole('radio', { name: 'Cards' })).toBeChecked();
  await box.fill('hal view:table');
  await expect(view.getByRole('radio', { name: 'Table' })).toBeChecked();
  await expect(page.getByRole('columnheader').first()).toBeVisible();
  w.assertClean();
});

test('F1-2 a pressed filter, the sort and the view all land in ONE query, in the canonical order, and the URL follows (JS)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(SUB + 'crates.html');
  const box = await hydrated(page);
  await box.fill('json');
  await box.press('Enter');
  await expect(page.getByTestId('result-count')).not.toHaveText(`${crates.length} crates`);
  // the most used tag among the results of "json" (the first chip of the Tags group)
  const chip = page.locator('[data-facet-group="tags"] button').first();
  const tag = ((await chip.textContent()) ?? '').trim().split(' ')[0]!;
  await chip.click();
  await page.getByLabel('Sort').selectOption('dependents');
  await page.getByRole('group', { name: 'View' }).getByRole('radio', { name: 'Table' }).check({ force: true });
  await expect(box).toHaveValue(`json ${tag} sort:dependents view:table`);
  await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe(`json ${tag} sort:dependents view:table`);
  // editing the query sets every control back: no focus loss, the caret stays where it was typed
  await box.fill('json');
  await expect(box).toBeFocused();
  await expect(page.getByLabel('Sort')).toHaveValue('relevance');
  await expect(page.getByRole('group', { name: 'View' }).getByRole('radio', { name: 'Cards' })).toBeChecked();
  await expect(filters(page).getByRole('button', { pressed: true })).toHaveCount(0);
  await box.press('Home');
  await page.keyboard.type('#spark ');
  await expect(box).toHaveValue('#spark json');
  expect(await box.evaluate((e: HTMLInputElement) => e.selectionStart), 'the caret stays after what was typed').toBe(7);
});

test('review r1 F1: a control keeps what is being typed: "#" then the Table view gives "view:table #", "@" then a sort keeps "@" (JS)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(SUB + 'crates.html');
  const box = await hydrated(page);
  await box.fill('#');
  await page.getByRole('group', { name: 'View' }).getByRole('radio', { name: 'Table' }).check({ force: true });
  await expect(box).toHaveValue('view:table #');
  await box.fill('hal @');
  await page.getByLabel('Sort').selectOption('name-desc');
  await expect(box).toHaveValue('hal sort:name-desc @');
  // an incomplete qualifier ("sort:") is free text and matches nothing, so no control is shown then: tests/unit/search-serialize.test.mts
  // checks that a control keeps it
});

test('review r1 F2: during an IME composition and while a part of the text is selected, the input shows its own text (no mirror) (JS)', async ({ page }) => {
  await page.goto(SUB + 'crates.html');
  const box = await hydrated(page);
  const mirror = page.getByTestId('query-mirror');
  const inputColour = () => box.evaluate((e) => getComputedStyle(e).color);
  await box.fill('#spark json');
  await expect(mirror).toBeVisible();
  expect(await inputColour()).toBe('rgba(0, 0, 0, 0)');
  // a partial selection (Shift+Home from the end): the browser's selected glyphs, no mirror over them
  await box.press('End');
  await page.keyboard.press('Shift+Home');
  await expect(mirror).toBeHidden();
  expect(await inputColour()).toBe('rgb(26, 28, 27)'); // --foreground (00-base light)
  await page.keyboard.press('End');
  await expect(mirror).toBeVisible();
  // an IME composition (CDP, as a real IME): the composed text and its underline are the input's own
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'かな', selectionStart: 2, selectionEnd: 2 });
  await expect(mirror).toBeHidden();
  expect(await inputColour()).toBe('rgb(26, 28, 27)');
  await cdp.send('Input.insertText', { text: 'かな' });
  await expect(box).toHaveValue('#spark jsonかな');
  await expect(mirror).toBeVisible();
  expect(await mirror.textContent()).toBe('#spark jsonかな');
});

test('F1-1 the maintainers are a filter group: a click writes @login, its count is the number of crates shown (JS)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(SUB + 'crates.html');
  const box = await hydrated(page);
  const group = page.locator('[data-facet-group="logins"]');
  await expect(group.getByRole('heading', { name: 'Maintainers' })).toBeVisible();
  const chip = group.getByRole('button', { name: new RegExp(`^@${esc(LOGIN[0])} `) });
  const n = Number((await chip.locator('span').first().textContent())!.replace(/\D/g, ''));
  await chip.click();
  await expect(box).toHaveValue(`@${LOGIN[0]}`);
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('result-count')).toHaveText(`${n} ${n === 1 ? 'crate' : 'crates'}`);
});

test('F1-1 an excluded tag (-#tag) is a pressed chip of the Tags group; a click takes it out of the query (JS)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(SUB + 'crates.html?q=hal+-%23embedded');
  const box = await hydrated(page);
  const chip = page.locator('[data-facet-group="tags"]').getByRole('button', { name: '-#embedded (excluded)' });
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await chip.click();
  await expect(box).toHaveValue('hal');
  await expect(chip).toHaveCount(0);
});

test('F1-3 sort:dependents: the select offers "Most used (dependents)", built from the sort list (JS)', async ({ page }) => {
  await page.goto(SUB + 'crates.html');
  await hydrated(page);
  const labels = (await page.getByLabel('Sort').locator('option').allTextContents()).map((l) => l.trim());
  expect(labels).toEqual(['Relevance', 'Name A–Z', 'Name Z–A', 'Recently released', 'Most used (dependents)']);
  await page.getByLabel('Sort').selectOption('dependents');
  await expect(page).toHaveURL(SUB + 'crates.html?q=sort%3Adependents');
  const first = (await names(page))[0]!;
  expect(crates.filter((c) => c.name !== first && c.dependencies.some((d: any) => d.name === first)).length).toBeGreaterThan(10);
});

test('F1-4 the terms are coloured by kind in the box; an invalid term is underlined and explained (aria-describedby) (JS)', async ({ page }) => {
  await page.goto(SUB + 'crates.html');
  const box = await hydrated(page);
  await box.fill(`json #spark -#embedded @${LOGIN[0]} is:library sort:dependents is:nope`);
  const mirror = page.getByTestId('query-mirror');
  const kinds = await mirror.locator('[data-term]').evaluateAll((els) => els.map((e) => [e.textContent, e.getAttribute('data-term')]));
  expect(kinds).toEqual([['json', 'text'], ['#spark', 'tag'], ['-#embedded', 'not-tag'], [`@${LOGIN[0]}`, 'login'], ['is:library', 'filter'], ['sort:dependents', 'order'], ['is:nope', 'invalid']]);
  // the input's own text is transparent (the mirror draws it); tag and invalid colours are the tokens
  expect(await box.evaluate((e) => getComputedStyle(e).color)).toBe('rgba(0, 0, 0, 0)');
  const colour = (k: string) => mirror.locator(`[data-term="${k}"]`).evaluate((e) => getComputedStyle(e).color);
  expect(await colour('tag')).toBe('rgb(31, 91, 168)'); // --query-token-tag #1F5BA8 (light)
  expect(await colour('invalid')).toBe('rgb(180, 35, 24)'); // --query-token-invalid #B42318
  expect(await mirror.locator('[data-term="invalid"]').evaluate((e) => getComputedStyle(e).textDecorationStyle)).toBe('wavy');
  await expect(box).toHaveAttribute('aria-invalid', 'true');
  const id = await box.getAttribute('aria-describedby');
  await expect(page.locator(`#${id}`)).toHaveText('“is:nope”: is: takes binary, embedded, executable, external, library, system, toolchain, spark, spark-declared; read as free text.');
  await expect(page.locator(`#${id}`)).toBeVisible();
  // the mirror text is exactly the input text (same glyphs under the caret)
  expect(await mirror.textContent()).toBe(await box.inputValue());
  await box.fill('json');
  await expect(box).not.toHaveAttribute('aria-describedby');
  await expect(box).not.toHaveAttribute('aria-invalid');
});

test('F1-4 dark scheme and forced colours: the dark token, and no mirror in forced colours (the input shows its own text) (JS)', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(SUB + 'crates.html');
  const box = await hydrated(page);
  await box.fill('#spark');
  expect(await page.getByTestId('query-mirror').locator('[data-term="tag"]').evaluate((e) => getComputedStyle(e).color)).toBe('rgb(140, 184, 255)'); // #8CB8FF
  await page.emulateMedia({ colorScheme: 'dark', forcedColors: 'active' });
  await expect(page.getByTestId('query-mirror')).toBeHidden();
  expect(await box.evaluate((e) => getComputedStyle(e).color)).not.toBe('rgba(0, 0, 0, 0)');
});

test('F1-4 without JS the box is a plain GET input: no mirror, no combobox (the list page hides the form; the header form stays)', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto(SUB + 'crates/tzif.html');
  const form = page.locator('header form[role="search"]');
  await expect(form.getByRole('searchbox')).toBeVisible();
  await expect(page.getByTestId('query-mirror')).toHaveCount(0);
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await ctx.close();
});

test('F1-5 list page: "#sp" suggests tags (prefix first, counts), arrows + Tab accept, Escape closes; "@" suggests maintainers (JS)', async ({ page }) => {
  await page.goto(SUB + 'crates.html');
  const box = await hydrated(page);
  await box.click();
  await page.keyboard.type('#sp');
  const list = page.getByRole('listbox', { name: 'Tag suggestions' });
  await expect(list).toBeVisible();
  await expect(box).toHaveAttribute('aria-expanded', 'true');
  const opts = list.getByRole('option');
  await expect(opts.first()).toHaveText(`#${SP[0]} ${SP[1]} ${SP[1] === 1 ? 'crate' : 'crates'}`);
  const n = await opts.count();
  expect(n).toBeLessThanOrEqual(8);
  const values = (await opts.allTextContents()).map((t) => t.trim().replace(/\s*\d+ crates?$/, '').slice(1));
  const firstInside = values.findIndex((v) => !v.startsWith('sp'));
  if (firstInside >= 0) expect(values.slice(firstInside).every((v) => !v.startsWith('sp') && v.includes('sp')), 'prefix matches first, then the others').toBe(true);
  await expect(page.getByRole('status').filter({ hasText: /tag suggestions?$/ })).toHaveText(`${n} tag ${n === 1 ? 'suggestion' : 'suggestions'}`);
  await page.keyboard.press('ArrowDown');
  await expect(box).toHaveAttribute('aria-activedescendant', (await opts.first().getAttribute('id'))!);
  await page.keyboard.press('Tab');
  await expect(box).toHaveValue(`#${SP[0]} `);
  await expect(box).toBeFocused();
  await expect(list).toBeHidden();
  await expect(page.locator('[data-facet-group="tags"]').getByRole('button', { name: new RegExp(`^#${esc(SP[0])} `) })).toHaveAttribute('aria-pressed', 'true');
  // a maintainer: "@" and the first three letters of the maintainer of the most crates
  await page.keyboard.type(`@${LOGIN[0].slice(0, 3)}`);
  const ml = page.getByRole('listbox', { name: 'Maintainer suggestions' });
  await expect(ml.getByRole('option', { name: new RegExp(`^@${esc(LOGIN[0])} \\d`) })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(ml).toBeHidden();
  await expect(box).toHaveAttribute('aria-expanded', 'false');
  // plain text never opens a list on this page
  await box.fill('hal');
  await page.waitForTimeout(400);
  await expect(page.getByRole('listbox')).toHaveCount(0);
});

test('F1-5 header: a #tag term suggests tags, other text suggests crates (B7-1 kept) (JS)', async ({ page }) => {
  await page.goto(SUB + 'crates/tzif.html');
  await page.locator('header [data-site-search]').click();
  const box = page.locator('header').getByRole('combobox', { name: 'Search crates (header)' });
  await expect(box).toBeFocused();
  await page.keyboard.type('gnat', { delay: 20 });
  await expect(page.locator('header').getByRole('listbox', { name: 'Crate suggestions' })).toBeVisible();
  await page.keyboard.type(' #sp', { delay: 20 });
  const tags = page.locator('header').getByRole('listbox', { name: 'Tag suggestions' });
  await expect(tags).toBeVisible();
  await tags.getByRole('option').first().click();
  await expect(box).toHaveValue(`gnat #${SP[0]} `);
  await expect(page).toHaveURL(/crates\/tzif\.html$/);
});

test('F1-6 the help "Query syntax" lists every term with a clickable example; the sort:dependents example opens that order', async ({ page }) => {
  await page.goto(SUB + 'crates.html');
  const help = page.locator('details').filter({ hasText: 'Query syntax' });
  await help.locator('summary').click();
  for (const t of ['#tag', '-#tag', '@login', 'depends:crate', 'target:target', 'os:os', 'is:flag', 'state:state', 'sort:key', 'view:view']) await expect(help.getByText(t, { exact: true })).toBeVisible();
  await expect(help.getByRole('link', { name: `#${TAGS[0]![0]}`, exact: true })).toHaveAttribute('href', `?q=%23${TAGS[0]![0]}`);
  await expect(help.getByRole('link', { name: `@${LOGIN[0]}`, exact: true })).toBeVisible();
  await help.getByRole('link', { name: 'sort:dependents', exact: true }).click();
  await expect(page).toHaveURL(SUB + 'crates.html?q=sort%3Adependents');
  await hydrated(page);
  await expect(page.getByLabel('Sort')).toHaveValue('dependents');
});

test('F1-7 the Filters are in the first HTML (scripts blocked): every group with its build-time counts, no wait for the index', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.route(/\/_astro\/.*\.js$/, (r) => r.abort());
  await page.route(/search-minisearch\.json$/, (r) => r.abort());
  await page.goto(SUB + 'crates.html');
  const region = page.getByRole('region', { name: 'Filters' });
  await expect(region).toBeVisible();
  await expect(region).toHaveAttribute('aria-busy', 'true');
  for (const g of ['Tags', 'Maintainers', 'Type', 'Target', 'State']) await expect(region.getByRole('heading', { name: g, exact: true })).toBeVisible();
  const [tag, n] = TAGS[0]!;
  await expect(region.getByRole('button', { name: `#${tag} ${n} crates` })).toBeVisible();
  await expect(region.getByRole('button', { name: `@${LOGIN[0]} ${LOGIN[1]} crates` })).toBeVisible();
  // the tag box already has its final height (15 rem: the max-h-60 of the live list), and says how many tags exist
  const box = region.locator('[data-facet-group="tags"] ul');
  expect(await box.evaluate((e) => e.getBoundingClientRect().height)).toBe(240);
  await expect(region.locator('[data-facet-group="tags"] [data-facet-more]')).toHaveText(`The 100 most used of ${TAGS.length}; type in the field to find the others.`);
  await ctx.close();
});

test('F1-7 with JS the build-time counts are replaced by the live ones; a value of the query not in the first HTML shows "…" until then', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(/search-minisearch\.json$/, async (route) => { await held; await route.continue(); });
  const rare = TAGS[TAGS.length - 1]![0]; // used by one crate: not among the first values of the HTML
  expect(TAGS[TAGS.length - 1]![1]).toBe(1);
  await page.goto(SUB + `crates.html?q=%23${encodeURIComponent(rare)}`, { waitUntil: 'domcontentloaded' });
  const chip = page.getByRole('region', { name: 'Filters' }).getByRole('button', { name: new RegExp(`^#${esc(rare)} `) });
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(chip).toHaveAccessibleName(`#${rare} … (counting)`);
  release();
  await expect(chip).toHaveAccessibleName(`#${rare} 1 crates`);
  await expect(page.getByRole('region', { name: 'Filters' })).not.toHaveAttribute('aria-busy');
});

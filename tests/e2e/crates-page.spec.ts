// Dedicated search page (/crates.html): facets, extended grammar, no-JS, header form, history, a11y, JS budget.
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import AxeBuilder from '@axe-core/playwright';
import { gzipSync } from 'node:zlib';
import { SUB, ROOT, hydrated, sparkEmbeddedCount, watch } from './helpers';
import { homeHas } from './theme';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// Expected counts come from the build's own JSON (api/v1), never from literals: the site is built from whatever index
// was synced (also the fixture build, scripts/build-fixture.mjs:28), so the numbers move whenever a crate is published.
type Fac = { value: string; count: number }[];
async function data(page: Page) {
  const f = await (await page.request.get(SUB + 'api/v1/facets.json')).json();
  const hal = await (await page.request.get(SUB + 'api/v1/crates/hal.json')).json();
  const n = (g: 'tags' | 'is' | 'target' | 'state', v: string) => (f[g] as Fac).find((x) => x.value === v)?.count ?? 0;
  return { total: f.total as number, n, dependsHal: (hal.dependents as string[]).length };
}
const crates = (n: number) => `${n} ${n === 1 ? 'crate' : 'crates'}`;
const count = (page: Page) => page.getByTestId('result-count').innerText();
const facets = (page: Page) => page.getByRole('region', { name: 'Filters' });
const facet = (page: Page, name: RegExp | string) => facets(page).getByRole('button', { name });

test.describe('no JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('crates.html without JS: no search form (a static page cannot search), the FULL static list, no dead UI', async ({ page }) => {
    await page.goto(SUB + 'crates.html?q=%23spark');
    await expect(page.locator('main form')).toBeHidden();
    await expect(page.getByText('Search needs JavaScript')).toBeVisible();
    await expect(page.getByRole('combobox')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Filters' })).toHaveCount(0);
    expect(await page.locator('#crates-static [data-testid="results"] > li').count(), 'every crate, not a page of 50').toBeGreaterThan(50);
  });
  test('header form on a crate page is a GET form to crates.html (submits without JS)', async ({ page }) => {
    await page.goto(SUB + 'crates/hal.html');
    const form = page.locator('header form[role="search"]');
    await expect(form).toHaveAttribute('action', '../crates.html');
    await expect(form).toHaveAttribute('method', 'get');
    await form.getByRole('searchbox').fill('#spark depends:hal');
    await form.getByRole('searchbox').press('Enter');
    await expect(page).toHaveURL(SUB + 'crates.html?q=%23spark+depends%3Ahal');
  });
});

test.describe('header search, reading pages carry no framework JS', () => {
  // (crates.html and crates.html have no header box: their own search box is the page; tests/e2e/header-search.spec.ts)
  for (const path of ['crates/hal.html', 'tags.html']) { // (the home page has no header box: owner decision 4)
    test(`header form on ${path || 'home'} targets crates.html`, async ({ page }) => {
      await page.goto(SUB + path);
      const action = await page.locator('header form[role="search"]').getAttribute('action');
      expect(action).toMatch(/(^|\/)crates\.html$/);
    });
  }
  test('crate page has no island and no module script', async ({ page }) => {
    const html = await (await page.request.get(SUB + 'crates/hal.html')).text();
    expect(html).not.toContain('<astro-island');
    expect(html).not.toMatch(/<script[^>]*type="module"/);
  });
});

test('crates.html hydrates with facets; counts match the query; q round-trips', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'crates.html');
  await hydrated(page);
  await expect(facets(page)).toBeVisible();
  const d = await data(page);
  expect(d.total).toBeGreaterThan(100);
  await expect(page.getByTestId('result-count')).toHaveText(crates(d.total));
  await expect(facet(page, new RegExp(`^#embedded ${d.n('tags', 'embedded')} crates$`))).toBeVisible();

  // facet click edits the query, URL and results
  await facet(page, /^#spark /).click();
  await expect(page).toHaveURL(SUB + 'crates.html?q=%23spark');
  await expect(page.getByRole('combobox', { name: 'Search crates' })).toHaveValue('#spark');
  await expect(page.getByTestId('result-count')).toHaveText(crates(d.n('tags', 'spark')));
  await expect(facet(page, /^#spark /)).toHaveAttribute('aria-pressed', 'true');
  w.assertClean();
});

test('counts follow the query: #embedded within #spark equals the home-stat intersection', async ({ page }) => {
  test.skip(!homeHas('stats'), 'theme: layout.home.sections has no stats (the home stat tiles are what this compares to)');
  const d = await data(page);
  const expectedBoth = await sparkEmbeddedCount(page, SUB);
  await page.goto(SUB + 'crates.html?q=%23spark');
  await hydrated(page);
  const both = await (async () => {
    await facet(page, /^#embedded /).click();
    await expect(page).toHaveURL(SUB + 'crates.html?q=%23spark+%23embedded');
    return page.getByTestId('result-count').innerText();
  })();
  expect(both).toBe(crates(expectedBoth));
  await expect(facet(page, new RegExp(`^#embedded ${expectedBoth} crates$`))).toBeVisible();
  // toggling off removes the term
  await facet(page, /^#spark /).click();
  await expect(page).toHaveURL(SUB + 'crates.html?q=%23embedded');
  await expect(page.getByTestId('result-count')).toHaveText(crates(d.n('tags', 'embedded')));
});

test('#spark #embedded on the page equals the home stat (grammar ratified)', async ({ page }) => {
  test.skip(!homeHas('stats'), 'theme: layout.home.sections has no stats');
  const expected = await sparkEmbeddedCount(page, SUB);
  await page.goto(SUB + 'crates.html?q=%23spark%20%23embedded');
  await hydrated(page);
  await expect(page.getByTestId('result-count')).toHaveText(`${expected} crates`);
});

test('extended grammar through ?q= (shared link): every qualifier, exact counts', async ({ page }) => {
  const d = await data(page);
  const cases: [string, string][] = [
    ['-#embedded', crates(d.total - d.n('tags', 'embedded'))],
    ['depends:hal', crates(d.dependsHal)],
    ['target:arm', crates(d.n('target', 'arm'))],
    ['is:library', crates(d.n('is', 'library'))],
    ['state:prerelease', crates(d.n('state', 'prerelease'))],
    ['target:arm -#nostd is:library', ''],
    ['state:removed', '0 crates'],
    ['is:bogus', '0 crates'],
  ];
  for (const [q, n] of cases) {
    await page.goto(SUB + 'crates.html?q=' + encodeURIComponent(q));
    const box = await hydrated(page);
    await expect(box).toHaveValue(q);
    if (n) await expect(page.getByTestId('result-count')).toHaveText(n);
    else await expect(page.getByTestId('result-count')).toContainText(/\d+ crates?/);
  }
  // an empty result is explained, not blank; sort: in the query is shown by the select
  await page.goto(SUB + 'crates.html?q=depends%3Ano_such_crate');
  await hydrated(page);
  await expect(page.getByText('No crates found matching “depends:no_such_crate”')).toBeVisible();
  await page.goto(SUB + 'crates.html?q=%23spark+sort%3Anew');
  await hydrated(page);
  await expect(page.getByLabel('Sort')).toHaveValue('updated');
  await page.goto(SUB + 'crates.html?q=%23spark+sort%3Apopular');
  await hydrated(page);
  await expect(page.getByTestId('result-count')).toHaveText('0 crates'); // invalid sort: is plain text, so it matches nothing
  await expect(page.getByLabel('Sort')).toHaveCount(0); // nothing to sort; the empty state offers the way out instead
});

test('legacy /crates.html?q= links keep working, and understand the extended grammar', async ({ page }) => {
  const d = await data(page);
  // the extended grammar parses (the exact intersection count is checked where the home stat exists)
  await page.goto(SUB + 'crates.html?q=%23spark%20%23embedded');
  await hydrated(page);
  await expect(page.getByTestId('result-count')).toHaveText(/^\d[\d,\s.]* crates?$/);
  await page.goto(SUB + 'crates.html?s=hal');
  await hydrated(page);
  await expect(page.getByRole('combobox', { name: 'Search crates' })).toHaveValue('hal'); // legacy ?s= alias, read into the box
  await page.goto(SUB + 'crates.html?q=depends%3Ahal');
  await hydrated(page);
  await expect(page.getByTestId('result-count')).toHaveText(crates(d.dependsHal));
});

test('Back/Forward restores query and facet state', async ({ page }) => {
  const d = await data(page);
  await page.goto(SUB + 'crates.html');
  const box = await hydrated(page);
  await facet(page, /^#spark /).click();
  await facet(page, /^is:library|^library /).first().click();
  await expect(page).toHaveURL(SUB + 'crates.html?q=%23spark+is%3Alibrary');
  const n2 = await count(page);
  await page.goBack();
  await expect(page).toHaveURL(SUB + 'crates.html?q=%23spark');
  await expect(box).toHaveValue('#spark');
  await expect(facet(page, /^#spark /)).toHaveAttribute('aria-pressed', 'true');
  await page.goBack();
  await expect(page).toHaveURL(SUB + 'crates.html');
  await expect(box).toHaveValue('');
  await expect(page.getByTestId('result-count')).toHaveText(crates(d.total));
  await page.goForward();
  await page.goForward();
  await expect(page).toHaveURL(SUB + 'crates.html?q=%23spark+is%3Alibrary');
  await expect(box).toHaveValue('#spark is:library');
  expect(await count(page)).toBe(n2);
});

test('sort select edits the query: changing it replaces the sort: term (lot F1: the query holds the sort)', async ({ page }) => {
  await page.goto(SUB + 'crates.html?q=%23spark+sort%3Anew');
  const box = await hydrated(page);
  await page.getByLabel('Sort').selectOption('name-desc');
  await expect(box).toHaveValue('#spark sort:name-desc');
  await expect(page).toHaveURL(SUB + 'crates.html?q=%23spark+sort%3Aname-desc');
  // the default order of the query (A-Z without text) drops the term
  await page.getByLabel('Sort').selectOption('name-asc');
  await expect(box).toHaveValue('#spark');
  await expect(page).toHaveURL(SUB + 'crates.html?q=%23spark');
});

test('keyboard-only: / focuses the box, type, Tab reaches a facet, Space toggles it, Enter on a result link', async ({ page }) => {
  await page.goto(SUB + 'crates.html');
  const box = await hydrated(page);
  await page.keyboard.press('/');
  await expect(box).toBeFocused();
  await page.keyboard.type('json');
  await page.keyboard.press('Escape');
  // Tab order: input -> (sort select) -> facets (before the results in DOM order)
  let seen = '';
  for (let i = 0; i < 12 && !/^#|^is:|^library|^embedded/.test(seen); i++) {
    await page.keyboard.press('Tab');
    seen = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
  }
  const focused = page.locator(':focus');
  await expect(focused).toHaveAttribute('aria-pressed', 'false');
  const before = await count(page);
  await page.keyboard.press('Space');
  await expect(focused).toHaveAttribute('aria-pressed', 'true');
  expect(await count(page)).not.toBe(before);
  expect(await box.inputValue()).toMatch(/^json .+/);
  // the result links are reachable by keyboard and open a crate page
  const link = page.getByTestId('results').getByRole('link').first();
  await link.focus();
  const name = (await link.innerText()).trim();
  await page.keyboard.press('Enter');
  await page.waitForURL(new RegExp(`/crates/${name}\\.html$`));
});

test('aria: filters panel structure (roles, names, pressed state; no live-data literals)', async ({ page }) => {
  await page.goto(SUB + 'crates.html?q=%23spark+%23embedded');
  await hydrated(page);
  const panel = facets(page);
  await expect(panel.getByRole('heading', { level: 2, name: 'Filters' })).toHaveCount(1);
  await expect(panel.getByRole('heading', { level: 3, name: 'Tags' })).toHaveCount(1);
  const pressed = panel.getByRole('button', { pressed: true });
  await expect(pressed).toHaveCount(2); // exactly the two terms in the query
  await expect(pressed.nth(0)).toHaveAccessibleName(/^#(spark|embedded) \d+ crates$/);
  await expect(panel.getByRole('button', { pressed: false }).first()).toHaveAccessibleName(/^\S+ \d+ crates$/);
  // facet buttons are list items of a list
  await expect(panel.locator('ul > li > button[aria-pressed]').first()).toBeVisible();
});

const themes = [
  { name: 'light', scheme: 'light' as const, expected: 'light', init: false },
  { name: 'dark', scheme: 'light' as const, expected: 'dark', init: true },
];
// One full-page scan per state. Cost is driven by what is on screen: 23 rows and ~250 facet buttons for the filtered states, but the
// WHOLE list (870 rows, 1226 facet buttons) once the query is cleared and the tags are expanded: measured 8.9 s for that single scan on a
// fast laptop, 0.2-0.5 s for each of the others. That state therefore gets its own test and a budget to match, instead of squeezing the
// three cheap states and it into one 30 s test.
const audit = async (page: Page, label: string) => {
  const res = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const summary = res.violations.map((v) => `${label}: ${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' ;; ')}`);
  expect(summary, summary.join('\n')).toEqual([]);
};
for (const th of themes) {
  test(`axe ${th.name}: crates.html (pressed facets, typing)`, async ({ page }) => {
    const w = watch(page, SUB);
    if (th.init) await page.addInitScript(() => localStorage.setItem('alire-theme', 'dark'));
    await page.goto(SUB + 'crates.html?q=%23spark+%23embedded+-%23linux', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', th.expected);
    const box = await hydrated(page);
    await audit(page, 'pressed facets');
    await box.fill('hal');
    await expect(page.getByRole('listbox')).toHaveCount(0); // no suggestion popup on this page
    await audit(page, 'typing');
    w.assertClean();
  });
  // The original sequence, intact: clear the query, expand the tags (every row and every facet button on screen: the slowest state),
  // then type a query that matches nothing. A single scan of the expanded state measured 8.9 s on a fast laptop against 0.2-0.5 s for
  // each filtered state, so this tail runs on its own budget (test.slow(): 3x the default) instead of sharing the 30 s of the cheap test.
  test(`axe ${th.name}: crates.html (tags expanded, the whole list on screen, empty state)`, async ({ page }) => {
    test.slow();
    const w = watch(page, SUB);
    if (th.init) await page.addInitScript(() => localStorage.setItem('alire-theme', 'dark'));
    await page.goto(SUB + 'crates.html?q=%23spark+%23embedded+-%23linux', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', th.expected);
    const box = await hydrated(page);
    await box.fill('');
    // B7-2 b: every tag value is rendered in the bounded, scrolling list of the Tags group (no "Show all" any more), with its filter field
    const tags = page.locator('[data-facet-group="tags"]');
    await expect(tags.getByRole('searchbox', { name: 'Filter tags' })).toBeVisible();
    expect(await tags.getByRole('button').count(), 'every tag value is listed').toBeGreaterThan(12);
    // target-size (tags): a row outside the viewport (the rows were content-visibility:auto until the lot M escalation) has chips that cannot be
    // clicked by a user. Bring the controlled row into view before the scan; 'center' keeps the sticky header from covering it.
    await page.locator('li[data-name="pico_xbsp"]').evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await audit(page, 'tags expanded');
    await box.fill('depends:no_such_crate');
    await expect(page.getByText(/No crates found/)).toBeVisible();
    await audit(page, 'no results');
    w.assertClean();
  });
}

test('JS budget: crates.html <= 70 KB gz, crate page 0 B of framework JS', async ({ page }) => {
  const seen = new Set<string>();
  let total = 0;
  page.on('response', async (r) => {
    const u = r.url();
    if (/\.js(\?|$)/.test(u) && !seen.has(u)) {
      seen.add(u);
      total += gzipSync(await r.body()).length;
    }
  });
  await page.goto(SUB + 'crates.html', { waitUntil: 'networkidle' });
  await hydrated(page);
  expect(seen.size).toBeGreaterThan(1);
  expect(total).toBeLessThanOrEqual(70 * 1024);
  const crate = new Set<string>();
  const p2 = await page.context().newPage();
  p2.on('response', (r) => { if (/\/_astro\/.*\.js/.test(r.url())) crate.add(r.url()); });
  await p2.goto(SUB + 'crates/hal.html', { waitUntil: 'networkidle' });
  expect([...crate]).toEqual([]);
});

test('root deployment: crates.html works at /', async ({ page }) => {
  const w = watch(page, ROOT);
  const d = await data(page);
  await page.goto(ROOT + 'crates.html?q=target%3Aarm', { waitUntil: 'networkidle' });
  await hydrated(page);
  await expect(page.getByTestId('result-count')).toHaveText(crates(d.n('target', 'arm')));
  w.assertClean();
});

test('selected facets stay (pressed, count 0) when the result set is empty, and un-pressing restores results', async ({ page }) => {
  // two tags no crate has together, found in the build's own index.json (no literals)
  const idx = await (await page.request.get(SUB + 'api/v1/index.json')).json();
  const sets = new Map<string, Set<string>>();
  for (const c of idx.crates as { name: string; tags: string[] }[]) for (const t of c.tags) (sets.get(t.toLowerCase()) ?? sets.set(t.toLowerCase(), new Set()).get(t.toLowerCase())!).add(c.name);
  const top = [...sets.entries()].sort((a, b) => b[1].size - a[1].size || (a[0] < b[0] ? -1 : 1)).slice(0, 12).map(([t]) => t);
  let pair: [string, string] | undefined;
  for (const a of top) for (const b of top) if (!pair && a < b && ![...sets.get(a)!].some((n) => sets.get(b)!.has(n))) pair = [a, b];
  expect(pair, 'the index has two frequent tags with no crate in common').toBeTruthy();
  const [a, b] = pair!;
  await page.goto(SUB + 'crates.html?q=' + encodeURIComponent(`#${a}`));
  const box = await hydrated(page);
  await box.fill(`#${a} #${b}`); // #b is not offered inside #a (count 0), so it is typed
  await box.press('Enter');
  await expect(page.getByTestId('result-count')).toHaveText('0 crates');
  for (const t of [a, b]) {
    const f = facet(page, new RegExp(`^#${t} 0 crates$`));
    await expect(f).toBeVisible();
    await expect(f).toHaveAttribute('aria-pressed', 'true');
  }
  await facet(page, new RegExp(`^#${b} 0 crates$`)).click();
  await expect(page.getByTestId('result-count')).toHaveText(crates(sets.get(a)!.size));
  await expect(facet(page, new RegExp(`^#${a} ${sets.get(a)!.size} crates$`))).toHaveAttribute('aria-pressed', 'true');
});

test('inherited-property qualifier values in a shared link degrade to text and the island keeps working', async ({ page }) => {
  const w = watch(page, SUB);
  for (const q of ['state:constructor', 'sort:__proto__', 'is:toString', 'state:hasOwnProperty']) {
    await page.goto(SUB + 'crates.html?q=' + encodeURIComponent(q));
    const box = await hydrated(page);
    await expect(box).toHaveValue(q);
    await expect(page.getByTestId('result-count')).toHaveText('0 crates');
    await expect(facets(page)).toHaveCount(0); // nothing selected, nothing to show for an empty set
  }
  w.assertClean();
});

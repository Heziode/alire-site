// Lot B7 (socle): the header search with its button, the list page without layout shift and with searchable filter groups, the card date,
// the segmented Cards/Table switch, the Copy button, the Versions and Builds sub-pages, the alr download for the visitor's system.
// Socle templates (scope row in tests/e2e/theme-scope.ts); the contract's part (G4 suggestions) is in theme-contract.spec.ts.
import { readFileSync } from 'node:fs';
import { test, expect, type Page } from './base';
import { FIX, SUB, hydrated, watch } from './helpers';

const crates: any[] = JSON.parse(readFileSync(new URL('../../src/generated/crates.json', import.meta.url), 'utf8'));
const install: { releases: { assets: { name: string }[] }[] } = JSON.parse(readFileSync(new URL('../../src/generated/install.json', import.meta.url), 'utf8'));
const byName = (n: string) => crates.find((c) => c.name === n)!;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---- B7-1 header search ----------------------------------------------------------------------------------------------------------------

test('B7-1 header search with JS: no Search button (H-A, owner decision, hidden from the first paint); Enter opens the list page', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'crates/tzif.html');
  const search = page.locator('header').getByRole('search');
  // H-A: with JS the box has no Search button, before the suggestions load and after (the hide is in the first paint, global.css)
  await expect(search.getByRole('button', { name: 'Search', exact: true })).toBeHidden();
  await search.getByRole('searchbox', { name: 'Search crates' }).click();
  await page.keyboard.type('gnat', { delay: 30 });
  await expect(page.locator('header').getByRole('listbox', { name: 'Crate suggestions' })).toBeVisible();
  const live = page.locator('header').getByRole('search');
  await expect(live.getByRole('combobox')).toHaveValue('gnat');
  await expect(live.getByRole('button', { name: 'Search', exact: true })).toBeHidden();
  await live.getByRole('combobox').press('Enter');
  await page.waitForURL(/crates\.html\?q=gnat$/);
  w.assertClean();
});

test('B7-1 header search without JS: a GET form with its visible Search button', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto(SUB + 'crates/tzif.html');
  const search = page.locator('header').getByRole('search');
  await expect(search.getByRole('button', { name: 'Search', exact: true })).toBeVisible();
  await search.getByRole('searchbox', { name: 'Search crates' }).fill('hal');
  await search.getByRole('button', { name: 'Search', exact: true }).click();
  await page.waitForURL(/crates\.html\?q=hal$/);
  await ctx.close();
});

// ---- B7-2 list page --------------------------------------------------------------------------------------------------------------------

/** Width of the results column, left edge of the filters column, and the CLS so far (layout shifts without recent input). */
async function layout(page: Page) {
  return page.evaluate(() => new Promise<{ results: number; facetsLeft: number | null; cls: number }>((resolve) => {
    let cls = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries() as any[]) if (!e.hadRecentInput) cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const r = document.querySelector('[data-testid="results-region"]')!.getBoundingClientRect();
      const f = document.querySelector('[data-facets]');
      resolve({ results: r.width, facetsLeft: f ? f.getBoundingClientRect().left : null, cls });
    }));
  }));
}

test('B7-2 a: the filters column and the results are in the first HTML: same results width before and after hydration, CLS about 0', async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // before hydration: the island's scripts never run (the server HTML, JS on: the `js` class is set)
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const before = await ctx.newPage();
  await before.route(/\/_astro\/.*\.js$/, (r) => r.abort());
  await before.goto(SUB + 'crates.html');
  await expect(before.locator('[data-facets]')).toBeVisible();
  const b = await layout(before);
  await ctx.close();
  await page.goto(SUB + 'crates.html');
  await hydrated(page);
  await expect(page.locator('[data-facet-group="tags"]')).toBeVisible();
  const a = await layout(page);
  console.log(`[B7-2 a] results width before hydration ${b.results}px, after ${a.results}px; CLS of the hydrated page ${a.cls.toFixed(4)}`);
  expect(a.results, 'results column width unchanged by hydration').toBe(b.results);
  expect(a.facetsLeft, 'filters column in place before hydration').toBe(b.facetsLeft);
  expect(a.cls, 'cumulative layout shift').toBeLessThan(0.01);
});

test('B7-2 a: without JS, no empty filters column (one column, the full list)', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(SUB + 'crates.html');
  await expect(page.locator('[data-facets]')).toBeHidden();
  const { grid, results } = await page.evaluate(() => ({
    grid: document.querySelector('.group\\/crates')!.getBoundingClientRect().width,
    results: document.querySelector('[data-testid="results-region"]')!.getBoundingClientRect().width,
  }));
  expect(results).toBe(grid);
  await ctx.close();
});

test('B7-2 b: each filter group is a disclosure with a bounded, scrolling list; a long group has a filter field that narrows it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(SUB + 'crates.html');
  await hydrated(page);
  const groups = page.locator('[data-facets] [data-facet-group]');
  expect(await groups.count()).toBeGreaterThanOrEqual(4);
  for (const g of await groups.all()) {
    await expect(g.getByRole('heading', { level: 3 })).toBeVisible();
    const box = await g.locator('ul').evaluate((e) => ({ max: getComputedStyle(e).maxHeight, overflow: getComputedStyle(e).overflowY }));
    expect(box.max, 'a bounded list').not.toBe('none');
    expect(box.overflow, 'that scrolls').toBe('auto');
  }
  await expect(page.getByRole('button', { name: /^Show all / })).toHaveCount(0);
  const tags = page.locator('[data-facet-group="tags"]');
  const list = tags.locator('ul');
  expect(await list.evaluate((e) => e.scrollHeight > e.clientHeight), 'the tags list scrolls').toBe(true);
  const field = tags.getByRole('searchbox', { name: 'Filter tags' });
  await expect(field).toHaveAttribute('placeholder', 'Filter tags…');
  await field.fill('spark');
  const shown = await list.getByRole('button').allInnerTexts();
  expect(shown.length).toBeGreaterThan(0);
  for (const t of shown) expect(t.toLowerCase()).toContain('spark');
  // nothing matches: said in words
  await field.fill('zzzz-no-such-tag');
  await expect(tags.getByText('No tags match “zzzz-no-such-tag”.')).toBeVisible();
  // the filter field leaves the query alone; a click on a value still presses it, and a pressed value stays listed whatever the filter
  await field.fill('spark');
  await list.getByRole('button').first().click();
  await expect(page).toHaveURL(/q=%23/);
  await field.fill('zzzz-no-such-tag');
  await expect(list.getByRole('button', { pressed: true })).toHaveCount(1);
});

test('B7-2 c: a card shows the date of the latest release, so the sort "Recently released" has a visible key', async ({ page }) => {
  // server rows (the page as served): a crate's version cell holds the release link then its date. The crate is the first of the data
  // whose latest release has a date (was hal; no live crate is named)
  await page.goto(SUB + 'crates.html');
  const dated = crates.find((c) => c.versions[0]?.added_on);
  expect(dated, 'a crate of the build has a dated latest release').toBeTruthy();
  const cell = page.locator(`li[data-name="${dated.name}"] > [role="cell"]`).nth(1);
  await expect(cell.getByRole('link', { name: dated.version, exact: true })).toBeVisible();
  await expect(cell.locator('time')).toHaveText(dated.versions[0].added_on.slice(0, 10));
  // sorted by date: the first eight rows show dates, newest first
  await hydrated(page);
  await page.getByRole('combobox', { name: 'Sort' }).selectOption('updated');
  await expect(page).toHaveURL(/q=sort%3Anew/); // lot F1: the sort is a term of the query
  const days = await page.locator('[data-testid="results"] > li').evaluateAll((lis) => lis.slice(0, 8).map((li) => li.querySelector('time')?.textContent ?? ''));
  expect(days.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)), days.join(',')).toBe(true);
  expect([...days].sort().reverse()).toEqual(days);
});

test('B7-2 d: Cards / Table is a segmented control: no radio dot drawn, the state is a checked radio of the group "View"', async ({ page }) => {
  await page.goto(SUB + 'crates.html');
  const group = page.getByRole('group', { name: 'View' });
  const cards = group.getByRole('radio', { name: 'Cards' });
  const table = group.getByRole('radio', { name: 'Table' });
  await expect(cards).toBeChecked();
  for (const r of [cards, table]) {
    const s = await r.evaluate((e) => ({ appearance: getComputedStyle(e).appearance, bg: getComputedStyle(e).backgroundColor, border: getComputedStyle(e).borderTopWidth }));
    expect(s.appearance, 'the native radio dot is not drawn').toBe('none');
    expect(s.bg).toBe('rgba(0, 0, 0, 0)');
    expect(s.border).toBe('0px');
  }
  await group.getByText('Table', { exact: true }).click();
  await expect(table).toBeChecked();
  await expect(cards).not.toBeChecked();
  await page.keyboard.press('ArrowLeft');
  await expect(cards).toBeChecked();
});

// ---- B7-3 copy -------------------------------------------------------------------------------------------------------------------------

test('B7-3 Copy: icon and label, "Copied" for at least 1.5 s, announced; then back to "Copy"', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(SUB + 'crates/hal.html');
  const btn = page.locator('[data-install] [data-slot="copy-button"]').first();
  await expect(btn).toBeVisible();
  await expect(btn.locator('svg[data-icon="copy"]')).toBeVisible();
  await expect(btn).toHaveAccessibleName('Copy “alr with hal”');
  await btn.click();
  await expect(btn).toContainText('Copied');
  await expect(btn.locator('svg[data-icon="check"]')).toBeVisible();
  await expect(page.locator('[data-install] [data-copy-status]')).toHaveText('Copied: alr with hal');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('alr with hal');
  await page.waitForTimeout(1500);
  await expect(btn).toContainText('Copied');
  await expect(btn).not.toContainText('Copied', { timeout: 3000 });
  await expect(btn).toContainText('Copy');
});

test('B7-3 Copy refused by the clipboard: the command is selected and the status says how to copy it', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) }, configurable: true });
  });
  await page.goto(SUB + 'crates/hal.html');
  await page.locator('[data-install] [data-slot="copy-button"]').first().click();
  await expect(page.locator('[data-install] [data-copy-status]')).toContainText(/The text is selected: press (⌘C|Ctrl\+C)/);
  expect(await page.evaluate(() => String(window.getSelection()))).toBe('alr with hal');
});

// Lot SB-4: an http origin (the owner's preview over the LAN / Tailscale) has no navigator.clipboard. Simulated by removing it before the
// page's scripts run; the button must still be shown and copy through document.execCommand('copy') on a temporary off-screen field.
const NO_CLIPBOARD = () => { Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); };

test('SB-4 Copy without the Clipboard API (http): shown, copies with execCommand, "Copied" announced', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(SUB).origin });
  await page.addInitScript(NO_CLIPBOARD);
  await page.addInitScript(() => {
    // record what execCommand('copy') copies: the field's text, its class, and whether it carried a style attribute (CSP: never)
    const orig = document.execCommand.bind(document);
    (window as any).__copies = [];
    document.execCommand = (cmd: string, ...rest: any[]) => {
      const f = document.activeElement as HTMLTextAreaElement | null;
      (window as any).__copies.push({ cmd, text: f?.value?.slice(f.selectionStart ?? 0, f.selectionEnd ?? 0), cls: f?.className, style: f?.hasAttribute('style') });
      return orig(cmd, ...rest);
    };
  });
  await page.goto(SUB + 'crates/hal.html');
  expect(await page.evaluate(() => 'clipboard' in navigator && navigator.clipboard === undefined)).toBe(true);
  const btn = page.locator('[data-install] [data-slot="copy-button"]').first();
  await expect(btn).toBeVisible();
  await btn.click();
  await expect(btn).toContainText('Copied');
  await expect(btn.locator('svg[data-icon="check"]')).toBeVisible();
  await expect(page.locator('[data-install] [data-copy-status]')).toHaveText('Copied: alr with hal');
  expect(await page.evaluate(() => (window as any).__copies)).toEqual([{ cmd: 'copy', text: 'alr with hal', cls: 'copy-offscreen', style: false }]);
  await expect(btn).toBeFocused(); // the temporary field gave the focus back
  expect(await page.locator('textarea.copy-offscreen').count(), 'the temporary field is removed').toBe(0);
  // the system clipboard holds the command (read from a page of the same origin that has the API)
  const reader = await context.newPage();
  await reader.goto(SUB + 'crates/hal.html');
  expect(await reader.evaluate(() => navigator.clipboard.readText())).toBe('alr with hal');
  await reader.close();
});

test('SB-4 Copy without the Clipboard API, execCommand fails: the command is selected and "press Ctrl+C / ⌘C" is announced', async ({ page }) => {
  await page.addInitScript(NO_CLIPBOARD);
  await page.addInitScript(() => { document.execCommand = () => false; });
  await page.goto(SUB + 'crates/hal.html');
  const btn = page.locator('[data-install] [data-slot="copy-button"]').first();
  await expect(btn).toBeVisible();
  await btn.click();
  await expect(page.locator('[data-install] [data-copy-status]')).toHaveText(/^Could not copy automatically\. The text is selected: press (⌘C|Ctrl\+C) to copy it\.$/);
  expect(await page.evaluate(() => String(window.getSelection()))).toBe('alr with hal');
  await expect(btn).not.toContainText('Copied');
  await expect(btn).toContainText('Copy');
});

test('SB-4 Copy without the Clipboard API, execCommand throws: the same manual-copy message', async ({ page }) => {
  await page.addInitScript(NO_CLIPBOARD);
  await page.addInitScript(() => { document.execCommand = () => { throw new Error('not allowed'); }; });
  await page.goto(SUB + 'crates/hal.html');
  await page.locator('[data-install] [data-slot="copy-button"]').first().click();
  await expect(page.locator('[data-install] [data-copy-status]')).toContainText(/The text is selected: press (⌘C|Ctrl\+C)/);
  expect(await page.evaluate(() => String(window.getSelection()))).toBe('alr with hal');
});

test('B7-3 Copy without JS: no button, the command selects whole in one click (user-select: all)', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto(SUB + 'crates/hal.html');
  await expect(page.locator('[data-install] [data-slot="copy-button"]').first()).toBeHidden();
  expect(await page.locator('[data-install] code').first().evaluate((e) => getComputedStyle(e).userSelect)).toBe('all');
  await ctx.close();
});

// ---- B7-4 versions ---------------------------------------------------------------------------------------------------------------------

// The expected groups are computed here, from the documented rule (src/lib/versions.ts, unit-tested in b7-pure): beyond ten releases one
// group per major version, below 1.0 the minor ("0.6"). The crate is the one of the data with the most groups that rule gives (then the
// most releases): no crate, count or number of majors of the live index is assumed (the old check wanted several majors for the crate
// with the most releases, adalang_analyzer, whose 33 releases are now all 1.x).
const GROUP_AT = 10;
const majorOracle = (v: string) => { const [maj, min] = v.split(/[.+-]/); return maj === '0' && min !== undefined && /^\d+$/.test(min) ? `0.${min}` : maj || v; };
const groupsOf = (c: any): string[] => (c.versions.length > GROUP_AT ? [...new Set<string>(c.versions.map((v: any) => majorOracle(v.version)))] : []);
const many = [...crates].sort((a, b) => groupsOf(b).length - groupsOf(a).length || b.versions.length - a.versions.length || (a.name < b.name ? -1 : 1))[0];

test(`B7-4 Versions: newest first, grouped by major version beyond ten releases (${many.name}, ${many.versions.length}, ${groupsOf(many).length} groups)`, async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + `crates/${many.name}/versions.html`);
  const entries = page.locator('[data-release]');
  await expect(entries).toHaveCount(many.versions.length);
  expect(await entries.evaluateAll((es) => es.map((e) => e.getAttribute('data-release')))).toEqual(many.versions.map((v: any) => v.version));
  const groups = page.locator('[data-version-group]');
  // exactly the groups of the rule, in order of the newest release of each (none when the crate has ten releases or fewer)
  expect(await groups.evaluateAll((gs) => gs.map((g) => g.getAttribute('data-version-group')))).toEqual(groupsOf(many));
  for (const g of await groups.all()) {
    const major = (await g.getAttribute('data-version-group'))!;
    await expect(g.getByRole('heading', { level: 3 })).toContainText(`${major}.x`);
    for (const v of await g.locator('[data-release]').evaluateAll((es) => es.map((e) => e.getAttribute('data-release')!))) {
      expect(v === major || v.startsWith(`${major}.`), `${v} in group ${major}`).toBe(true);
    }
  }
  // each entry: the version links to its release page, a date; the latest is marked
  const first = entries.first();
  const v0 = many.versions[0].version;
  await expect(first.getByRole('link', { name: v0, exact: true })).toHaveAttribute('href', new RegExp(`crates/${esc(many.name)}/${esc(v0)}\\.html$`));
  await expect(first.locator('[data-mark="latest"]')).toHaveText('latest');
  await expect(first.locator('.versions-date')).not.toBeEmpty();
  w.assertClean();
});

test('B7-4 Versions: a withdrawn release is an icon and a word; the dependencies of a release fold in a closed disclosure', async ({ page }) => {
  // a crate of the data with a withdrawn release; an index without one shows no withdrawn mark (checked on `many`, not skipped)
  const withdrawn = crates.find((c) => c.versions.some((v: any) => !v.available));
  if (withdrawn) {
    await page.goto(SUB + `crates/${withdrawn.name}/versions.html`);
    const wd = page.locator('[data-release][data-state="withdrawn"]').first();
    await expect(wd.locator('[data-withdrawn]')).toContainText('withdrawn');
    await expect(wd.locator('[data-withdrawn] svg')).toHaveCount(1);
  } else {
    await page.goto(SUB + `crates/${many.name}/versions.html`);
    await expect(page.locator('[data-release][data-state="withdrawn"]')).toHaveCount(0);
  }
  // the dependencies disclosure: on the Versions page of a crate whose latest release (the first entry) has dependencies, chosen from
  // the data; an index where no crate depends on another shows "No dependencies" instead (checked, not skipped)
  const withDeps = crates.find((c) => c.dependencies.length > 0);
  if (!withDeps) {
    await page.goto(SUB + `crates/${many.name}/versions.html`);
    await expect(page.locator('[data-release] details[data-slot="disclosure"]')).toHaveCount(0);
    await expect(page.locator('[data-release]').first()).toContainText('No dependencies');
    return;
  }
  await page.goto(SUB + `crates/${withDeps.name}/versions.html`);
  const d = page.locator('[data-release]').first().locator('details[data-slot="disclosure"]');
  await expect(d).toHaveJSProperty('open', false);
  await expect(d.locator('summary')).toHaveText(/^Dependencies \(\d+\)$/);
  await d.locator('summary').click();
  await expect(d.locator('li').first()).toBeVisible();
});

// ---- B7-5 builds -----------------------------------------------------------------------------------------------------------------------

// B7-5 runs on the FIXTURE site: its crate-CI results are the committed synthetic tree (tests/fixtures/crates-ci/make.mjs, written by
// scripts/build-fixture.mjs for crates picked from whatever the index holds), so the Builds pages always have results to check. The live
// build has whatever crate-CI data its environment synced: none in ci.yml (these tests used to skip there, "no CI results in the data").
const fixGen = (f: string) => JSON.parse(readFileSync(new URL(`../../.fixture-build/src/generated/${f}`, import.meta.url), 'utf8'));
const fxCrates: any[] = fixGen('crates.json');
const fxCi: { crates: Record<string, Record<string, unknown[]>> } = fixGen('ci.json');
const fxByName = (n: string) => fxCrates.find((c) => c.name === n);
// the crate with the most CI results on its latest release, and the one with the most results overall
const latestCells = (n: string) => ((fxCi.crates[n] ?? {})[fxByName(n)?.versions[0]?.version] ?? []).length;
const withCrate = Object.keys(fxCi.crates).filter((n) => fxByName(n));
const mostLatest = [...withCrate].sort((a, b) => latestCells(b) - latestCells(a) || (a < b ? -1 : 1))[0]!;
const total = (n: string) => Object.values(fxCi.crates[n]!).reduce((s, a) => s + a.length, 0);
// the crate with the most results on its EARLIER releases (what the folding test is about; the fixture's `grouped` crate has one)
const olderCells = (n: string) => total(n) - latestCells(n);
const mostTotal = [...withCrate].sort((a, b) => olderCells(b) - olderCells(a) || total(b) - total(a) || (a < b ? -1 : 1))[0]!;
test('B7-5 reference data: the fixture build has crate-CI results on a latest release', () => {
  expect(mostLatest, 'a fixture crate with results').toBeTruthy();
  expect(latestCells(mostLatest)).toBeGreaterThan(0);
});

for (const width of [1440, 390]) {
  test(`B7-5 Builds of the crate with the most results on its latest release, at ${width}px: no horizontal scroll, every result an icon, a word and a state colour`, async ({ page }) => {
    console.log(`[B7-5] most results on a latest release: ${mostLatest} (${latestCells(mostLatest)}); most results in all: ${mostTotal} (${total(mostTotal)})`);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FIX + `crates/${mostLatest}/builds.html`);
    const results = page.locator('[data-builds-latest] [data-ci-result]');
    await expect(results).toHaveCount(latestCells(mostLatest));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'no horizontal scroll').toBe(true);
    const shown = await results.evaluateAll((lis) => lis.map((li) => {
      const s = li.querySelector('[data-slot="status"]') as HTMLElement;
      return { icon: !!s.querySelector('svg use'), word: s.textContent!.trim(), tone: s.dataset.tone!, color: getComputedStyle(s).color };
    }));
    const tokens = await page.evaluate(() => Object.fromEntries(['ok', 'fail', 'warn', 'untested', 'unknown'].map((t) => {
      const probe = document.createElement('span');
      probe.style.color = `var(--status-${t})`;
      document.body.append(probe);
      const c = getComputedStyle(probe).color;
      probe.remove();
      return [t, c];
    })));
    for (const t of shown) {
      expect(t.icon).toBe(true);
      expect(t.word.length).toBeGreaterThan(0);
      expect(t.color, `${t.word}: the colour of --status-${t.tone}`).toBe(tokens[t.tone]);
    }
    await expect(page.locator('[data-builds-summary] [data-slot="status"]').first()).toBeVisible();
    // default view = the recent results only: a matrix on a wide screen, a list by state (fails first) on a narrow one
    const latest = page.locator('[data-builds-latest]');
    const matrix = latest.locator('[data-builds-matrix]').first();
    const list = latest.locator('[data-builds-bystate]').first();
    if (width === 1440) {
      await expect(matrix).toBeVisible();
      await expect(list).toBeHidden();
      // the page holds in about a screen and a half (footer excluded)
      const top = await page.evaluate(() => document.querySelector('footer')!.getBoundingClientRect().top + window.scrollY);
      console.log(`[B7-5] ${mostLatest} at 1440: ${Math.round(top)} px above the footer`);
      expect(top, 'page height above the footer').toBeLessThanOrEqual(1.6 * 900);
    } else {
      await expect(list).toBeVisible();
      await expect(matrix).toBeHidden();
      const first = list.locator('section').first().locator('[data-slot="status"]').first();
      if ((await latest.locator('[data-ci-result][data-status="failing"]').count()) > 0) await expect(first).toHaveAttribute('data-tone', 'fail');
    }
    // the results with no recent data are folded, counted in the summary of the disclosure
    const stale = await latest.locator('[data-ci-result="stale"]').count();
    if (stale > 0) {
      const older = latest.locator('[data-builds-older-results]').first();
      await expect(older).toHaveJSProperty('open', false);
      await expect(older.locator('summary')).toContainText(`Older results (${stale})`);
    }
  });
}

test('B7-5 Builds of the crate with the most results on earlier releases: the latest release open, the earlier ones folded', async ({ page }) => {
  expect(olderCells(mostTotal), 'reference data: a fixture crate has results on an earlier release').toBeGreaterThan(0);
  await page.goto(FIX + `crates/${mostTotal}/builds.html`);
  const withResults = fxByName(mostTotal).versions.slice(1).filter((v: any) => (fxCi.crates[mostTotal]![v.version] ?? []).length > 0);
  const older = page.locator('.builds-older > details');
  await expect(older).toHaveCount(withResults.length);
  for (const d of await older.all()) await expect(d).toHaveJSProperty('open', false);
  await older.first().locator('summary').first().click();
  await expect(older.first().locator('[data-builds-view]')).toBeVisible();
});

// P0c: at 390px the list by state put its log links (5th child of each row, no grid placement) in an auto column, which squeezed the distro
// column to 0 px ("ubuntu-24.04" one character per line). Each cell keeps at least its longest word; the links take the whole row.
// The crate is the fixture's one with the most results on its latest release (several distributions, "mingw64_nt-10.0-26100" among
// them); it was ada_sqlite3 of the live crate-CI data, which a build without that data (ci.yml) does not have.
test('B7-5 Builds at 390px (the fixture crate with the most results): the list by state keeps each cell as wide as its longest word, and the log links take the whole row', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(FIX + `crates/${mostLatest}/builds.html`);
  const rows = page.locator('[data-builds-bystate] li');
  await expect(rows.first()).toBeVisible();
  const report = await rows.evaluateAll((lis) => lis.map((li) => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    const cells = [...li.children].map((c) => {
      let longest = 0;
      let word = '';
      const walker = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement!;
        if (el.closest('.sr-only')) continue; // screen-reader text is not displayed
        const cs = getComputedStyle(el);
        ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        // the longest piece the browser may break at: a word, or a part between two hyphens ("mingw64_nt-" of "mingw64_nt-10.0-26100")
        for (const w of (n.textContent ?? '').split(/\s+|(?<=-)/).filter(Boolean)) {
          const m = ctx.measureText(w).width;
          if (m > longest) { longest = m; word = w; }
        }
      }
      return { text: c.textContent!.trim().slice(0, 40), width: c.getBoundingClientRect().width, longest, word };
    });
    const row = li.getBoundingClientRect();
    const links = li.querySelector('.builds-result-links')!.getBoundingClientRect();
    return { text: li.textContent!.trim().slice(0, 60), rowWidth: row.width, linksWidth: links.width, cells };
  }));
  expect(report.length, 'rows in the list by state').toBeGreaterThan(0);
  for (const row of report) {
    for (const c of row.cells) expect(c.width, `${row.text}: cell "${c.text}" is ${c.width.toFixed(1)} px, its longest word "${c.word}" needs ${c.longest.toFixed(1)} px`).toBeGreaterThanOrEqual(c.longest - 0.5);
    expect(Math.abs(row.linksWidth - row.rowWidth), `${row.text}: the log links take the whole row`).toBeLessThanOrEqual(1);
  }
});

// ---- B7-6 alr download -----------------------------------------------------------------------------------------------------------------

const assetNames = install.releases[0]?.assets.map((a) => a.name) ?? [];
const UA = {
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
  linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',
};
// the fallback path: a browser without navigator.userAgentData (Safari, Firefox)
const noUaData = () => Object.defineProperty(navigator, 'userAgentData', { value: undefined, configurable: true });

for (const [os, ua, expected] of [
  ['Windows', UA.windows, /-installer-x86_64-windows\.exe$/],
  ['Linux x86_64', UA.linux, /-bin-x86_64-linux\.zip$/],
  ['macOS (Safari: architecture unknown)', UA.mac, /-bin-universal-macos\.zip$/],
] as const) {
  test(`B7-6 install.html for ${os}: the matching file first, the others under "Other platforms"`, async ({ browser }) => {
    test.skip(assetNames.length === 0, 'no alr release in the data');
    const ctx = await browser.newContext({ userAgent: ua });
    await ctx.addInitScript(noUaData);
    const page = await ctx.newPage();
    await page.goto(SUB + 'install.html');
    const box = page.locator('[data-alr-download]');
    const pick = box.locator('[data-alr-pick]');
    await expect(pick).toBeVisible();
    await expect(pick.getByRole('link', { name: /^Download / })).toHaveAttribute('href', expected);
    await expect(box.locator('[data-alr-head-other]')).toBeVisible();
    await expect(box.locator('[data-alr-head-all]')).toBeHidden();
    await expect(box.locator('[data-alr-asset]:visible')).toHaveCount(assetNames.length - 1);
    // the box comes before the tables of every release
    expect(await page.evaluate(() => !!(document.querySelector('[data-alr-download]')!.compareDocumentPosition(document.querySelector('main table')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    await ctx.close();
  });
}

test('B7-6 Publish page, userAgentData macOS arm: the Apple silicon build first', async ({ browser }) => {
  test.skip(assetNames.length === 0, 'no alr release in the data');
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => Object.defineProperty(navigator, 'userAgentData', {
    value: { mobile: false, platform: 'macOS', getHighEntropyValues: () => Promise.resolve({ platform: 'macOS', architecture: 'arm', bitness: '64' }) },
    configurable: true,
  }));
  const page = await ctx.newPage();
  await page.goto(SUB + 'docs/publishing.html');
  const pick = page.locator('[data-alr-download] [data-alr-pick]');
  await expect(pick.getByRole('link', { name: /^Download / })).toHaveAttribute('href', /-bin-aarch64-macos\.zip$/);
  await expect(pick).toContainText('macOS, Apple silicon (aarch64)');
  await ctx.close();
});

test('B7-6 a 32-bit Windows (userAgentData x86, bitness 32): nothing recommended, the whole list (review B7-R1-1)', async ({ browser }) => {
  test.skip(assetNames.length === 0, 'no alr release in the data');
  const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36' });
  await ctx.addInitScript(() => Object.defineProperty(navigator, 'userAgentData', {
    value: { mobile: false, platform: 'Windows', getHighEntropyValues: () => Promise.resolve({ platform: 'Windows', architecture: 'x86', bitness: '32' }) },
    configurable: true,
  }));
  const page = await ctx.newPage();
  await page.goto(SUB + 'install.html');
  const box = page.locator('[data-alr-download]');
  await expect(box.locator('[data-alr-nomatch]')).toBeVisible();
  await expect(box.locator('[data-alr-nomatch]')).toHaveText('No build for your system detected — choose below.');
  await expect(box.locator('[data-alr-pick]')).toBeHidden();
  await expect(page.getByRole('link', { name: /^Download / }), 'no big download button').toHaveCount(0);
  await expect(box.locator('[data-alr-head-all]')).toBeVisible();
  await expect(box.locator('[data-alr-asset]:visible')).toHaveCount(assetNames.length);
  await ctx.close();
});

test('B7-6 a phone: no match, said in words; without JS: the whole list under "All platforms"', async ({ browser }) => {
  test.skip(assetNames.length === 0, 'no alr release in the data');
  const phone = await browser.newContext({ userAgent: UA.iphone });
  await phone.addInitScript(noUaData);
  const p1 = await phone.newPage();
  await p1.goto(SUB + 'install.html');
  await expect(p1.locator('[data-alr-nomatch]')).toBeVisible();
  await expect(p1.locator('[data-alr-nomatch]')).toHaveText('No build for your system detected — choose below.');
  await expect(p1.locator('[data-alr-pick]')).toBeHidden();
  await expect(p1.getByRole('link', { name: /^Download / }), 'no big download button').toHaveCount(0);
  await phone.close();
  const nojs = await browser.newContext({ javaScriptEnabled: false });
  const p2 = await nojs.newPage();
  await p2.goto(SUB + 'install.html');
  await expect(p2.locator('[data-alr-head-all]')).toBeVisible();
  await expect(p2.locator('[data-alr-pick]')).toBeHidden();
  await expect(p2.locator('[data-alr-asset]')).toHaveCount(assetNames.length);
  for (const a of await p2.locator('[data-alr-asset] a').all()) await expect(a).toBeVisible();
  await nojs.close();
});

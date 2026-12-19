import { manifest, homeHas, themeWordmark } from './theme';
// T5-show: the home showcase and the #spark / embedded / per-OS facets. Run against the LIVE index (the cron
// build): no literal count, no named crate, no assumed presence of a collection, tag or OS value (D-J14). Oracles are
// recomputed from the published JSON (dist/api/v1/facets.json, meta.json) and from the generated home facts.
import { compactCount } from '../../src/lib/format.ts';
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import { existsSync, readFileSync } from 'node:fs';
import { SUB, hydrated, onSite, watch } from './helpers';
import { createIndex } from '../../src/lib/search/grammar.ts';
import { splitReleases, type ReleaseLite } from '../../src/lib/home-updates.ts';
import { deriveSearchDoc } from '../../src/lib/search/derive.ts';

type Facet = { value: string; count: number };
const api = <T,>(f: string) => JSON.parse(readFileSync(`dist/api/v1/${f}`, 'utf8')) as T;
const facets = api<{ total: number; is: Facet[]; tags: Facet[]; os: Facet[] }>('facets.json');
const meta = api<{ index_commit: string }>('meta.json');
const home = JSON.parse(readFileSync('src/generated/home.json', 'utf8')) as {
  as_of: string;
  collections: { id: string; title: string; crates: { name: string }[] }[];
  recent: { name: string; version: string; date: string }[];
};
// The home lists of the theme take their data from releases.json (src/lib/home-updates.ts, CDC A8 / A15); 00-base takes latestUpdates.
const RELEASES = JSON.parse(readFileSync('src/generated/releases.json', 'utf8')) as ReleaseLite[];
const flag = (v: string) => facets.is.find((f) => f.value === v)?.count ?? 0;
// SPARK is not a flag: it is the `spark` tag.
const spark = () => facets.tags.find((f) => f.value === 'spark')?.count ?? 0;
const num = (s: string) => Number(s.replace(/[^\d.]/g, ''));

test.describe('no JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('home: every figure is dated with the index commit; counts and the percentage match facets.json', async ({ page }) => {
  test.skip(!homeHas('facets'), 'theme: facets not in layout.home.sections');
    const w = watch(page, SUB);
    await page.goto(SUB);
    const stats = page.getByRole('region', { name: 'Index statistics' });
    await expect(stats).toBeVisible();
    // dated: the as-of date is the index commit date, and the short commit is the one meta.json publishes
    await expect(stats.locator('time')).toHaveAttribute('datetime', home.as_of);
    await expect(stats.locator('time')).toHaveText(home.as_of);
    expect(home.as_of).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await expect(stats.getByTestId('home-as-of')).toContainText(`index commit ${meta.index_commit.slice(0, 7)}`);
    // figures vs an independent recount from facets.json
    // compact figure on the tile (StatsDisplay.vue rule), exact count in its tooltip
    const crateTile = stats.locator('li').first().locator('span').first();
    expect(num((await crateTile.getAttribute('title')) ?? (await crateTile.innerText()))).toBe(facets.total); // a tile that shows the exact count has no tooltip
    expect(await crateTile.innerText()).toBe(compactCount(facets.total));
    const pct = num(await stats.locator('[data-stat="spark"] span').first().innerText());
    expect(Math.abs(pct - (100 * spark()) / facets.total)).toBeLessThanOrEqual(0.05 + 1e-9);
    expect(await stats.locator('[data-stat="spark"]').innerText()).toContain(`(${spark().toLocaleString('en-US')})`);
    const embTile = stats.locator('[data-stat="embedded"] span').first();
    expect(num((await embTile.getAttribute('title')) ?? (await embTile.innerText()))).toBe(flag('embedded'));
    expect(await embTile.innerText()).toBe(compactCount(flag('embedded')));
    // "declared", never "proved"
    await expect(stats).toContainText('not a proof');
    await expect(stats).not.toContainText(/\bproved\b|\bverified\b/);
    // no undated claim: each data section carries the as-of date
    for (const id of ['facets', 'recent']) await expect(page.locator(`section[aria-labelledby="${id}"]`)).toContainText(home.as_of);
    w.assertClean();
  });

  test('home: the only island is the search box (a plain GET form to crates.html without JS), links resolve under the subpath', async ({ page }) => {
    await page.goto(SUB);
    // L4B: the hero search is the autocomplete island; everything else on the page is static HTML.
    expect(await page.locator('astro-island').count()).toBe(1);
    const form = page.locator('astro-island form[role="search"][method="get"]');
    await expect(form).toHaveAttribute('action', './crates.html');
    await expect(form.locator('input[name="q"]')).toBeVisible();
    await expect(page.getByRole('combobox')).toHaveCount(0);
    const hrefs = await page.locator('main a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
    expect(hrefs.length).toBeGreaterThan(0);
    for (const h of hrefs) expect(h.startsWith(SUB), h).toBe(true);
  });

  test('home: facet links match facets.json and lead to the search with exactly that many results (no JS list)', async ({ page }) => {
  test.skip(!homeHas('facets'), 'theme: facets not in layout.home.sections');
    await page.goto(SUB);
    const chips = page.getByTestId('home-facets').getByRole('link');
    const sparkChip = chips.filter({ hasText: /^#spark/ });
    await expect(sparkChip).toHaveAttribute('href', './crates.html?q=%23spark');
    expect(num(await sparkChip.locator('span').innerText())).toBe(spark());
    const emb = chips.filter({ hasText: /^Embedded/ });
    await expect(emb).toHaveAttribute('href', './crates.html?q=is%3Aembedded');
    expect(num(await emb.locator('span').innerText())).toBe(flag('embedded'));
    // one chip per OS facet value, in facet order, each with its count
    const osChips = chips.filter({ has: page.locator('span') }).filter({ hasNotText: /^(#spark|Embedded)/ });
    await expect(osChips).toHaveCount(facets.os.length);
    for (const [i, o] of facets.os.entries()) {
      await expect(osChips.nth(i)).toHaveAttribute('href', `./crates.html?q=${encodeURIComponent(`os:${o.value}`)}`);
      expect(num(await osChips.nth(i).locator('span').innerText())).toBe(o.count);
    }
  });

  test('home: new crates (A8, the default theme takes latestUpdates) are first releases, newest first, each linking to an existing crate page', async ({ page }) => {
  test.skip(!manifest.optional.latestUpdates, 'theme: optional.latestUpdates off: the list is Recently updated, not the A8 list');
  test.skip(!homeHas('newCrates'), 'theme: layout.home.sections has no newCrates');
    await page.goto(SUB);
    const expected = splitReleases(RELEASES).newCrates;
    if (expected.length === 0) {
      // valid live state (no release with a real, post-migration date): an honest note, no list. Both states are also
      // rendered from synthetic facts, whatever the live index holds, by tests/e2e/home-render.spec.ts
      await expect(page.getByTestId('home-recent')).toHaveCount(0);
      await expect(page.getByTestId('home-recent-empty')).toBeVisible();
      return;
    }
    await expect(page.getByTestId('home-recent-empty')).toHaveCount(0);
    const items = page.getByTestId('home-recent').getByRole('listitem');
    await expect(items).toHaveCount(expected.length);
    const dates = await items.locator('time').evaluateAll((ts) => ts.map((t) => t.getAttribute('datetime')));
    expect(dates).toEqual([...dates].sort().reverse());
    for (const [i, r] of expected.entries()) {
      await expect(items.nth(i).locator('time')).toHaveAttribute('datetime', r.date);
      await expect(items.nth(i).getByRole('link')).toHaveAttribute('href', `./crates/${r.name}.html`);
      expect(existsSync(`dist/crates/${r.name}.html`), r.name).toBe(true);
    }
  });

  test('home: latest updates (A15) are releases of crates already in the index, each linking to its release page', async ({ page }) => {
  test.skip(!homeHas('latestUpdates'), 'theme: latestUpdates not in layout.home.sections (or optional off)');
    await page.goto(SUB);
    const expected = splitReleases(RELEASES).updates;
    const section = page.getByTestId('home-updates');
    await expect(section).toHaveCount(1);
    await expect(section.getByRole('heading', { level: 2, name: 'Latest updates' })).toBeVisible();
    const items = section.getByRole('listitem');
    await expect(items).toHaveCount(expected.length);
    for (const [i, r] of expected.entries()) {
      await expect(items.nth(i).locator('time')).toHaveAttribute('datetime', r.date);
      await expect(items.nth(i).getByRole('link')).toHaveAttribute('href', `./crates/${r.name}/${r.version}.html`);
      expect(existsSync(`dist/crates/${r.name}/${r.version}.html`), `${r.name} ${r.version}`).toBe(true);
    }
  });

  test('home: collections come from the data file: each rendered crate exists, and the section is absent when none survives', async ({ page }) => {
  test.skip(!homeHas('collections'), 'theme: collections not in layout.home.sections');
    await page.goto(SUB);
    const section = page.getByTestId('home-collections');
    if (home.collections.length === 0) {
      await expect(section).toHaveCount(0);
      return;
    }
    await expect(section).toBeVisible();
    await expect(section.locator('[data-collection]')).toHaveCount(home.collections.length);
    for (const c of home.collections) {
      const el = section.locator(`[data-collection="${c.id}"]`);
      await expect(el.getByRole('heading', { level: 3 })).toHaveText(c.title);
      const links = await el.locator('li > a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
      expect(links).toEqual(c.crates.map((k) => `./crates/${k.name}.html`));
      for (const k of c.crates) expect(existsSync(`dist/crates/${k.name}.html`), k.name).toBe(true);
    }
  });
});

test('home: structural aria snapshot of the facet chips and (when there are releases) the recent list', async ({ page }) => {
  test.skip(!homeHas('facets'), 'theme: facets not in layout.home.sections');
  await page.goto(SUB);
  await expect(page.getByTestId('home-facets')).toMatchAriaSnapshot(`
    - list:
      - listitem:
        - link /#spark \\d[\\d,]*/
      - listitem:
        - link /Embedded \\d[\\d,]*/
  `);
  if (home.recent.length === 0) {
    await expect(page.getByTestId('home-recent')).toHaveCount(0);
    return;
  }
  await expect(page.getByTestId('home-recent')).toMatchAriaSnapshot(`
    - list:
      - listitem:
        - link /.+ .+/
        - time: /just now|\\d+ (minute|hour|day|month|year)s? ago/
  `);
});

test('home: the hero writes plain text "alire" (h1), with no logo graphic in the page body', async ({ page }) => {
  test.skip(manifest.layout.home.title === 'tagline', 'theme: layout.home.title tagline (the h1 is checked in theme-b3.spec.ts)');
  await page.goto(SUB);
  const h1 = page.getByRole('heading', { level: 1 });
  await expect(h1).toHaveText(/^alire/);
  // B2-7: a free zone of the theme (A14, a [data-zone] wrapper) may draw; the socle's own body has no graphic.
  expect(await page.locator('main svg').evaluateAll((svgs) => svgs.filter((s) => !s.closest('[data-zone]')).length)).toBe(0);
  expect(await h1.evaluate((e) => getComputedStyle(e).animationName)).toBe('none');
});

test('home: keyboard walk reaches a stat link and Enter opens the search with exactly its count', async ({ page }) => {
  await page.goto(SUB);
  const link = page.locator('[data-stat="spark"]');
  for (let i = 0; i < 40 && !(await link.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(link).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`${SUB}crates.html?q=%23spark`);
  await hydrated(page);
  await expect(page.getByTestId('result-count')).toHaveText(`${spark()} crate${spark() === 1 ? '' : 's'}`);
});

const facetBtn = (page: Page, name: RegExp) => page.getByRole('region', { name: 'Filters' }).getByRole('button', { name });

// Live index: a facet value with no crate is omitted by computeFacets, so presence is read from facets.json, never assumed.
test('search (live index): #spark (a tag facet) and embedded (a type facet) follow facets.json (absent when no crate has the value) and the legacy alias still filters', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'crates.html');
  await hydrated(page);
  const sparkBtn = groupBtn(page, 'Tags', /^#spark /);
  if (spark() === 0) await expect(sparkBtn).toHaveCount(0);
  else await expect(groupBtn(page, 'Tags', new RegExp(`^#spark ${spark()} crates$`))).toHaveCount(1);
  const embBtn = groupBtn(page, 'Type', /^embedded /);
  if (flag('embedded') === 0) await expect(embBtn).toHaveCount(0);
  else await expect(groupBtn(page, 'Type', new RegExp(`^embedded ${flag('embedded')} crates$`))).toHaveCount(1);
  if (spark() > 0) {
    await sparkBtn.click();
    await expect(page).toHaveURL(`${SUB}crates.html?q=%23spark`);
    await expect(sparkBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('result-count')).toHaveText(`${spark()} crate${spark() === 1 ? '' : 's'}`);
  }
  // the old URL (is:spark-declared) is treated as #spark; a pressed value always renders (count 0 when nothing matches)
  await page.goto(SUB + 'crates.html?q=is%3Aspark-declared');
  await hydrated(page);
  await expect(page.getByTestId('result-count')).toHaveText(`${spark()} crate${spark() === 1 ? '' : 's'}`);
  await expect(sparkBtn).toHaveAttribute('aria-pressed', 'true');
  w.assertClean();
});

// Synthetic index served in place of the live one (page.route): every facet group the lot added is clicked
// UNCONDITIONALLY, with literal values (D-J14: literals on fixtures only). Whatever the live index holds, a broken
// SPARK / embedded / OS click handler or a broken alias fails here.
//   aa: spark + embedded, linux + windows | bb: spark, linux | cc: embedded, no OS | dd: nothing
const synthMk = (name: string, over: Record<string, unknown> = {}) => deriveSearchDoc({
  name, version: '1.0.0', description: `${name} crate`, tags: [], maintainers_logins: [], dependencies: [], variant: 'source',
  executables: [], external: false, versions: [{ prerelease: false, added_on: null, origin: null }], ...over,
} as never);
const SYNTH_BODY = JSON.stringify(createIndex([
  synthMk('aa', { tags: ['spark', 'embedded'], os_available: ['linux', 'windows'] }),
  synthMk('bb', { tags: ['spark'], os_available: ['linux'] }),
  synthMk('cc', { tags: ['embedded'] }),
  synthMk('dd'),
])) + '\n';

async function synthetic(page: Page, q = '') {
  await page.route(onSite(SUB, /\/api\/v1\/search-minisearch\.json$/), (r) => r.fulfill({ status: 200, contentType: 'application/json', body: SYNTH_BODY }));
  await page.goto(`${SUB}crates.html${q ? `?q=${q}` : ''}`);
  await hydrated(page);
}
// Scoped to ONE facet group (an OS name or a flag could also be a tag/target value).
const groupBtn = (page: Page, group: string, name: RegExp) =>
  page.getByRole('region', { name: 'Filters' }).locator(`div:has(> h3:text-is("${group}"))`).getByRole('button', { name });
const resultNames = async (page: Page) =>
  (await page.getByTestId('results').locator(':scope > li > div:first-child > a').allTextContents()).map((t) => t.trim()).sort(); // textContent (rows were content-visibility:auto until the lot M escalation; kept: independent of layout)

const SYNTH_FACETS = [
  { group: 'Tags', label: '#spark', term: '%23spark', count: 2, names: ['aa', 'bb'] },
  { group: 'Type', label: 'embedded', term: 'is%3Aembedded', count: 2, names: ['aa', 'cc'] },
  { group: 'OS (declared)', label: 'linux', term: 'os%3Alinux', count: 2, names: ['aa', 'bb'] },
  { group: 'OS (declared)', label: 'windows', term: 'os%3Awindows', count: 1, names: ['aa'] },
] as const;

for (const f of SYNTH_FACETS) {
  test(`search (synthetic index): the ${f.group} facet "${f.label}" toggles on (pressed, URL, exact results) and off`, async ({ page }) => {
    const w = watch(page, SUB);
    await synthetic(page);
    await expect(page.getByTestId('result-count')).toHaveText('4 crates');
    const btn = groupBtn(page, f.group, new RegExp(`^${f.label} ${f.count} crates$`));
    await expect(btn).toHaveCount(1);
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    await btn.click();
    await expect(page).toHaveURL(`${SUB}crates.html?q=${f.term}`);
    await expect(page.getByTestId('result-count')).toHaveText(`${f.count} crate${f.count === 1 ? '' : 's'}`);
    expect(await resultNames(page)).toEqual(f.names);
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    await btn.click(); // toggles off: back to the full set, nothing pressed
    await expect(page).toHaveURL(`${SUB}crates.html`);
    await expect(page.getByTestId('result-count')).toHaveText('4 crates');
    expect(await resultNames(page)).toEqual(['aa', 'bb', 'cc', 'dd']);
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    w.assertClean();
  });
}

test('search (synthetic index): facets combine (all must match) and removing one keeps the other', async ({ page }) => {
  await synthetic(page);
  await groupBtn(page, 'Type', /^embedded /).click();
  await expect(page).toHaveURL(`${SUB}crates.html?q=is%3Aembedded`);
  await groupBtn(page, 'OS (declared)', /^linux /).click();
  await expect(page).toHaveURL(`${SUB}crates.html?q=os%3Alinux+is%3Aembedded`); // lot F1: a filter writes the canonical query (os: before is:)
  await expect(page.getByTestId('result-count')).toHaveText('1 crate');
  expect(await resultNames(page)).toEqual(['aa']);
  await groupBtn(page, 'Type', /^embedded /).click();
  await expect(page).toHaveURL(`${SUB}crates.html?q=os%3Alinux`);
  await expect(page.getByTestId('result-count')).toHaveText('2 crates');
  expect(await resultNames(page)).toEqual(['aa', 'bb']);
});

test('search (synthetic index): the legacy is:spark-declared URL is #spark: the #spark facet is pressed, results match, and toggling removes the alias term', async ({ page }) => {
  const w = watch(page, SUB);
  await synthetic(page, 'is%3Aspark-declared');
  await expect(page.getByTestId('result-count')).toHaveText('2 crates');
  expect(await resultNames(page)).toEqual(['aa', 'bb']);
  const sparkBtn = groupBtn(page, 'Tags', /^#spark /);
  await expect(sparkBtn).toHaveAttribute('aria-pressed', 'true');
  await sparkBtn.click();
  await expect(page).toHaveURL(`${SUB}crates.html`);
  await expect(page.getByTestId('result-count')).toHaveText('4 crates');
  await expect(sparkBtn).toHaveAttribute('aria-pressed', 'false');
  // with another term: only the alias is removed
  await synthetic(page, 'is%3Aspark-declared+is%3Aembedded');
  await expect(page.getByTestId('result-count')).toHaveText('1 crate');
  await expect(sparkBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(groupBtn(page, 'Type', /^embedded /)).toHaveAttribute('aria-pressed', 'true');
  await sparkBtn.click();
  await expect(page).toHaveURL(`${SUB}crates.html?q=is%3Aembedded`);
  await expect(page.getByTestId('result-count')).toHaveText('2 crates');
  expect(await resultNames(page)).toEqual(['aa', 'cc']);
  w.assertClean();
});

test('search: the OS facet group lists every os value of facets.json with its count; clicking one filters to exactly that many', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'crates.html');
  await hydrated(page);
  const group = page.getByRole('heading', { name: 'OS (declared)' });
  if (facets.os.length === 0) {
    await expect(group).toHaveCount(0);
    return;
  }
  await expect(group).toBeVisible();
  // an OS name can also be a target/tag facet (the same word): scope to the OS group only
  const osBtn = (re: RegExp) => page.getByRole('region', { name: 'Filters' }).locator('div:has(> h3:text-is("OS (declared)"))').getByRole('button', { name: re });
  for (const o of facets.os.slice(0, 12)) await expect(osBtn(new RegExp(`^${o.value} ${o.count} crates$`))).toBeVisible();
  const first = facets.os[0]!;
  await osBtn(new RegExp(`^${first.value} `)).click();
  await expect(page).toHaveURL(`${SUB}crates.html?q=${encodeURIComponent(`os:${first.value}`)}`);
  await expect(page.getByTestId('result-count')).toHaveText(`${first.count} crate${first.count === 1 ? '' : 's'}`);
  // shared link with two os: terms: all must match, so never more than either alone
  if (facets.os.length > 1) {
    const second = facets.os[1]!;
    await page.goto(`${SUB}crates.html?q=${encodeURIComponent(`os:${first.value} os:${second.value}`)}`);
    await hydrated(page);
    const n = num(await page.getByTestId('result-count').innerText());
    expect(n).toBeLessThanOrEqual(Math.min(first.count, second.count));
  }
  w.assertClean();
});

test('crate page: no special "Uses SPARK" chip any more; a crate tagged spark shows the ordinary #spark tag link', async ({ page }) => {
  const crates = JSON.parse(readFileSync('src/generated/crates.json', 'utf8')) as { name: string; tags: string[] }[];
  const yes = crates.filter((c) => c.tags.includes('spark')).slice(0, 3);
  expect(yes.length, 'the index has crates tagged spark').toBeGreaterThan(0);
  for (const c of yes) {
    await page.goto(`${SUB}crates/${c.name}.html`);
    await expect(page.locator('[data-spark]')).toHaveCount(0);
    await expect(page.getByText('Uses SPARK')).toHaveCount(0);
    await expect(page.locator('a[href$="tags/spark.html"]').first()).toBeVisible();
  }
});

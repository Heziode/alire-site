// T5-show: the home showcase and the SPARK-declared / embedded / per-OS facets. Run against the LIVE index (the cron
// build): no literal count, no named crate, no assumed presence of a collection, tag or OS value (D-J14). Oracles are
// recomputed from the published JSON (dist/api/v1/facets.json, meta.json) and from the generated home facts.
import { test, expect, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { SUB, hydrated, watch } from './helpers';
import { createIndex } from '../../src/lib/search/grammar.ts';
import { deriveSearchDoc } from '../../src/lib/search/derive.ts';

type Facet = { value: string; count: number };
const api = <T,>(f: string) => JSON.parse(readFileSync(`dist/api/v1/${f}`, 'utf8')) as T;
const facets = api<{ total: number; is: Facet[]; os: Facet[] }>('facets.json');
const meta = api<{ index_commit: string }>('meta.json');
const home = JSON.parse(readFileSync('src/generated/home.json', 'utf8')) as {
  as_of: string;
  collections: { id: string; title: string; crates: { name: string }[] }[];
  recent: { name: string; version: string; date: string }[];
};
const flag = (v: string) => facets.is.find((f) => f.value === v)?.count ?? 0;
const num = (s: string) => Number(s.replace(/[^\d.]/g, ''));

test.describe('no JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('home: every figure is dated with the index commit; counts and the percentage match facets.json', async ({ page }) => {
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
    expect(num(await stats.locator('li').first().innerText())).toBe(facets.total);
    const pct = num(await stats.locator('[data-stat="spark-declared"] span').first().innerText());
    expect(Math.abs(pct - (100 * flag('spark')) / facets.total)).toBeLessThanOrEqual(0.05 + 1e-9);
    expect(await stats.locator('[data-stat="spark-declared"]').innerText()).toContain(`(${flag('spark').toLocaleString('en-US')})`);
    expect(num(await stats.locator('[data-stat="embedded"] span').first().innerText())).toBe(flag('embedded'));
    // "declared", never "proved"
    await expect(stats).toContainText('not a proof');
    await expect(stats).not.toContainText(/\bproved\b|\bverified\b/);
    // no undated claim: each data section carries the as-of date
    for (const id of ['facets', 'recent']) await expect(page.locator(`section[aria-labelledby="${id}"]`)).toContainText(home.as_of);
    w.assertClean();
  });

  test('home: zero framework JS, links resolve under the subpath', async ({ page }) => {
    await page.goto(SUB);
    expect(await page.locator('astro-island').count()).toBe(0);
    const hrefs = await page.locator('main a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
    expect(hrefs.length).toBeGreaterThan(0);
    for (const h of hrefs) expect(h.startsWith(SUB), h).toBe(true);
  });

  test('home: facet links match facets.json and lead to the search with exactly that many results (no JS list)', async ({ page }) => {
    await page.goto(SUB);
    const chips = page.getByTestId('home-facets').getByRole('link');
    const spark = chips.filter({ hasText: /^SPARK declared/ });
    await expect(spark).toHaveAttribute('href', './search.html?q=is%3Aspark-declared');
    expect(num(await spark.locator('span').innerText())).toBe(flag('spark'));
    const emb = chips.filter({ hasText: /^Embedded/ });
    await expect(emb).toHaveAttribute('href', './search.html?q=is%3Aembedded');
    expect(num(await emb.locator('span').innerText())).toBe(flag('embedded'));
    // one chip per OS facet value, in facet order, each with its count
    const osChips = chips.filter({ has: page.locator('span') }).filter({ hasNotText: /^(SPARK declared|Embedded)/ });
    await expect(osChips).toHaveCount(facets.os.length);
    for (const [i, o] of facets.os.entries()) {
      await expect(osChips.nth(i)).toHaveAttribute('href', `./search.html?q=${encodeURIComponent(`os:${o.value}`)}`);
      expect(num(await osChips.nth(i).locator('span').innerText())).toBe(o.count);
    }
  });

  test('home: recently updated lists dated releases, newest first, each linking to an existing crate page', async ({ page }) => {
    await page.goto(SUB);
    if (home.recent.length === 0) {
      // valid live state (no release with a real, post-migration date): an honest note, no list; the populated state is
      // covered on synthetic crates by tests/unit/home.test.mts (homeFacts)
      await expect(page.getByTestId('home-recent')).toHaveCount(0);
      await expect(page.getByTestId('home-recent-empty')).toBeVisible();
      return;
    }
    await expect(page.getByTestId('home-recent-empty')).toHaveCount(0);
    const items = page.getByTestId('home-recent').getByRole('listitem');
    await expect(items).toHaveCount(home.recent.length);
    const dates = await items.locator('time').evaluateAll((ts) => ts.map((t) => t.getAttribute('datetime')));
    expect(dates).toEqual([...dates].sort().reverse());
    for (const [i, r] of home.recent.entries()) {
      await expect(items.nth(i).locator('time')).toHaveText(r.date);
      await expect(items.nth(i).getByRole('link')).toHaveAttribute('href', `./crates/${r.name}.html`);
      expect(existsSync(`dist/crates/${r.name}.html`), r.name).toBe(true);
    }
  });

  test('home: collections come from the data file: each rendered crate exists, and the section is absent when none survives', async ({ page }) => {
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
  await page.goto(SUB);
  await expect(page.getByTestId('home-facets')).toMatchAriaSnapshot(`
    - list:
      - listitem:
        - link /SPARK declared \\d[\\d,]*/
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
        - time: /\\d{4}-\\d{2}-\\d{2}/
  `);
});

test('home: logo animates, and prefers-reduced-motion stops it (static ALR end state)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(SUB);
  const name = () => page.locator('.pli-L').evaluate((e) => getComputedStyle(e).animationName);
  expect(await name()).not.toBe('none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await name()).toBe('none');
});

test('home: keyboard walk reaches a stat link and Enter opens the search with exactly its count', async ({ page }) => {
  await page.goto(SUB);
  const link = page.locator('[data-stat="spark-declared"]');
  for (let i = 0; i < 40 && !(await link.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(link).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`${SUB}search.html?q=is%3Aspark-declared`);
  await hydrated(page);
  await expect(page.getByTestId('result-count')).toHaveText(`${flag('spark')} crate${flag('spark') === 1 ? '' : 's'}`);
});

const facetBtn = (page: Page, name: RegExp) => page.getByRole('region', { name: 'Filters' }).getByRole('button', { name });

// Live index: a facet value with no crate is omitted by computeFacets, so presence is read from facets.json, never assumed.
test('search (live index): SPARK declared and embedded facets follow facets.json (absent when no crate has the value) and the alias still filters', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'search.html');
  await hydrated(page);
  for (const [label, value] of [['SPARK declared', 'spark'], ['embedded', 'embedded']] as const) {
    const btn = facetBtn(page, new RegExp(`^${label} `));
    if (flag(value) === 0) await expect(btn).toHaveCount(0);
    else await expect(facetBtn(page, new RegExp(`^${label} ${flag(value)} crates$`))).toHaveCount(1);
  }
  if (flag('spark') > 0) {
    await facetBtn(page, /^SPARK declared /).click();
    await expect(page).toHaveURL(`${SUB}search.html?q=is%3Aspark`);
    await expect(facetBtn(page, /^SPARK declared /)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('result-count')).toHaveText(`${flag('spark')} crate${flag('spark') === 1 ? '' : 's'}`);
  }
  // the documented alias gives the same result set; a pressed value always renders (count 0 when nothing matches)
  await page.goto(SUB + 'search.html?q=is%3Aspark-declared');
  await hydrated(page);
  await expect(page.getByTestId('result-count')).toHaveText(`${flag('spark')} crate${flag('spark') === 1 ? '' : 's'}`);
  await expect(facetBtn(page, /^SPARK declared /)).toHaveAttribute('aria-pressed', 'true');
  w.assertClean();
});

// Synthetic index served in place of the live one: the unconditional click paths, with literal values (D-J14: fixtures only).
test('search (synthetic index): SPARK declared, embedded and OS facets carry exact counts and toggle exactly their terms', async ({ page }) => {
  const mk = (name: string, over: Record<string, unknown> = {}) => deriveSearchDoc({
    name, version: '1.0.0', description: `${name} crate`, tags: [], maintainers_logins: [], dependencies: [], variant: 'source',
    executables: [], external: false, versions: [{ prerelease: false, added_on: null, origin: null }], ...over,
  } as never);
  const docs = [
    mk('aa', { tags: ['spark', 'embedded'], os_available: ['linux', 'windows'] }),
    mk('bb', { tags: ['spark'], os_available: ['linux'] }),
    mk('cc', { tags: ['embedded'] }),
    mk('dd'),
  ];
  const body = JSON.stringify(createIndex(docs)) + '\n';
  await page.route('**/api/v1/search-minisearch.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body }));
  await page.goto(SUB + 'search.html');
  await hydrated(page);
  await expect(page.getByTestId('result-count')).toHaveText('4 crates');
  await expect(facetBtn(page, /^SPARK declared 2 crates$/)).toBeVisible();
  await expect(facetBtn(page, /^embedded 2 crates$/)).toBeVisible();
  const osBtn = (re: RegExp) => page.getByRole('region', { name: 'Filters' }).locator('div:has(> h3:text-is("OS (declared)"))').getByRole('button', { name: re });
  await expect(osBtn(/^linux 2 crates$/)).toBeVisible();
  await expect(osBtn(/^windows 1 crates?$/)).toBeVisible();
  await facetBtn(page, /^SPARK declared /).click();
  await expect(page).toHaveURL(`${SUB}search.html?q=is%3Aspark`);
  await expect(page.getByTestId('result-count')).toHaveText('2 crates');
  await expect(facetBtn(page, /^SPARK declared /)).toHaveAttribute('aria-pressed', 'true');
  await osBtn(/^windows /).click();
  await expect(page).toHaveURL(`${SUB}search.html?q=is%3Aspark+os%3Awindows`);
  await expect(page.getByTestId('result-count')).toHaveText('1 crate');
  await facetBtn(page, /^SPARK declared /).click(); // toggles off
  await expect(page).toHaveURL(`${SUB}search.html?q=os%3Awindows`);
  // the alias is the same facet: pressed, and toggling removes it
  await page.goto(SUB + 'search.html?q=is%3Aspark-declared+is%3Aembedded');
  await hydrated(page);
  await expect(page.getByTestId('result-count')).toHaveText('1 crate');
  await expect(facetBtn(page, /^SPARK declared /)).toHaveAttribute('aria-pressed', 'true');
  await facetBtn(page, /^SPARK declared /).click();
  await expect(page).toHaveURL(`${SUB}search.html?q=is%3Aembedded`);
  await expect(page.getByTestId('result-count')).toHaveText('2 crates');
});

test('search: the OS facet group lists every os value of facets.json with its count; clicking one filters to exactly that many', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'search.html');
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
  await expect(page).toHaveURL(`${SUB}search.html?q=${encodeURIComponent(`os:${first.value}`)}`);
  await expect(page.getByTestId('result-count')).toHaveText(`${first.count} crate${first.count === 1 ? '' : 's'}`);
  // shared link with two os: terms: all must match, so never more than either alone
  if (facets.os.length > 1) {
    const second = facets.os[1]!;
    await page.goto(`${SUB}search.html?q=${encodeURIComponent(`os:${first.value} os:${second.value}`)}`);
    await hydrated(page);
    const n = num(await page.getByTestId('result-count').innerText());
    expect(n).toBeLessThanOrEqual(Math.min(first.count, second.count));
  }
  w.assertClean();
});

test('crate page: the SPARK (declared) chip links to is:spark-declared; crates that do not declare SPARK have no chip', async ({ page }) => {
  const crates = JSON.parse(readFileSync('src/generated/crates.json', 'utf8')) as { name: string; uses_spark_declared: boolean }[];
  const yes = crates.filter((c) => c.uses_spark_declared).slice(0, 3);
  const no = crates.filter((c) => !c.uses_spark_declared).slice(0, 2);
  expect(yes.length + no.length, 'the index has crates to sample').toBeGreaterThan(0);
  for (const c of yes) {
    await page.goto(`${SUB}crates/${c.name}.html`);
    const chip = page.locator('[data-spark]');
    await expect(chip).toHaveText('Uses SPARK (declared)');
    await expect(chip).toHaveAttribute('href', '../search.html?q=is%3Aspark-declared');
  }
  for (const c of no) {
    await page.goto(`${SUB}crates/${c.name}.html`);
    await expect(page.locator('[data-spark]')).toHaveCount(0);
  }
});

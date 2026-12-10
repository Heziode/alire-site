// T5-show: the home data component (src/components/home/HomeData.astro, what src/pages/index.astro renders) rendered
// from SYNTHETIC facts through the Astro container API (tests/support/render-astro.mts), then loaded in the browser with
// page.setContent for role queries and aria snapshots. The built home only shows whatever the live index holds (the recent
// list or the collections may be empty on a given day), so the populated AND the empty states of every section are
// rendered here independently of live data. Literal values are fine: they are fixtures (D-J14).
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import type { HomeFacts } from '../../scripts/lib/home.mts';
import { astroRenderer, type AstroRenderer } from '../support/render-astro.mts';

let renderer: AstroRenderer;
test.beforeAll(async () => { renderer = await astroRenderer(); });
test.afterAll(async () => { await renderer?.close(); });

const COMMIT = 'abcdef0123456789abcdef0123456789abcdef01';
const POPULATED: HomeFacts = {
  schema_version: '1.0',
  index_commit: COMMIT,
  as_of: '2026-03-05',
  crates: 1234,
  releases: 5678,
  spark: 56,
  spark_pct: 4.5,
  embedded: 789,
  spark_embedded: 12,
  os: [{ value: 'linux', count: 3 }, { value: 'windows', count: 2 }, { value: 'openbsd', count: 1 }, { value: 'solaris', count: 1 }],
  recent: [
    { name: 'zeta', version: '2.0.0', date: '2026-03-04' },
    { name: 'alpha', version: '1.0.0-rc1', date: '2025-12-31' },
  ],
  collections: [
    { id: 'tools', title: 'Tooling', description: 'Build helpers', crates: [{ name: 'alpha', description: 'An alpha crate' }, { name: 'beta', description: null }] },
    { id: 'net', title: 'Networking', description: '', crates: [{ name: 'gamma', description: 'Contact jo@acme.org' }] }, // not a reserved example domain: the detector must hide it
  ],
};
const EMPTY: HomeFacts = {
  ...POPULATED, crates: 0, releases: 0, spark: 0, spark_pct: 0, embedded: 0, spark_embedded: 0, os: [], recent: [], collections: [],
};

/** Renders the component as the site root page ('/', so hrefs are './...') and loads it in the browser. */
async function show(page: Page, home: HomeFacts): Promise<string> {
  const html = await renderer.render('/src/components/home/HomeData.astro', { home }, 'http://127.0.0.1/');
  await page.setContent(`<!doctype html><html lang="en"><head><title>home</title></head><body><main>${html}</main></body></html>`);
  return html;
}

test('home render (synthetic, populated): stats tiles print the given figures, dated with the given commit', async ({ page }) => {
  await show(page, POPULATED);
  const stats = page.getByRole('region', { name: 'Index statistics' });
  await expect(stats.getByRole('listitem')).toHaveText([
    '1.2K+crates →', '5.7K+releases →', '4.5%of crates tagged #spark (56) →', '789Embedded crates →', '12SPARK + Embedded crates →',
  ]);
  // the rounded figure keeps its exact value in the tooltip (StatsDisplay.vue:22-29 rule, src/lib/format.ts)
  await expect(stats.locator('li').first().locator('span').first()).toHaveAttribute('title', '1,234 crates');
  await expect(stats.locator('li').nth(1).locator('span').first()).toHaveAttribute('title', '5,678 releases');
  await expect(stats.getByRole('link')).toHaveCount(5); // every tile is a link (owner decision 3)
  await expect(stats.locator('[data-stat="crates"]')).toHaveAttribute('href', './crates.html');
  await expect(stats.locator('[data-stat="releases"]')).toHaveAttribute('href', './crates.html?q=sort%3Anew');
  await expect(stats.locator('[data-stat="spark"]')).toHaveAttribute('href', './crates.html?q=%23spark');
  await expect(stats.locator('[data-stat="embedded"]')).toHaveAttribute('href', './crates.html?q=is%3Aembedded');
  await expect(stats.locator('[data-stat="spark-embedded"]')).toHaveAttribute('href', './crates.html?q=%23spark%20%23embedded');
  await expect(stats.locator('time')).toHaveAttribute('datetime', '2026-03-05');
  await expect(stats.locator('time')).toHaveAttribute('title', '2026-03-05 (UTC date)');
  await expect(stats.getByTestId('home-as-of')).toContainText('As of 2026-03-05 (index commit abcdef0)');
  await expect(stats).toContainText('not a proof');
});

test('home render (synthetic, populated): facet chips, one per OS in the given order, link to the search with their count', async ({ page }) => {
  await show(page, POPULATED);
  const chips = page.getByTestId('home-facets');
  await expect(chips).toMatchAriaSnapshot(`
    - list:
      - listitem:
        - link "#spark 56"
      - listitem:
        - link "Embedded 789"
      - listitem:
        - link "Linux 3"
      - listitem:
        - link "Windows 2"
      - listitem:
        - link "OpenBSD 1"
      - listitem:
        - link "solaris 1"
  `);
  await expect(chips.getByRole('link')).toHaveCount(6); // an OS without a label (solaris) shows its manifest value
  const hrefs = await chips.getByRole('link').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  expect(hrefs).toEqual([
    './crates.html?q=%23spark', './crates.html?q=is%3Aembedded',
    './crates.html?q=os%3Alinux', './crates.html?q=os%3Awindows', './crates.html?q=os%3Aopenbsd', './crates.html?q=os%3Asolaris',
  ]);
  await expect(page.getByRole('region', { name: 'Search by facet' })).toContainText('As of 2026-03-05.');
});

test('home render (synthetic, populated): recently updated is a list of dated links, in the given order, no empty note', async ({ page }) => {
  await show(page, POPULATED);
  const section = page.getByRole('region', { name: 'Recently updated' });
  await expect(section.getByRole('heading', { level: 2, name: 'Recently updated' })).toBeVisible();
  await expect(section.getByTestId('home-recent-empty')).toHaveCount(0);
  await expect(section.getByTestId('home-recent')).toMatchAriaSnapshot(`
    - list:
      - listitem:
        - link "zeta 2.0.0"
        - time: 2026-03-04
      - listitem:
        - link "alpha 1.0.0-rc1"
        - time: 2025-12-31
  `);
  const items = section.getByRole('listitem');
  await expect(items).toHaveCount(2);
  for (const [i, [name, date]] of [['zeta', '2026-03-04'], ['alpha', '2025-12-31']].entries()) {
    await expect(items.nth(i).getByRole('link')).toHaveAttribute('href', `./crates/${name}.html`);
    await expect(items.nth(i).locator('time')).toHaveAttribute('datetime', date);
    await expect(items.nth(i).locator('time')).toHaveText(date);
    await expect(items.nth(i).locator('time')).toHaveAttribute('title', `${date} (UTC date)`);
  }
  await expect(section).toContainText('as of 2026-03-05.');
});

test('home render (synthetic, populated): collections are labelled regions with a level-3 heading and crate links; addresses stay obfuscated', async ({ page }) => {
  const html = await show(page, POPULATED);
  const section = page.getByRole('region', { name: 'Collections' });
  await expect(section).toBeVisible();
  await expect(section.getByRole('heading', { level: 2, name: 'Collections' })).toBeVisible();
  const tools = section.getByRole('region', { name: 'Tooling' });
  await expect(tools).toMatchAriaSnapshot(`
    - heading "Tooling" [level=3]
    - paragraph: Build helpers
    - list:
      - listitem:
        - link "alpha"
      - listitem:
        - link "beta"
  `);
  await expect(tools.getByRole('listitem').first()).toContainText('An alpha crate');
  expect(await tools.getByRole('link').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(['./crates/alpha.html', './crates/beta.html']);
  const net = section.getByRole('region', { name: 'Networking' });
  await expect(net.getByRole('heading', { level: 3 })).toHaveText('Networking');
  await expect(net.getByRole('paragraph')).toHaveCount(0); // empty description: no paragraph
  await expect(net.getByRole('link')).toHaveAttribute('href', './crates/gamma.html');
  expect(html).not.toContain('jo@acme.org');
  await expect(net.locator('[data-email-obf]')).toHaveCount(1);
  await expect(section.locator('[data-collection]')).toHaveCount(2);
});

test('home render (synthetic, empty): honest "no date" note, no recent list, no collections section, only the two flag chips, zeros printed', async ({ page }) => {
  await show(page, EMPTY);
  const recent = page.getByRole('region', { name: 'Recently updated' });
  await expect(recent.getByTestId('home-recent-empty')).toHaveText('No release with a known date yet.');
  await expect(recent.getByRole('list')).toHaveCount(0);
  await expect(page.getByTestId('home-collections')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Collections' })).toHaveCount(0);
  await expect(page.getByTestId('home-facets')).toMatchAriaSnapshot(`
    - list:
      - listitem:
        - link "#spark 0"
      - listitem:
        - link "Embedded 0"
  `);
  await expect(page.getByTestId('home-facets').getByRole('link')).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'Index statistics' }).getByRole('listitem')).toHaveText([
    '0crates →', '0releases →', '0.0%of crates tagged #spark (0) →', '0Embedded crates →', '0SPARK + Embedded crates →',
  ]);
  await expect(page.getByTestId('home-as-of')).toContainText('As of 2026-03-05 (index commit abcdef0)');
  // no empty block: every list has an item, every heading has a non-empty section after it, no <time> without a date
  expect(await page.locator('ul, ol').evaluateAll((ls) => ls.filter((l) => l.children.length === 0).length)).toBe(0);
  expect(await page.getByRole('heading').evaluateAll((hs) => hs.filter((h) => !(h.textContent ?? '').trim()).length)).toBe(0);
  await expect(page.getByRole('region', { name: 'Recently updated' }).locator('li time')).toHaveCount(0);
});

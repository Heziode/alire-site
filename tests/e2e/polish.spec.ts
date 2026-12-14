import { manifest, homeHas, themeWordmark } from './theme';
// L5 polish on the FIXTURE site (data step with the fixture fetcher, zero network): breadcrumbs, date tooltips, "Copy as Markdown".
// No literal count or live crate is named (D-J14): the crates come from the fixture's own generated data and README scenarios.
// One test also reads the production build (dist/readme-md): it is tolerant of the live index publishing no raw copy.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import AxeBuilder from '@axe-core/playwright';
import { FIX, onSite, watch } from './helpers';
import { FIXTURE_ADDRESS } from '../fixtures/readme/docs.mts';
import { emailHits } from '../support/emails.mts';

const gen = (f: string) => JSON.parse(readFileSync(`.fixture-build/src/generated/${f}`, 'utf8'));
const status = gen('readme-status.json') as { fixture_scenarios: Record<string, string>; crates: Record<string, { commit: string | null }> };
const crates = gen('crates.json') as { name: string; versions: { version: string }[] }[];
const byLabel = (label: string): string => {
  const hit = Object.entries(status.fixture_scenarios).find(([, l]) => l === label)?.[0];
  if (!hit) throw new Error(`no fixture crate for the README scenario "${label}"`);
  return hit;
};
const benign = byLabel('benign');
const textOnly = byLabel('text_only');
const latest = (c: string) => crates.find((x) => x.name === c)!.versions[0]!.version;
const crateUrl = (c: string) => `${FIX}crates/${c}.html`;
const releaseUrl = (c: string) => `${FIX}crates/${c}/${latest(c)}.html`;

// ---- P1 breadcrumbs ----
test('P1 crate page: Breadcrumb nav = Crates (link to the browse page, same as the header) / crate (current page); no structured data', async ({ page }) => {
  await page.goto(crateUrl(benign));
  const nav = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(nav).toHaveCount(1);
  await expect(nav).toMatchAriaSnapshot(`
    - list:
      - listitem:
        - link "Crates"
      - listitem: /${benign}$/
  `);
  await expect(nav.getByRole('listitem').last()).toHaveText(benign);
  const href = await nav.getByRole('link', { name: 'Crates' }).getAttribute('href');
  expect(href).toBe('../crates.html');
  expect(await page.getByRole('banner').getByRole('link', { name: 'Crates' }).first().getAttribute('href')).toBe(href);
  await expect(nav.locator('[aria-current="page"]')).toHaveText(benign);
  expect(await page.locator('script[type="application/ld+json"]').count()).toBe(0);
});

test('P1 release page: Crates / crate / version, the crate link is the crate page, the version is the current page', async ({ page }) => {
  await page.goto(releaseUrl(benign));
  const nav = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(nav.getByRole('listitem')).toHaveText(['Crates', benign, latest(benign)]);
  expect(await nav.getByRole('link').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(['../../crates.html', `../../crates/${benign}.html`]);
  await expect(nav.locator('[aria-current="page"]')).toHaveText(latest(benign));
  const h1 = page.getByRole('heading', { level: 1 });
  await expect(h1).toContainText(benign);
  await expect(h1).toContainText(latest(benign));
});

test('P1 removed-crate page: same breadcrumb shape', async ({ page }) => {
  await page.goto(FIX + 'crates/fixture_removed_crate.html');
  const nav = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(nav.getByRole('listitem')).toHaveText(['Crates', 'fixture_removed_crate']);
  await expect(nav.getByRole('link', { name: 'Crates' })).toHaveAttribute('href', '../crates.html');
});

// ---- P2 date tooltips ----
const TITLE = /^(\d{4}-\d{2}-\d{2}) (?:\d{2}:\d{2}:\d{2} UTC|\(UTC date\))$/;
async function assertTimes(page: Page, url: string): Promise<number> {
  await page.goto(url);
  // status.html's build times (data-volatile, D-J45) keep the ISO instant as title: checked by the build-time test below
  const rows = await page.locator('main time:not([data-volatile])').evaluateAll((ts) => ts.map((t) => ({ dt: t.getAttribute('datetime'), title: t.getAttribute('title'), text: t.textContent })));
  for (const r of rows) {
    expect(r.title, `title of <time datetime=${r.dt}>${r.text}`).toMatch(TITLE);
    expect(r.title!.slice(0, 10), `title agrees with datetime ${r.dt}`).toBe(r.dt!.slice(0, 10));
  }
  return rows.length;
}
for (const [label, path] of [
  ['home', ''], ['crate builds page', `crates/${benign}/builds.html`], ['release page', `crates/${benign}/${latest(benign)}.html`], ['status', 'status.html'],
  ['removed crate', 'crates/fixture_removed_crate.html'],
] as const) {
  test(`P2 ${label}: every <time> in the content carries an absolute UTC title consistent with its datetime`, async ({ page }) => {
    const n = await assertTimes(page, FIX + path);
    expect(n).toBeGreaterThan(0);
  });
}

test('P2 build time (status.html since D-J45): the relative text keeps the absolute instant as its title (site.js)', async ({ page }) => {
  await page.goto(`${FIX}status.html`);
  const t = page.locator('section[data-freshness] time[data-volatile="built"]');
  await expect(t).toHaveAttribute('title', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  expect(await t.getAttribute('title')).toBe(await t.getAttribute('datetime'));
});

// ---- P5 Copy as Markdown ----
const CLIP = ['clipboard-read', 'clipboard-write'] as const;
const rawHrefOf = (page: Page) => page.locator('[data-copy-md]').getAttribute('data-copy-md');

test('P5 benign README: button after JS, click copies the RAW markdown (not HTML), address masked, success announced, keyboard operable', async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: [...CLIP] });
  const page = await ctx.newPage();
  const w = watch(page, FIX);
  await page.goto(crateUrl(benign));
  expect(await page.locator('astro-island').count()).toBe(0);
  const btn = page.getByRole('button', { name: 'Copy as Markdown' });
  await expect(btn).toBeVisible();
  const href = (await rawHrefOf(page))!;
  expect(href).toBe(`../readme-md/${benign}/${status.crates[benign]!.commit}.md`);
  await btn.focus();
  await page.keyboard.press('Enter');
  const status_ = page.locator('[data-copy-md-status]');
  await expect(status_).toHaveText('Copied the README as Markdown.');
  expect(await status_.getAttribute('aria-live')).toBe('polite');
  expect(await status_.getAttribute('role')).toBe('status');
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  const served = await (await page.request.get(new URL(href, crateUrl(benign)).href)).text();
  expect(clip).toBe(served);
  expect(clip).toContain('# Fixture Project'); // markdown source, not rendered HTML
  expect(clip).not.toMatch(/<h1|<p>|<table/);
  expect(clip).not.toContain('acme-widgets');
  expect(clip).toContain('[email hidden]');
  // the README's own forge image is answered by readme.spec.ts; nothing else may leave the site
  expect(w.problems.filter((p) => !/^escaped request: GET https:\/\/github\.com\//.test(p)), w.problems.join('\n')).toEqual([]);
  await ctx.close();
});

test('P2 home: the as-of dates in the facets and recent sections are <time> with a UTC title', async ({ page }) => {
  test.skip(!homeHas('facets'), 'theme: facets not in layout.home.sections');
  await page.goto(FIX);
  for (const id of ['facets', 'recent']) {
    const t = page.locator(`section[aria-labelledby="${id}"] p time`);
    await expect(t).toHaveCount(1);
    await expect(t).toHaveAttribute('title', TITLE);
  }
});

test('P5 raw copies never carry a non-reserved address, and exist only for markdown READMEs', async ({ page }) => {
  const idx = gen('readme-md.json') as Record<string, string[]>;
  expect(Object.keys(idx).length).toBeGreaterThan(0);
  expect(Object.hasOwn(idx, textOnly)).toBe(false);
  let checked = 0;
  for (const [crate, commits] of Object.entries(idx)) {
    for (const commit of commits) {
      const res = await page.request.get(`${FIX}readme-md/${crate}/${commit}.md`);
      expect(res.status(), `${crate}/${commit}`).toBe(200);
      const body = await res.text();
      expect(emailHits(body), `${crate}/${commit}`).toEqual([]);
      expect(body).not.toContain(FIXTURE_ADDRESS);
      checked++;
    }
  }
  expect(checked).toBeGreaterThan(0);
});

test('P5 README with an address split by inline HTML: rendered, but no raw copy, no index entry, no button', async ({ page }) => {
  const c = byLabel('split_address');
  const idx = gen('readme-md.json') as Record<string, string[]>;
  expect(Object.hasOwn(idx, c)).toBe(false);
  const commit = status.crates[c]!.commit!;
  expect((await page.request.get(`${FIX}readme-md/${c}/${commit}.md`)).status()).toBe(404);
  await page.goto(crateUrl(c));
  await expect(page.locator('[data-readme]')).toHaveCount(1);
  await expect(page.locator('[data-copy-md]')).toHaveCount(0);
  expect(emailHits(await page.content())).toEqual([]);
});

// Scans every raw copy under <dir>/readme-md with the dist email detector; returns how many files it read.
// build-data removes public/readme-md and recreates it only when at least one copy passes, so a missing directory is
// an empty set (0 files), not an error.
function scanRawCopies(dir: string): number {
  const root = `${dir}/readme-md`;
  if (!existsSync(root)) return 0;
  let n = 0;
  for (const crate of readdirSync(root)) for (const f of readdirSync(`${root}/${crate}`)) {
    expect(emailHits(readFileSync(`${root}/${crate}/${f}`, 'utf8')), `${dir}/${crate}/${f}`).toEqual([]);
    n++;
  }
  return n;
}

test('P5 gate (fixture build): every published raw copy, scanned with the dist email detector, is clean; the fixture publishes at least one', () => {
  expect(scanRawCopies('.fixture-build/dist')).toBeGreaterThan(0);
});

test('P5 gate (production build): every published raw copy, if any, is clean; the live index may publish none (D-J14)', () => {
  scanRawCopies('dist');
});

test('P5 text-only README: no button', async ({ page }) => {
  await page.goto(crateUrl(textOnly));
  await expect(page.locator('[data-copy-md]')).toHaveCount(0);
});

test('P5 without JavaScript the button stays hidden (progressive enhancement)', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto(crateUrl(benign));
  await expect(page.locator('[data-copy-md]')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Copy as Markdown' })).toHaveCount(0);
  await ctx.close();
});

test('P5 failure: a failed fetch is announced, nothing is copied', async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: [...CLIP] });
  const page = await ctx.newPage();
  await page.goto(crateUrl(benign));
  await page.evaluate(() => navigator.clipboard.writeText('untouched'));
  await page.route(onSite(FIX, /\/readme-md\//), (r) => r.fulfill({ status: 404, body: 'gone' }));
  await page.getByRole('button', { name: 'Copy as Markdown' }).click();
  await expect(page.locator('[data-copy-md-status]')).toHaveText('Could not copy the README.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('untouched');
  await ctx.close();
});

test('P5 release page of the same commit: no README there any more (owner feedback #8), so no button; axe is clean in light and dark', async ({ browser }) => {
  for (const scheme of ['light', 'dark'] as const) {
    const ctx = await browser.newContext({ permissions: [...CLIP], colorScheme: scheme });
    const page = await ctx.newPage();
    await page.goto(releaseUrl(benign));
    await expect(page.getByRole('button', { name: 'Copy as Markdown' })).toHaveCount(0);
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), scheme).toEqual([]);
    await ctx.close();
  }
});

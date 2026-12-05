// Static tag pages /tags/<tag>.html (D-J18). Nothing here pins the live index: the tag list, counts and the sample tag
// come from the build's own api/v1/facets.json.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync, readdirSync } from 'node:fs';
import { SUB, ROOT, watch } from './helpers';

type Facet = { value: string; count: number };
const facets = (JSON.parse(readFileSync('dist/api/v1/facets.json', 'utf8')) as { tags: Facet[] }).tags;
const sample = facets.reduce((a, b) => (b.count > a.count ? b : a)); // most populated tag: a real multi-crate list
const AXE = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test('dist holds exactly one page per facet tag, each listing exactly the facet count', () => {
  const files = readdirSync('dist/tags').filter((f) => f !== 'index.html').sort();
  expect(files).toEqual(facets.map((f) => `${f.value}.html`).sort());
  for (const f of facets) {
    const html = readFileSync(`dist/tags/${f.value}.html`, 'utf8');
    expect(html.match(/<li class="py-2">/g)?.length, f.value).toBe(f.count);
    expect(html, f.value).toContain(`<title>Crates tagged #${f.value} — Alire</title>`);
  }
});

test.describe('no JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('tag page lists its crates, count, title and the refine link', async ({ page }) => {
    const w = watch(page, SUB);
    await page.goto(`${SUB}tags/${sample.value}.html`);
    await expect(page).toHaveTitle(`Crates tagged #${sample.value} — Alire`);
    await expect(page.getByTestId('tag-crates').getByRole('listitem')).toHaveCount(sample.count);
    await expect(page.getByTestId('tag-count')).toContainText(`${sample.count} crates`);
    const names = await page.getByTestId('tag-crates').locator('li > a').allInnerTexts();
    expect(names).toEqual([...names].sort());
    await expect(page.getByRole('link', { name: 'Refine this search' })).toHaveAttribute('href', `../search.html?q=%23${sample.value}`);
    // a crate link leads to its crate page
    await page.getByTestId('tag-crates').locator('li > a').first().click();
    await expect(page).toHaveURL(`${SUB}crates/${names[0]}.html`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(names[0]!);
    w.assertClean();
  });

  test('tags.html links every tag to its page; the search no-JS notice links to the tag pages', async ({ page }) => {
    const w = watch(page, SUB);
    await page.goto(`${SUB}tags.html`);
    const links = page.getByTestId('tag-list').getByRole('link');
    await expect(links).toHaveCount(facets.length);
    await expect(links.first()).toHaveAttribute('href', /^\.\/tags\/[a-z0-9-]+\.html$/);
    await page.getByTestId('tag-list').getByRole('link', { name: new RegExp(`^#${sample.value} \\d+$`) }).click();
    await expect(page).toHaveURL(`${SUB}tags/${sample.value}.html`);
    await page.goto(`${SUB}search.html`);
    await page.getByRole('link', { name: 'tag pages' }).click();
    await expect(page).toHaveURL(`${SUB}tags.html`);
    w.assertClean();
  });
});

test('tag page: structural aria snapshot (no counts)', async ({ page }) => {
  await page.goto(`${SUB}tags/${sample.value}.html`);
  await expect(page.getByRole('main')).toMatchAriaSnapshot(`
    - paragraph:
      - link "All tags"
    - heading /^Crates tagged .[a-z0-9-]+$/ [level=1]
    - paragraph:
      - text: /\\d+ crates ·/
      - link "Refine this search"
    - list:
      - listitem:
        - link /.+/
  `);
});

test('tag page: the refine link is reachable with Tab and opens the search for #tag', async ({ page }) => {
  await page.goto(`${SUB}tags/${sample.value}.html`);
  const refine = page.getByRole('link', { name: 'Refine this search' });
  for (let i = 0; i < 30 && !(await refine.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(refine).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`${SUB}search.html?q=%23${sample.value}`);
});

test('mounted at the root and under the subpath, every internal link of a tag page resolves', async ({ page }) => {
  for (const base of [SUB, ROOT]) {
    const w = watch(page, base);
    await page.goto(`${base}tags/${sample.value}.html`);
    const hrefs = await page.locator('main a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
    expect(hrefs.length).toBeGreaterThan(sample.count);
    for (const h of hrefs.filter((h) => !h.includes('?'))) expect(h.startsWith(base), h).toBe(true);
    const res = await page.request.get(hrefs.find((h) => h.includes('/crates/'))!);
    expect(res.status()).toBe(200);
    w.assertClean();
  }
});

const themes: { name: string; scheme: 'light' | 'dark'; expected: string; init?: (p: Page) => Promise<void> }[] = [
  { name: 'light', scheme: 'light', expected: 'light' },
  { name: 'dark', scheme: 'light', expected: 'dark', init: (p) => p.addInitScript(() => localStorage.setItem('alire-theme', 'dark')) },
];
for (const th of themes) {
  test.describe(`axe ${th.name}`, () => {
    test.use({ colorScheme: th.scheme });
    for (const path of ['tags.html', `tags/${sample.value}.html`]) {
      test(path.replace(sample.value, '<top tag>'), async ({ page }) => {
        const w = watch(page, SUB);
        if (th.init) await th.init(page);
        await page.goto(SUB + path, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-theme', th.expected);
        const res = await new AxeBuilder({ page }).withTags(AXE).analyze();
        const summary = res.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' ;; ')}`);
        expect(summary, summary.join('\n')).toEqual([]);
        w.assertClean();
      });
    }
  });
}

test('crate page tag chips resolve to existing dist/tags files (structural)', () => {
  const pages = ['crates/hal.html', 'crates/gnatcoll.html'];
  let seen = 0;
  for (const p of pages) {
    const html = readFileSync(`dist/${p}`, 'utf8');
    for (const m of html.matchAll(/<a [^>]*class="tag-chip[^"]*"[^>]*href="([^"]+)"|<a [^>]*href="([^"]+)"[^>]*class="tag-chip[^"]*"/g)) {
      const href = m[1] ?? m[2]!;
      if (!href.includes('tags/')) continue; // @login chips link to the search
      const file = href.replace(/^\.\.\//, '');
      expect(readdirSync('dist/tags'), `${p} -> ${href}`).toContain(file.replace(/^tags\//, ''));
      seen++;
    }
  }
  expect(seen).toBeGreaterThan(0);
});

// Static tag pages /tags/<tag>.html (D-J18). Nothing here pins the live index: the tag list, counts and the sample tag
// come from the build's own api/v1/facets.json.
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import AxeBuilder from '@axe-core/playwright';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { refineHref, tagSlug } from '../../src/lib/tags';
import { hasEmail } from '../../scripts/lib/diff-view.mts';
import { decodeEntities, emailHits } from '../support/emails.mts';
import { SUB, ROOT, watch } from './helpers';

type Facet = { value: string; count: number };
const facets = (JSON.parse(readFileSync('dist/api/v1/facets.json', 'utf8')) as { tags: Facet[] }).tags;
const paged = facets.filter((f) => tagSlug(f.value) !== null);
// precondition (not a pinned value): the index has at least one tag with a page; fail loudly rather than with a reduce error
if (paged.length === 0) throw new Error('dist/api/v1/facets.json has no URL-safe tag: nothing to sample (npm run build first?)');
const sample = paged.reduce((a, b) => (b.count > a.count ? b : a)); // most populated tag (may still hold a single crate)
const crateWord = (n: number) => (n === 1 ? '1 crate' : `${n} crates`);
const AXE = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test('dette/008: tags are normalized once (trim + lowercase), so facets, tag pages and slugs share one key', () => {
  expect(new Set(facets.map((f) => f.value)).size, 'one facet entry per tag').toBe(facets.length);
  for (const f of facets) {
    expect(f.value, JSON.stringify(f.value)).toBe(f.value.trim().toLowerCase());
    const s = tagSlug(f.value);
    expect(s === null || s === f.value, `${JSON.stringify(f.value)}: its slug is the facet value itself, or it has none`).toBe(true);
  }
});

test('dist holds exactly one page per eligible facet tag, each listing exactly the facet count', () => {
  const eligible = facets.filter((f) => tagSlug(f.value) !== null);
  const files = readdirSync('dist/tags').filter((f) => f !== 'index.html').sort();
  expect(files).toEqual(eligible.map((f) => `${f.value}.html`).sort());
  for (const f of eligible) {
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
    await expect(page.getByTestId('tag-count')).toContainText(`${crateWord(sample.count)} ·`);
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
    const links = page.getByTestId('tag-list').getByRole('listitem');
    await expect(links).toHaveCount(facets.length);
    await expect(page.getByTestId('tag-list').getByRole('link').first()).toHaveAttribute('href', /^\.\/tags\/[a-z0-9-]+\.html$/);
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
      - text: /\\d+ crates? ·/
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

test('crate page tag chips: a page link when dist has the page, else a search link; an address-bearing tag is a masked non-link', () => {
  const withTags = (JSON.parse(readFileSync('src/generated/crates.json', 'utf8')) as { name: string; tags: string[] }[]).filter((c) => c.tags.length > 0);
  expect(withTags.length, 'the index has crates with tags').toBeGreaterThan(0);
  const files = new Set(readdirSync('dist/tags'));
  const pageOf = (t: string) => { const s = tagSlug(t); return s !== null && files.has(`${s}.html`) ? `../tags/${s}.html` : null; };
  // The first few crates, plus the first crate showing each chip kind this index happens to hold (chosen at run time;
  // no kind is required except a paged one, which exists since `sample` has a page).
  const picked = new Set([
    ...withTags.slice(0, 5),
    withTags.find((c) => c.tags.some((t) => !hasEmail(t) && pageOf(t) !== null)),
    withTags.find((c) => c.tags.some((t) => !hasEmail(t) && pageOf(t) === null)),
    withTags.find((c) => c.tags.some(hasEmail)),
  ].filter((c) => c !== undefined));
  let pageChips = 0;
  for (const c of picked) {
    const html = readFileSync(`dist/crates/${c.name}.html`, 'utf8');
    const ul = /<dt class="text-muted-foreground">Tags<\/dt>\s*<dd><ul[^>]*>(.*?)<\/ul><\/dd>/s.exec(html)?.[1] ?? '';
    const chips = [...ul.matchAll(/<li>(.*?)<\/li>/gs)].map((m) => m[1]!);
    expect(chips.length, `${c.name}: one chip per tag, links and masked spans alike`).toBe(c.tags.length);
    c.tags.forEach((t, i) => {
      const chip = chips[i]!;
      if (hasEmail(t)) {
        expect(chip, `${c.name}: address-bearing tag is a non-link span`).toMatch(/^<span class="tag-chip[^"]*">[^<]*<button[^>]*data-email-obf="[^"]+"/);
        expect(chip, c.name).not.toContain('href=');
        expect(emailHits(chip), `${c.name}: no plaintext address`).toEqual([]);
        return;
      }
      const raw = /^<a class="tag-chip[^"]*" href="([^"]+)">#/.exec(chip)?.[1];
      const href = raw === undefined ? undefined : decodeEntities(raw); // attribute escaping, if any
      const page = pageOf(t);
      expect(href, `${c.name} #${t}`).toBe(page ?? refineHref('../', t));
      if (page) pageChips++;
    });
  }
  expect(pageChips, 'the crate carrying a paged tag was sampled').toBeGreaterThan(0);
});

test('a tag without a page (not URL-safe or reserved) is not in dist/tags and keeps a search link or none on /tags.html', () => {
  const skipped = facets.filter((f) => tagSlug(f.value) === null);
  const html = readFileSync('dist/tags.html', 'utf8');
  for (const f of skipped) {
    expect(existsSync(`dist/tags/${f.value}.html`), f.value).toBe(false);
    expect(html, f.value).not.toContain(`href="./tags/${f.value}.html"`);
  }
  // with none in the live index the rule is covered by tests/unit/tags.test.mts (synthetic tags)
});

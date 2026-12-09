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
const LETTER = '[data-group="letter"]';
// accessible name of a tag link: label + screen-reader count ("spark, 58 crates")
const nameOf = (f: Facet) => new RegExp(`^${f.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} ?, ${f.count} crates?$`);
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

  test('tags.html lists every tag once under its letter, each linked to its page; the search no-JS notice links to the tag pages', async ({ page }) => {
    const w = watch(page, SUB);
    await page.goto(`${SUB}tags.html`);
    // page complete without JS: the filter box stays hidden, every tag is in a letter section, rare tags sit in (closed) <details>
    await expect(page.locator('#tags-filter')).toBeHidden();
    await expect(page.locator(`${LETTER} li`)).toHaveCount(facets.length);
    await expect(page.getByTestId('tag-list').locator('section a').first()).toHaveAttribute('href', /^\.\/tags\/[a-z0-9-]+\.html$/);
    await expect(page.locator('#tags-status')).toHaveText(`${facets.length.toLocaleString('en-US')} tags`);
    await page.locator(LETTER).getByRole('link', { name: nameOf(sample) }).click();
    await expect(page).toHaveURL(`${SUB}tags/${sample.value}.html`);
    await page.goto(`${SUB}search.html`);
    await page.getByRole('link', { name: 'tag pages' }).click();
    await expect(page).toHaveURL(`${SUB}tags.html`);
    w.assertClean();
  });

  test('tags.html without JS: the A–Z strip jumps to its letter section; counts are read as "<tag>, N crates"', async ({ page }) => {
    await page.goto(`${SUB}tags.html`);
    const strip = page.getByRole('navigation', { name: 'Browse tags by first letter' });
    const links = strip.getByRole('link');
    expect(await links.count()).toBe(await page.locator(LETTER).count());
    const last = links.last();
    const key = (await last.getAttribute('href'))!.slice('#tags-'.length);
    await last.click();
    await expect(page).toHaveURL(`${SUB}tags.html#tags-${key}`);
    await expect(page.locator(`#tags-${key}`).getByRole('heading', { level: 2 })).toBeInViewport();
    // a letter with no tag is plain text, not a link
    const all = await strip.getByRole('listitem').count();
    expect(all).toBe(27);
    const entry = page.locator(LETTER).getByRole('link', { name: nameOf(sample) });
    await expect(entry).toHaveCount(1);
  });
});

test.describe('tags.html rare tags and filter (with JS)', () => {
  const rare = paged.find((f) => f.count === 1);

  test('rare tags are collapsed per letter and expand on demand', async ({ page }) => {
    test.skip(rare === undefined, 'the index holds no tag with a single crate');
    await page.goto(`${SUB}tags.html`);
    const sec = page.locator(`#tags-${/^[a-z]/.test(rare!.value) ? rare!.value[0] : '0-9'}`);
    const fold = sec.locator('details');
    await expect(fold).not.toHaveAttribute('open', /.*/);
    const link = fold.getByRole('link', { name: nameOf(rare!) });
    await expect(link).toBeHidden();
    await fold.locator('summary').click();
    await expect(link).toBeVisible();
    await expect(fold.locator('summary')).toContainText(/^Rare tags \(1 crate\) — \d+$/);
  });

  test('filter: the "Rare tags" count follows the visible matches and goes back when cleared', async ({ page }) => {
    test.skip(rare === undefined, 'the index holds no tag with a single crate');
    await page.goto(`${SUB}tags.html`);
    const fold = page.locator(`#tags-${/^[a-z]/.test(rare!.value) ? rare!.value[0] : '0-9'} details`);
    const total = Number(await fold.locator('summary [data-n]').getAttribute('data-n'));
    await page.getByRole('searchbox', { name: 'Filter tags' }).fill(rare!.value);
    const shown = await fold.locator('li:not([hidden])').count();
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThanOrEqual(total);
    await expect(fold.locator('summary')).toHaveText(`Rare tags (1 crate) — ${shown}`);
    await page.getByRole('searchbox', { name: 'Filter tags' }).fill('');
    await expect(fold.locator('summary')).toHaveText(`Rare tags (1 crate) — ${total}`);
  });

  test('filter: an entry rendered without a link (address-bearing tags) is matched on its visible text, not hidden by every query', async ({ page }) => {
    // no such tag in the live index: the served HTML turns the sample tag's links into plain spans, as the template does for one
    await page.route('**/tags.html', async (route) => {
      const res = await route.fetch();
      const re = new RegExp(`<li><a href="[^"]*tags/${sample.value}\\.html">(.*?)</a></li>`, 'g');
      await route.fulfill({ response: res, body: (await res.text()).replace(re, '<li><span class="font-mono text-sm">$1</span></li>') });
    });
    await page.goto(`${SUB}tags.html`);
    await expect(page.locator(`${LETTER} li span.font-mono`)).toHaveCount(1);
    const box = page.getByRole('searchbox', { name: 'Filter tags' });
    await box.fill(sample.value);
    await expect(page.locator(`${LETTER} li span.font-mono`)).toBeVisible();
    await box.fill('zzqqxx');
    await expect(page.locator(`${LETTER} li span.font-mono`)).toBeHidden();
  });

  test('filter "sp" keeps the matching tags, hides the others, opens the rare folds that match, then restores', async ({ page }) => {
    const w = watch(page, SUB);
    await page.goto(`${SUB}tags.html`);
    await expect(page.locator('#tags-filter')).toBeVisible();
    const q = 'sp';
    const hits = facets.filter((f) => f.value.includes(q) && !hasEmail(f.value));
    const miss = facets.find((f) => !f.value.includes(q) && tagSlug(f.value) !== null);
    test.skip(hits.length === 0 || miss === undefined, 'the index has no tag containing "sp", or every tag contains it');
    const miss0 = page.locator(LETTER).getByRole('link', { name: nameOf(miss!) });
    await page.getByRole('searchbox', { name: 'Filter tags' }).fill(q);
    await expect(page.locator(`${LETTER} li:not([hidden])`)).toHaveCount(hits.length);
    await expect(page.locator('#tags-status')).toHaveText(`${hits.length} of ${facets.length.toLocaleString('en-US')} ${hits.length === 1 ? 'tag matches' : 'tags match'}`);
    await expect(miss0).toBeHidden();
    const top = hits.reduce((a, b) => (b.count > a.count ? b : a));
    if (tagSlug(top.value) !== null) await expect(page.locator(LETTER).getByRole('link', { name: nameOf(top) })).toBeVisible();
    const rareHit = hits.find((f) => f.count === 1 && tagSlug(f.value) !== null);
    if (rareHit) await expect(page.locator(LETTER).getByRole('link', { name: nameOf(rareHit) })).toBeVisible(); // its fold was opened by the filter
    await expect(page.locator('#tags-empty')).toBeHidden();
    await page.getByRole('searchbox', { name: 'Filter tags' }).fill('zzqqxx');
    await expect(page.locator('#tags-empty')).toBeVisible();
    await expect(page.locator('#tags-status')).toHaveText(`0 of ${facets.length.toLocaleString('en-US')} tags match`);
    await page.getByRole('searchbox', { name: 'Filter tags' }).fill('');
    await expect(page.locator(`${LETTER} li:not([hidden])`)).toHaveCount(facets.length);
    await expect(page.locator('#tags-browse details[open]')).toHaveCount(0);
    await expect(page.locator('#tags-status')).toHaveText(`${facets.length.toLocaleString('en-US')} tags`);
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
    const ul = /<dt class="[^"]*">Tags<\/dt>\s*<dd><ul[^>]*>(.*?)<\/ul><\/dd>/s.exec(html)?.[1] ?? '';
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

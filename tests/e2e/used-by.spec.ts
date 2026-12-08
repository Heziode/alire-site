import { test, expect } from './base';
import AxeBuilder from '@axe-core/playwright';
import { SUB, watch } from './helpers';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// xmlada: at index a690a2d (2026-12-05) 13 direct, 63 transitive: the indirect list exceeds the cap of 40 and has a <details>; the no-JS test fails loudly if a future index drops it below.
// ada_caser: no dependents.
// The list is the Dependents tab of the crate page (D-UX1).
const MANY = 'crates/xmlada/dependents.html';
const NONE = 'crates/ada_caser/dependents.html';

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`axe Used by (${scheme})`, () => {
    test.use({ colorScheme: scheme });
    for (const [label, path] of [['many dependents', MANY], ['no dependents', NONE]] as const) {
      test(`${path} (${label})`, async ({ page }) => {
        const w = watch(page, SUB);
        await page.goto(SUB + path, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
        await page.locator('[data-used-by] details').evaluateAll((els) => els.forEach((e) => ((e as HTMLDetailsElement).open = true)));
        const res = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        const summary = res.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' ;; ')}`);
        expect(summary, summary.join('\n')).toEqual([]);
        w.assertClean();
      });
    }
  });
}

test.describe('no JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('every dependent in the JSON is a link on the page; counts and method are shown', async ({ page, request }) => {
    const j = await (await request.get(SUB + 'api/v1/dependents.json')).json();
    const d = j.crates.xmlada as { direct: string[]; transitive: string[] };
    await page.goto(SUB + MANY);
    const sec = page.locator('[data-used-by]');
    await expect(sec.locator('[data-count="direct"]')).toHaveText(String(d.direct.length));
    await expect(sec.locator('[data-count="transitive"]')).toHaveText(String(d.transitive.length));
    await expect(sec.locator('[data-method="dependents"]')).toHaveText(j.method);
    const names = await sec.locator('li a').allTextContents();
    expect(names.sort()).toEqual([...d.transitive].sort());
    await expect(sec.locator('details')).toHaveCount(1);
    await expect(sec.locator('details summary')).toContainText('Show the other');
  });
  test('no dependents: empty state', async ({ page }) => {
    await page.goto(SUB + NONE);
    await expect(page.locator('[data-used-by] [data-empty]')).toHaveText('No crate in the index depends on ada_caser, directly or indirectly.');
    await expect(page.locator('[data-used-by] li')).toHaveCount(0);
  });
});

test('Used by aria snapshot (many)', async ({ page }) => {
  await page.goto(SUB + MANY);
  await expect(page.locator('[data-used-by]')).toMatchAriaSnapshot({ name: 'used-by-xmlada.aria.yml' });
});
test('Used by aria snapshot (none)', async ({ page }) => {
  await page.goto(SUB + NONE);
  await expect(page.locator('[data-used-by]')).toMatchAriaSnapshot({ name: 'used-by-none.aria.yml' });
});

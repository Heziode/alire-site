// Crate pages, lot B1a (CDC v2 §4): the summary of dependencies and dependents on the README page (C29), the key facts before the README
// on a phone (C6, order 2), the README header that sticks while it scrolls (C19, C20), the release link of the version (C8), and the
// theme note that a browser without JavaScript reads in place of the three-way control. Live index crates of the subpath build (hal).
import { readFileSync } from 'node:fs';
import { test, expect } from './base';
import { SUB, watch } from './helpers';

const gen = (f: string) => JSON.parse(readFileSync(new URL(`../../src/generated/${f}`, import.meta.url), 'utf8'));

// Lot T2 (owner rule: each fact once on the page): the summary prints no count (the tabs do); its headings are
// "Depends on" and "Used by" alone and its links "All dependencies →" / "All dependents →". The expected lists come from the data.
test('C29: the README page lists the first five dependencies and dependents, with an "All …" link to each complete list, no count', async ({ page }) => {
  const w = watch(page, SUB);
  for (const name of ['hal', 'septum']) {
    const depNames: string[] = gen('crates.json').find((c: any) => c.name === name).dependencies.map((d: any) => d.name);
    const direct: string[] = gen('dependents.json').crates[name].direct;
    await page.goto(SUB + `crates/${name}.html`);
    const deps = page.locator('[data-relations-deps]');
    await expect(deps.locator('h3')).toHaveText('Depends on');
    await expect(deps.locator('ul li')).toHaveCount(Math.min(5, depNames.length));
    if (depNames.length > 0) {
      await expect(deps.locator('ul li')).toHaveText(depNames.slice(0, 5).map((d) => new RegExp(`^${d}\\b`)));
      await expect(deps.getByRole('link', { name: 'All dependencies →', exact: true })).toHaveAttribute('href', new RegExp(`/crates/${name}/dependencies\\.html$`));
    } else await expect(deps).toContainText('No dependencies.');
    const rdeps = page.locator('[data-relations-rdeps]');
    await expect(rdeps.locator('h3')).toHaveText('Used by');
    await expect(rdeps.locator('ul li')).toHaveCount(Math.min(5, direct.length));
    if (direct.length > 0) {
      await expect(rdeps.locator('ul li')).toHaveText(direct.slice(0, 5).map((d) => new RegExp(`^${d}\\b`)));
      await expect(rdeps.getByRole('link', { name: 'All dependents →', exact: true })).toHaveAttribute('href', new RegExp(`/crates/${name}/dependents\\.html$`));
    } else await expect(rdeps).toContainText(`No crate in the index depends directly on ${name}.`);
    // the counts are the tabs' (C16), the only place of the README page that prints them (lot T2, option A)
    await expect(page.locator('[data-tab-link="dependents"] [data-tab-count]')).toHaveText(String(direct.length));
    await expect(page.locator('[data-tab-link="dependencies"] [data-tab-count]')).toHaveText(String(depNames.length));
    const terms = await page.locator('[data-facts] dt').allInnerTexts();
    expect(terms.filter((t) => /^(used by|depends on|latest release|last updated|license)$/i.test(t.trim())), `${name}: facts terms ${terms.join(', ')}`).toEqual([]);
  }
  w.assertClean();
});

test('C8: the version in the header links to its release page', async ({ page }) => {
  await page.goto(SUB + 'crates/hal.html');
  await expect(page.locator('[data-meta-version]')).toHaveAttribute('href', /\/crates\/hal\/[^/]+\.html$/);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('C6: the key facts come before the README (install, facts, then the README)', async ({ page }) => {
    await page.goto(SUB + 'crates/hal.html');
    const facts = await page.locator('[data-facts]').boundingBox();
    const readme = await page.locator('section[aria-labelledby="readme"]').boundingBox();
    expect(facts, 'facts box').not.toBeNull();
    expect(readme, 'README box').not.toBeNull();
    expect(facts!.y).toBeLessThan(readme!.y);
  });
});


test.describe('theme control without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the header says the theme follows the system; the three-way control stays hidden', async ({ page }) => {
    await page.goto(SUB + 'crates/hal.html');
    await expect(page.locator('[data-theme-note]')).toBeVisible();
    await expect(page.locator('[data-theme-group]')).toBeHidden();
  });
});

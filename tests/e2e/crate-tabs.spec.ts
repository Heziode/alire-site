import { manifest, homeHas, themeWordmark } from './theme';
// Crate page redesign (D-UX1..D-UX4, D-UX10): static tab sub-pages with plain links + aria-current, the "Sections" <details>
// jump menu, the bounded README card, copy buttons as progressive enhancement, and DOM order = mobile order (install, facts,
// tab content) with a sticky aside on wide screens. Live index crates of the subpath build (hal, functional).
import { test, expect } from './base';
import { SUB, watch } from './helpers';

// F3: every crate has the Licenses tab. F2: hal's latest release is readable from GitHub, so it has the Code tab last (its page is tested in
// code-browser.spec.ts)
const TABS = ['README', 'Versions', 'Dependencies', 'Dependents', 'Builds', 'Licenses', 'Code'];

test('tabs are plain links with aria-current; each sub-page has its own URL, the same h1 and frame, zero framework JS', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'crates/hal.html');
  const nav = page.getByRole('navigation', { name: 'Crate pages' });
  const links = nav.getByRole('link');
  await expect(links).toHaveCount(TABS.length);
  for (const [i, t] of TABS.entries()) await expect(links.nth(i)).toContainText(t);
  await expect(nav.locator('a[aria-current="page"]')).toHaveText('README');
  for (const [label, path, heading] of [['Versions', 'versions', /^Releases/], ['Dependencies', 'dependencies', /^Dependencies/], ['Dependents', 'dependents', /^Used by/], ['Builds', 'builds', /^Crate-CI results/], ['Licenses', 'licenses', /^Declared licenses/]] as const) {
    await page.getByRole('navigation', { name: 'Crate pages' }).getByRole('link', { name: new RegExp(`^${label}`) }).click();
    await expect(page).toHaveURL(new RegExp(`/crates/hal/${path}\\.html$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('hal');
    await expect(page.getByRole('navigation', { name: 'Crate pages' }).locator('a[aria-current="page"]')).toContainText(label);
    await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible();
    await expect(page.locator('[data-install]')).toBeVisible();
    await expect(page.locator('astro-island')).toHaveCount(0);
    // only the theme bootstrap and assets/site.js (both external)
    const scripts = await page.locator('script').evaluateAll((s) => s.map((e) => (e as HTMLScriptElement).src.replace(/^.*\//, '') || 'inline'));
    expect(scripts.sort()).toEqual(['site.js', 'theme-init.js']);
  }
  // the tab counts are the lengths of what each tab lists
  await page.goto(SUB + 'crates/hal/versions.html');
  const n = Number(await page.locator('[data-tab-link="versions"] [data-tab-count]').innerText());
  await expect(page.locator('[data-release]')).toHaveCount(n); // B7-4: one entry per release (a list, no longer table rows)
  w.assertClean();
});

test('old in-page anchors still land: #versions, #deps, #rdeps are the tab links; #install, #readme, #source stay on the page', async ({ page }) => {
  for (const [frag, tab] of [['versions', 'versions'], ['deps', 'dependencies'], ['rdeps', 'dependents']]) {
    await page.goto(SUB + `crates/hal.html#${frag}`);
    const target = page.locator(`#${frag}`);
    await expect(target).toHaveAttribute('data-tab-link', tab);
    await expect(target).toBeInViewport();
  }
  await page.goto(SUB + 'crates/hal.html');
  for (const id of ['install', 'readme', 'source', 'facts']) await expect(page.locator(`#${id}`)).toHaveCount(1);
});

test('README in a bounded card: provenance strip, page-level h2, demoted author headings smaller than it, visible end strip', async ({ page }) => {
  await page.goto(SUB + 'crates/functional.html');
  const card = page.locator('[data-author-content="readme"]');
  await expect(card.locator('[data-readme-frame]')).toContainText('written by the author, not checked by Alire');
  await expect(card.locator('[data-content-end]')).toContainText('End of README');
  const sizes = await page.evaluate(() => {
    const px = (s: string) => parseFloat(getComputedStyle(document.querySelector(s)!).fontSize);
    return { h1: px('h1'), h2: px('#readme'), author: px('[data-user-content] h3') };
  });
  expect(sizes.author).toBeLessThan(sizes.h2);
  expect(sizes.h2).toBeLessThan(sizes.h1);
  // nothing but h1 above the h2 of the page; the author's headings start at h3
  expect(await page.locator('[data-user-content] h1, [data-user-content] h2').count()).toBe(0);
});

test.describe('Sections jump menu works without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('closed <details>; opening it lists the README headings; a link scrolls to its heading', async ({ page }) => {
    await page.goto(SUB + 'crates/functional.html');
    const menu = page.locator('details[data-sections]');
    await expect(menu).not.toHaveAttribute('open', '');
    await menu.locator('summary').click();
    const links = menu.getByRole('link');
    expect(await links.count()).toBeGreaterThan(1);
    const href = (await links.nth(1).getAttribute('href'))!;
    expect(href).toMatch(/^#user-content-/);
    await links.nth(1).click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.locator(href)).toBeInViewport();
  });
  test('copy buttons stay hidden; the commands are plain text', async ({ page }) => {
    await page.goto(SUB + 'crates/functional.html');
    await expect(page.locator('[data-install] code.prompt')).toHaveText(['alr with functional', 'alr get functional']);
    await expect(page.locator('button[data-copy]')).toHaveCount(2);
    for (const b of await page.locator('button[data-copy]').all()) await expect(b).toBeHidden();
  });
});

test('copy button (JS): revealed, copies the exact command, announces it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(SUB).origin });
  await page.goto(SUB + 'crates/functional.html');
  await expect(page.getByRole('button', { name: 'Copy “alr with functional”' })).toBeVisible();
  const btn = page.locator('button[data-copy="alr with functional"]');
  await btn.click();
  await expect(btn).toContainText('Copied');
  await expect(page.locator('[data-copy-status]')).toHaveText('Copied: alr with functional');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('alr with functional');
});

test.describe('mobile order (360 px, owner decision 2): header, tabs, install, README, then the facts', () => {
  test.use({ viewport: { width: 360, height: 800 } });
  test('vertical order and no horizontal overflow', async ({ page }) => {
  test.skip(manifest.layout.crate.facts === 'top', 'theme: layout.crate.facts top (the aside is a band; its order and sticky rules are checked in theme-b2.spec.ts)');
    await page.goto(SUB + 'crates/functional.html');
    const top = async (s: string) => (await page.locator(s).first().boundingBox())!.y;
    // CDC §4 order 2: the key facts come before the README
    const ys = [await top('h1'), await top('[data-crate-tabs]'), await top('[data-install]'), await top('[data-facts]'), await top('[data-author-content]')];
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });
});

test.describe('desktop (1280 px): sticky aside on the right of the tab content', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test('aside right of the README, sticky: the install block stays in view while reading the README', async ({ page }) => {
  test.skip(manifest.layout.crate.facts === 'top', 'theme: layout.crate.facts top (the aside is a band; its order and sticky rules are checked in theme-b2.spec.ts)');
    await page.goto(SUB + 'crates/functional.html');
    const aside = page.getByRole('complementary', { name: 'Crate facts' });
    const a = (await aside.boundingBox())!;
    const r = (await page.locator('[data-author-content]').boundingBox())!;
    expect(a.x).toBeGreaterThan(r.x + r.width - 1);
    expect(await aside.evaluate((e) => getComputedStyle(e).position)).toBe('sticky');
    // halfway through the README (the aside, taller than the viewport, leaves with the end of the grid, as sticky boxes do)
    await page.evaluate(() => { const r = document.querySelector('[data-author-content]')!.getBoundingClientRect(); window.scrollTo(0, window.scrollY + r.top + r.height / 2); });
    await expect(page.locator('#install')).toBeInViewport();
    expect(await page.evaluate(() => document.querySelector('[data-crate-header]')!.getBoundingClientRect().bottom)).toBeLessThan(0);
  });
});

test('a dependency on the virtual crate gnat names its providers, never "(removed)" (UX audit gnat bug)', async ({ page }) => {
  await page.goto(SUB + 'crates/functional/dependencies.html');
  const dep = page.locator('[data-dep="gnat"]');
  await expect(dep).toHaveAttribute('data-dep-kind', 'virtual');
  await expect(dep.locator('[data-dep-providers]')).toContainText(/Provided by gnat_/);
  await expect(dep).not.toContainText('(removed)');
});

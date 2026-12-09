// Owner feedback on the crate page preview (2026-12-09, alire-ui-redesign/workflow/notes.md), items 1, 2, 3, 6, 7, 8. Live index crates of the
// subpath build (SUB) where the item is about a real page (powerjoular's short long-description), the README fixture build (FIX) otherwise.
import { test, expect } from './base';
import { SUB } from './helpers';

test('#1 no blank band under the header: the tabs start right under the meta line, whatever the README length (1280 and 1440 px)', async ({ page }) => {
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const crate of ['powerjoular', 'hal']) {
      await page.goto(`${SUB}crates/${crate}.html`);
      const meta = (await page.locator('[data-crate-header] [data-meta]').boundingBox())!;
      const tabs = (await page.locator('[data-crate-tabs]').boundingBox())!;
      const aside = (await page.getByRole('complementary', { name: 'Crate facts' }).boundingBox())!;
      // gap-y-6 (24 px) between the header row and the content row, nothing more
      expect(tabs.y - (meta.y + meta.height), `${crate} @${width}`).toBeLessThanOrEqual(32);
      // the aside stays in the right column, its top level with the header
      expect(aside.x, `${crate} @${width}`).toBeGreaterThan(tabs.x + tabs.width);
      expect(Math.abs(aside.y - (await page.locator('[data-crate-header]').boundingBox())!.y)).toBeLessThan(2);
    }
  }
});

test('#8 the crate-CI matrix page (the aside "Matrix" link) shows only its own data: header, the matrix, no README', async ({ page }) => {
  await page.goto(`${SUB}crates/powerjoular.html`);
  await page.locator('[data-ci-link]').click();
  await expect(page).toHaveURL(/\/crates\/powerjoular\/[^/]+\.html#ci$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('powerjoular');
  await expect(page.locator('#ci')).toBeVisible();
  await expect(page.locator('[data-readme], [data-readme-frame], [data-long-frame], #readme, .prose-author')).toHaveCount(0);
});

test('#2 every link to another origin opens in a new tab with rel noopener noreferrer nofollow and an accessible hint; internal links do not', async ({ page }) => {
  for (const path of ['crates/powerjoular.html', 'crates/hal.html', 'crates/functional.html', 'crates/powerjoular/versions.html', 'status.html']) {
    await page.goto(SUB + path);
    const links = await page.locator('a[href]').evaluateAll((as) => as.map((a) => ({
      href: (a as HTMLAnchorElement).href, target: a.getAttribute('target'), rel: (a.getAttribute('rel') ?? '').split(/\s+/),
      hint: a.querySelector('[data-new-tab-hint]')?.textContent ?? null, hintHidden: !!a.querySelector('.sr-only[data-new-tab-hint]'),
    })));
    const external = links.filter((l) => new URL(l.href).origin !== new URL(SUB).origin && /^https?:/.test(l.href));
    expect(external.length, path).toBeGreaterThan(0);
    for (const l of external) {
      expect([l.target, l.hint, l.hintHidden], `${path} ${l.href}`).toEqual(['_blank', ' (opens in a new tab)', true]);
      for (const tok of ['noopener', 'noreferrer', 'nofollow']) expect(l.rel, `${path} ${l.href}`).toContain(tok);
    }
    for (const l of links.filter((x) => new URL(x.href).origin === new URL(SUB).origin)) expect([l.target, l.hint], `${path} ${l.href}`).toEqual([null, null]);
  }
  // the accessible name carries the hint (Website, Repository, footer)
  await page.goto(SUB + 'crates/powerjoular.html');
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Alire on GitHub (opens in a new tab)' })).toHaveAttribute('target', '_blank');
});

test('#3 README badges (shields.io...) render as images with their alt text, not as links to the image', async ({ page }) => {
  await page.goto(`${SUB}crates/functional.html`, { waitUntil: 'networkidle' });
  const badges = page.locator('[data-user-content] img[src^="https://img.shields.io/"]');
  expect(await badges.count()).toBeGreaterThan(0);
  for (const b of await badges.all()) {
    await b.scrollIntoViewIfNeeded();
    expect((await b.getAttribute('alt'))!.trim()).not.toBe('');
    await expect.poll(() => b.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true); // the CSP lets it load (stubbed by base.ts)
    await expect(b).toHaveAttribute('referrerpolicy', 'no-referrer');
  }
  // no README link points at a badge image any more
  await expect(page.locator('[data-user-content] a[href^="https://img.shields.io/"]')).toHaveCount(0);
});

test('#6 header logo (L3 study): "Alire" at the top, "alr" when scrolled with the "l" in --primary, ink again at the top; no style attribute', async ({ page }) => {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: scheme }); // reduced motion: the state switches instantly
    await page.goto(`${SUB}crates/powerjoular.html`);
    await page.evaluate((s) => { document.documentElement.dataset.theme = s; document.body.style.minHeight = '300vh'; }, scheme);
    const logo = page.locator('header svg.alire-logo');
    await expect(logo).toHaveCount(1);
    expect(await logo.evaluate((s) => s.querySelectorAll('[style]').length + (s.hasAttribute('style') ? 1 : 0))).toBe(0);
    const state = () => logo.evaluate((s) => {
      const cs = (sel: string) => getComputedStyle(s.querySelector(sel)!);
      const probe = document.createElement('span');
      probe.style.color = 'var(--primary)';
      document.body.append(probe);
      const primary = getComputedStyle(probe).color;
      probe.remove();
      return { A: cs('.al-A').opacity, a: cs('.al-a').opacity, i: cs('.al-i').opacity, e: cs('.al-e').opacity, lFill: cs('.al-l').fill, ink: getComputedStyle(s).color, primary };
    });
    const top = await state();
    expect([top.A, top.a, top.i, top.e], `${scheme} rest: "Alire"`).toEqual(['1', '0', '1', '1']);
    expect(top.lFill, scheme).toBe(top.ink);
    await page.evaluate(() => window.scrollTo(0, 600));
    await expect.poll(async () => (await state()).e).toBe('0');
    const folded = await state();
    expect([folded.A, folded.a, folded.i, folded.e], `${scheme} folded: "alr"`).toEqual(['0', '1', '0', '0']);
    expect(folded.lFill, `${scheme}: the folded l is --primary`).toBe(folded.primary);
    expect(folded.primary).not.toBe(folded.ink);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(async () => (await state()).lFill).toBe(top.ink);
  }
});

// Lot M (socle, owner 2026-12-19). (1) The crate chips: a tag (#tag) is OUTLINED, a login (@login, rare) is FILLED; both reach WCAG AA (4.5:1)
// for their text, in light and in dark, at rest and on hover, measured on the resolved colours. (2) The theme control: without JS its note
// is in the flow and the button is absent; with JS the button's box is there from the first paint and the note takes no room, so the
// header does not move (layout shift of the header ≤ 0.001 at 390 and 1440 px).
import { test, expect, type Page } from './base';
import { SUB, hydrated } from './helpers';

type Chip = { text: string; rawBg: string; under: string; hoverBg: string; hoverText: string; icon: boolean };

const TRANSPARENT = /rgba\(0, 0, 0, 0\)|transparent/;

/** Resolved colours of a chip at rest and on hover, and the nearest opaque background it sits on. */
async function chipColours(page: Page, selector: string): Promise<Chip> {
  const el = page.locator(selector).first();
  await expect(el).toBeVisible();
  const rest = await el.evaluate((a) => {
    const st = getComputedStyle(a);
    const pseudo = getComputedStyle(a, '::before').content;
    let node: Element | null = a.parentElement;
    let under = '';
    while (node && !under) {
      const bg = getComputedStyle(node).backgroundColor;
      if (!/rgba\(0, 0, 0, 0\)|transparent/.test(bg)) under = bg;
      node = node.parentElement;
    }
    return { text: st.color, rawBg: st.backgroundColor, under: under || 'rgb(255, 255, 255)', icon: pseudo !== 'none' && pseudo !== '' };
  });
  await el.hover();
  // a theme may transition the fill (05: 0.09 s): read the settled hover colours, not the ones mid-way
  const hovered = await el.evaluate((a) => {
    for (const anim of a.getAnimations()) anim.finish();
    return { bg: getComputedStyle(a).backgroundColor, text: getComputedStyle(a).color };
  });
  return { text: rest.text, rawBg: rest.rawBg, under: rest.under, hoverBg: hovered.bg, hoverText: hovered.text, icon: rest.icon };
}

/** WCAG contrast ratio of two `rgb()` strings (the chips' fills and the surfaces are opaque). */
async function ratio(page: Page, a: string, b: string): Promise<number> {
  return page.evaluate(([x, y]) => {
    // rgb(r, g, b) in 0..255; a colour-mix comes back as color(srgb r g b) in 0..1
    const parse = (c: string) => c.startsWith('color(') ? c.match(/[\d.]+/g)!.slice(0, 3).map((v) => Number(v) * 255) : c.match(/[\d.]+/g)!.slice(0, 3).map(Number);
    const lum = (c: number[]) => {
      const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const [p, q] = [lum(parse(x!)), lum(parse(y!))].sort((m, n) => n - m);
    return (p! + 0.05) / (q! + 0.05);
  }, [a, b]);
}

for (const scheme of ['light', 'dark'] as const) {
  test(`lot M: the tag chip is outlined and the login chip is filled, AA contrast at rest and on hover (${scheme})`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript((s) => { try { localStorage.setItem('alire-theme', s); } catch { /* no storage: System */ } }, scheme);
    const page = await ctx.newPage();
    await page.goto(SUB + 'crates.html');
    await hydrated(page);
    const tag = await chipColours(page, '.crate-rows .chips a:not([href*="%40"])');
    const login = await chipColours(page, '.crate-rows .chips a[href*="%40"]');
    console.log(`[lot M chips ${scheme}] tag ${JSON.stringify(tag)} login ${JSON.stringify(login)}`);

    // Outlined tag: no visible fill at rest, i.e. transparent, or the surface it sits on (a theme may ground it on its card: the same look).
    expect(TRANSPARENT.test(tag.rawBg) || tag.rawBg === tag.under, 'tag chip at rest has no visible fill').toBe(true);
    expect(tag.icon, 'a tag carries no icon').toBe(false);
    // Filled login: a fill of its own, its person icon present.
    expect(TRANSPARENT.test(login.rawBg), 'login chip is filled').toBe(false);
    expect(login.icon, 'login chip keeps its person icon').toBe(true);

    const pairs: [string, string, string][] = [
      ['tag at rest', tag.text, tag.under],
      ['tag on hover', tag.hoverText, tag.hoverBg],
      ['login at rest', login.text, login.rawBg],
      ['login on hover', login.hoverText, login.hoverBg],
    ];
    for (const [name, fg, bg] of pairs) {
      const r = await ratio(page, fg, bg);
      console.log(`[lot M chips ${scheme}] ${name}: ${fg} on ${bg} = ${r.toFixed(2)}:1`);
      expect(r, `${name}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    await ctx.close();
  });
}

test('lot M: without JS the theme note is in the flow and the theme button is absent', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(SUB + 'crates/tzif.html');
  await expect(page.locator('[data-theme-note]')).toBeVisible();
  await expect(page.getByText('Theme: follows your system', { exact: true })).toBeVisible();
  await expect(page.locator('[data-theme-trigger]')).toBeHidden();
  await ctx.close();
});

test('lot M: with JS the note takes no room and the theme button is there from the first paint', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(SUB + 'crates/tzif.html');
  await page.waitForLoadState('load');
  await expect(page.locator('[data-theme-note]')).toBeHidden();
  await expect(page.locator('[data-theme-trigger]')).toBeVisible();
  await ctx.close();
});

for (const width of [390, 1440]) {
  test(`lot M: the header does not move when the page hydrates (${width} px, header CLS ≤ 0.001)`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await ctx.newPage();
    // Layout shifts from the first paint on (buffered), split by whether a source node sits in the header.
    await page.addInitScript(() => {
      const w = window as unknown as { __headerCls: number; __cls: number };
      w.__headerCls = 0;
      w.__cls = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean; sources?: { node?: Element | null }[] }[]) {
          if (e.hadRecentInput) continue;
          w.__cls += e.value;
          const inHeader = (e.sources ?? []).some((s) => s.node && s.node.closest && s.node.closest('header'));
          if (inHeader) w.__headerCls += e.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(SUB + 'crates/tzif.html');
    await page.waitForLoadState('load');
    await expect(page.locator('[data-theme-trigger]')).toBeVisible();
    const { headerCls, cls } = await page.evaluate(() => {
      const w = window as unknown as { __headerCls: number; __cls: number };
      return { headerCls: w.__headerCls, cls: w.__cls };
    });
    console.log(`[lot M CLS ${width}] header ${headerCls.toFixed(4)}, page ${cls.toFixed(4)}`);
    expect(headerCls, 'layout shift of the header').toBeLessThanOrEqual(0.001);
    await ctx.close();
  });
}

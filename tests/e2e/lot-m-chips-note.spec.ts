// Lot M (socle, owner 2026-12-19). (1) The crate chips: a tag (#tag) is OUTLINED, a login (@login, rare) is FILLED; both reach WCAG AA (4.5:1)
// for their text, in light and in dark, at rest and on hover, measured on the resolved colours. (2) The theme control: without JS its note
// is in the flow and the button is absent; with JS the button's box is there from the first paint and the note takes no room, so the
// header does not move (layout shift of the header ≤ 0.001 at 390 and 1440 px).
import { test, expect, type Page } from './base';
import { SUB, hydrated } from './helpers';

type Px = [number, number, number, number];
type Rgb = [number, number, number];

/** What the page measured for one element at its current state (all colours opaque sRGB 0..255 except `own`). */
type Measured = {
  text: Rgb; // the text colour, composited over the surface under it
  backdrop: Rgb; // the surface under the element: its own background over its ancestors', up to the first opaque one (white at the canvas)
  own: Px; // the element's own background, resolved (alpha 0 = no fill of its own)
  parentBackdrop: Rgb; // the surface the element sits on
  icon: boolean; // a ::before pseudo-element carries content (the login's person icon)
};

/**
 * Installs the page's colour resolver once: window.__alireResolve(css) reads any CSS colour (rgb(), color(srgb), oklab(), oklch(), color-mix())
 * back from a 1×1 canvas as sRGB 0..255 + alpha; window.__alireMeasure(selector) composites the element's background over its ancestors and its
 * text over that. Every contrast number in this file comes from these two functions and nothing else.
 */
async function installResolver(page: Page): Promise<void> {
  await page.evaluate(() => {
    type P = [number, number, number, number];
    const cx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const S0 = '#010203';
    const S1 = '#fefefe';
    const resolve = (c: string): P => {
      // an invalid value leaves the previous fillStyle in place: it is invalid only when neither of two different sentinels is replaced
      cx.fillStyle = S0;
      cx.fillStyle = c;
      const a = cx.fillStyle;
      cx.fillStyle = S1;
      cx.fillStyle = c;
      const b = cx.fillStyle;
      if (a === S0 && b === S1) throw new Error(`not a CSS colour: ${c}`);
      cx.clearRect(0, 0, 1, 1);
      cx.fillRect(0, 0, 1, 1);
      const d = cx.getImageData(0, 0, 1, 1).data;
      return [d[0]!, d[1]!, d[2]!, d[3]!];
    };
    const over = (f: P, under: P): P => {
      const k = f[3] / 255;
      return [f[0] * k + under[0] * (1 - k), f[1] * k + under[1] * (1 - k), f[2] * k + under[2] * (1 - k), 255];
    };
    // the surface under el: its own background, then each ancestor's, composited bottom-up; the walk stops at the first opaque layer,
    // and the canvas (white) is the base under all of them. Background images are not modelled (none on the measured chips).
    const backdropOf = (el: Element): P => {
      const layers: P[] = [];
      for (let node: Element | null = el; node; node = node.parentElement) {
        const px = resolve(getComputedStyle(node).backgroundColor);
        if (px[3] > 0) layers.push(px);
        if (px[3] === 255) break;
      }
      let base: P = [255, 255, 255, 255];
      for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i]!, base);
      return base;
    };
    const w = window as unknown as Record<string, unknown>;
    w.__alireResolve = resolve;
    w.__alireMeasure = (sel: string) => {
      const el = document.querySelector(sel);
      if (!el) throw new Error(`no element: ${sel}`);
      for (const anim of el.getAnimations()) anim.finish(); // a theme may transition the fill (05: 0.09 s): read the settled colours
      const st = getComputedStyle(el);
      const backdrop = backdropOf(el);
      const parentBackdrop = el.parentElement ? backdropOf(el.parentElement) : ([255, 255, 255, 255] as P);
      const content = getComputedStyle(el, '::before').content;
      return {
        text: over(resolve(st.color), backdrop).slice(0, 3),
        backdrop: backdrop.slice(0, 3),
        own: resolve(st.backgroundColor),
        parentBackdrop: parentBackdrop.slice(0, 3),
        icon: content !== 'none' && content !== '',
      };
    };
  });
}

async function measure(page: Page, sel: string): Promise<Measured> {
  return page.evaluate((s) => (window as unknown as { __alireMeasure: (x: string) => unknown }).__alireMeasure(s), sel) as Promise<Measured>;
}

/** WCAG 2.x contrast ratio of two opaque sRGB colours. */
function contrast(fg: Rgb, bg: Rgb): number {
  const lum = (c: Rgb) => {
    const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [p, q] = [lum(fg), lum(bg)].sort((m, n) => n - m);
  return (p! + 0.05) / (q! + 0.05);
}

/** Rest and hover measurements of one chip. */
async function chipColours(page: Page, selector: string): Promise<{ rest: Measured; hover: Measured }> {
  const el = page.locator(selector).first();
  await expect(el).toBeVisible();
  const rest = await measure(page, selector);
  await el.hover();
  return { rest, hover: await measure(page, selector) };
}

const sameRgb = (a: Rgb, b: Rgb) => a.every((v, i) => Math.abs(v - b[i]!) <= 1);

// Unit checks of the measurement the contrast numbers rest on (no site needed: a bare page).
test('lot M: the colour resolver reads rgb, color(srgb), oklab, oklch and color-mix as sRGB, and refuses an invalid colour', async ({ page }) => {
  await page.setContent('<html><body></body></html>');
  await installResolver(page);
  const cases: [string, Px][] = [
    ['rgb(255, 0, 0)', [255, 0, 0, 255]],
    ['color(srgb 0 0 1)', [0, 0, 255, 255]],
    ['oklab(1 0 0)', [255, 255, 255, 255]],
    ['oklab(0 0 0)', [0, 0, 0, 255]],
    ['oklch(1 0 0)', [255, 255, 255, 255]],
    ['oklch(0 0 0)', [0, 0, 0, 255]],
    ['color-mix(in srgb, rgb(255, 0, 0) 50%, rgb(0, 0, 255))', [128, 0, 128, 255]],
    ['color-mix(in oklab, white, black)', [99, 99, 99, 255]], // L 0.5 in oklab is sRGB ≈ 99
    ['rgba(0, 0, 0, 0.5)', [0, 0, 0, 128]],
    ['#010203', [1, 2, 3, 255]], // equals the first sentinel: must still resolve
    ['#fefefe', [254, 254, 254, 255]], // equals the second sentinel
  ];
  for (const [css, want] of cases) {
    const got = await page.evaluate((c) => (window as unknown as { __alireResolve: (x: string) => number[] }).__alireResolve(c), css);
    console.log(`[lot M resolver] ${css} -> ${got.join(',')}`);
    for (let i = 0; i < 4; i++) expect(Math.abs(got[i]! - want[i]!), `${css} channel ${i}: got ${got[i]}, want ${want[i]}`).toBeLessThanOrEqual(1);
  }
  const bad = await page.evaluate(() => {
    try { (window as unknown as { __alireResolve: (x: string) => unknown }).__alireResolve('not-a-colour'); return 'resolved'; } catch (e) { return String(e); }
  });
  expect(bad, 'an invalid colour must fail, not read as black').toContain('not a CSS colour');
});

// Fixture cases: the surface logic on known backgrounds. The threshold is the same 4.5:1 as the site checks.
const card = (inner: string, cardBg: string) => `<html><body style="margin:0;background:#fff"><div id="card" style="background:${cardBg};padding:8px">${inner}</div></body></html>`;

test('lot M fixture: a transparent chip with black text on a black card FAILS (1:1, not 21:1 on white)', async ({ page }) => {
  await page.setContent(card('<a id="chip" href="#" style="color:#000;background:transparent">tag</a>', '#000'));
  await installResolver(page);
  const m = await measure(page, '#chip');
  const r = contrast(m.text, m.backdrop);
  console.log(`[lot M fixture] transparent chip, black text, black card: backdrop ${m.backdrop}, ratio ${r.toFixed(2)}:1`);
  expect(m.backdrop).toEqual([0, 0, 0]);
  expect(r).toBeLessThan(4.5);
  expect(r).toBeLessThanOrEqual(1.05);
});

test('lot M fixture: the same transparent chip with white text on the black card passes', async ({ page }) => {
  await page.setContent(card('<a id="chip" href="#" style="color:#fff;background:transparent">tag</a>', '#000'));
  await installResolver(page);
  const m = await measure(page, '#chip');
  expect(contrast(m.text, m.backdrop)).toBeGreaterThanOrEqual(4.5);
});

test('lot M fixture: an opaque chip (white fill, black text) on a black card passes at 21:1', async ({ page }) => {
  await page.setContent(card('<a id="chip" href="#" style="color:#000;background:#fff">tag</a>', '#000'));
  await installResolver(page);
  const m = await measure(page, '#chip');
  const r = contrast(m.text, m.backdrop);
  expect(r).toBeGreaterThanOrEqual(20.9);
});

test('lot M fixture: nested translucent layers composite in order (card black, wrapper and chip each white at 50%)', async ({ page }) => {
  await page.setContent(
    '<html><body style="margin:0;background:#fff"><div id="card" style="background:#000;padding:8px">' +
      '<div id="mid" style="background:rgba(255,255,255,0.5);padding:8px">' +
      '<a id="chip" href="#" style="color:#000;background:rgba(255,255,255,0.5)">tag</a></div></div></body></html>',
  );
  await installResolver(page);
  const m = await measure(page, '#chip');
  // black card, then white 50% → 128 (127.5), then white 50% over that → 191 (191.25)
  console.log(`[lot M fixture] nested backdrop ${m.backdrop}, ratio ${contrast(m.text, m.backdrop).toFixed(2)}:1`);
  for (const v of m.backdrop) expect(Math.abs(v - 191), `backdrop channel ${v}`).toBeLessThanOrEqual(2);
  expect(contrast(m.text, m.backdrop)).toBeGreaterThanOrEqual(4.5);
});

test('lot M fixture: translucent text is composited over its surface (black at 50% on white is 128, below 4.5:1)', async ({ page }) => {
  await page.setContent(card('<a id="chip" href="#" style="color:rgba(0,0,0,0.5);background:transparent">tag</a>', '#fff'));
  await installResolver(page);
  const m = await measure(page, '#chip');
  for (const v of m.text) expect(Math.abs(v - 128), `text channel ${v}`).toBeLessThanOrEqual(2);
  expect(contrast(m.text, m.backdrop)).toBeLessThan(4.5);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`lot M: the tag chip is outlined and the login chip is filled, AA contrast at rest and on hover (${scheme})`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript((s) => { try { localStorage.setItem('alire-theme', s); } catch { /* no storage: System */ } }, scheme);
    const page = await ctx.newPage();
    await page.goto(SUB + 'crates.html');
    await hydrated(page);
    await installResolver(page);
    const tag = await chipColours(page, '.crate-rows .chips a:not([href*="%40"])');
    const login = await chipColours(page, '.crate-rows .chips a[href*="%40"]');
    console.log(`[lot M chips ${scheme}] tag ${JSON.stringify(tag)} login ${JSON.stringify(login)}`);

    // Outlined tag: no fill of its own at rest, or one that is exactly the surface it sits on (a theme may ground it on its card: the same look).
    const tagFillOk = tag.rest.own[3] === 0 || (tag.rest.own[3] === 255 && sameRgb(tag.rest.own.slice(0, 3) as Rgb, tag.rest.parentBackdrop));
    expect(tagFillOk, 'tag chip at rest has no visible fill').toBe(true);
    expect(tag.rest.icon, 'a tag carries no icon').toBe(false);
    // Filled login: a fill of its own, its person icon present.
    expect(login.rest.own[3] > 0, 'login chip is filled').toBe(true);
    expect(login.rest.icon, 'login chip keeps its person icon').toBe(true);

    const pairs: [string, Rgb, Rgb][] = [
      ['tag at rest', tag.rest.text, tag.rest.backdrop],
      ['tag on hover', tag.hover.text, tag.hover.backdrop],
      ['login at rest', login.rest.text, login.rest.backdrop],
      ['login on hover', login.hover.text, login.hover.backdrop],
    ];
    for (const [name, fg, bg] of pairs) {
      const r = contrast(fg, bg);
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

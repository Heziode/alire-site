// Lot B5-4: the theme contract. It runs on ANY build (ALIRE_THEME=<id>, 00-base included) and never assumes the DOM of the socle: it checks
// only the mandatory elements of CDC (data-req="<ID>" hooks), the h1 and the landmarks, the axe rules, the page weight, the overflow at
// narrow widths and the internal links. Selectors used: [data-req], main h1, main, a[href]. No class of the socle is named here.
// Pages: home, one source crate with a README (tzif, the shared capture crate), a system package and a toolchain (the crate list and the
// 404 page too). The negative fixture (ALIRE_THEME=98-contract-broken, a home without the search) must make this spec fail.
import AxeBuilder from '@axe-core/playwright';
import { gzipSync } from 'node:zlib';
import { test, expect } from './base';
import { SUB } from './helpers';
import { THEME } from './theme';
import type { Page } from '@playwright/test';

/** Mandatory on every page (CDC §1, G1–G7 that the socle renders in its envelope; a theme's Shell must keep them too). */
const GLOBAL = ['G1', 'G2', 'G3', 'G6', 'G7'];

/**
 * `budget`: the page is under the 160 KiB transfer budget (CDC §5, CAHIER:264–268: the README page of a crate and the search results). The
 * home page, the 404 page and the other crate pages are measured and reported only. A candidate theme (every theme but 00-base) must meet
 * the budget on the `budget` pages; 00-base is measured and reported, never asserted (docs/themes.md, "plafond appliqué aux thèmes candidats").
 */
const PAGES: { name: string; path: string; req: string[]; crateName?: string; budget: boolean }[] = [
  { name: 'home', path: '', req: ['A1', 'A2', 'A4', 'A5', 'A6'], budget: false },
  { name: 'crate tzif (source)', path: 'crates/tzif.html', req: ['C2', 'C3', 'C6'], crateName: 'tzif', budget: true },
  { name: 'crate hal (source)', path: 'crates/hal.html', req: ['C2', 'C3', 'C6'], crateName: 'hal', budget: true },
  { name: 'crate curl (system package)', path: 'crates/curl.html', req: ['C2', 'C6'], crateName: 'curl', budget: false },
  { name: 'crate gnat_native (toolchain)', path: 'crates/gnat_native.html', req: ['C2', 'C3'], crateName: 'gnat_native', budget: false },
  { name: 'crates list', path: 'crates.html', req: ['R1', 'R2', 'R3', 'R8'], budget: true },
  { name: '404', path: '404.html', req: [], budget: false },
];

const WIDTHS = [320, 390];
const SCHEMES = ['light', 'dark'] as const;
const MAX_LINKS = 80;
const BUDGET = 160 * 1024;
/** 00-base is not a candidate for the vote: its weights are measured and written, never asserted. */
const CANDIDATE = THEME !== '00-base';

/**
 * Transferred bytes of a page (CDC §5, 160 KB): every same-origin resource the page loads, the HTML, the stylesheets, the scripts and the
 * fonts. Text resources count gzipped (node:zlib, default level, as the crate list's budget does); binary ones (woff2) count as they are,
 * since they are already compressed.
 */
async function transferred(page: Page, url: string): Promise<number> {
  const origin = new URL(url).origin;
  const urls = new Set<string>([url]);
  const seen = (r: { url(): string }) => { const u = new URL(r.url()); if (u.origin === origin) urls.add(u.href); };
  page.on('response', seen);
  await page.goto(url);
  page.off('response', seen);
  let total = 0;
  for (const u of urls) {
    const res = await page.request.get(u);
    if (!res.ok()) continue;
    const body = await res.body();
    const text = /text\/|javascript|json|xml|svg/.test(res.headers()['content-type'] ?? '');
    total += text ? gzipSync(body).length : body.length;
  }
  return total;
}

for (const p of PAGES) {
  const url = SUB + p.path;

  test(`${p.name}: every mandatory data-req of CDC is present`, async ({ page }) => {
    await page.goto(url);
    for (const id of [...GLOBAL, ...p.req]) {
      const n = await page.locator(`[data-req="${id}"]`).count();
      expect(n, `${p.name}: data-req "${id}" missing (CDC mandatory element)`).toBeGreaterThan(0);
    }
  });

  if (p.crateName) {
    test(`${p.name}: the first title of main is the crate name`, async ({ page }) => {
      await page.goto(url);
      await expect(page.locator('main h1').first()).toHaveText(p.crateName!);
    });
  }

  for (const scheme of SCHEMES) {
    test(`${p.name}: axe has no serious or critical violation (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(url);
      const res = await new AxeBuilder({ page }).analyze();
      const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(bad.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} node(s)`), `${p.name} ${scheme}`).toEqual([]);
    });
  }

  test(`${p.name}: transferred weight (cold cache, CDC budget 160 KiB where it applies)`, async ({ page }) => {
    const bytes = await transferred(page, url);
    // Written to the test output for every theme, so the figures reach the report (00-base included).
    console.log(`[weight] ${THEME} ${p.name}: ${bytes} B = ${(bytes / 1024).toFixed(1)} KiB${p.budget ? ' (budget page)' : ' (measured only)'}`);
    if (CANDIDATE && p.budget) expect(bytes, `${p.name}: transferred weight over 160 KiB`).toBeLessThanOrEqual(BUDGET);
  });

  for (const w of WIDTHS) {
    test(`${p.name}: no horizontal overflow at ${w} px`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: 800 });
      await page.goto(url);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${p.name} at ${w} px`).toBeLessThanOrEqual(0);
    });
  }

  test(`${p.name}: internal links are not broken`, async ({ page, request }) => {
    await page.goto(url);
    const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => (a as HTMLAnchorElement).href));
    const origin = new URL(url).origin;
    const targets = [...new Set(hrefs.map((h) => h.split('#')[0]))].filter((h) => h.startsWith(origin + '/') && h !== url).slice(0, MAX_LINKS);
    const broken: string[] = [];
    for (const t of targets) {
      const r = await request.get(t);
      if (r.status() >= 400) broken.push(`${r.status()} ${t}`);
    }
    expect(broken, `${p.name}: internal links`).toEqual([]);
  });
}

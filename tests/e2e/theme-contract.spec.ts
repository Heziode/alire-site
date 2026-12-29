// Lot B5-4 and review r1 (F1, F2): the theme contract. It runs on EVERY build (00-base included, never ignored by the scope) and checks
// every OBLIGATOIRE element of the CAHIER (CAHIER-DES-CHARGES.md, §1 to §4) on the pages a theme may replace, by behaviour, not by
// structure: roles, accessible names, text, URLs, the data-req hooks, and the reference data read from src/generated at test time.
// Selectors used: getByRole, getByText, URL/href, [data-req], [data-testid]. No class of the socle, no layout of the socle.
// Review r3 (F5, F6): a list result is identified by its main link (role link, accessible name = the crate name, URL = crates/<name>.html),
// its row and cells by the roles row / cell / columnheader, explicit or implicit (a native <table> qualifies). No `data-name`.
// The coverage table (each OBLIGATOIRE row, its page, its assertion, and the rows not checked automatically with the reason) is in
// docs/themes.md, section "Couverture du contrat".
//
// Reference data (review r1): tzif (common crate, README), hal (long-description), aflex (long-description and an executable), septum
// (two executables, dependencies), curl (system package), gnat_native (toolchain, maintainers). A removed crate is checked on the fixture
// site by tombstone.spec.ts (the demo build has none).
import AxeBuilder from '@axe-core/playwright';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { test, expect, type Page } from './base';
import type { Locator } from '@playwright/test';
import { FIX, SUB } from './helpers';
import { THEME } from './theme';
import { stubGithub } from './code-forge';
import { factPlaces, factQuery } from './fact-places';
import { codeSourceOf } from '../../src/lib/code-browser/source.ts';
import { peopleOf } from '../../src/lib/people.ts';

const crates: any[] = JSON.parse(readFileSync(new URL('../../src/generated/crates.json', import.meta.url), 'utf8'));
const releases: any[] = JSON.parse(readFileSync(new URL('../../src/generated/releases.json', import.meta.url), 'utf8'));
const byName = (n: string) => crates.find((c) => c.name === n)!;
const latest = (n: string) => byName(n).versions[0];
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');

// Review r2 (F1): the reference orders of the list, computed from the data (src/generated), never read from the page. They mirror the
// search engine (src/lib/search/grammar.ts): names compared by code unit; "recently released" = latest release's added_on, newest first,
// no date last, ties A-Z.
const NAMES_AZ = crates.map((c) => c.name as string).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
const NEWEST = crates
  .map((c) => ({ n: c.name as string, u: (c.versions[0]?.added_on ?? '') as string }))
  .sort((a, b) => (a.u === b.u ? (a.n < b.n ? -1 : 1) : a.u < b.u ? 1 : -1))
  .map((x) => x.n);
/** The most frequent tag of the index (lower case, like the search grammar), and the crates that have it: the facet R6 clicks. */
const FACET_TAG = (() => {
  const m = new Map<string, number>();
  for (const c of crates) for (const t of new Set((c.tags as string[]).map((x) => x.toLowerCase()))) m.set(t, (m.get(t) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1])[0]![0];
})();
const WITH_FACET_TAG = new Set(crates.filter((c) => (c.tags as string[]).some((t) => t.toLowerCase() === FACET_TAG)).map((c) => c.name as string));
/** Lot F1-3: the crates by number of DIRECT dependents (crates whose latest release declares them, the crate itself excluded), most first,
 * ties A-Z: the order of `sort:dependents`, computed from the data. */
const MOST_USED = (() => {
  const n = (name: string) => crates.filter((c) => c.name !== name && (c.dependencies as { name: string }[]).some((d) => d.name === name)).length;
  return crates.map((c) => ({ name: c.name as string, k: n(c.name) })).sort((a, b) => b.k - a.k || (a.name < b.name ? -1 : 1)).map((x) => x.name);
})();
/** Lot F1-5: the most frequent tag that starts with "sp" (the first suggestion for "#sp"). */
const SP_TAG = (() => {
  const m = new Map<string, number>();
  for (const c of crates) for (const t of new Set((c.tags as string[]).map((x) => x.toLowerCase()))) if (t.startsWith('sp')) m.set(t, (m.get(t) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]![0];
})();

/** Review r2 (F2): the maintainer address as the build encodes it (rot18(base64(utf8(reverse(address))))), decoded here, independently of
 * public/assets/site.js, to compare the address a "Show email" button reveals with the data. */
function decodeEmail(obf: string): string {
  const rot18 = obf.replace(/[A-Za-z0-9]/g, (ch) => {
    const code = ch.charCodeAt(0);
    if (code >= 48 && code <= 57) return String.fromCharCode(48 + ((code - 48 + 5) % 10));
    const base = code >= 97 ? 97 : 65;
    return String.fromCharCode(base + ((code - base + 13) % 26));
  });
  return [...Buffer.from(rot18, 'base64').toString('utf8')].reverse().join('');
}

const GLOBAL = ['G1', 'G2', 'G3', 'G6', 'G7'];
const WIDTHS = [320, 390];
const SCHEMES = ['light', 'dark'] as const;
const MAX_LINKS = 80;
const BUDGET = 160 * 1024;
/** 00-base is not a candidate for the vote: its weights are measured and written, never asserted. */
const CANDIDATE = THEME !== '00-base';

// ---- helpers ----------------------------------------------------------------------------------------------------------------------------

/** Transferred bytes of a page with a cold cache (CDC §5): HTML, CSS, JS and fonts; text gzipped, binaries as transferred. */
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

/** The crates the list SHOWS, in their order (review r3, F6: no hook of the socle): a result is identified by its main link, a rendered
 * `link` whose URL is the crate page `crates/<name>.html` and whose accessible name starts with that name. Whatever the theme does with
 * the other results (removed, `hidden`, `display: none`), they have no rendered link. Each crate counts once. Lot F4: `scope` may be a
 * region of a page (a block of an Explore page). */
const shownNames = (scope: Page | Locator) =>
  scope.getByRole('link').evaluateAll((els) => {
    const out: string[] = [];
    for (const a of els as HTMLAnchorElement[]) {
      if (a.getClientRects().length === 0) continue;
      const m = /\/crates\/([^/]+)\.html$/.exec(new URL(a.href, location.href).pathname);
      if (!m) continue;
      const name = decodeURIComponent(m[1]!);
      const text = (a.getAttribute('aria-label') ?? a.textContent ?? '').trim();
      if (text.startsWith(name) && !/^[\w.-]/.test(text.slice(name.length)) && !out.includes(name)) out.push(name);
    }
    return out;
  });

/** The result row of a crate (role `row`, CDC R9), found by its main link, not by a hook of the socle (review r3, F6). */
const resultRow = (page: Page, name: string) =>
  page.getByRole('row').filter({ has: page.getByRole('link', { name: new RegExp(`^${esc(name)}(?![\\w.-])`) }) }).first();

/** The search box of the list page (a combobox or a searchbox named "Search crates"). */
const listBox = (page: Page) => page.getByRole('combobox', { name: /search crates/i }).or(page.getByRole('searchbox', { name: /search crates/i })).first();

/** The facet button of a tag in the region "Filters" (its name starts with the tag, `#` optional, then its count). */
const tagFacet = (page: Page, tag: string) =>
  page.getByRole('region', { name: 'Filters' }).getByRole('button', { name: new RegExp(`^#?${esc(tag)}\\b`, 'i') }).first();

/** The q parameter of the current URL. */
const urlQuery = (page: Page) => new URL(page.url()).searchParams.get('q') ?? '';

/** The plain start of a long description (markdown marks removed), to find it on the page. */
const snippet = (md: string) => md.replace(/[#*_`>\[\]()!-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30);

/** Every same-origin link of the page resolves (80 at most). */
async function linksResolve(page: Page, request: import('@playwright/test').APIRequestContext, url: string) {
  await page.goto(url);
  const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => (a as HTMLAnchorElement).href));
  const origin = new URL(url).origin;
  const targets = [...new Set(hrefs.map((h) => h.split('#')[0]))].filter((h) => h.startsWith(origin + '/') && h !== url).slice(0, MAX_LINKS);
  const broken: string[] = [];
  for (const t of targets) {
    const r = await request.get(t);
    if (r.status() >= 400) broken.push(`${r.status()} ${t}`);
  }
  return broken;
}

// ---- pages -----------------------------------------------------------------------------------------------------------------------------

const PAGES = {
  home: { path: '', name: 'home' },
  list: { path: 'crates.html', name: 'crates list' },
  tzif: { path: 'crates/tzif.html', name: 'crate tzif (source, README)' },
  hal: { path: 'crates/hal.html', name: 'crate hal (long description)' },
  aflex: { path: 'crates/aflex.html', name: 'crate aflex (long description, executable)' },
  septum: { path: 'crates/septum.html', name: 'crate septum (executables, dependencies)' },
  curl: { path: 'crates/curl.html', name: 'crate curl (system package)' },
  gnat: { path: 'crates/gnat_native.html', name: 'crate gnat_native (toolchain)' },
  licenses: { path: 'crates/termicap/licenses.html', name: 'crate termicap, Licenses tab (F3)' },
  notFound: { path: '404.html', name: '404' },
  // lot F4: the Explore pages (C40, C41) take every global check too (hooks, axe light and dark, overflow, links, weight measured only)
  exploreIndex: { path: 'explore.html', name: 'explore (landing)' },
  exploreSpark: { path: 'explore/spark.html', name: 'explore spark' },
  exploreEmbedded: { path: 'explore/embedded.html', name: 'explore embedded' },
} as const;

// ---- 1. global (every page, CDC §1) -----------------------------------------------------------------------------------------------------

for (const p of Object.values(PAGES)) {
  test.describe(`global, ${p.name}`, () => {
    test('G1-G7 hooks are present; G1 is the first focus stop, G2 goes home, G3 has the five menu entries, G7 links the status', async ({ page }) => {
      await page.goto(SUB + p.path);
      for (const id of GLOBAL) expect(await page.locator(`[data-req="${id}"]`).count(), `${id} missing`).toBeGreaterThan(0);
      await page.keyboard.press('Tab');
      await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
      const home = await page.getByRole('link', { name: 'Alire home' }).getAttribute('href');
      expect(new URL(home!, page.url()).href).toBe(SUB);
      const nav = page.getByRole('navigation', { name: 'Main' });
      for (const label of ['Docs', 'Install', 'Crates', 'Tags', 'Publish']) await expect(nav.getByRole('link', { name: label })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Site status' })).toHaveAttribute('href', /status\.html$/);
    });

    // Lot F4 (CDC C41): the menu has an entry "Explore" that opens the landing page of the Explore pages (/explore.html).
    test('C41 the menu has an Explore entry, to explore.html', async ({ page }) => {
      await page.goto(SUB + p.path);
      const entry = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Explore', exact: true });
      await expect(entry, 'C41: the menu has an Explore entry').toBeVisible();
      expect(new URL((await entry.getAttribute('href'))!, page.url()).href, 'C41: Explore opens explore.html').toBe(SUB + 'explore.html');
    });

    // G6, decision 23 (ux-analysis/DECISIONS-CONSOLIDEES-2026-12-12.md:206): the Light / Dark / System switch stays HIDDEN without JS (it cannot
    // work without it). With JS it is one compact button (lot HC) naming the state, which opens a menu of Light, Dark and System; System is checked.
    // The CDC line 74 is superseded on that point.
    test('G6 with JavaScript the switch is visible, named, and its menu offers Light, Dark and System, System checked by default', async ({ page }) => {
      await page.goto(SUB + p.path);
      const trigger = page.getByRole('button', { name: /^Theme:/ });
      await expect(trigger).toBeVisible();
      await trigger.click();
      const menu = page.getByRole('menu', { name: 'Theme' });
      await expect(menu.getByRole('menuitemradio')).toHaveText(['Light', 'Dark', 'System']);
      await expect(menu.getByRole('menuitemradio', { name: 'System' })).toHaveAttribute('aria-checked', 'true');
    });

    test('G6 without JavaScript the switch is hidden (decision 23: it cannot work without JS)', async ({ browser }) => {
      const ctx = await browser.newContext({ javaScriptEnabled: false });
      const page = await ctx.newPage();
      await page.goto(SUB + p.path);
      await expect(page.locator('[data-theme-menu]')).toBeHidden();
      await ctx.close();
    });

    test('G11 no e-mail address in the title or the meta description', async ({ page }) => {
      await page.goto(SUB + p.path);
      const title = await page.title();
      const meta = page.locator('meta[name="description"]');
      const desc = (await meta.count()) ? (await meta.getAttribute('content')) ?? '' : '';
      expect(title).not.toMatch(EMAIL);
      expect(desc).not.toMatch(EMAIL);
    });

    test('G12 every link that opens a new tab says so', async ({ page }) => {
      await page.goto(SUB + p.path);
      const names = await page.$$eval('a[target="_blank"]', (as) => as.map((a) => `${a.textContent} ${a.getAttribute('aria-label') ?? ''}`));
      for (const n of names) expect(n, 'external link without its new-tab hint').toMatch(/new tab/i);
    });

    test('G13 the historic URLs answer: /crates/<name>.html and /search/?q=', async ({ page }) => {
      const r1 = await page.goto(SUB + 'crates/tzif.html');
      expect(r1?.status()).toBe(200);
      const r2 = await page.goto(SUB + 'search/?q=hal');
      expect(r2?.status()).toBeLessThan(400);
    });

    test('G15 when the build shows the vote-preview or demo line, its text is the CDC text', async ({ page }) => {
      await page.goto(SUB + p.path);
      const note = page.getByRole('note', { name: 'Theme preview' });
      if ((await note.count()) === 0) return; // a production build has none (G15: absent en production)
      await expect(note.first()).toContainText(/only \d+ sample crates are rendered|data frozen on \d{4}-\d{2}-\d{2}/);
    });
  });
}

// G4 / G5: the header search is on the reading pages (crate, release) and absent from the home page and the list
test.describe('header search (G4, G5)', () => {
  test('G4 a reading page (crate) has the search in its header', async ({ page }) => {
    await page.goto(SUB + PAGES.tzif.path);
    await expect(page.locator('header').getByRole('search')).toHaveCount(1);
  });

  // B7-1 (review of pilot 05: a theme lost the autocomplete when it wanted the button, and this contract did not see it). With JS: typing
  // "gnat" in the header search shows suggestions (a listbox with options). H-A: with JS the box has no submit button, at focus and while
  // suggesting (the mounted island renders none); Enter submits the query to crates.html?q=.
  test('G4 with JS, the header search suggests crates as you type and has no submit button (H-A: owner decision, Enter submits)', async ({ page }) => {
    await page.goto(SUB + PAGES.tzif.path);
    const search = page.locator('header').getByRole('search');
    const box = search.getByRole('searchbox').or(search.getByRole('combobox')).or(search.getByRole('textbox')).first();
    await box.click();
    // H-A: with JS the header search has no Search button, before and after the first focus (hidden from the first paint, global.css)
    await expect(page.locator('header').getByRole('search').getByRole('button', { name: /search/i }).first()).toBeHidden();
    await page.keyboard.type('gnat', { delay: 30 });
    const list = page.locator('header').getByRole('listbox');
    await expect(list, 'a listbox of suggestions under the header search').toBeVisible({ timeout: 10_000 });
    const options = list.getByRole('option');
    await expect(options.first()).toBeVisible();
    expect(await options.count(), 'suggestions for "gnat"').toBeGreaterThan(0);
    await expect(options.first(), 'the first suggestion names a crate matching "gnat"').toContainText(/gnat/i);
    // H-A: while suggesting, the box still has no submit button (the island renders none)
    await expect(page.locator('header').getByRole('search').getByRole('button', { name: /search/i }).first(), 'H-A: no submit button while suggesting').toBeHidden();
    // H-A: Enter submits the query to the list page
    await box.press('Enter');
    await expect(page, 'H-A: Enter opens crates.html?q=gnat').toHaveURL(/crates\.html\?q=gnat$/);
  });

  // Lot F1-8 c (F1-5): the header search completes a `#tag` term: "#sp" opens a listbox of tag suggestions on an APG combobox (expanded,
  // controls the listbox, the active option by aria-activedescendant), the most used "sp…" tag first with its count, Enter accepts it.
  test('C34 (F1 c): the header search suggests tags for "#sp" (combobox and listbox), and Enter accepts the highlighted tag (JS)', async ({ page }) => {
    await page.goto(SUB + PAGES.tzif.path);
    const search = page.locator('header').getByRole('search');
    await search.getByRole('searchbox').or(search.getByRole('combobox')).or(search.getByRole('textbox')).first().click();
    const box = page.locator('header').getByRole('combobox').first();
    await expect(box, 'the live header box is a combobox').toBeVisible({ timeout: 10_000 });
    await page.keyboard.type('#sp', { delay: 30 });
    const list = page.locator('header').getByRole('listbox');
    await expect(list, 'F1 c: a listbox of tag suggestions').toBeVisible({ timeout: 10_000 });
    await expect(box).toHaveAttribute('aria-expanded', 'true');
    expect(await box.getAttribute('aria-controls'), 'F1 c: the combobox controls the listbox').toBe(await list.getAttribute('id'));
    const first = list.getByRole('option').first();
    await expect(first, `F1 c: the first suggestion is #${SP_TAG}`).toContainText(`#${SP_TAG}`);
    await expect(first, 'F1 c: each suggestion shows its number of crates').toContainText(/\d+\s+crates?/);
    expect(await list.getByRole('option').count()).toBeLessThanOrEqual(8);
    await page.keyboard.press('ArrowDown');
    expect(await box.getAttribute('aria-activedescendant'), 'F1 c: the highlighted option is the active descendant').toBe(await first.getAttribute('id'));
    await page.keyboard.press('Enter');
    await expect(box, 'F1 c: Enter accepts the tag (the term is completed, the page stays)').toHaveValue(new RegExp(`^#${esc(SP_TAG)}\\s?$`));
    await expect(page).toHaveURL(/crates\/tzif\.html/);
  });

  test('G5 the home page and the crates list have no header search', async ({ page }) => {
    for (const p of [PAGES.home, PAGES.list]) {
      await page.goto(SUB + p.path);
      expect(await page.locator('header').getByRole('search').count(), p.name).toBe(0);
    }
  });
});

// ---- 2. home (CDC §2) ----------------------------------------------------------------------------------------------------------------------

test.describe('home (CDC §2)', () => {
  test('A1 one h1 and the factual line', async ({ page }) => {
    await page.goto(SUB);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByText(/package manager and crate registry for/).first()).toBeVisible();
  });

  test('A2 the main search is in the first view: a search box, and without JS a GET form to crates.html', async ({ page, browser }) => {
    await page.goto(SUB);
    await expect(page.getByRole('combobox', { name: 'Search crates' }).or(page.getByRole('searchbox', { name: 'Search crates' })).first()).toBeVisible();
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const nojs = await ctx.newPage();
    await nojs.goto(SUB);
    const action = await nojs.evaluate(() => [...document.forms].map((f) => f.getAttribute('action') ?? '').find((a) => a.endsWith('crates.html')) ?? null);
    expect(action, 'a GET form to crates.html').not.toBeNull();
    await ctx.close();
  });

  test('A4 the figures are links, each to the search (region "Index statistics" or "Index figures")', async ({ page }) => {
    await page.goto(SUB);
    // the figures are the links carrying a number (the tags link of the same block is not a figure)
    const figures = page.getByRole('region', { name: /Index (statistics|figures)/ }).getByRole('link').filter({ hasText: /\d/ });
    expect(await figures.count()).toBeGreaterThanOrEqual(5);
    for (const h of await figures.evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).getAttribute('href') ?? ''))) expect(h).toMatch(/crates\.html/);
  });

  test('A5 the as-of line: a date and the index commit (seven hex digits)', async ({ page }) => {
    await page.goto(SUB);
    await expect(page.getByText(/As of/).first()).toBeVisible();
    await expect(page.getByText(/\d{4}-\d{2}-\d{2}/).first()).toBeVisible();
    await expect(page.getByText(/index commit [0-9a-f]{7}/).first()).toBeVisible();
  });

  test('A6 the tags are reachable (All tags)', async ({ page }) => {
    await page.goto(SUB);
    await expect(page.getByRole('link', { name: /^All tags$/ }).first()).toHaveAttribute('href', /tags\.html$/);
  });

  test('G10 dates: an absolute day is visible, and the time element carries the datetime', async ({ page }) => {
    await page.goto(SUB);
    await expect(page.locator('time[datetime]').first()).toBeAttached();
    await expect(page.getByText(/\d{4}-\d{2}-\d{2}/).first()).toBeVisible();
  });
});

// ---- 3. list and search (CDC §3) ------------------------------------------------------------------------------------------------------------

test.describe('crates list and search (CDC §3)', () => {
  test('R1 h1 "Crates" with the usage phrase', async ({ page }) => {
    await page.goto(SUB + 'crates.html');
    await expect(page.getByRole('heading', { level: 1, name: 'Crates' })).toBeVisible();
    await expect(page.getByText(/Every crate of the index/)).toBeVisible();
  });

  test('R2 the search box has no suggestion dropdown on the list page', async ({ page }) => {
    await page.goto(SUB + 'crates.html');
    const box = page.getByRole('combobox', { name: /search crates/i }).or(page.getByRole('searchbox', { name: /search crates/i })).first();
    await expect(box).toBeVisible();
    await box.fill('hal');
    await page.waitForTimeout(400);
    expect(await page.getByRole('listbox').count()).toBe(0);
  });

  test('R3 the query syntax help lists every qualifier', async ({ page }) => {
    await page.goto(SUB + 'crates.html');
    const details = page.locator('details').filter({ hasText: 'Query syntax' });
    await details.locator('summary').click();
    // lot F1: `view:` (cards/table) and `sort:dependents` are terms of the grammar too (CratesIndexData.syntax gives the whole help)
    for (const q of ['#tag', '-#tag', '@login', 'depends:', 'target:', 'is:', 'state:', 'sort:', 'os:', 'view:', 'dependents']) await expect(details).toContainText(q);
  });

  test('R4 the query is in the URL and Back restores the page without it (JS)', async ({ page }) => {
    await page.goto(SUB + 'crates.html');
    const box = page.getByRole('combobox', { name: /search crates/i }).or(page.getByRole('searchbox', { name: /search crates/i })).first();
    await box.fill('aws');
    await box.press('Enter');
    await expect(page).toHaveURL(/[?&]q=aws/);
    await page.goBack();
    await expect(page).not.toHaveURL(/[?&]q=aws/);
  });

  test('R5 the result count is announced in a status region', async ({ page }) => {
    await page.goto(SUB + 'crates.html?q=hal');
    await expect(page.getByRole('status').filter({ hasText: /\d/ }).first()).toBeAttached();
  });

  test('R6 the filters region is there with counts', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(SUB + 'crates.html?q=%23spark');
    const filters = page.getByRole('region', { name: 'Filters' });
    await expect(filters).toBeAttached();
    expect(await filters.getByText(/\d+/).count()).toBeGreaterThan(0);
  });

  test('R6 clicking a tag facet filters: pressed, the query holds the term, the list shows exactly the crates with the tag (JS)', async ({ page }) => {
    // review r2 (F1): the facet is exercised, its effect compared with the data (FACET_TAG = the most frequent tag of the index)
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(SUB + 'crates.html');
    const facet = tagFacet(page, FACET_TAG);
    await expect(facet, `facet #${FACET_TAG} in region "Filters"`).toBeVisible();
    await expect(facet, 'the facet shows the count of the data').toContainText(String(WITH_FACET_TAG.size));
    expect((await shownNames(page)).length, 'before the click: the full list').toBe(crates.length);
    await facet.click();
    await expect(facet, 'the clicked facet is pressed').toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => urlQuery(page), { message: 'R6: the URL query holds the facet term' }).toMatch(new RegExp(`#${esc(FACET_TAG)}\\b`, 'i'));
    await expect(listBox(page), 'R6: the search box holds the facet term').toHaveValue(new RegExp(`#${esc(FACET_TAG)}\\b`, 'i'));
    await expect.poll(async () => (await shownNames(page)).length, { message: `R6: the list shows the ${WITH_FACET_TAG.size} crates tagged #${FACET_TAG}` }).toBe(WITH_FACET_TAG.size);
    const notTagged = (await shownNames(page)).filter((n) => !WITH_FACET_TAG.has(n));
    expect(notTagged, `R6: every crate shown has the tag #${FACET_TAG}`).toEqual([]);
    // a second click removes the filter: the full list is back
    await facet.click();
    await expect(facet).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(async () => (await shownNames(page)).length, { message: 'R6: the second click removes the filter' }).toBe(crates.length);
  });

  test('R7 the sort control offers relevance, name in both orders and newest, and sorts by name', async ({ page }) => {
    await page.goto(SUB + 'crates.html');
    const sort = page.getByRole('combobox', { name: 'Sort' });
    await expect(sort).toBeVisible();
    const labels = await sort.locator('option').allTextContents();
    expect(labels.join('|')).toMatch(/relevance/i);
    expect(labels.join('|')).toMatch(/name/i);
    expect(labels.join('|')).toMatch(/new|recent/i);
    await sort.selectOption({ label: labels.find((l) => /^name/i.test(l) && !/desc|↓/i.test(l)) ?? labels[1]! });
    const first = await page.getByRole('row').nth(1).textContent();
    expect(first).toContain(crates.map((c) => c.name).sort()[0]!);
  });

  test('R7 each sort orders the list as the data says: name A-Z, name Z-A, recently released; relevance puts the exact name first (JS)', async ({ page }) => {
    // review r2 (F1): the four sorts of the CDC are applied and the first results compared with orders computed from src/generated
    const TOP = 8;
    const DESC = /desc|z\s*[–-]\s*a|↓/i;
    /** The label of the option the test needs: `ok` says which (name A-Z, name Z-A, newest, relevance). */
    const labelOf = async (what: string, ok: (l: string) => boolean) => {
      const labels = (await sort.locator('option').allTextContents()).map((l) => l.trim());
      const l = labels.find(ok);
      expect(l, `R7: a sort option "${what}" among ${labels.join(' | ')}`).toBeTruthy();
      return l!;
    };
    const AZ = (l: string) => /name/i.test(l) && !DESC.test(l);
    const ZA = (l: string) => /name/i.test(l) && DESC.test(l);
    await page.goto(SUB + 'crates.html');
    const sort = page.getByRole('combobox', { name: 'Sort' });
    await expect(sort).toBeVisible();
    const pick = async (label: string, expected: string[], what: string) => {
      await sort.selectOption({ label });
      await expect.poll(async () => (await shownNames(page)).slice(0, TOP), { message: `R7 ${what}: the first ${TOP} crates` }).toEqual(expected.slice(0, TOP));
    };
    // the list starts A-Z (no query): Z-A first, then newest, then back to A-Z, so each sort is a real change of order
    await pick(await labelOf('name Z-A', ZA), [...NAMES_AZ].reverse(), 'name Z-A');
    await pick(await labelOf('recently released', (l) => /new|recent/i.test(l)), NEWEST, 'recently released');
    await pick(await labelOf('name A-Z', AZ), NAMES_AZ, 'name A-Z');
    // relevance needs a text query: "hal" matches several crates, one of them sorts A-Z before "hal"; relevance puts "hal" first
    const box = listBox(page);
    await box.fill('hal');
    await box.press('Enter');
    await expect.poll(async () => (await shownNames(page)).length, { message: 'R7: the query "hal" narrows the list' }).toBeLessThan(crates.length);
    // lot F1: the sort may be a term of the query (`sort:name`), which typing a new query replaces: name A-Z is chosen again on "hal"
    await sort.selectOption({ label: await labelOf('name A-Z', AZ) });
    const isAz = (xs: string[]) => xs.every((x, i) => i === 0 || xs[i - 1]! < x);
    await expect.poll(async () => isAz(await shownNames(page)), { message: 'R7 name A-Z on "hal": the shown crates are in A-Z order' }).toBe(true);
    const az = await shownNames(page);
    expect(az[0], 'reference data: a crate matching "hal" sorts before "hal"').not.toBe('hal');
    await sort.selectOption({ label: await labelOf('relevance', (l) => /relevance/i.test(l)) });
    await expect.poll(async () => (await shownNames(page))[0], { message: 'R7 relevance on "hal": the crate named "hal" is first' }).toBe('hal');
    expect([...(await shownNames(page))].sort(), 'R7: a sort changes the order, not the set').toEqual([...az].sort());
  });

  test('R8 without JavaScript the full list is in the page (one row per crate)', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto(SUB + 'crates.html');
    // one result per crate, each identified by its main link (review r3, F6), and the full set of the data
    expect([...(await shownNames(page))].sort(), 'R8: every crate of the data has its result without JS').toEqual(NAMES_AZ);
    await ctx.close();
  });

  test('R9 cards and table are two views of one list, switched by a control (radios "Cards" and "Table")', async ({ page }) => {
    await page.goto(SUB + 'crates.html');
    const group = page.getByRole('group', { name: 'View' });
    const cards = group.getByRole('radio', { name: 'Cards' });
    const table = group.getByRole('radio', { name: 'Table' });
    await expect(cards).toBeAttached();
    await table.check({ force: true });
    await expect(table).toBeChecked();
    await expect(page.getByRole('table').first()).toBeAttached();
    expect(await page.getByRole('columnheader').count()).toBeGreaterThanOrEqual(3);
    await cards.check({ force: true });
    await expect(cards).toBeChecked();
  });

  test('R9 switching cards <-> table changes what is shown and keeps the query, the active filter and the results (JS)', async ({ page }) => {
    // review r2 (F1): the switch is exercised. Same DOM for both views (CDC R9): what must change is the rendering. The table view shows
    // its column headers, the cards view does not; the rows are laid out differently. The query, the pressed facet, the URL and the
    // list of results are the same before and after each switch. Lot F1: the view is a term of the query (`view:table`), so the box and
    // the URL may gain or lose that one term; everything else in them is kept (compared without the view: term).
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(SUB + 'crates.html');
    const box = listBox(page);
    await box.fill('hal');
    await box.press('Enter');
    const facet = tagFacet(page, FACET_TAG);
    await facet.click();
    await expect(facet).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => urlQuery(page)).toMatch(new RegExp(`hal.*#${esc(FACET_TAG)}|#${esc(FACET_TAG)}.*hal`, 'i'));
    await expect.poll(async () => (await shownNames(page)).every((n) => WITH_FACET_TAG.has(n))).toBe(true);
    const noView = (q: string) => q.split(' ').filter((t) => !/^view:/i.test(t)).join(' ');
    const urlNoView = () => {
      const u = new URL(page.url());
      const q = noView(u.searchParams.get('q') ?? '');
      if (q) u.searchParams.set('q', q);
      else u.searchParams.delete('q');
      return u.toString();
    };
    const state = async () => ({ url: urlNoView(), box: noView(await box.inputValue()), pressed: await facet.getAttribute('aria-pressed'), shown: await shownNames(page) });
    const before = await state();
    expect(before.shown.length, 'the query and the facet leave some results').toBeGreaterThan(0);
    /** What the view renders: are the column headers drawn (more than a 1 px box), and the boxes of the first result row's cells. Headers,
     * rows and cells are found by their accessible roles (review r3, F5): explicit `role=` or native `<table>`/`<th>`/`<td>` alike. */
    const rendering = async () => {
      // drawn = more than 1 px in both directions once cut by every ancestor that clips (overflow, clip, clip-path: the sr-only pattern)
      const drawn = await page.getByRole('columnheader').evaluateAll((els) => els.map((e) => {
        if (getComputedStyle(e).visibility === 'hidden') return false;
        let { left, top, right, bottom } = e.getBoundingClientRect();
        for (let a = e.parentElement; a; a = a.parentElement) {
          const s = getComputedStyle(a);
          if (s.overflow === 'visible' && s.clip === 'auto' && s.clipPath === 'none') continue;
          const r = a.getBoundingClientRect();
          left = Math.max(left, r.left); top = Math.max(top, r.top); right = Math.min(right, r.right); bottom = Math.min(bottom, r.bottom);
        }
        return right - left > 1 && bottom - top > 1;
      }));
      const first = (await shownNames(page))[0]!;
      // the cells' boxes relative to the first cell (x, y, width): the layout of the row, wherever the row is on the page
      const cells = await resultRow(page, first).getByRole('cell').evaluateAll((els) => {
        const o = els[0]?.getBoundingClientRect();
        return els.map((c) => { const r = c.getBoundingClientRect(); return [Math.round(r.x - o!.x), Math.round(r.y - o!.y), Math.round(r.width)]; });
      });
      expect(cells.length, `R9: the result row of ${first} has cells`).toBeGreaterThan(0);
      return { headsDrawn: drawn.length > 0 && drawn.every(Boolean), anyHeadDrawn: drawn.some(Boolean), cells: JSON.stringify(cells) };
    };
    const group = page.getByRole('group', { name: 'View' });
    const cards = group.getByRole('radio', { name: 'Cards' });
    const table = group.getByRole('radio', { name: 'Table' });
    const startsWithTable = await table.isChecked();
    const views = startsWithTable ? [cards, table] : [table, cards];
    const seen: Record<string, Awaited<ReturnType<typeof rendering>>> = {};
    seen[startsWithTable ? 'table' : 'cards'] = await rendering();
    for (const v of views) {
      await v.check({ force: true });
      await expect(v).toBeChecked();
      const name = v === table ? 'table' : 'cards';
      seen[name] = await rendering();
      expect(await state(), `R9: switching to ${name} keeps the URL, the query, the pressed facet and the results`).toEqual(before);
    }
    expect(seen.table!.headsDrawn, 'R9: the table view shows its column headers').toBe(true);
    expect(seen.cards!.anyHeadDrawn, 'R9: the cards view does not show the column headers').toBe(false);
    expect(seen.cards!.cells, 'R9: the rows are laid out differently in the two views').not.toBe(seen.table!.cells);
  });

  test('R10 a row shows the name link, the version link to its release page, the tag links and the maintainer links', async ({ page }) => {
    await page.goto(SUB + 'crates.html');
    const row = resultRow(page, 'tzif');
    await expect(row.getByRole('link', { name: 'tzif', exact: true }).first()).toHaveAttribute('href', /crates\/tzif\.html$/);
    await expect(row.getByRole('link', { name: latest('tzif').version, exact: true })).toHaveAttribute('href', /tzif\/[^/]+\.html$/);
    expect(await row.getByRole('link', { name: /^#/ }).count()).toBeGreaterThan(0);
    expect(await row.getByRole('link', { name: /^@/ }).count()).toBeGreaterThan(0);
  });

  test('R12 a crate with many tags shows the first ones and a "more tags" disclosure', async ({ page }) => {
    await page.goto(SUB + 'crates.html');
    const row = resultRow(page, 'gid');
    await expect(row).toBeAttached();
    await expect(row.locator('details').filter({ hasText: /more tags?/i })).toHaveCount(1);
  });

  test('R13 a long crate name is shown whole (its link has the full name)', async ({ page }) => {
    await page.goto(SUB + 'crates.html');
    const longest = crates.map((c) => c.name).sort((a, b) => b.length - a.length)[0]!;
    await expect(page.getByRole('link', { name: longest, exact: true }).first()).toHaveAttribute('href', new RegExp(`crates/${esc(longest)}\\.html$`));
  });

  test('R14 an empty search explains it, offers "Clear search" and a link to the tags', async ({ page }) => {
    await page.goto(SUB + 'crates.html?q=zz_no_such_crate_zz');
    await expect(page.getByText(/no crates? (match|found|result)/i).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Clear search' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /tags/i }).first()).toBeVisible();
  });
});

// ---- lot F1: search "à la GitHub" (CDC C32–C35) ------------------------------------------------------------------------------------------------

/** The first shown result (main link, review r3 F6) and its row: place and width; and the CLS so far (shifts without recent input). */
async function firstResultBox(page: Page) {
  return page.evaluate(() => new Promise<{ name: string; left: number; top: number; width: number; cls: number }>((resolve) => {
    let cls = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries() as any[]) if (!e.hadRecentInput) cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    requestAnimationFrame(() => requestAnimationFrame(() => {
      for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
        if (a.getClientRects().length === 0) continue;
        const m = /\/crates\/([^/]+)\.html$/.exec(new URL(a.href, location.href).pathname);
        if (!m || !(a.textContent ?? '').trim().startsWith(decodeURIComponent(m[1]!))) continue;
        const r = (a.closest('[role="row"], tr, li') ?? a).getBoundingClientRect();
        resolve({ name: m[1]!, left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), cls });
        return;
      }
      resolve({ name: '', left: -1, top: -1, width: -1, cls });
    }));
  }));
}

test.describe('lot F1 search (CDC C32–C35)', () => {
  // F1-8 a: the query is the one source of truth: a filter click writes its term into the box, and a term typed in the box presses the filter.
  test('C32 (F1 a): a tag facet and the box are one: a click writes #tag into the box, typing #tag presses the facet (JS)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(SUB + 'crates.html');
    const box = listBox(page);
    const facet = tagFacet(page, FACET_TAG);
    await expect(facet).toBeVisible();
    await expect(facet).toHaveAttribute('aria-pressed', 'false');
    await facet.click();
    await expect(box, 'F1 a: the click writes the term into the box').toHaveValue(new RegExp(`(^|\\s)#${esc(FACET_TAG)}(\\s|$)`, 'i'));
    await facet.click();
    await expect(box, 'F1 a: a second click takes it out').not.toHaveValue(new RegExp(`#${esc(FACET_TAG)}`, 'i'));
    await box.fill(`#${FACET_TAG}`);
    await expect(facet, 'F1 a: typing the term presses the facet').toHaveAttribute('aria-pressed', 'true');
    await box.fill('');
    await expect(facet, 'F1 a: erasing it releases the facet').toHaveAttribute('aria-pressed', 'false');
  });

  // F1-8 b: the sort by number of direct dependents, from the sort control and from the query term.
  test('C33 (F1 b): the sort control offers "dependents"; it and sort:dependents put the most used crates first (JS)', async ({ page }) => {
    await page.goto(SUB + 'crates.html');
    const sort = page.getByRole('combobox', { name: 'Sort' });
    await expect(sort).toBeVisible();
    const labels = (await sort.locator('option').allTextContents()).map((l) => l.trim());
    const label = labels.find((l) => /dependents|most used/i.test(l));
    expect(label, `F1 b: a sort option "dependents" among ${labels.join(' | ')}`).toBeTruthy();
    await sort.selectOption({ label: label! });
    await expect.poll(async () => (await shownNames(page)).slice(0, 3), { message: 'F1 b: the select puts the three most used crates first' }).toEqual(MOST_USED.slice(0, 3));
    await page.goto(SUB + 'crates.html?q=' + encodeURIComponent('sort:dependents'));
    await expect.poll(async () => (await shownNames(page)).slice(0, 3), { message: 'F1 b: sort:dependents in the URL, same order' }).toEqual(MOST_USED.slice(0, 3));
  });

  // Lot G1 (owner, 2026-12-18, theme 05: "a gap between the last character and the caret that grows as you type"): the coloured mirror
  // (F1-4) draws the text exactly where the input would. The caret's x is computed from the INPUT alone (its box, padding, scroll), plus
  // the width of the input's text, measured by a hidden DOM span that takes the input's computed text properties (the same shaping the
  // input uses; a canvas cannot apply font-feature-settings and measured 2.7 px off the DOM on theme 05). The mirror's text is measured by
  // a DOM range. Every live box (home, list, the header of a crate page), 1440 and 390 px, light and dark, with the caret at the end of a
  // real query, then of a text longer than the box (the input scrolls: the mirror follows), then at the start (Home). Fixture 71 fails here.
  test('C34 (G1): the coloured text of the live search boxes ends under the caret, also when the box scrolls (JS)', async ({ page }) => {
    test.setTimeout(240_000);
    const QUERY = '#spark @fabien-chouteau sort:dependents -#embedded view:table lorem ipsum dolor si';
    const LONG = `${QUERY} ${QUERY} ${QUERY}`;
    const measure = (input: HTMLInputElement | HTMLElement) => {
      const el = input as HTMLInputElement;
      const m = el.parentElement?.querySelector<HTMLElement>('[data-testid="query-mirror"]');
      if (!m || m.hidden || !m.firstElementChild) return null;
      const cs = getComputedStyle(el);
      const ref = document.createElement('span');
      ref.textContent = el.value;
      ref.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;left:0;top:0;';
      for (const p of Array.from(cs)) if (/^(font|letter|word|text-transform)/.test(p)) ref.style.setProperty(p, cs.getPropertyValue(p));
      document.body.appendChild(ref);
      const textWidth = ref.getBoundingClientRect().width;
      ref.remove();
      const r = el.getBoundingClientRect();
      const start = r.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft) + parseFloat(cs.textIndent) - el.scrollLeft;
      const range = document.createRange();
      range.selectNodeContents(m.firstElementChild);
      const mr = range.getBoundingClientRect();
      return { caret: start + textWidth, start, mirrorEnd: mr.right, mirrorStart: mr.left, scroll: el.scrollLeft, overflow: el.scrollWidth > el.clientWidth };
    };
    const boxes = [
      { name: 'home', path: PAGES.home.path, scope: (p: Page) => p.locator('main') },
      { name: 'list', path: PAGES.list.path, scope: (p: Page) => p.locator('main') },
      { name: 'header of tzif', path: PAGES.tzif.path, scope: (p: Page) => p.locator('header') },
    ];
    for (const width of [1440, 390]) {
      for (const scheme of ['light', 'dark'] as const) {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: scheme });
        for (const b of boxes) {
          const at = `${b.name}, ${width} px, ${scheme}`;
          await page.goto(SUB + b.path);
          await page.evaluate(() => document.fonts.ready);
          const scope = b.scope(page);
          const any = scope.getByRole('combobox', { name: /search crates/i }).or(scope.getByRole('searchbox', { name: /search crates/i })).first();
          if (b.name === 'header of tzif' && !(await any.isVisible())) continue; // a theme may fold its header search at 390 px (G4 checks it)
          await any.click();
          const box = scope.getByRole('combobox', { name: /search crates/i }).first();
          await expect(box, `${at}: the live box (a combobox)`).toBeVisible({ timeout: 10_000 });
          await box.pressSequentially(QUERY);
          const check = async (what: string, edge: 'end' | 'start') => {
            await expect.poll(async () => {
              const v = await box.evaluate(measure);
              if (!v) return 'no visible mirror';
              const d = edge === 'end' ? v.mirrorEnd - v.caret : v.mirrorStart - v.start;
              return Math.abs(d) <= 1 ? 'aligned' : `${edge} of the mirror's text ${d.toFixed(1)} px from the ${edge === 'end' ? 'caret' : 'input text start'}`;
            }, { message: `G1 ${at}, ${what}`, timeout: 3_000 }).toBe('aligned');
          };
          await check('caret at the end of the real query', 'end');
          // the owner's case (2026-12-18): a short query, where the gap grew per glyph and is not hidden by a scrolled text (a narrow box may still scroll it)
          await box.fill('#spark');
          await check('caret at the end of a short query', 'end');
          await box.fill(LONG);
          await box.press('End');
          expect((await box.evaluate(measure))?.overflow, `${at}: the long text overflows the box`).toBe(true);
          expect((await box.evaluate(measure))?.scroll, `${at}: the input scrolled to the caret`).toBeGreaterThan(0);
          await check('caret at the end of a text longer than the box (scrolled)', 'end');
          await box.press('Home');
          await check('caret at the start (scrolled back)', 'start');
          // C34 (theme padding, header 13 px): at any padding a theme sets (the frame's --query-px), the scrolled text still ends under the caret.
          // The padding is set on the frame (the SearchField's [data-slot="search-field"]) as a theme would; the End key then moves the caret.
          for (const px of ['0.75rem', '2rem', '3.5rem']) {
            await box.evaluate((el: Element, v: string) => (el.closest('[data-slot="search-field"]') as HTMLElement | null)?.style.setProperty('--query-px', v), px);
            await box.press('End');
            await check(`caret at the end of the scrolled text, --query-px ${px}`, 'end');
          }
          await box.evaluate((el: Element) => (el.closest('[data-slot="search-field"]') as HTMLElement | null)?.style.removeProperty('--query-px'));
          // review r3: the caret goes to the END of the scrolled text (scrollLeft > 0) before the resize, so the mirror's scroll must follow
          // the resize. The viewport goes 1440 -> 1024 -> 1440 (390 -> 1440 -> 390); after each step the caret check runs again and the
          // input and the mirror must carry no style attribute (review r1 F1).
          await box.press('End');
          expect((await box.evaluate(measure))?.scroll, `${at}: scrolled before the resize`).toBeGreaterThan(0);
          const other = width === 1440 ? 1024 : 1440;
          for (const w of [other, width]) {
            await page.setViewportSize({ width: w, height: 900 });
            await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
            await check(`caret at the end of the scrolled text after a resize to ${w} px`, 'end');
            expect(await box.evaluate((el: Element) => [el, el.parentElement?.querySelector('[data-testid="query-mirror"]')].some((e) => e?.hasAttribute('style'))), `${at}: no style attribute after a resize to ${w} px`).toBe(false);
          }
          await box.fill('');
          await box.press('Escape');
        }
      }
    }
  });

  // F1-8 d: "no layout shift" of the list page holds for EVERY theme, its own list template included: the first result keeps its place
  // and its width from the server HTML (scripts blocked) to the hydrated page, and the cumulative layout shift stays under 0.01.
  test('C35 (F1 d): the list page does not shift when it hydrates: the first result keeps its place and width, CLS < 0.01 (JS)', async ({ page, browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const before = await ctx.newPage();
    await before.route(/\/_astro\/.*\.js$/, (r) => r.abort());
    await before.goto(SUB + 'crates.html');
    const b = await firstResultBox(before);
    await ctx.close();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(SUB + 'crates.html', { waitUntil: 'networkidle' });
    await expect(page.getByRole('status').filter({ hasText: /\d/ }).first()).toBeAttached();
    await page.waitForTimeout(500);
    const a = await firstResultBox(page);
    console.log(`[F1 d] ${b.name}: before hydration x=${b.left} y=${b.top} w=${b.width}; after x=${a.left} y=${a.top} w=${a.width}; CLS ${a.cls.toFixed(4)}`);
    expect(b.name, 'F1 d: a result is in the server HTML').not.toBe('');
    expect([a.name, a.left, a.top, a.width], 'F1 d: the first result keeps its place and width').toEqual([b.name, b.left, b.top, b.width]);
    expect(a.cls, 'F1 d: cumulative layout shift of the hydrated page').toBeLessThan(0.01);
  });
});

// ---- 4. crate page and its tabs (CDC §4) -----------------------------------------------------------------------------------------------------

test.describe('crate page, README tab (CDC §4)', () => {
  test('C2 the h1 is the crate name alone', async ({ page }) => {
    await page.goto(SUB + PAGES.tzif.path);
    const h1 = page.getByRole('heading', { level: 1 });
    await expect(h1).toHaveText('tzif');
    expect(await h1.getByRole('link').count()).toBe(0);
  });

  test('C3 the install block: library (alr with + alr get), executable (alr install), toolchain (select), system package (none)', async ({ page }) => {
    await page.goto(SUB + PAGES.tzif.path);
    await expect(page.getByText('alr with tzif').first()).toBeVisible();
    await expect(page.getByText('alr get tzif').first()).toBeVisible();
    await page.goto(SUB + PAGES.aflex.path);
    await expect(page.getByText('alr install aflex').first()).toBeVisible();
    await page.goto(SUB + PAGES.gnat.path);
    await expect(page.getByText('alr toolchain --select gnat_native').first()).toBeVisible();
    await page.goto(SUB + PAGES.curl.path);
    await expect(page.getByText(/alr (with|install|get|toolchain) curl/)).toHaveCount(0);
  });

  test('C4 each command has a Copy button that confirms "Copied" (JS)', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(SUB).origin });
    await page.goto(SUB + PAGES.tzif.path);
    await page.getByRole('button', { name: /^Copy/ }).first().click();
    await expect(page.getByText('Copied').first()).toBeVisible({ timeout: 2000 });
  });

  test('C39 without the Clipboard API (http origin), the Copy button is shown and confirms "Copied" (JS)', async ({ page }) => {
    // an http origin has no navigator.clipboard: removed before the page's scripts run; the copy goes through document.execCommand
    await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); });
    await page.goto(SUB + PAGES.tzif.path, { waitUntil: 'load' });
    const btn = page.getByRole('button', { name: /^Copy.*alr with tzif/ }).first();
    await expect(btn, 'the Copy button of "alr with tzif" is shown without the Clipboard API').toBeVisible();
    await page.waitForTimeout(300); // a theme script that hides it late (on load) must be caught
    await expect(btn).toBeVisible();
    await btn.click();
    await expect(page.getByText('Copied').first()).toBeVisible({ timeout: 2000 });
  });

  test('C5 the executables are listed (septum), and the toolchain note is shown', async ({ page }) => {
    await page.goto(SUB + PAGES.septum.path);
    for (const e of byName('septum').executables ?? []) await expect(page.getByText(e).first()).toBeVisible();
    await page.goto(SUB + PAGES.gnat.path);
    await expect(page.getByText(/toolchain/i).first()).toBeVisible();
  });

  // C6 amended 2026-12-17 (owner principle 2026-12-16, decision 05): each fact once on the page, placement free. The facts element is
  // still there; WHERE the version, the date, the licence and the counts are is the theme's choice, and "T2 each fact once" (below)
  // checks that each is printed exactly once on the README page.
  test('C6 the key facts: a facts element on the crate page (each fact once: test "T2 each fact once")', async ({ page }) => {
    await page.goto(SUB + PAGES.tzif.path);
    // the facts are the element with the hook data-req="C6" (any layout, any theme); its name is not part of the contract
    await expect(page.locator('[data-req="C6"]').first()).toBeVisible();
  });

  // H-B (owner, 2026-12-18): no "Project files" fact; "API documentation" (not "Documentation"); ONE People block: each person once, with
  // role words, the forge logins apart. The expected people are the data's (peopleOf), not a count copied from a run.
  test('H-B the facts: no "Project files", "API documentation", and each person once in the People block', async ({ page }) => {
    await page.goto(SUB + PAGES.tzif.path);
    const facts = page.locator('[data-req="C6"]').first();
    // every facts element of the page (a theme may place a second one): no "Project files" fact anywhere in them
    await expect(page.locator('[data-req="C6"]').locator('dt', { hasText: /^Project files$/ }), 'H-B: no "Project files" fact').toHaveCount(0);
    await expect(facts.locator('dt', { hasText: /^API documentation$/ }), 'H-B: the documentation fact is named "API documentation"').toHaveCount(1);
    await expect(facts.locator('dt', { hasText: /^Documentation$/ })).toHaveCount(0);
    const expected = peopleOf(byName('tzif'));
    expect(expected.length, 'H-B reference data: tzif has people').toBeGreaterThan(0);
    // the count is either the text of the one [data-people-count] element, or the value of that attribute on the People block (a theme
    // that shows no count); either way it must be the exact number of people
    const countNode = page.locator('[data-people-count]');
    await expect(countNode, 'H-B: one People count').toHaveCount(1);
    const shown = await countNode.evaluate((el) => el.getAttribute('data-people-count') || (el.textContent ?? '').trim());
    expect(shown, 'H-B: the People count is the number of people in the data').toBe(String(expected.length));
    await expect(page.locator('[data-person]'), 'H-B: one list item per person').toHaveCount(expected.length);
    // the list follows peopleOf's order: item i is entry i, and each of its roles is printed as its word
    for (const [i, p] of expected.entries()) {
      const item = page.locator('[data-person]').nth(i);
      for (const role of p.roles) {
        await expect(item.locator(`[data-role="${role}"]`), `H-B: entry ${i} shows the role ${role} as a word`).toHaveText(role);
      }
    }
  });

  // H-B (owner decision, option a): each crate-CI result of a Builds page links to its result file AND its build log on the `results`
  // branch of alire-crates-ci (a `run_url` in the data, when there is one, replaces the log link). These two tests run on the FIXTURE
  // site, whose crate-CI results are the committed synthetic tree (tests/fixtures/crates-ci/make.mjs via scripts/build-fixture.mjs):
  // the live build only has the crate-CI data its environment synced (none in ci.yml). The crates are the fixture's (ci-fixture.json).
  const fx = JSON.parse(readFileSync(new URL('../../.fixture-build/ci-fixture.json', import.meta.url), 'utf8')) as Record<'recent' | 'grouped', { name: string; version: string }>;
  test('H-B builds: each result links to its result file and its build log', async ({ page }) => {
    const ci = JSON.parse(readFileSync(new URL('../../.fixture-build/src/generated/ci.json', import.meta.url), 'utf8')) as { crates: Record<string, Record<string, unknown[][]>> };
    const name = fx.recent.name;
    expect(ci.crates[name]?.[fx.recent.version]?.length ?? 0, 'H-B reference data: the fixture crate has results for its latest release').toBeGreaterThan(0);
    await page.goto(FIX + `crates/${name}/builds.html`);
    const logs = page.locator('[data-builds-latest] a[data-build-log]');
    expect(await logs.count(), 'H-B: the Builds page links the build log of its results').toBeGreaterThan(0);
    await expect(page.locator('[data-builds-latest] a[data-result-file]'), 'H-B: one result-file link per build-log link').toHaveCount(await logs.count());
    const ok = /^https:\/\/github\.com\/alire-project\/alire-crates-ci\/(blob\/results\/status\/[^/]+\/[^/]+\/[^/]+\/[^/]+\/[^/]+\/gnat=[^/]+\/[^/]+\.yaml(\.log)?|actions\/runs\/\d+(\/job\/\d+)?)$/;
    for (const a of await logs.all()) {
      const href = (await a.getAttribute('href')) ?? '';
      expect(href, `H-B: a build-log link is a results-branch log or a run page: ${href}`).toMatch(ok);
    }
    await expect(logs.first(), 'H-B: the link names the build log for screen readers').toHaveAccessibleName(/View build log on GitHub/);
  });

  // review F1 (Codex terra): a matrix cell groups every result of one distribution and GNAT major; its OTHER results keep their own
  // links (folded in the cell's <details>, no JS), since the wide matrix hides the list that holds them all. Reference crate: the
  // fixture's `grouped` release (two recent results on ubuntu-24.04 with GNAT 14.x; was audio_base of the live crate-CI data).
  test('H-B builds, review F1: every other result of a grouped cell links to its build log and its result file', async ({ page }) => {
    await page.goto(FIX + `crates/${fx.grouped.name}/builds.html`);
    const cells = page.locator('[data-builds-matrix] td:has(details.builds-cell-more)');
    expect(await cells.count(), 'H-B reference data: audio_base has a grouped recent cell').toBeGreaterThan(0);
    const cell = cells.first();
    const others = cell.locator('li[data-other-result]');
    const n = await others.count();
    expect(n, 'H-B: a grouped cell lists its other results').toBeGreaterThan(0);
    // the summary states the same number ("+N")
    await expect(cell.locator('details.builds-cell-more > summary')).toContainText(`+${n}`);
    // every other result has its log AND its result file, on the results branch (or a run page)
    for (let i = 0; i < n; i++) {
      const li = others.nth(i);
      await expect(li.locator('a[data-build-log]'), `H-B: other result ${i + 1} links its build log`).toHaveCount(1);
      await expect(li.locator('a[data-result-file]'), `H-B: other result ${i + 1} links its result file`).toHaveCount(1);
      const log = (await li.locator('a[data-build-log]').getAttribute('href')) ?? '';
      expect(log, `H-B: other result ${i + 1} log is on alire-crates-ci`).toMatch(/^https:\/\/github\.com\/alire-project\/alire-crates-ci\//);
    }
    // the folded list is reachable: opening the details shows the first other result's log link
    await cell.locator('details.builds-cell-more > summary').click();
    await expect(others.first().locator('a[data-build-log]')).toBeVisible();
  });

  test('C7 each licence identifier is a link to choosealicense.com or spdx.org', async ({ page }) => {
    await page.goto(SUB + PAGES.tzif.path);
    // licenses is the SPDX expression of the record ("BSD-3-Clause", or "A OR B"): each identifier of it is a link
    const ids = String(byName('tzif').licenses).split(/\s+(?:OR|AND|WITH)\s+|[()]/).map((s) => s.trim()).filter(Boolean);
    for (const id of ids) {
      // the accessible name of the link also carries its "(opens in a new tab)" hint (G12): the identifier must start it
      await expect(page.getByRole('link', { name: new RegExp(`^${id.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')}\\b`) }).first()).toHaveAttribute('href', /choosealicense\.com|spdx\.org/);
    }
  });

  test('C8 each version number is a link to its release page', async ({ page }) => {
    await page.goto(SUB + PAGES.tzif.path);
    await expect(page.getByRole('link', { name: latest('tzif').version }).first()).toHaveAttribute('href', /tzif\/[^/]+\.html$/);
  });

  test('C9 the source is pinned: a git commit, an archive hash or a stated origin (release page)', async ({ page }) => {
    await page.goto(SUB + `crates/tzif/${latest('tzif').version}.html`);
    await expect(page.getByRole('heading', { name: 'Source (pinned)' })).toBeVisible();
    await expect(page.getByText(/Git commit|Archive|Per-platform origins|Unpinned origin/).first()).toBeVisible();
  });

  test('C10 the maintainers are links to the search by @login', async ({ page }) => {
    await page.goto(SUB + `crates/tzif/${latest('tzif').version}.html`);
    for (const login of latest('tzif').maintainers_logins ?? []) {
      await expect(page.getByRole('link', { name: `@${login}` })).toHaveAttribute('href', /crates\.html\?q=/);
    }
  });

  test('C11 each maintainer with an address has a "Show email" button that reveals a mailto link (JS)', async ({ page }) => {
    // the address (email_obf) is in the release record, not in the crate record
    const rel = releases.find((r: any) => r.crate === 'gnat_native' && r.version === latest('gnat_native').version);
    // H-B: one "Show email" button per PERSON with an address (maintainers and authors merged, peopleOf), not per maintainer record
    const withMail = peopleOf(rel ?? {}).filter((p) => p.email_obf).length;
    await page.goto(SUB + `crates/gnat_native/${latest('gnat_native').version}.html`);
    expect(await page.getByRole('button', { name: /Show email/, includeHidden: true }).count()).toBe(withMail);
    if (withMail > 0) {
      await page.getByRole('button', { name: /Show email/ }).first().click();
      await expect(page.locator('a[href^="mailto:"]').first()).toBeAttached();
    }
  });

  test('C11 without JS no maintainer address is in the page and no "Show email" button is shown', async ({ browser }) => {
    // review r2 (F2): the addresses of the data, decoded, must not be in the HTML (anti-harvesting), and the buttons are hidden
    const rel = releases.find((r: any) => r.crate === 'gnat_native' && r.version === latest('gnat_native').version);
    const addrs = peopleOf(rel ?? {}).filter((p) => p.email_obf).map((p) => decodeEmail(p.email_obf!));
    expect(addrs.length, 'reference data: gnat_native has maintainers with an address').toBeGreaterThan(0);
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    const res = await page.goto(SUB + `crates/gnat_native/${latest('gnat_native').version}.html`);
    const html = (await res!.text()).toLowerCase();
    for (const a of addrs) expect(html.includes(a.toLowerCase()), `C11: the address of a maintainer is in the HTML without JS`).toBe(false);
    expect(html.match(EMAIL)?.[0] ?? null, 'C11: no e-mail address in clear in the HTML').toBeNull();
    expect(await page.locator('a[href^="mailto:"]').count(), 'C11: no mailto link without JS').toBe(0);
    await expect(page.getByRole('button', { name: /Show email/ }), 'C11: the buttons are hidden without JS').toHaveCount(0);
    await ctx.close();
  });

  test('C11 each "Show email" button reveals the address of ITS maintainer as a mailto link (JS)', async ({ page }) => {
    // review r2 (F2): every button is clicked, the address shown and the mailto are compared with the data of that maintainer
    const rel = releases.find((r: any) => r.crate === 'gnat_native' && r.version === latest('gnat_native').version);
    const people = (rel?.maintainers ?? []).filter((m: any) => m.email_obf && m.name) as { name: string; email_obf: string }[];
    expect(people.length, 'reference data: gnat_native has named maintainers with an address').toBeGreaterThan(1);
    await page.goto(SUB + `crates/gnat_native/${latest('gnat_native').version}.html`);
    for (const m of people) {
      const addr = decodeEmail(m.email_obf);
      expect(await page.content(), `C11: the address of ${m.name} is not in the page before its click`).not.toContain(addr);
      const btn = page.getByRole('button', { name: new RegExp(`Show email.*\\bof ${esc(m.name)}$`) });
      await expect(btn, `C11: a "Show email" button named "of ${m.name}"`).toBeVisible();
      await btn.click();
      const link = page.getByRole('link', { name: addr, exact: true });
      await expect(link, `C11: the button of ${m.name} reveals ${m.name}'s address`).toBeVisible();
      await expect(link, `C11: the address of ${m.name} is a mailto link to it`).toHaveAttribute('href', `mailto:${addr}`);
    }
  });

  test('C30 the release page shows the changes since the previous release: its link, and a changed dependency, before and after, worded "Changed" (F5)', async ({ page }) => {
    // reference: the latest tzif release, whose manifest changes a dependency constraint (data: releases.json `diff`)
    const rel = releases.find((r: any) => r.crate === 'tzif' && r.version === latest('tzif').version);
    const dep = rel?.diff?.dependencies?.changed?.[0];
    expect(dep, 'C30 reference: the latest tzif release changes a dependency constraint (index data)').toBeTruthy();
    const plain = (p: unknown[]) => p.map((x) => (typeof x === 'string' ? x : '')).join('');
    await page.goto(SUB + `crates/tzif/${rel.version}.html`);
    const region = page.getByRole('region', { name: `Changes since ${rel.prev}` });
    await expect(region, `C30: a region named by its heading "Changes since ${rel.prev}"`).toBeVisible();
    await expect(region.getByRole('link', { name: `tzif ${rel.prev}`, exact: true }), 'C30: the previous release is a link to its page').toHaveAttribute('href', new RegExp(`tzif/${esc(rel.prev)}\\.html$`));
    const row = region.getByRole('listitem').filter({ hasText: plain(dep.name) }).filter({ hasText: plain(dep.from) }).filter({ hasText: plain(dep.to) });
    await expect(row.first(), `C30: one list item names ${plain(dep.name)}, ${plain(dep.from)} and ${plain(dep.to)}`).toBeVisible();
    await expect(row.first(), 'C30: the change is worded, not only coloured').toContainText('Changed');
    // review r1 F3: the direction. After the dependency name, the old constraint is read BEFORE the new one (a theme that shows
    // "^4.0.0 → ^3.0.0" fails here; fixture 88-contract-broken-release-order)
    const t = (await row.first().innerText()).replace(/\s+/g, ' ');
    const rest = t.slice(t.indexOf(plain(dep.name)) + plain(dep.name).length);
    const [iFrom, iTo] = [rest.indexOf(plain(dep.from)), rest.indexOf(plain(dep.to))];
    expect(iFrom >= 0 && iTo >= 0 && iFrom < iTo, `C30: "${plain(dep.from)}" (before) is read before "${plain(dep.to)}" (after) in "${t}"`).toBe(true);
  });

  test('C12 every tag of the crate is shown on its page', async ({ page }) => {
    await page.goto(SUB + PAGES.tzif.path);
    for (const t of byName('tzif').tags as string[]) {
      await expect(page.getByRole('link', { name: new RegExp(`^#?${t}$`) }).first(), `tag ${t}`).toBeAttached();
    }
  });

  test('C12 each tag link goes to the page of THAT tag or to the search "#tag", and the page exists', async ({ page, request }) => {
    // review r2 (F2): the destination of every tag link is compared with the tag of the data (CDC C12: tag page or `#tag` search)
    await page.goto(SUB + PAGES.tzif.path);
    for (const t of byName('tzif').tags as string[]) {
      const href = await page.getByRole('link', { name: new RegExp(`^#?${esc(t)}$`) }).first().getAttribute('href');
      const u = new URL(href ?? '', page.url());
      const tagPage = u.href === new URL(`tags/${t.toLowerCase()}.html`, SUB).href;
      const tagSearch = u.origin + u.pathname === new URL('crates.html', SUB).href && (u.searchParams.get('q') ?? '').toLowerCase() === `#${t.toLowerCase()}`;
      expect(tagPage || tagSearch, `C12: tag ${t} links to ${u.href}, not to tags/${t.toLowerCase()}.html nor to crates.html?q=#${t}`).toBe(true);
      expect((await request.get(u.href)).status(), `C12: the destination of tag ${t} exists`).toBe(200);
    }
  });

  test('C16 the sub-page navigation lists README, Versions (N), Dependencies (N), Dependents and Builds', async ({ page }) => {
    await page.goto(SUB + PAGES.tzif.path);
    const nav = page.getByRole('navigation', { name: 'Crate pages' });
    await expect(nav.getByRole('link', { name: /^README$/ })).toBeVisible();
    await expect(nav.getByRole('link', { name: /^Versions/ })).toContainText(String(byName('tzif').versions.length));
    await expect(nav.getByRole('link', { name: /^Dependencies/ })).toContainText(String(byName('tzif').dependencies.length));
    await expect(nav.getByRole('link', { name: /^Dependents/ })).toBeVisible();
    await expect(nav.getByRole('link', { name: /^Builds/ })).toBeVisible();
  });

  test('C17 the README shows the long description when the manifest has one (aflex, hal)', async ({ page }) => {
    await page.goto(SUB + PAGES.aflex.path);
    await expect(page.getByText(snippet(byName('aflex').long_description)).first()).toBeVisible();
    await page.goto(SUB + PAGES.hal.path);
    await expect(page.getByText(snippet(byName('hal').long_description)).first()).toBeVisible();
  });

  test('C18 the provenance line says which text is shown (long description or README)', async ({ page }) => {
    // CAHIER C18: the provenance names the source of the text: the long-description of the manifest, or the README
    await page.goto(SUB + PAGES.aflex.path);
    await expect(page.getByText(/long-description/).first()).toBeVisible();
    await page.goto(SUB + PAGES.tzif.path);
    await expect(page.getByText(/README/).first()).toBeVisible();
  });

  test('C21 the images of the README each have an alternative text', async ({ page }) => {
    await page.goto(SUB + PAGES.tzif.path);
    const imgs = await page.locator('main img').evaluateAll((els) => els.map((e) => (e as HTMLImageElement).hasAttribute('alt')));
    expect(imgs.every(Boolean)).toBe(true);
  });

  test('C22 the variants: a toolchain and a system package are labelled as such', async ({ page }) => {
    await page.goto(SUB + PAGES.gnat.path);
    await expect(page.getByText('toolchain', { exact: false }).first()).toBeVisible();
    await page.goto(SUB + PAGES.curl.path);
    await expect(page.getByText('system package', { exact: false }).first()).toBeVisible();
  });

  test('C29 the summary on the README page: the first dependencies (at most five) and a "Depends on" heading', async ({ page }) => {
    await page.goto(SUB + PAGES.septum.path);
    await expect(page.getByText(/depends on/i).first()).toBeVisible();
    for (const d of (byName('septum').dependencies as any[]).slice(0, 5).map((x) => x.name)) {
      await expect(page.getByRole('link', { name: d }).first(), `dependency ${d}`).toBeAttached();
    }
  });

  // Lot T2 (CDC C6 amended 2026-12-17; owner principle 2026-12-16 "ne pas dupliquer les données"): on the README page of a crate each
  // fact is printed ONCE, wherever the theme puts it (tab, header, facts grid, column): the latest version, the day of the latest release,
  // the licence (each SPDX identifier as many times as the expression holds it), the number of dependencies, the number of direct
  // dependents, and "+ N via provides" (at most once: optional on the README page). Expected values from the data (crates.json,
  // dependents.json), places found by tests/e2e/fact-places.ts (author text left out; how each fact is recognised is described there).
  // 00-base before T2: version 3 times (header, fact, "License tree of <v>"), date twice (Latest release, Last updated), licence twice,
  // each count 4 times. Negative fixtures: 74-contract-broken-dup-count (summary heading "Used by (N)" back: fails on "T2: tzif direct
  // dependents"), 73-contract-broken-dup-version (a second "Latest release <v>" line: fails on "T2: tzif version"),
  // 72-contract-broken-dup-license (review r1 F1: "License: <expression>" as plain text: fails on "T2: tzif licence BSD-3-Clause also
  // printed as plain text").
  test('T2 each fact once: version, date, licence, dependencies, direct dependents and via provides each printed once on the README page (tzif, hal, gnat_native)', async ({ page }) => {
    const dj = JSON.parse(readFileSync(new URL('../../src/generated/dependents.json', import.meta.url), 'utf8'));
    for (const name of ['tzif', 'hal', 'gnat_native']) {
      const q = factQuery(byName(name), dj);
      // the reference crates have a dated latest release and an "Indexed since" day apart from it (two facts, two days)
      expect(q.date, `T2 reference data: ${name} has a dated latest release`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(String(byName(name).indexed_since ?? '').slice(0, 10), `T2 reference data: ${name} indexed_since differs from its latest release day`).not.toBe(q.date);
      await page.goto(SUB + `crates/${name}.html`);
      const at = await page.evaluate(factPlaces, q);
      const where = (xs: string[]) => xs.join(' | ') || 'nowhere';
      expect.soft(at.version, `T2: ${name} version ${q.version} printed once, found in: ${where(at.version)}`).toHaveLength(1);
      expect.soft(at.date, `T2: ${name} date ${q.date} of the latest release printed once, found in: ${where(at.date)}`).toHaveLength(1);
      for (const { id, n } of q.licenses) {
        expect.soft(at.licenses[id], `T2: ${name} licence ${id} linked ${n} time(s) (as in ${byName(name).licenses}), found: ${where(at.licenses[id])}`).toHaveLength(n);
      }
      // review r1 F1: nor written again as plain text (outside its links and the navigation): the README's licence line names the
      // dependencies' licenses, never the crate's own expression
      expect.soft(at.licenseText, `T2: ${name} licence ${byName(name).licenses} also printed as plain text in: ${where(at.licenseText)}`).toEqual([]);
      expect.soft(at.deps, `T2: ${name} dependencies count ${q.deps} printed once, found in: ${where(at.deps)}`).toHaveLength(1);
      expect.soft(at.direct, `T2: ${name} direct dependents count ${q.direct} printed once, found in: ${where(at.direct)}`).toHaveLength(1);
      expect.soft(at.via.length, `T2: ${name} "+ ${q.via} via provides" printed at most once, found in: ${where(at.via)}`).toBeLessThanOrEqual(1);
    }
  });
});

// ---- lot F3: declared licenses (CDC C31) ------------------------------------------------------------------------------------------------
// Reference crate: termicap (demo set; its latest release has a case() dependency, win32ada when os = windows, whose manifest declares no
// license: one node "to verify"). Expected values are read from src/generated/license-graph.json (the edges the data step resolved).

const licenseGraph: { releases: Record<string, { licenses: string[]; deps: { name: string; condition: { on: string; is: string }[]; target: any }[] }> } =
  JSON.parse(readFileSync(new URL('../../src/generated/license-graph.json', import.meta.url), 'utf8'));
const LIC_CRATE = 'termicap';
// Review r1 F2: a second reference with descendants (tzif: gnatcoll -> libgpr -> xmlada, depth 4, an external gnat provider), so a theme that
// renders only the direct dependencies fails.
const LIC_TREES = [LIC_CRATE, 'tzif'];

interface ExpectedNode { crate: string; version: string | null; depth: number; condition: string | null; status: 'to verify' | 'external' | 'unresolved' | null }
/** Every node a complete tree must show, walked from the data step's edges like scripts/lib/license-tree.mts: a release once (a repeated
 * release is a reference, not expanded again), virtual names through their providers (the virtual node itself is not listed: its name is a
 * prefix of its providers'), externals and unresolved names. Status asserted: a release declaring no license -> "to verify", an external
 * node -> "external", an unresolved one -> "unresolved" (free-text licenses are "to verify" too, but recognising SPDX is the data step's job). */
function expectedLicenseNodes(crate: string, version: string): ExpectedNode[] {
  const out: ExpectedNode[] = [];
  const seen = new Set<string>();
  const cond = (c: { on: string; is: string }[]) => (c.length ? c.map((x) => `${x.on} = ${x.is}`).join(' and ') : null);
  const release = (c: string, v: string, depth: number, condition: string | null) => {
    const key = `${c}@${v}`;
    const rec = licenseGraph.releases[key];
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ crate: c, version: v, depth, condition, status: rec && rec.licenses.length === 0 ? 'to verify' : null });
    for (const e of rec?.deps ?? []) edge(e.name, e.target, depth + 1, cond(e.condition));
  };
  const edge = (name: string, t: any, depth: number, condition: string | null) => {
    if (t.kind === 'release') release(t.crate, t.version, depth, condition);
    else if (t.kind === 'external') { if (!seen.has(`ext:${t.crate}`)) { seen.add(`ext:${t.crate}`); out.push({ crate: t.crate, version: null, depth, condition, status: 'external' }); } }
    else if (t.kind === 'virtual') for (const p of t.providers) edge(p.crate, p, depth + 1, null);
    else out.push({ crate: name, version: null, depth, condition, status: 'unresolved' });
  };
  release(crate, version, 0, null);
  return out;
}

/** Review r1 F3: the notice says the licenses are DECLARED by the manifests, NOT verified, NOT legal advice, and the resolution is
 * INDICATIVE; each statement is shown and comes before the tree in reading order. */
async function expectNoticeBefore(page: Page, tree: import('@playwright/test').Locator) {
  const handle = await tree.elementHandle();
  for (const [what, re] of [
    ['declared by the manifests', /declared in the manifests/i], ['not verified', /not (verified|checked)/i],
    ['not legal advice', /not legal advice/i], ['indicative resolution', /indicative resolution/i],
  ] as const) {
    const el = page.getByText(re).first();
    await expect(el, `C31: the notice says "${what}"`).toBeVisible();
    const before = await el.evaluate((n, t) => Boolean(n.compareDocumentPosition(t as Node) & Node.DOCUMENT_POSITION_FOLLOWING), handle);
    expect(before, `C31: "${what}" comes before the tree`).toBe(true);
  }
}

test.describe('declared licenses (CDC C31, lot F3)', () => {
  test('C31 the crate navigation has a Licenses tab, to crates/<name>/licenses.html', async ({ page }) => {
    await page.goto(SUB + PAGES.tzif.path);
    const tab = page.getByRole('navigation', { name: 'Crate pages' }).getByRole('link', { name: /^Licenses/ });
    await expect(tab).toBeVisible();
    expect(new URL((await tab.getAttribute('href'))!, page.url()).pathname).toMatch(/\/crates\/tzif\/licenses\.html$/);
  });

  // The same expectations on the Licenses tab (latest release) and on the release page of that release (review r2 F4): the notice before
  // the tree, then every node of the whole tree with its case() condition and its status. On the release page the tree may be folded in a
  // <details>: every <details> holding it is opened first.
  for (const where of ['Licenses tab', 'release page'] as const) {
    for (const crate of LIC_TREES) {
      test(`C31 ${where} (${crate}): the notice ABOVE the tree, every node of the WHOLE tree (descendants included), conditions and statuses`, async ({ page }) => {
        const v = latest(crate).version as string;
        const nodes = expectedLicenseNodes(crate, v);
        if (crate === LIC_CRATE) {
          expect(nodes.some((n) => n.condition !== null), 'the reference release keeps a case() dependency').toBe(true);
          expect(nodes.some((n) => n.status === 'to verify'), 'the reference release has a node to verify').toBe(true);
        } else {
          expect(Math.max(...nodes.map((n) => n.depth)), `${crate}: the tree has descendants below the direct dependencies`).toBeGreaterThanOrEqual(2);
        }
        await page.goto(SUB + (where === 'Licenses tab' ? `crates/${crate}/licenses.html` : `crates/${crate}/${v}.html`));
        const name = new RegExp(`license tree of ${esc(crate)} ${esc(v)}`, 'i');
        const folded = page.getByRole('list', { name, includeHidden: true });
        await expect(folded, `C31: the ${where} holds the list "License tree of ${crate} ${v}"`).toHaveCount(1);
        await folded.evaluate((el) => { for (let d = el.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true; });
        const tree = page.getByRole('list', { name });
        await expect(tree).toBeVisible();
        await expectNoticeBefore(page, tree);
        for (const n of nodes) {
          // demo mode: a link to a crate outside the demo ends with "→ current site" between the name and the version
          const label = new RegExp(`(^|[^\\w])${esc(n.crate)}(\\s*→ current site)?${n.version ? `\\s+${esc(n.version)}` : ''}($|[^\\w.-])`);
          await expect(tree, `C31 ${where}: node ${n.crate} ${n.version ?? ''} (depth ${n.depth}) in the tree`).toContainText(label);
          // the node's own item: the innermost list item holding its label
          const own = tree.getByRole('listitem').filter({ hasText: label }).filter({ hasNot: page.getByRole('listitem').filter({ hasText: label }) }).first();
          if (n.condition) await expect(own, `C31 ${where}: ${n.crate} shows its case() condition`).toContainText(n.condition);
          if (n.status) await expect(own, `C31 ${where}: ${n.crate} is marked ${n.status}`).toContainText(new RegExp(n.status, 'i'));
        }
        if (crate === LIC_CRATE) await expect(page.getByText(/\d+ to verify/i).first()).toBeVisible();
        expect(await page.locator('main, body').first().innerText(), 'C31: no compatibility verdict').not.toMatch(/\bincompatible\b|\bcompatible with\b/i);
      });
    }
  }

  test('C31 the README page shows at most a summary, never the tree (budget of the README page)', async ({ page }) => {
    await page.goto(SUB + PAGES.tzif.path);
    await expect(page.getByRole('list', { name: /license tree of/i })).toHaveCount(0);
  });
});

// ---- lot L: alerts and OSADL verdicts (CDC C43) ------------------------------------------------------------------------------------------
// Reference crate: ashell (full build only; not in the demo set, frozen on themes/base): its latest release is ISC and depends on
// florist_blady (GPL-3.0-only): a level 1 alert under a permissive root, and the OSADL matrix says No for ISC with GPL-3.0-only.
// Expected values are read from the OSADL snapshot (data/osadl/meta.json), not written by hand.
const OSADL_PAGE = 'https://www.osadl.org/?id=3115';
const L_CRATE = 'ashell';
test.describe('alerts and OSADL verdicts (CDC C43, lot L)', () => {
  const osadlMeta: { exportTimestamp: string; licenceUrl: string } = JSON.parse(readFileSync(new URL('../../data/osadl/meta.json', import.meta.url), 'utf8'));
  const exportDate = osadlMeta.exportTimestamp.slice(0, 10);

  test('C43 the Licenses tab: the level 1 alert with its path, the OSADL synthesis above the tree, the verdict on the node', async ({ page }) => {
    await page.goto(SUB + `crates/${L_CRATE}/licenses.html`);
    const section = page.locator('[data-osadl-section]');
    await expect(section, 'C43: the Licenses tab holds the alerts and OSADL section').toHaveCount(1);
    await expect(section).toBeVisible();
    await expect(section.locator('[data-osadl-alert="florist_blady"]'), 'C43: the level 1 alert names florist_blady and its path').toContainText(/GPL-3\.0-only.*florist_blady.*path: ashell/s);
    await expect(section.locator('[data-osadl-level2="incompatible"]'), 'C43: the level 2 synthesis says incompatible per OSADL for at least one component').toContainText(/Incompatible per OSADL for at least one component/);
    await expect(section, `C43: the export date ${exportDate} is printed`).toContainText(`export of ${exportDate}`);
    await expect(section.locator(`a[href="${OSADL_PAGE}"]`).first(), 'C43: the OSADL source is linked').toBeVisible();
    await expect(section.locator(`a[href="${osadlMeta.licenceUrl}"]`).first(), 'C43: the CC-BY-4.0 licence is linked').toBeVisible();
    await expect(section, 'C43: the matrix is said to be work in progress').toContainText(/work in progress/i);
    await expect(section, 'C43: not legal advice').toContainText(/not legal advice/i);
    const tree = page.getByRole('list', { name: new RegExp(`license tree of ${L_CRATE} `, 'i') });
    await expect(tree).toBeVisible();
    const handle = await tree.elementHandle();
    const before = await section.evaluate((n, t) => Boolean(n.compareDocumentPosition(t as Node) & Node.DOCUMENT_POSITION_FOLLOWING), handle);
    expect(before, 'C43: the synthesis comes before the tree').toBe(true);
    await expect(tree.locator('[data-node-verdict="no"]').first(), 'C43: the florist_blady node is marked No per OSADL').toBeVisible();
    await expect(tree.locator('[data-node-alert]').first(), 'C43: the node carries the alert').toBeVisible();
  });

  test('C43 the release page of the latest ashell has the same synthesis', async ({ page }) => {
    const v = latest(L_CRATE).version as string;
    await page.goto(SUB + `crates/${L_CRATE}/${v}.html`);
    await expect(page.locator('[data-osadl-section]')).toHaveCount(1);
    await expect(page.locator('[data-osadl-section]').locator('[data-osadl-alert="florist_blady"]')).toHaveCount(1);
  });

  test('C43 the README page shows no OSADL synthesis (budget of the README page)', async ({ page }) => {
    await page.goto(SUB + PAGES.tzif.path);
    await expect(page.locator('[data-osadl-section]')).toHaveCount(0);
  });
});

test.describe('crate sub-pages (CDC §4)', () => {
  test('C23 Versions: each version is a link to its page', async ({ page }) => {
    await page.goto(SUB + 'crates/tzif/versions.html');
    for (const r of byName('tzif').versions as any[]) await expect(page.getByRole('link', { name: r.version }).first()).toBeAttached();
  });

  test('C24 Dependencies: each dependency is named on the page', async ({ page }) => {
    await page.goto(SUB + 'crates/septum/dependencies.html');
    for (const d of byName('septum').dependencies as any[]) await expect(page.getByText(d.name).first()).toBeVisible();
  });

  test('C25 Dependents: the page has its heading and the direct and indirect counts', async ({ page }) => {
    await page.goto(SUB + 'crates/hal/dependents.html');
    await expect(page.getByRole('heading').first()).toBeVisible();
    await expect(page.getByText(/direct/i).first()).toBeVisible();
    await expect(page.getByText(/indirect|transitive/i).first()).toBeVisible();
  });

  // C42 (lot F6): dependents via provides. Reference gnat_native: it provides gnat; coap_spark depends on gnat_native by name (Direct);
  // 115 crates depend on gnat with a constraint a provided version meets, asis (gnat =2019) with one none meets (data: dependents.json
  // `via_provides`, read here, never from the page). A region named "Via provides…" holds a group "Via provides: gnat" with its count, the
  // links of exactly those crates in name order, asis apart (a link, next to its constraint) under "Constraint not met by provided versions"; no direct dependent is in it
  // (fixture 77-contract-broken-provides lists coap_spark there and must fail on that assertion); a crate that provides nothing (tzif) has
  // no such region. Links are compared by their URL (crates/<name>.html), so a demo build's "→ current site" links count too.
  test('C42 Dependents via provides: gnat_native lists the crates depending on gnat apart from its direct dependents (F6)', async ({ page }) => {
    const dj = JSON.parse(readFileSync(new URL('../../src/generated/dependents.json', import.meta.url), 'utf8'));
    const via = dj.via_provides.gnat_native as { groups: { name: string; dependents: string[]; unmet: { name: string; constraint: string }[] }[]; total: number };
    const direct: string[] = dj.crates.gnat_native.direct;
    const g = via.groups.find((x) => x.name === 'gnat')!;
    expect(g && g.dependents.length > 40 && direct.length > 0, 'C42 reference data: gnat_native provides gnat, has direct dependents and more than 40 via gnat').toBe(true);
    await page.goto(SUB + 'crates/gnat_native/dependents.html');
    const region = page.getByRole('region', { name: /^Via provides\b/ });
    await expect(region, 'C42: a region named "Via provides…"').toBeVisible();
    // includeHidden: a long list may be folded (a closed <details>): its links count too
    const names = (await region.getByRole('link', { includeHidden: true }).evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href)))
      .map((h) => /\/crates\/([^/?#]+)\.html$/.exec(h)?.[1]).filter((n): n is string => !!n).map(decodeURIComponent);
    // the two lists are not mixed (checked first: it is what fixture 77 breaks, and its mixed list also changes the group's count)
    for (const d of direct) expect(names.includes(d), `C42: the direct dependent ${d} is not listed under Via provides`).toBe(false);
    await expect(region.getByRole('heading', { name: new RegExp(`^Via provides: gnat\\b.*\\b${g.dependents.length}\\b`) }), `C42: the group heading "Via provides: gnat" with its count ${g.dependents.length}`).toBeVisible();
    const unmet = new Set(g.unmet.map((u) => u.name));
    expect(names.filter((n) => !unmet.has(n)), 'C42: the crates via gnat, exactly, in name order').toEqual(g.dependents);
    // review r1 F1: each unmet crate is a LINK in the list item that shows its constraint (fixture 75-contract-broken-provides-unmet shows
    // "asis requires gnat =2019" without the link and must fail on this assertion), and the unmet links follow the via list, in name order
    for (const u of g.unmet) {
      const item = region.getByRole('listitem').filter({ hasText: new RegExp(`gnat\\s*${esc(u.constraint)}`) });
      await expect(item.getByRole('link').filter({ hasText: u.name }), `C42: the unmet crate ${u.name} is a link next to its constraint gnat ${u.constraint}`)
        .toHaveAttribute('href', new RegExp(`/crates/${esc(u.name)}\\.html$`));
    }
    if (g.unmet.length > 0) await expect(region.getByText(/constraint not met by provided versions/i).first(), 'C42: the unmet constraints are said apart').toBeAttached();
    expect(names, 'C42: the crates via gnat, then the crates with an unmet constraint, each in name order').toEqual([...g.dependents, ...g.unmet.map((u) => u.name)]);
    await page.goto(SUB + 'crates/tzif/dependents.html');
    await expect(page.getByRole('region', { name: /^Via provides\b/ }), 'C42: tzif provides nothing: no Via provides region').toHaveCount(0);
  });

  test('C26 Builds: the crate-CI matrix (or the sentence that the crate has no release)', async ({ page }) => {
    await page.goto(SUB + 'crates/tzif/builds.html');
    await expect(page.getByRole('heading', { name: /Crate-CI results|build/i }).first()).toBeVisible();
  });

  // C36 (lot F2): the Code tab. hal's latest release is a git commit on GitHub: the tab exists, its page holds the code browser's mount point
  // ([data-req="code-browser"]); with JS and the forge simulated (no network), the page lists the files and opens one. Behaviour only.
  test('C36 Code: hal has the tab "Code"; its page lists the files of the pinned commit read from the forge and opens one', async ({ page }) => {
    const src = codeSourceOf(latest('hal').origin)!;
    stubGithub(src.projectPath, src.ref, { 'README.md': 'HAL readme\n', 'src/hal.ads': 'package HAL is\nend HAL;\n' });
    await page.goto(SUB + PAGES.hal.path);
    const tab = page.getByRole('navigation', { name: 'Crate pages' }).getByRole('link', { name: /^Code$/ });
    await expect(tab, 'C36: the tab "Code" of a readable crate').toBeVisible();
    expect(new URL((await tab.getAttribute('href'))!, page.url()).href).toBe(SUB + 'crates/hal/code.html');
    await tab.click();
    await expect(page.locator('[data-req="code-browser"]'), 'C36: the mount point of the code browser').toHaveCount(1);
    await expect(page.getByRole('link', { name: 'README.md' }).first(), 'C36: the file list of the forge').toBeVisible();
    await page.goto(SUB + 'crates/hal/code.html#path=src/hal.ads');
    await expect(page.getByText('package HAL is').first(), 'C36: the text of a file').toBeVisible();
  });

  test('C36 Code: no tab and no page where the source is not readable (gnat_native, platform-specific; aws, a release asset)', async ({ page, request }) => {
    for (const name of ['gnat_native', 'aws']) {
      await page.goto(`${SUB}crates/${name}.html`);
      await expect(page.getByRole('navigation', { name: 'Crate pages' }).getByRole('link', { name: /^Code$/ }), name).toHaveCount(0);
      expect((await request.get(`${SUB}crates/${name}/code.html`)).status(), name).toBe(404);
    }
  });
});

// ---- 5. 404 --------------------------------------------------------------------------------------------------------------------------------

test.describe('404', () => {
  test('the 404 page has a heading and links back to the crate list and the home page', async ({ page }) => {
    await page.goto(SUB + '404.html');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'crate list' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'home page' })).toBeVisible();
  });
});

// ---- 5b. Explore pages (lot F4, CDC C40, C41) ---------------------------------------------------------------------------------------------
// The reference is src/generated/explore.json (scripts/lib/explore.mts, checked against an oracle by tests/unit/explore.test.mts). A theme
// keeps each block as a region named by its heading (a <section> labelled by its h2, a Panel), and every crate as a link to its page; the
// rest of the markup is free. Each check reads the CONTENT: the crates of each block in their order, the queries of the searches, the counts.

const explore: { topics: any[] } = JSON.parse(readFileSync(new URL('../../src/generated/explore.json', import.meta.url), 'utf8'));
const en = (n: number) => n.toLocaleString('en-US');
/** The crates.html links of a scope, in order: their decoded `q` and their visible text. */
const searchLinks = (scope: Locator) =>
  scope.getByRole('link').evaluateAll((els) => (els as HTMLAnchorElement[])
    .filter((a) => a.getClientRects().length > 0 && new URL(a.href, location.href).pathname.endsWith('/crates.html'))
    .map((a) => ({ q: new URL(a.href, location.href).searchParams.get('q') ?? '', text: (a.textContent ?? '').replace(/\s+/g, ' ').trim() })));

test.describe('Explore (lot F4, C40, C41)', () => {
  test('C41 the landing page explore.html has its h1 and a link to each Explore page', async ({ page }) => {
    await page.goto(SUB + 'explore.html');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    const hrefs = await page.getByRole('main').getByRole('link').evaluateAll((as) => as.map((a) => new URL((a as HTMLAnchorElement).href).pathname));
    for (const t of explore.topics) expect(hrefs.some((h) => h.endsWith(`/explore/${t.id}.html`)), `C41: explore.html links explore/${t.id}.html`).toBe(true);
  });

  for (const t of explore.topics) {
    const path = `explore/${t.id}.html`;
    test(`C40 a: ${path}: one h1, the figures, and each block lists the computed crates in their order`, async ({ page }) => {
      await page.goto(SUB + path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      // review r1 (F1): soft assertions, so a theme (or a negative fixture) sees every block that is wrong, not only the first one
      // Figures: each number is followed by its label ("58 crates", "29 maintainers", "16 updated…", "52 libraries"), in the region's text
      const figuresText = ((await page.getByRole('region', { name: 'Figures' }).innerText()) ?? '').replace(/\s+/g, ' ');
      for (const [label, n] of [['crates', t.all.count], ['maintainers', t.maintainers], ['updated', t.updated90], ['libraries', t.libraries.count]] as const) {
        expect.soft(figuresText, `C40: figure "${label}" = ${n}`).toMatch(new RegExp(`(^|\\D)${esc(en(n))}\\s+${label}\\b`));
      }
      const names = (block: string | RegExp) => shownNames(page.getByRole('region', { name: block }));
      expect.soft(await names('Start here'), 'C40: "Start here" = the most used crates, one per maintainer, in order').toEqual(t.start.map((c: any) => c.name));
      expect.soft(await names('Also widely used'), 'C40: "Also widely used" = the next ones by direct dependents, none of "Start here", in order').toEqual(t.widely.map((c: any) => c.name));
      expect.soft(await names('Recently updated'), 'C40: "Recently updated" = latest release first, at most two per maintainer').toEqual(t.recent.map((c: any) => c.name));
      const co = await searchLinks(page.getByRole('region', { name: /^Often tagged with/ }));
      expect.soft(co.map((x) => x.q), 'C40: "Often tagged with" = the shared tags, most first, each a search of both tags').toEqual(t.cotags.map((c: any) => c.query));
      co.forEach((x, i) => expect.soft(x.text, `C40: #${t.cotags[i]?.tag} shows its count`).toContain(en(t.cotags[i]?.count ?? -1)));
      const byTarget = page.getByRole('region', { name: 'By target' });
      if (t.targets) {
        // a target row is a list item of the region holding exactly one search link: its query, its text, its crates in order
        const rows = await byTarget.getByRole('listitem').evaluateAll((lis) => lis.map((li) => {
          const links = [...li.querySelectorAll('a[href]')] as HTMLAnchorElement[];
          const searches = links.filter((a) => new URL(a.href, location.href).pathname.endsWith('/crates.html'));
          const crates: string[] = [];
          for (const a of links) {
            const m = /\/crates\/([^/]+)\.html$/.exec(new URL(a.href, location.href).pathname);
            if (!m) continue;
            const name = decodeURIComponent(m[1]!);
            const text = (a.textContent ?? '').trim();
            if (text.startsWith(name) && !/^[\w.-]/.test(text.slice(name.length)) && !crates.includes(name)) crates.push(name);
          }
          return searches.length === 1 ? { q: new URL(searches[0]!.href, location.href).searchParams.get('q') ?? '', text: ((li as HTMLElement).innerText ?? '').replace(/\s+/g, ' '), crates } : null;
        }).filter((x) => x !== null));
        expect.soft(rows.map((x) => x!.q), 'C40: "By target" = one row per target with its search, most crates first').toEqual(t.targets.map((r: any) => r.query));
        t.targets.forEach((r: any, i: number) => {
          const row = rows[i];
          expect.soft(row?.text ?? '', `C40: "By target" row ${r.label}: its name`).toContain(r.label);
          expect.soft(row?.text ?? '', `C40: "By target" row ${r.label}: its count ${r.count}`).toMatch(new RegExp(`(^|\\D)${esc(en(r.count))} crates?\\b`));
          expect.soft(row?.crates ?? [], `C40: "By target" row ${r.label}: its crates, most direct dependents first`).toEqual(r.crates.map((c: any) => c.name));
        });
      } else {
        await expect.soft(byTarget, 'C40: no "By target" block on a topic without targets').toHaveCount(0);
      }
    });

    // F4-3: a ready-made search announces a count, and opening it shows exactly that many crates (the same for each "By target" row).
    test(`C40 b (F4-3): ${path}: the ready-made searches link crates.html?q=<query>, announce their count, and open exactly that many crates (JS)`, async ({ page }) => {
      test.setTimeout(240_000);
      await page.goto(SUB + path);
      const presets = await searchLinks(page.getByRole('region', { name: 'Ready-made searches' }));
      expect(presets.map((x) => x.q), 'C40: the ready-made searches, in order, each a link to crates.html?q=<its query>').toEqual(t.presets.map((p: any) => p.query));
      t.presets.forEach((p: any, i: number) => { if (!p.sortOnly) expect(presets[i]!.text, `C40: "${p.label}" announces ${p.count}`).toMatch(new RegExp(`(^|\\D)${en(p.count)}(\\D|$)`)); });
      for (const s of [...t.presets, ...(t.targets ?? [])]) {
        await page.goto(SUB + 'crates.html?q=' + encodeURIComponent(s.query));
        await expect.poll(async () => (await shownNames(page)).length, { message: `F4-3: "${s.query}" lists the ${s.count} crates announced`, timeout: 15_000 }).toBe(s.count);
      }
    });
  }
});

// ---- 6. weight, axe, overflow, links (every page of the contract) ---------------------------------------------------------------------------

// Décision du propriétaire (2026-12-16) : la liste /crates.html est mesurée, sans plafond. Seuls les READMEs de crate sont plafonnés.
const BUDGET_PAGES = new Set<string>(['tzif', 'hal']);
for (const [key, p] of Object.entries(PAGES)) {
  const url = SUB + p.path;

  test(`${p.name}: transferred weight (cold cache, CDC budget 160 KiB where it applies)`, async ({ page }) => {
    const bytes = await transferred(page, url);
    const budget = BUDGET_PAGES.has(key);
    console.log(`[weight] ${THEME} ${p.name}: ${bytes} B = ${(bytes / 1024).toFixed(1)} KiB${budget ? ' (budget page)' : ' (measured only)'}`);
    if (CANDIDATE && budget) expect(bytes, `${p.name}: transferred weight over 160 KiB`).toBeLessThanOrEqual(BUDGET);
  });

  for (const scheme of SCHEMES) {
    test(`${p.name}: axe has no serious or critical violation (${scheme})`, async ({ page }) => {
      // The crates list holds EVERY crate of the index (888 rows and their facets): one full-page scan measured 9.8-10.0 s on a fast
      // laptop, and hit the 30 s default on a GitHub runner (about 6x slower on this suite: e2e 13.7 min there, 2.3 min here). It gets
      // a budget to match, as crates-page.spec.ts already gives its whole-list scan (757ce0b); the check itself is unchanged.
      if (key === 'list') test.setTimeout(120_000);
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(url);
      const res = await new AxeBuilder({ page }).analyze();
      const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(bad.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} node(s)`), `${p.name} ${scheme}`).toEqual([]);
    });
  }

  for (const w of WIDTHS) {
    test(`${p.name}: no horizontal overflow at ${w} px`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: 800 });
      await page.goto(url);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${p.name} at ${w} px`).toBeLessThanOrEqual(0);
    });
  }

  test(`${p.name}: internal links are not broken`, async ({ page, request }) => {
    expect(await linksResolve(page, request, url), `${p.name}: internal links`).toEqual([]);
  });
}

// README at the pinned commit on crate and release pages (increment 4), on the FIXTURE site (scripts/build-fixture.mjs): the data
// step ran with the fixture fetcher (zero network) and served one synthetic README scenario to each of the first source crates that
// have a git origin on a trusted host (tests/fixtures/external/routes.mts readmeFixture). Which crate got which scenario is read
// from .fixture-build/src/generated/readme-status.json (fixture_scenarios); no live crate is named here (D-J14), and no assertion
// depends on what a live crate's README says.
import { readFileSync } from 'node:fs';
import { type Page } from '@playwright/test';
import { test, expect, isBadgeRequest } from './base';
import AxeBuilder from '@axe-core/playwright';
import { FIX, watch as baseWatch } from './helpers';
import { FIXTURE_ADDRESS, LONG_HTML_MD } from '../fixtures/readme/docs.mts';
import { IMAGE_HOSTS, isImageHostAllowed } from '../../src/lib/readme-forges.ts';

// D-J28: README images are loaded from the forge. The browser must NOT reach the real internet in a test: every request outside the site
// is logged here and handed on (route.fallback) to the no-real-network guard of tests/e2e/base.ts, which answers an allowed forge image with
// a 1x1 PNG and aborts and records the rest (the test then fails). This route never answers a request itself, so it cannot hide one from the
// guard. The CSP is still enforced by the browser BEFORE routing: an image the CSP forbids never reaches this handler, so "the image loaded"
// proves the CSP allows that host. The 302 that github.com/<o>/<r>/raw/... answers with (to raw.githubusercontent.com) cannot be replayed
// here (Playwright does not follow a fulfilled redirect): it was checked against the real host (curl -I) and the CSP text is asserted below.
const outside = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const log: string[] = [];
  outside.set(page, log);
  await page.route((u) => u.origin !== new URL(FIX).origin, (route) => {
    if (!isBadgeRequest(route.request().url())) log.push(route.request().url()); // the crate badge (D-J37) is asserted in badges.spec.ts
    return route.fallback();
  });
});
/** The site watcher, minus the requests this file answers itself (forge images): anything else outside the site is still a problem. */
function watch(page: Page, base: string) {
  const w = baseWatch(page, base);
  const forge = (p: string) => { const m = /^escaped request: GET (https:\/\/[^/]+)\//.exec(p); return !!m && (isImageHostAllowed(new URL(m[1]!).hostname) || new URL(m[1]!).hostname === 'raw.githubusercontent.com'); };
  return { problems: w.problems, assertClean: () => expect(w.problems.filter((p) => !forge(p)), w.problems.join('\n')).toEqual([]) };
}
const offSite = (urls: string[]) => urls.filter((u) => new URL(u).origin !== new URL(FIX).origin);

const gen = (f: string) => JSON.parse(readFileSync(`.fixture-build/src/generated/${f}`, 'utf8'));
const status = gen('readme-status.json') as {
  render: boolean; link_only: string[]; counts: Record<string, number>;
  crates: Record<string, { status: string; commit: string | null; reason: string | null }>; fixture_scenarios: Record<string, string>;
};
const crates = gen('crates.json') as { name: string; versions: { version: string }[] }[];
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const byLabel = (label: string): string => {
  const hit = Object.entries(status.fixture_scenarios).find(([, l]) => l === label)?.[0];
  if (!hit) throw new Error(`the fixture build has no crate for the README scenario "${label}" (the live index needs enough git/github source crates)`);
  return hit;
};
const url = (c: string) => `${FIX}crates/${c}.html`;
const releaseUrl = (c: string) => `${FIX}crates/${c}/${crates.find((x) => x.name === c)!.versions[0]!.version}.html`;

test('data step: each README scenario ends in exactly its status (rendered or one recorded negative status), the override wins over a served README', () => {
  const expected: Record<string, string> = {
    benign: 'rendered', hostile: 'rendered', text_only: 'rendered', too_large: 'too_large', not_found: 'not_found', symlink: 'not_found',
    fetch_failed: 'fetch_failed', cross_host_redirect: 'fetch_failed', nested: 'sanitizer_rejected', link_only_override: 'link_only',
    azip_html: 'rendered', script_html: 'rendered', relative_images: 'rendered', long_html: 'not_found', long_and_readme: 'rendered', long_unrenderable: 'rendered',
  };
  for (const [label, st] of Object.entries(expected)) expect(status.crates[byLabel(label)]!.status, label).toBe(st);
  expect(status.render).toBe(true);
  expect(status.link_only).toEqual([byLabel('link_only_override')]);
  // every source crate has a status; nothing is silently missing
  expect(Object.keys(status.crates).length).toBeGreaterThan(0);
  expect(status.counts.pending).toBe(0);
});

test('benign README on the crate page: frame, structure, links pinned to the commit, address behind a button, zero JS islands', async ({ page }) => {
  const c = byLabel('benign');
  const commit = status.crates[c]!.commit!;
  const w = watch(page, FIX);
  const res = await page.goto(url(c));
  expect(res!.status()).toBe(200);
  expect(await page.locator('astro-island').count()).toBe(0);
  const readme = page.locator('[data-readme]');
  await expect(readme).toHaveCount(1);
  await expect(readme).toHaveAttribute('data-readme-commit', commit);
  await expect(page.getByRole('heading', { level: 2, name: 'README' })).toBeVisible();
  // owner feedback #7: "owner/repo" links to the forge's tree at the pinned commit, the file name to the README there; the short sha is text
  await expect(readme.locator('[data-readme-frame]')).toHaveText(new RegExp(`^README from [^/\\s]+/[^/\\s]+ \\(opens in a new tab\\) at commit ${commit.slice(0, 12)} \\(README\\.md \\(opens in a new tab\\)\\), written by the author, not checked by Alire\\.$`));
  const tree = readme.locator('[data-provenance-tree]');
  const file = readme.locator('[data-provenance-file]');
  await expect(tree).toHaveAttribute('href', new RegExp(`^https://github\\.com/[^/@]+/[^/@]+/tree/${commit}$`));
  await expect(file).toHaveAttribute('href', new RegExp(`^https://github\\.com/[^/@]+/[^/@]+/blob/${commit}/README\\.md$`));
  for (const a of [tree, file]) {
    const u = new URL((await a.getAttribute('href'))!); // a valid URL, no "@<sha>" glued to the repository path
    expect(u.pathname).not.toContain('@');
    await expect(a).toHaveAttribute('target', '_blank');
  }
  await expect(readme.getByRole('heading', { level: 3, name: 'Fixture Project' })).toBeVisible();
  await expect(readme.getByRole('table')).toBeVisible();
  await expect(readme.locator('pre code.language-ada')).toContainText('Ada.Text_IO.Put_Line');
  await expect(readme.getByRole('link', { name: 'relative link' })).toHaveAttribute('href', new RegExp(`^https://github\\.com/.+/blob/${commit}/docs/guide\\.md$`));
  // the relative image is the forge's RAW file at the pinned commit (D-J28), shown as an <img>, not a link, not a local copy
  const logo = readme.getByRole('img', { name: 'logo' });
  await expect(logo).toHaveCount(1);
  await expect(logo).toHaveAttribute('src', new RegExp(`^https://github\\.com/[^/]+/[^/]+/raw/${commit}/docs/logo\\.png$`));
  await expect(logo).toHaveAttribute('loading', 'lazy');
  await expect(logo).toHaveAttribute('decoding', 'async');
  await expect(logo).toHaveAttribute('referrerpolicy', 'no-referrer');
  expect(await logo.getAttribute('srcset')).toBeNull();
  await logo.scrollIntoViewIfNeeded();
  // (github.com/.../raw/ is in the CSP; its redirect target raw.githubusercontent.com is asserted in the azip test)
  await expect.poll(() => logo.evaluate((i: HTMLImageElement) => [i.complete, i.naturalWidth])).toEqual([true, 1]);
  expect(await readme.locator('img').count()).toBe(1);
  await expect(readme.getByRole('link', { name: 'logo' })).toHaveCount(0);
  await expect(readme.getByRole('link', { name: 'relative link' })).toHaveAttribute('rel', 'nofollow ugc noopener noreferrer');
  await expect(readme.getByRole('link', { name: 'relative link (opens in a new tab)' })).toHaveAttribute('target', '_blank'); // owner feedback #2
  expect(await readme.getByRole('link', { name: 'anchor link' }).getAttribute('target')).toBeNull();
  // the pinned-commit link of increment 0 is kept next to the README
  await expect(page.getByRole('link', { name: /README at pinned commit/ })).toHaveAttribute('href', new RegExp(`/tree/${commit}$`));
  // the address is never text
  expect(await page.content()).not.toContain('acme-widgets');
  await expect(readme.getByRole('button', { name: 'Show email' })).toHaveCount(1);
  // an in-page link is a real mouse click (hit-tested): it lands on the prefixed id, visible below the sticky Sections bar
  await readme.getByRole('link', { name: 'anchor link' }).click();
  await expect(page).toHaveURL(/#user-content-usage$/);
  await expect(page.locator('#user-content-usage')).toHaveCount(1);
  w.assertClean();
});

// WCAG 2.4.11 (Focus Not Obscured) for a pointer user: after a mouse click on an in-page README link, the target heading is fully visible
// and not covered by the sticky Sections bar, at a phone and at a desktop width. The click itself must not be intercepted.
for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test.describe(`${viewport.width}px`, () => {
    test.use({ viewport });
    test(`in-page README link: the target is fully visible below the sticky Sections bar`, async ({ page }) => {
      const w = watch(page, FIX);
      await page.goto(url(byLabel('benign')), { waitUntil: 'networkidle' });
      const readme = page.locator('[data-readme]');
      const bar = readme.locator('[data-sticky-head]');
      await expect(bar).toHaveCount(1);
      await readme.getByRole('link', { name: 'anchor link' }).click();
      await expect(page).toHaveURL(/#user-content-usage$/);
      await page.waitForTimeout(400); // let a smooth scroll settle before measuring
      const { target, barBottom, hit, vh } = await page.evaluate(() => {
        const t = document.querySelector('#user-content-usage')!;
        const r = t.getBoundingClientRect();
        const b = document.querySelector('[data-readme] [data-sticky-head]')!.getBoundingClientRect();
        const h = document.elementFromPoint(r.left + Math.min(r.width, 40) / 2, r.top + r.height / 2);
        return { target: { top: r.top, bottom: r.bottom }, barBottom: b.bottom, hit: !!h && (t === h || t.contains(h)), vh: innerHeight };
      });
      expect(target.top, 'target below the sticky bar').toBeGreaterThanOrEqual(barBottom);
      expect(target.bottom, 'target inside the viewport').toBeLessThanOrEqual(vh);
      expect(hit, 'target is not covered at its centre').toBe(true);
      w.assertClean();
    });

    // Behaviour, not a CSS property: once the page has scrolled past the bar's place, the bar stays pinned at its top offset (top-20 = 5rem).
    test('the Sections bar stays pinned at the top while the page scrolls', async ({ page }) => {
      // a shorter window gives the fixture page enough scroll range to pass the bar's natural place (at 1440x900 the page is too short)
      await page.setViewportSize({ width: viewport.width, height: 500 });
      await page.goto(url(byLabel('benign')), { waitUntil: 'networkidle' });
      const bar = page.locator('[data-readme] [data-sticky-head]');
      const natural = await bar.evaluate((el) => el.getBoundingClientRect().top + scrollY);
      const maxScroll = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      const target = Math.min(natural + 120, maxScroll);
      await page.evaluate((y) => window.scrollTo(0, y), target);
      await page.waitForTimeout(100);
      const top = await bar.evaluate((el) => Math.round(el.getBoundingClientRect().top));
      expect(await page.evaluate(() => scrollY)).toBeGreaterThan(natural - 80);
      // the bar sits under the site header, whose real height varies with the width (it wraps on phones): pinned means its top is the header's bottom edge
      const headerBottom = await page.evaluate(() => Math.round(document.querySelector('header')!.getBoundingClientRect().bottom));
      expect(Math.abs(top - headerBottom), `bar top ${top}px, expected the header bottom ${headerBottom}px`).toBeLessThanOrEqual(2);
    });

    // r2 #4: the bar is pushed up near the card's bottom edge; an open Sections menu must still be whole and visible, not cut by the card.
    test('open Sections menu near the card bottom: the whole menu is in the viewport and not clipped', async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: 420 });
      await page.goto(url(byLabel('benign')), { waitUntil: 'networkidle' });
      // a long README: the fixture has three sections, so 40 more entries make the menu reach its height cap (the case that matters)
      await page.evaluate(() => {
        const ol = document.querySelector('[data-sections] ol')!;
        for (let i = 0; i < 40; i++) { const li = document.createElement('li'); li.innerHTML = `<a class="block" href="#extra-${i}">Extra section ${i}</a>`; ol.appendChild(li); }
      });
      // pin the bar (scroll past its natural place), as a reader scrolling down would, then open the menu near the card's end
      const natural = await page.locator('[data-sticky-head]').evaluate((el) => el.getBoundingClientRect().top + scrollY);
      const maxScroll = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      await page.evaluate((y) => window.scrollTo(0, y), Math.min(natural + 120, maxScroll));
      await page.waitForTimeout(100);
      // a real pointer click at the summary's pinned place; Locator.click() would first scroll the summary into the centre, which is not a reader's gesture
      const summary = await page.locator('[data-sections] summary').boundingBox();
      // the summary must be what a pointer reaches at its centre (the site header must not cover the bar)
      const onSummary = await page.evaluate(({ x, y }) => { const e = document.elementFromPoint(x, y); return !!e && !!e.closest('[data-sections] summary'); }, { x: summary!.x + summary!.width / 2, y: summary!.y + summary!.height / 2 });
      expect(onSummary, 'the Sections summary is reachable by a pointer (not under the site header)').toBe(true);
      await page.mouse.click(summary!.x + summary!.width / 2, summary!.y + summary!.height / 2);
      const nav = page.locator('[data-sections] nav');
      await expect(nav).toBeVisible();
      const box = await nav.boundingBox();
      const vh = await page.evaluate(() => innerHeight);
      expect(box!.y, 'menu top inside the viewport').toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height, `menu bottom ${Math.round(box!.y + box!.height)}px within the ${vh}px viewport`).toBeLessThanOrEqual(vh);
      // not clipped: the menu's bottom edge is hit-testable (a clipped part is not painted, so it cannot be hit)
      const hitInside = await page.evaluate(() => {
        const nav = document.querySelector('[data-sections] nav')!;
        const r = nav.getBoundingClientRect();
        const el = document.elementFromPoint(r.left + r.width / 2, r.bottom - 4);
        return !!el && (nav === el || nav.contains(el));
      });
      expect(hitInside, 'the menu bottom edge is painted, not clipped').toBe(true);
    });
  });
}

// Lot 4A: the ```ada block is highlighted at build time. Token colours come from classes + CSS keyed on the site's own [data-theme], so
// the theme toggle recolours without a re-render; no style attribute (the CSP forbids them) and no script beyond the site's own.
test('benign README: the ada block is highlighted, tokens differ between light and dark, switching the theme recolours them live', async ({ page }) => {
  const scripts: string[] = [];
  page.on('request', (r) => { if (r.resourceType() === 'script') scripts.push(new URL(r.url()).pathname); });
  await page.addInitScript(() => localStorage.setItem('alire-theme', 'light'));
  await page.goto(url(byLabel('benign')), { waitUntil: 'networkidle' });
  const code = page.locator('[data-readme] pre.shiki code.language-ada');
  await expect(code).toHaveCount(1);
  const keyword = code.locator('span', { hasText: /^with$/ });
  await expect(keyword).toHaveCount(1);
  expect(await page.locator('[data-readme] pre.shiki [style], [data-readme] pre.shiki[style]').count()).toBe(0);
  const colour = (l: typeof keyword) => l.evaluate((e) => getComputedStyle(e).color);
  const plainColour = () => code.evaluate((e) => getComputedStyle(e).color);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await colour(keyword)).toBe('rgb(215, 58, 73)'); // github-light keyword #d73a49
  const lightPlain = await plainColour();
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); // what the site's toggle does: no reload, no re-render
  expect(await colour(keyword)).toBe('rgb(249, 117, 131)'); // github-dark keyword #f97583
  expect(await colour(keyword)).not.toBe('rgb(215, 58, 73)');
  expect(await plainColour()).not.toBe(lightPlain);
  // the tokens carry both theme classes; the text is the source
  await expect(keyword).toHaveClass(/\bsl-d73a49\b.*\bsd-f97583\b|\bsd-f97583\b.*\bsl-d73a49\b/);
  await expect(code).toContainText('Ada.Text_IO.Put_Line ("hello");');
  // zero shiki in the browser: no script outside the site's own assets, none mentioning shiki
  expect(scripts.filter((s) => /shiki|textmate|oniguruma/i.test(s))).toEqual([]);
});

// The relative image `![logo](docs/logo.png)` is `img "logo"` (D-J28: the forge raw URL at the pinned commit).
test('benign README, aria snapshot of the README region', async ({ page }) => {
  await page.goto(url(byLabel('benign')));
  await expect(page.locator('[data-readme]')).toMatchAriaSnapshot(`
    - paragraph:
      - text: README from
      - link /^[^/ ]+\\/[^/ ]+ \\(opens in a new tab\\)$/:
        - /url: /^https:\\/\\/github\\.com\\/[^/@]+\\/[^/@]+\\/tree\\/[0-9a-f]{40}$/
      - text: at commit
      - code: /^[0-9a-f]{12}$/
      - text: (
      - link "README.md (opens in a new tab)":
        - /url: /^https:\\/\\/github\\.com\\/[^/@]+\\/[^/@]+\\/blob\\/[0-9a-f]{40}\\/README\\.md$/
      - text: ), written by the author, not checked by Alire.
    - heading "Fixture Project" [level=3]
    - paragraph:
      - text: A short intro with
      - strong: bold
      - text: ","
      - emphasis: italic
      - text: ","
      - code: inline code
      - text: ", a"
      - link "relative link (opens in a new tab)":
        - /url: /^https:\\/\\/github\\.com\\/.+\\/blob\\/[0-9a-f]{40}\\/docs\\/guide\\.md$/
      - text: and an
      - link "anchor link":
        - /url: "#user-content-usage"
      - text: .
    - heading "Usage" [level=4]
    - code: with Ada.Text_IO; procedure Main is begin Ada.Text_IO.Put_Line ("hello"); end Main;
    - table:
      - rowgroup:
        - row "Feature Supported":
          - columnheader "Feature"
          - columnheader "Supported"
      - rowgroup:
        - row "tables yes":
          - cell "tables"
          - cell "yes"
        - row "code yes":
          - cell "code"
          - cell "yes"
    - list:
      - listitem: "[x] a checked item"
      - listitem: "[ ] an open item"
    - paragraph:
      - img "logo"
    - paragraph:
      - text: "Contact:"
      - button "Show email"
    - heading "Usage" [level=4]
  `);
});

test('owner feedback #8: the release page (where the crate-CI "Matrix" link lands) shows its own data only, never the README', async ({ page }) => {
  const c = byLabel('benign');
  const res = await page.goto(releaseUrl(c));
  expect(res!.status()).toBe(200);
  await expect(page.locator('#ci')).toHaveCount(1);
  await expect(page.locator('[data-readme], [data-readme-frame], #readme')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Fixture Project' })).toHaveCount(0);
});

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`axe, ${scheme}`, () => {
    test.use({ colorScheme: scheme });
    for (const label of ['benign', 'hostile', 'text_only', 'azip_html', 'script_html', 'relative_images']) {
      test(`${label} README crate page: 0 WCAG violations`, async ({ page }) => {
        const w = watch(page, FIX);
        await page.addInitScript((s) => localStorage.setItem('alire-theme', s), scheme);
        await page.goto(url(byLabel(label)), { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
        await expect(page.locator('[data-readme]')).toHaveCount(1);
        const res = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        const summary = res.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' ;; ')}`);
        expect(summary, summary.join('\n')).toEqual([]);
        w.assertClean();
      });
    }
    test('long-description About section: 0 WCAG violations', async ({ page }) => {
      const w = watch(page, FIX);
      await page.addInitScript((s) => localStorage.setItem('alire-theme', s), scheme);
      await page.goto(url(byLabel('long_html')), { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      await expect(about(page).locator('img')).toHaveCount(4);
      const res = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      const summary = res.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' ;; ')}`);
      expect(summary, summary.join('\n')).toEqual([]);
      w.assertClean();
    });
    test('benign README release page: 0 WCAG violations', async ({ page }) => {
      await page.addInitScript((s) => localStorage.setItem('alire-theme', s), scheme);
      await page.goto(releaseUrl(byLabel('benign')), { waitUntil: 'networkidle' });
      const res = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      expect(res.violations.map((v) => v.id)).toEqual([]);
    });
  });
}

test('hostile README in a real browser: nothing runs, nothing but the forge image loads, ids stay prefixed and unique', async ({ page }) => {
  const c = byLabel('hostile');
  const dialogs: string[] = [];
  page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss(); });
  const w = watch(page, FIX); // any request outside the site (tracker pixels, frames, scripts) is a problem
  await page.goto(url(c), { waitUntil: 'networkidle' });
  expect(dialogs).toEqual([]);
  const facts = await page.evaluate(() => {
    const r = document.querySelector('[data-readme]')!;
    const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
    return {
      active: r.querySelectorAll('script, svg, iframe, object, embed, form, input, style, [onclick], [onerror], [onload], [style], [name]').length,
      imgSrcs: [...r.querySelectorAll('img')].map((i) => i.getAttribute('src')!),
      // the card's own heading (#readme, the page's h2) is the only id that is not the README's
      unprefixed: [...r.querySelectorAll('[id]')].map((e) => e.id).filter((id) => !id.startsWith('user-content-') && id !== 'readme'),
      hrefs: [...r.querySelectorAll('a[href]')].filter((a) => !a.closest('[data-sticky-head], [data-copy-md-wrap]')).map((a) => a.getAttribute('href')!),
      // the links of the card's own head (Sections jump menu, plain Markdown link) are the site's, not the author's
      noRel: [...r.querySelectorAll('a[href]')].filter((a) => !a.closest('[data-sticky-head], [data-copy-md-wrap]') && a.getAttribute('rel') !== 'nofollow ugc noopener noreferrer').length,
      dupes: ids.filter((id, i) => ids.indexOf(id) !== i),
      banners: document.querySelectorAll('#freshness-banner').length,
      readmeIds: document.querySelectorAll('#readme').length,
      text: r.textContent!,
    };
  });
  expect(facts.active).toBe(0);
  expect(facts.unprefixed).toEqual([]);
  expect(facts.noRel).toBe(0);
  expect(facts.dupes).toEqual([]);
  expect(facts.banners).toBe(0); // no staleness banner on a crate page (status.html only, D-J45), and the README cannot add one
  expect(facts.readmeIds).toBe(1);
  for (const h of facts.hrefs) expect(h, h).toMatch(/^(https:\/\/|#user-content-)/);
  // the raw HTML of the README is removed, not shown: no script text, no escaped markup
  expect(facts.text).not.toContain('alert(');
  expect(facts.text).not.toContain('<script');
  expect(facts.text).not.toContain('<svg');
  // owner feedback #3: the shields.io badges are images (alt kept); the fake trust badge is the author's claim, framed below
  await expect(page.locator('[data-readme] img[alt="verified by Alire"]')).toHaveAttribute('src', /^https:\/\/img\.shields\.io\//);
  // the one image left is the relative <img src=x onerror=...>: its src is under the forge raw URL, its handler is gone
  // + the two shields.io badges (owner feedback #3); the tracker pixels stay links, never loaded
  expect(facts.imgSrcs).toHaveLength(3);
  expect(facts.imgSrcs.slice(1).every((s) => s.startsWith('https://img.shields.io/'))).toBe(true);
  expect(facts.imgSrcs[0]).toMatch(/^https:\/\/github\.com\/[^/]+\/[^/]+\/raw\/[0-9a-f]{40}\/x$/);
  // the claim sits inside the "not checked by Alire" frame
  await expect(page.locator('[data-readme] [data-readme-frame]')).toContainText('written by the author, not checked by Alire');
  w.assertClean();
});

test('azip-like README: exactly 3 visible <img> on sourceforge.io, each inside a working <a href>; no local image path is requested', async ({ page }) => {
  const c = byLabel('azip_html');
  const w = watch(page, FIX);
  await page.goto(url(c), { waitUntil: 'networkidle' });
  const readme = page.locator('[data-readme]');
  const imgs = readme.locator('img');
  await expect(imgs).toHaveCount(3);
  const facts = await imgs.evaluateAll((els) => (els as HTMLImageElement[]).map((i) => ({
    src: i.src, alt: i.alt, loading: i.loading, decoding: i.decoding, policy: i.referrerPolicy, href: i.closest('a')?.href ?? null,
    visible: i.getBoundingClientRect().width > 0 && i.getBoundingClientRect().height > 0, loaded: i.complete && i.naturalWidth > 0,
  })));
  for (const f of facts) {
    expect(new URL(f.src).hostname, f.src).toBe('azip.sourceforge.io');
    expect(new URL(f.href!).hostname, `${f.src} is inside a link`).toBe('azip.sourceforge.io');
    expect([f.loading, f.decoding, f.policy, f.visible, f.loaded], f.src).toEqual(['lazy', 'async', 'no-referrer', true, true]);
  }
  expect(facts.map((f) => f.alt)).toEqual(['image', 'Tree view', 'Statistics']);
  // the link works: it is a real <a href> with the rel tokens, reachable by role and name
  await expect(readme.getByRole('link', { name: 'Tree view' })).toHaveAttribute('href', 'https://azip.sourceforge.io/azip_tree.png');
  await expect(readme.locator('a[href]:has(img)')).toHaveCount(3);
  expect(await readme.locator('a:has(img)').evaluateAll((as) => as.map((a) => a.getAttribute('rel')))).toEqual(Array(3).fill('nofollow ugc noopener noreferrer'));
  // the CSP of the page is the owner's list plus the two justified additions, and the browser honoured it for sourceforge.io (loaded above)
  const csp = (await page.locator('head > meta[http-equiv="Content-Security-Policy"]').getAttribute('content'))!; // the <meta> policy (no CSP header on Pages)
  expect(csp).toContain("img-src 'self' data: https://github.com https://gitlab.com https://codeberg.org https://sourceforge.net https://sourceforge.io https://a.fsdn.com https://*.sourceforge.io https://raw.githubusercontent.com https://img.shields.io https://badgen.net https://badges.gitter.im https://api.reuse.software https://codecov.io https://readthedocs.org;"); // + the README badge hosts (owner feedback #3)
  expect(offSite(outside.get(page)!).filter((u) => !u.startsWith('https://azip.sourceforge.io/'))).toEqual([]);
  expect(await page.content()).not.toContain('readme-assets');
  w.assertClean();
});

// L6: the About section (manifest long-description, no README) renders raw HTML through the README sanitizer and image rules.
const about = (page: Page) => page.locator('section[aria-labelledby="readme"] .prose-md');
test('azip-like long-description: the About section shows 3 visible <img> inside working links, no escaped markup, no script, relative image on the forge raw URL', async ({ page }) => {
  const c = byLabel('long_html');
  const commit = status.crates[c]!.commit!;
  const dialogs: string[] = [];
  page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss(); });
  const w = watch(page, FIX);
  await page.goto(url(c), { waitUntil: 'networkidle' });
  await expect(page.locator('section[aria-labelledby="readme"] h2')).toHaveText('About');
  await expect(page.locator('[data-readme]')).toHaveCount(0);
  const box = about(page);
  const thumbs = box.locator('a[href^="https://azip.sourceforge.io/"] > img');
  await expect(thumbs).toHaveCount(3);
  const facts = await thumbs.evaluateAll((els) => (els as HTMLImageElement[]).map((i) => ({
    src: i.src, alt: i.alt, href: i.closest('a')!.href, rel: i.closest('a')!.getAttribute('rel'), loading: i.loading, decoding: i.decoding, policy: i.referrerPolicy,
    visible: i.getBoundingClientRect().width > 0 && i.getBoundingClientRect().height > 0, loaded: i.complete && i.naturalWidth > 0,
  })));
  expect(facts.map((f) => [f.src, f.href, f.alt])).toEqual([
    ['https://azip.sourceforge.io/azip_recomp_mini.png', 'https://azip.sourceforge.io/azip_recomp.png', 'azip screenshot 1'],
    ['https://azip.sourceforge.io/azip_tree_mini.png', 'https://azip.sourceforge.io/azip_tree.png', 'azip screenshot 2'],
    ['https://azip.sourceforge.io/azip_stats_mini.png', 'https://azip.sourceforge.io/azip_stats.png', 'azip screenshot 3'],
  ]);
  for (const f of facts) expect([f.rel, f.loading, f.decoding, f.policy, f.visible, f.loaded], f.src).toEqual(['nofollow ugc noopener noreferrer', 'lazy', 'async', 'no-referrer', true, true]);
  await expect(box.getByRole('link', { name: 'azip screenshot 2' })).toHaveAttribute('href', 'https://azip.sourceforge.io/azip_tree.png');
  // the relative image is the forge raw URL at the pinned commit; the tracker (not a forge host) is a link, not an image
  await expect(box.locator(`img[src="https://github.com/fixture-owner/${c}/raw/${commit}/docs/shot.png"]`)).toHaveCount(1);
  await expect(box.locator('img')).toHaveCount(4);
  await expect(box.getByRole('link', { name: 'tracker' })).toHaveAttribute('href', 'https://tracker.example/pixel.gif');
  // removed, not escaped
  expect(dialogs).toEqual([]);
  expect(await box.locator('script, style, iframe, [onerror], [onclick], [style], a[href^="javascript:"]').count()).toBe(0);
  const html = await box.innerHTML();
  expect(html).not.toMatch(/&lt;(a|img|script)|alert\(|acme-widgets/i);
  expect(await box.innerText()).not.toMatch(/<a |<img|<script|alert\(/);
  expect(await box.innerText()).not.toContain(FIXTURE_ADDRESS);
  expect(LONG_HTML_MD).toContain(FIXTURE_ADDRESS); // the fixture really holds an address: it is the obfuscation that hides it
  expect(offSite(outside.get(page)!).filter((u) => !u.startsWith('https://azip.sourceforge.io/') && !u.startsWith('https://github.com/'))).toEqual([]);
  w.assertClean();
});

// D-J36: with both texts the long description is the page text; the README is fetched and rendered by the data step but not shown, and nothing links to its raw copy.
test('long description AND README: the page shows the long description under About, not the README, no frame, no Copy as Markdown', async ({ page }) => {
  const c = byLabel('long_and_readme');
  expect(status.crates[c]!.status).toBe('rendered');
  const w = watch(page, FIX);
  await page.goto(url(c));
  await expect(page.locator('section[aria-labelledby="readme"] h2')).toHaveText('About');
  await expect(about(page)).toContainText('The manifest long description wins over the README (D-J36).');
  await expect(page.locator('[data-readme], [data-readme-frame]')).toHaveCount(0);
  expect(await page.content()).not.toContain('Fixture Project');
  expect(await page.locator('a[href*="readme-md/"]').count()).toBe(0);
  await expect(page.getByRole('link', { name: /README at pinned commit/ })).toHaveCount(1);
  w.assertClean();
});

test('long description that sanitizes to nothing still wins over the README (D-J36): About with the short line, no README', async ({ page }) => {
  const c = byLabel('long_unrenderable');
  expect(status.crates[c]!.status).toBe('rendered');
  const w = watch(page, FIX);
  await page.goto(url(c), { waitUntil: 'networkidle' });
  await expect(page.locator('section[aria-labelledby="readme"] h2')).toHaveText('About');
  await expect(page.locator('[data-long-empty]')).toContainText('no displayable content');
  await expect(page.locator('[data-readme], [data-readme-frame]')).toHaveCount(0);
  expect(await page.content()).not.toContain('Fixture Project');
  expect(outside.get(page)!, 'nothing outside the site is requested').toEqual([]);
  w.assertClean();
});

test('README only (no long description): the crate page shows the README in its frame', async ({ page }) => {
  await page.goto(url(byLabel('benign')));
  await expect(page.locator('section[aria-labelledby="readme"] h2')).toHaveText('README');
  await expect(page.locator('[data-readme] [data-readme-frame]')).toContainText('not checked by Alire');
  await expect(page.getByRole('link', { name: /README at pinned commit/ })).toHaveCount(1);
});

test('script README: no <script> element, no escaped script text, no handler, the safe image stays', async ({ page }) => {
  const c = byLabel('script_html');
  const dialogs: string[] = [];
  page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss(); });
  const w = watch(page, FIX);
  await page.goto(url(c), { waitUntil: 'networkidle' });
  const readme = page.locator('[data-readme]');
  expect(dialogs).toEqual([]);
  expect(await readme.locator('script, style, iframe, [onerror], [onclick], [style]').count()).toBe(0);
  const html = await readme.innerHTML();
  expect(html).not.toContain('&lt;script');
  expect(html).not.toContain('alert(');
  expect(await readme.innerText()).not.toMatch(/<script|alert\(/);
  await expect(readme.getByRole('img', { name: 'pixel' })).toHaveCount(1);
  w.assertClean();
});

test('relative-image README: every <img src> is the GitHub raw URL at the pinned commit; an escaping path is dropped; nothing local is requested', async ({ page }) => {
  const c = byLabel('relative_images');
  const commit = status.crates[c]!.commit!;
  const w = watch(page, FIX);
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(url(c), { waitUntil: 'networkidle' });
  const readme = page.locator('[data-readme]');
  const srcs = await readme.locator('img').evaluateAll((els) => (els as HTMLImageElement[]).map((i) => i.getAttribute('src')!));
  expect(srcs).toHaveLength(2);
  expect(srcs[0]).toMatch(new RegExp(`^https://github\\.com/[^/]+/[^/]+/raw/${commit}/docs/shot\\.png$`));
  expect(srcs[1]).toMatch(new RegExp(`^https://github\\.com/[^/]+/[^/]+/raw/${commit}/img/html\\.png$`));
  await expect(readme.locator('img[width="64"]')).toHaveCount(1);
  await expect(readme).toContainText('Escape');
  expect(requests.filter((u) => u.includes('readme-assets'))).toEqual([]);
  expect(offSite(requests).filter((u) => !isBadgeRequest(u)).every((u) => IMAGE_HOSTS.includes(new URL(u).hostname) || new URL(u).hostname === 'raw.githubusercontent.com')).toBe(true);
  expect(await page.content()).not.toContain('readme-assets');
  w.assertClean();
});

test('non-Markdown README is escaped preformatted text', async ({ page }) => {
  await page.goto(url(byLabel('text_only')));
  const pre = page.locator('[data-readme] pre.readme-text');
  await expect(pre).toHaveCount(1);
  await expect(pre).toContainText('<script>alert(1)</script> **not bold**');
  expect(await page.locator('[data-readme] script, [data-readme] strong').count()).toBe(0);
});

test('keyboard: Tab reaches a link and the "Show email" button inside the README; Enter reveals the address as a mailto link', async ({ page }) => {
  await page.goto(url(byLabel('benign')));
  const seen = { link: false, button: false };
  for (let i = 0; i < 200 && !seen.button; i++) {
    await page.keyboard.press('Tab');
    const where = await page.evaluate(() => {
      const e = document.activeElement as HTMLElement | null;
      if (!e || !e.closest('[data-readme]')) return '';
      return e.hasAttribute('data-email-obf') ? 'button' : e.tagName === 'A' ? 'link' : '';
    });
    if (where === 'link') seen.link = true;
    if (where === 'button') seen.button = true;
  }
  expect(seen).toEqual({ link: true, button: true });
  await page.keyboard.press('Enter');
  const mail = page.locator('[data-readme] a[href^="mailto:"]');
  await expect(mail).toHaveText(FIXTURE_ADDRESS);
  await expect(mail).toBeFocused();
});

for (const label of ['too_large', 'not_found', 'symlink', 'fetch_failed', 'cross_host_redirect', 'nested', 'link_only_override']) {
  test(`fallback: ${label} -> no README on the page, the page still renders, the pinned-commit link is there`, async ({ page }) => {
    const c = byLabel(label);
    const w = watch(page, FIX);
    const res = await page.goto(url(c));
    expect(res!.status()).toBe(200);
    await expect(page.locator('[data-readme]')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(c);
    await expect(page.getByRole('link', { name: /README at pinned commit/ })).toHaveAttribute('href', /\/tree\/[0-9a-f]{40}$/);
    // the About section is back (long description or the plain notice)
    await expect(page.getByRole('heading', { level: 2, name: 'About' })).toBeVisible();
    await page.goto(releaseUrl(c));
    await expect(page.locator('[data-readme]')).toHaveCount(0);
    w.assertClean();
  });
}

test('every README on every fixture page comes from the data step: no page of a crate without a rendered status has a README', async ({ page }) => {
  const without = Object.entries(status.crates).filter(([, s]) => s.status !== 'rendered').map(([n]) => n);
  expect(without.length).toBeGreaterThan(0);
  // a spread of them: first, middle, last in crate order
  for (const n of [without[0]!, without[Math.floor(without.length / 2)]!, without.at(-1)!]) {
    await page.goto(url(n));
    await expect(page.locator('[data-readme]')).toHaveCount(0);
  }
});

// Page-wide helper kept at the bottom: the README never changes the page's own landmarks.
test('the README section keeps one main landmark and one h1', async ({ page }: { page: Page }) => {
  await page.goto(url(byLabel('benign')));
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
});

// Lot B5, review r1 F3: the transversal checks of the site, split out of subpath.spec.ts. This spec runs for EVERY theme: the scope
// (tests/e2e/theme-scope.ts) never ignores it, because it tests no page's DOM: the routes at the root and under the subpath, the 404 page
// and its status, and the meta Content-Security-Policy (GitHub Pages sends no CSP header; the policy is the <meta> of each page).
import { readFileSync } from 'node:fs';
import { test, expect } from './base';
import { SUB, ROOT, watch, hydrated, onSite } from './helpers';

for (const [label, base] of [['subpath /alire/preview/v2/', SUB], ['root /', ROOT]] as const) {
  test.describe(label, () => {
    for (const path of ['', 'crates.html', 'crates/hal.html', 'tags.html']) {
      test(`loads ${path || 'home'} with no escapes, 4xx/5xx or console errors`, async ({ page }) => {
        const w = watch(page, base);
        const res = await page.goto(base + path, { waitUntil: 'networkidle' });
        expect(res?.status()).toBe(200);
        // styles really applied from the (relative) external stylesheet
        const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        expect(bg).not.toBe('rgba(0, 0, 0, 0)');
        w.assertClean();
      });
    }

    test('missing page: 404 status, 404.html content, assets still load', async ({ page }) => {
      const missing = base + 'does-not-exist.html';
      const w = watch(page, base, [missing]);
      const res = await page.goto(missing, { waitUntil: 'networkidle' });
      expect(res?.status()).toBe(404);
      await expect(page.locator('h1')).toBeVisible();
      w.assertClean();
    });
  });
}

// Review r1, F3: every page TYPE a theme may replace loads under the subpath with no escape, no 4xx/5xx and no console error. This replaces
// the escape check that the page-specific specs carry (`watch`): the transversal property is checked here, once per page type, for every theme.
const crates: any[] = JSON.parse(readFileSync(new URL('../../src/generated/crates.json', import.meta.url), 'utf8'));
const tz = crates.find((c) => c.name === 'tzif');
const PAGE_TYPES: [string, string][] = [
  ['home', ''],
  ['crates list', 'crates.html'],
  ['crate README', 'crates/tzif.html'],
  ['crate sub-page versions', 'crates/tzif/versions.html'],
  ['crate sub-page dependencies', 'crates/septum/dependencies.html'],
  ['crate sub-page dependents', 'crates/hal/dependents.html'],
  ['crate sub-page builds', 'crates/tzif/builds.html'],
  ['release', `crates/tzif/${tz.versions[0].version}.html`],
  ['tags index', 'tags.html'],
  ['tag page', `tags/${tz.tags[0]}.html`],
];
for (const [label, path] of PAGE_TYPES) {
  test(`page type ${label} under the subpath: no escape, 4xx/5xx or console error`, async ({ page }) => {
    const w = watch(page, SUB);
    const res = await page.goto(SUB + path, { waitUntil: 'networkidle' });
    expect(res?.status(), label).toBe(200);
    w.assertClean();
  });
}

// GitHub Pages sends no CSP header: the policy is the <meta> tag of each page, nothing else. The e2e server (tests/support/serve.mjs)
// behaves the same, so every e2e test already runs under the meta policy alone; these two tests make that explicit.
test('meta CSP alone (no CSP header): page loads and hydrates with no CSP violation', async ({ page }) => {
  const w = watch(page, SUB);
  const violations: string[] = [];
  page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text().slice(0, 300)); });
  const res = await page.goto(SUB + 'crates.html', { waitUntil: 'networkidle' });
  expect(res?.headers()['content-security-policy']).toBeUndefined();
  expect(res?.headers()['content-security-policy-report-only']).toBeUndefined();
  const meta = await page.locator('head > meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(meta).toContain("default-src 'self'");
  expect(meta).not.toMatch(/frame-ancestors|report-uri|report-to|sandbox/);
  const box = await hydrated(page);
  await box.fill('hal');
  await expect(page.locator('[data-testid="results"] > li').first()).toBeVisible();
  expect(violations).toEqual([]);
  w.assertClean();
});

// The meta policy is really enforced (not only present): an inline script inserted after load is refused by it. Control: the same
// page with its meta tag removed in flight runs that script, so the block comes from the tag and from nothing else (no header).
test('meta CSP is enforced: an injected inline script is blocked; with the tag removed it runs', async ({ page }) => {
  const probe = () => new Promise<string>((done) => {
    document.addEventListener('securitypolicyviolation', (e) => done(`blocked:${e.violatedDirective}`), { once: true });
    const s = document.createElement('script');
    s.textContent = 'window.__cspProbe = 1; document.documentElement.dataset.cspProbe = "ran";';
    document.head.append(s);
    setTimeout(() => done(document.documentElement.dataset.cspProbe === 'ran' ? 'ran' : 'neither'), 1500);
  });
  const res = await page.goto(SUB + 'crates.html', { waitUntil: 'networkidle' });
  expect(res?.headers()['content-security-policy']).toBeUndefined();
  expect(await page.evaluate(probe)).toBe('blocked:script-src-elem');
  expect(await page.evaluate(() => (window as unknown as { __cspProbe?: number }).__cspProbe)).toBeUndefined();

  const tag = /<meta http-equiv="Content-Security-Policy" data-alire-csp content="[^"]*">/;
  await page.route(onSite(SUB, /\/crates\.html$/), async (route) => {
    const r = await route.fetch();
    const body = await r.text();
    expect(body).toMatch(tag);
    await route.fulfill({ response: r, body: body.replace(tag, '') });
  });
  await page.goto(SUB + 'crates.html', { waitUntil: 'networkidle' });
  expect(await page.locator('meta[http-equiv="Content-Security-Policy"]').count()).toBe(0);
  expect(await page.evaluate(probe)).toBe('ran');
});

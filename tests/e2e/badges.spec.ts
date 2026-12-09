// D-J37: the crate page shows the shields.io badge images (and a paste-ready Markdown snippet) when the build knows its public URL (SITE_URL).
// The fixture build is told FIXTURE_SITE_URL; the main build (ROOT) is not, so its pages keep only the plain links. A synthetic crate
// is used on the fixture site, an arbitrary crate (first of the generated data, none named) on the main one (D-J14). Nothing reaches
// the real shields.io: tests/e2e/base.ts answers it.
import { type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './base';
import { FIX, watch } from './helpers';
import { FIXTURE_SITE_URL, readmeCrateName } from '../fixtures/external/routes.mts';

const crate = readmeCrateName('not_found');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const shields = (json: string) => `https://img.shields.io/endpoint?url=${encodeURIComponent(`${FIXTURE_SITE_URL}${json}`)}`;

test('badge images: exact src, alt, lazy/async/no-referrer, loaded and visible; the JSON links are unchanged; the snippet is the Markdown to paste', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  const w = watch(page, FIX);
  await page.goto(`${FIX}crates/${crate}.html`, { waitUntil: 'networkidle' });
  const imgs = page.locator('[data-badges] img');
  await expect(imgs).toHaveCount(2);
  const facts = await imgs.evaluateAll((els) => (els as HTMLImageElement[]).map((i) => ({
    src: i.getAttribute('src'), alt: i.alt, loading: i.loading, decoding: i.decoding, policy: i.referrerPolicy,
    visible: i.getBoundingClientRect().width > 0 && i.getBoundingClientRect().height > 0, loaded: i.complete && i.naturalWidth > 0,
  })));
  expect(facts).toEqual([
    { src: shields(`badges/${crate}.json`), alt: `${crate} latest version badge`, loading: 'lazy', decoding: 'async', policy: 'no-referrer', visible: true, loaded: true },
    { src: shields(`badges/${crate}/state.json`), alt: `${crate} state badge`, loading: 'lazy', decoding: 'async', policy: 'no-referrer', visible: true, loaded: true },
  ]);
  expect(requests.filter((u) => u.startsWith('https://img.shields.io/'))).toEqual(facts.map((f) => f.src));
  // the endpoints themselves are what they were
  await expect(page.getByRole('link', { name: 'badge', exact: true })).toHaveAttribute('href', `../badges/${crate}.json`);
  await expect(page.getByRole('link', { name: 'state badge' })).toHaveAttribute('href', `../badges/${crate}/state.json`);
  expect((await page.request.get(`${FIX}badges/${crate}.json`)).status()).toBe(200);
  // the snippet
  const md = await page.locator('[data-badge-markdown]').innerText();
  expect(md.split('\n')).toEqual([
    `[![${crate} latest version badge](${shields(`badges/${crate}.json`)})](${FIXTURE_SITE_URL}crates/${crate}.html)`,
    `[![${crate} state badge](${shields(`badges/${crate}/state.json`)})](${FIXTURE_SITE_URL}crates/${crate}.html)`,
  ]);
  // the page's policy is its <meta> CSP (GitHub Pages, like the e2e server, sends no CSP header)
  const csp = (await page.locator('head > meta[http-equiv="Content-Security-Policy"]').getAttribute('content'))!;
  expect(csp).toContain('https://raw.githubusercontent.com https://img.shields.io https://badgen.net https://badges.gitter.im https://api.reuse.software https://codecov.io https://readthedocs.org;'); // + the README badge hosts (owner feedback #3)
  w.assertClean();
});

// The no-SITE_URL case is a unit test (tests/unit/readme-page.test.mts): it must not depend on how the main build was configured.

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`axe, ${scheme}`, () => {
    test.use({ colorScheme: scheme });
    test('crate page with badges: 0 WCAG violations', async ({ page }: { page: Page }) => {
      await page.addInitScript((s) => localStorage.setItem('alire-theme', s), scheme);
      await page.goto(`${FIX}crates/${crate}.html`, { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      await expect(page.locator('[data-badges] img')).toHaveCount(2);
      const res = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      const summary = res.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' ;; ')}`);
      expect(summary, summary.join('\n')).toEqual([]);
    });
  });
}

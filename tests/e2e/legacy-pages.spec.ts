// Legacy URL shapes in a browser: /search/ keeps the query, extension-less /crates/<name>, system/toolchain variants.
import { test, expect, isBadgeRequest } from './base';
import { isImageHostAllowed } from '../../src/lib/readme-forges.ts';
import AxeBuilder from '@axe-core/playwright';
import { SUB, hydrated, watch } from './helpers';
import { readFileSync } from 'node:fs';
import { peopleOf, type PersonRecord } from '../../src/lib/people.ts';

test('/search/?q=#spark -> crates.html with the query intact (script path)', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'search/?q=%23spark%20%23embedded');
  await page.waitForURL(SUB + 'crates.html?q=%23spark%20%23embedded');
  const box = await hydrated(page);
  await expect(box).toHaveValue('#spark #embedded');
  w.assertClean();
});

test('/search/index.html?s=hal&sort=name-desc keeps every parameter (legacy ?s= alias and sort)', async ({ page }) => {
  await page.goto(SUB + 'search/index.html?s=hal&sort=name-desc');
  // lot F1: the island reads ?s= and ?sort= and rewrites the URL in place: the sort is a term of the query
  await page.waitForURL(/crates\.html\?q=hal\+sort%3Aname-desc$/);
  const box = await hydrated(page);
  await expect(box).toHaveValue('hal sort:name-desc');
  await expect(page.getByLabel('Sort')).toHaveValue('name-desc');
});

test('/search/ without a query lands on crates.html; the visible link works', async ({ page }) => {
  await page.goto(SUB + 'search/');
  await page.waitForURL(SUB + 'crates.html');
});

test.describe('no JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('/search/ falls back to the noscript meta refresh (query cannot be kept without JS)', async ({ page }) => {
    await page.goto(SUB + 'search/?q=hal');
    await page.waitForURL(SUB + 'crates.html');
  });
  test('/search/ visible link', async ({ page }) => {
    // meta refresh fires immediately; read the stub through the request API instead
    const html = await (await page.request.get(SUB + 'search/')).text();
    expect(html).toContain('<a href="../crates.html">the crates page</a>');
  });
});

test('/network (live "Network Graph" URL) is a 200 meta-refresh stub to the crate list', async ({ page }) => {
  const w = watch(page, SUB);
  const res = await page.goto(SUB + 'network');
  expect(res!.status()).toBe(200);
  await page.waitForURL(SUB + 'crates.html');
  w.assertClean();
});

test('extension-less /crates/<name>/ stub redirects to /crates/<name>.html (200s only)', async ({ page }) => {
  const w = watch(page, SUB);
  const res = await page.goto(SUB + 'crates/hal/');
  expect(res!.status()).toBe(200);
  await page.waitForURL(SUB + 'crates/hal.html');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('hal');
  w.assertClean();
});

test('/crates/hal (no extension, as the live site links it) resolves to the real page', async ({ page }) => {
  const res = await page.goto(SUB + 'crates/hal');
  expect(res!.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('hal');
});

test('system package page (curl): label, distro names, no install block, no alr with/get', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'crates/curl.html');
  await expect(page.getByText("SYSTEM PACKAGE: provided by your operating system's package manager")).toBeVisible();
  await expect(page.locator('[data-variant-section="system-package"] dt')).toHaveText(['other distributions']);
  await expect(page.locator('[data-variant-section="system-package"] dd')).toHaveText(['curl']);
  await expect(page.locator('[data-crate-type]')).toHaveText('system package');
  await expect(page.getByRole('heading', { name: 'Install' })).toHaveCount(0);
  await expect(page.locator('code.prompt')).toHaveCount(0);
  w.assertClean();
});

test('libgmp lists package names per distro', async ({ page }) => {
  await page.goto(SUB + 'crates/libgmp.html');
  const sec = page.locator('[data-variant-section="system-package"]');
  await expect(sec.locator('dt', { hasText: 'debian, ubuntu' })).toBeVisible();
  await expect(sec.locator('dd', { hasText: 'libgmp-dev' })).toBeVisible();
  await expect(sec.locator('dt', { hasText: 'homebrew, macports' })).toBeVisible();
});

test('crate with releases AND an external (ncursesada) shows both, the external part labelled', async ({ page }) => {
  await page.goto(SUB + 'crates/ncursesada.html');
  await expect(page.getByRole('heading', { name: 'Install' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'System package (external)' })).toBeVisible();
  await expect(page.getByText('SYSTEM PACKAGE:')).toBeVisible();
});

test('toolchain page (gnat_arm_elf): the Dependents page named (no count, lot F6), target, alr toolchain --select, no alr with', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'crates/gnat_arm_elf.html');
  const sentence = page.locator('[data-variant-section="toolchain"] p').first();
  await expect(sentence).toHaveText('TOOLCHAIN: the crates whose latest release depends on gnat_arm_elf or on what it provides (gnat) are listed on its Dependents page.');
  await expect(sentence.getByRole('link', { name: 'Dependents page' })).toHaveAttribute('href', /crates\/gnat_arm_elf\/dependents\.html$/);
  await expect(page.locator('[data-variant-section="toolchain"] dd', { hasText: 'arm-elf' })).toBeVisible();
  await expect(page.locator('code.prompt')).toHaveText('alr toolchain --select gnat_arm_elf');
  await expect(page.locator('[data-crate-type]')).toHaveText('toolchain');
  w.assertClean();
});

test('source page: README link is link-only (no request to the host), #spark tag, executable install', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    // expected: the D-J37 badge image (the build has a SITE_URL) and the README's own images on a forge / badge host (owner feedback #3,
    // answered by the tests/e2e/base.ts stub); the README itself is never fetched from its host
    const readmeImage = r.resourceType() === 'image' && isImageHostAllowed(new URL(r.url()).hostname);
    if (!r.url().startsWith(SUB.slice(0, SUB.indexOf('/', 8))) && !isBadgeRequest(r.url()) && !readmeImage) external.push(r.url());
  });
  await page.goto(SUB + 'crates/sparknacl.html');
  await expect(page.locator('[data-spark]')).toHaveCount(0);
  await expect(page.getByRole('link', { name: '#spark', exact: true })).toBeVisible();
  const link = page.getByRole('link', { name: 'README at pinned commit (opens in a new tab)', exact: true }); // the arrow is decorative (owner feedback #2)
  await expect(link).toHaveAttribute('rel', 'nofollow ugc noopener noreferrer');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('href', /^https:\/\/github\.com\/[^/]+\/[^/]+\/tree\/[0-9a-f]{40}$/);
  await page.waitForLoadState('networkidle');
  expect(external).toEqual([]);
  // the People count: the text of the [data-people-count] element, or the value of that attribute on the People block (a theme that
  // shows no count); either way it must be the exact number of people of the crate's data
  const sparkRecord = (JSON.parse(readFileSync(new URL('../../src/generated/crates.json', import.meta.url), 'utf8')) as { name: string; maintainers?: PersonRecord[] | null; authors?: PersonRecord[] | null }[]).find((c) => c.name === 'sparknacl');
  expect(sparkRecord, 'sparknacl is in crates.json').toBeTruthy();
  const sparkPeople = peopleOf(sparkRecord!);
  expect(sparkPeople.length, 'sparknacl has people in the data').toBeGreaterThan(0);
  const countNode = page.locator('[data-people-count]');
  await expect(countNode, 'one People count').toHaveCount(1);
  const shownPeople = await countNode.evaluate((el) => el.getAttribute('data-people-count') || (el.textContent ?? '').trim());
  expect(shownPeople, 'the People count is the number of people in the data').toBe(String(sparkPeople.length));
  await page.goto(SUB + 'crates/sparknacl/dependents.html'); // Used by is a tab of its own (D-UX1)
  await expect(page.locator('[data-method="dependents"]')).toContainText('Direct dependents of the latest release');
});

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`axe variants (${scheme})`, () => {
    test.use({ colorScheme: scheme });
    for (const n of ['curl', 'libgmp', 'ncursesada', 'gnat_native', 'gprbuild', 'sparknacl']) {
      test(`crates/${n}.html`, async ({ page }) => {
        await page.goto(SUB + `crates/${n}.html`, { waitUntil: 'networkidle' });
        const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        const summary = res.violations.map((v) => `${v.id}: ${v.nodes.map((x) => x.target.join(' ')).join(' ;; ')}`);
        expect(summary, summary.join('\n')).toEqual([]);
      });
    }
  });
}

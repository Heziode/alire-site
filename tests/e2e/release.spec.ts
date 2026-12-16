// Release pages, releases.json, Atom feed and state badges, served under the /alire/preview/v2/ subpath.
import { test, expect } from './base';
import AxeBuilder from '@axe-core/playwright';
import { SUB, ROOT, watch } from './helpers';
import { emailHits } from '../support/emails.mts';
import { parseXml } from '../support/xml.mts';

const PAGE = SUB + 'crates/hal/1.0.0.html';

test('release page: facts, previous link, diff, no plaintext email, click-to-reveal email, zero JS framework', async ({ page }) => {
  const w = watch(page, SUB);
  const res = await page.goto(PAGE);
  expect(res!.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('hal');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('1.0.0');
  expect(emailHits(await (await page.request.get(PAGE)).text())).toEqual([]);
  expect(await page.locator('astro-island').count()).toBe(0);
  await expect(page.getByRole('heading', { name: 'Changes since 0.4.0' })).toBeVisible();
  await expect(page.locator('[data-diff-changed="origin"]')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Release navigation' }).getByRole('link', { name: /Previous release 0\.4\.0/ })).toHaveAttribute('href', '../../crates/hal/0.4.0.html');
  // email: obfuscated, revealed on demand, keyboard operable
  const btn = page.getByRole('button', { name: 'Show email' });
  await btn.focus();
  await page.keyboard.press('Enter');
  const mail = page.locator('a[href^="mailto:"]');
  await expect(mail).toHaveCount(1);
  await expect(mail).toBeFocused();
  w.assertClean();
});

test('release page: previous link navigates; the first release has no previous link', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(PAGE);
  await page.getByRole('link', { name: /Previous release 0\.4\.0/ }).click();
  await page.waitForURL(SUB + 'crates/hal/0.4.0.html');
  await page.goto(SUB + 'crates/hal/0.1.0.html');
  await expect(page.getByText('First release of hal')).toBeVisible();
  await expect(page.locator('[data-diff="first"]')).toBeVisible();
  await expect(page.locator('a[rel="prev"]')).toHaveCount(0);
  w.assertClean();
});

test('banner "Not the latest version" with the latest link on an older release; none on the latest; next link', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'crates/hal/0.4.0.html');
  const banner = page.getByRole('note', { name: 'Not the latest version' });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Not the latest version.');
  await expect(banner.getByRole('link', { name: 'hal 1.0.0' })).toHaveAttribute('href', '../../crates/hal/1.0.0.html');
  await expect(page.getByRole('navigation', { name: 'Release navigation' }).getByRole('link', { name: /Next release 1\.0\.0/ })).toHaveAttribute('href', '../../crates/hal/1.0.0.html');
  await banner.getByRole('link', { name: 'hal 1.0.0' }).click();
  await page.waitForURL(PAGE);
  await expect(page.getByRole('note', { name: 'Not the latest version' })).toHaveCount(0);
  await expect(page.getByText('No newer release when this site was built')).toBeVisible();
  w.assertClean();
});

test('crate Versions tab links its releases; release page links back', async ({ page }) => {
  await page.goto(SUB + 'crates/hal/versions.html');
  // the version now also links from the crate header and the facts (CDC C8): the release row of the table is the one to follow
  await page.locator('[data-release="1.0.0"] a').first().click(); // B7-4: the entry of the release (its first link is the version)
  await page.waitForURL(PAGE);
  await page.getByRole('link', { name: /All releases and the latest version of hal/ }).click();
  await page.waitForURL(SUB + 'crates/hal.html');
});

test('release page aria snapshot: release facts and navigation', async ({ page }) => {
  await page.goto(PAGE);
  await expect(page.getByRole('navigation', { name: 'Release navigation' })).toMatchAriaSnapshot({ name: 'release-nav.aria.yml' });
  await expect(page.getByRole('complementary', { name: 'Release facts' })).toMatchAriaSnapshot({ name: 'release-facts.aria.yml' });
});

for (const scheme of ['light', 'dark'] as const) {
  for (const path of ['crates/hal/1.0.0.html', 'crates/hal/0.4.0.html', 'crates/hal/0.1.0.html', 'crates/gnatcoll/23.0.0.html']) {
    test(`axe: ${path} (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(SUB + path, { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      const summary = res.violations.map((v) => `${v.id}: ${v.nodes.map((x) => x.target.join(' ')).join(' ;; ')}`);
      expect(summary, summary.join('\n')).toEqual([]);
    });
  }
}

for (const base of [SUB, ROOT]) {
  test(`releases.json, feed and state badge resolve under ${base}`, async ({ request }) => {
    const rel = await (await request.get(base + 'api/v1/releases.json')).json();
    const first = rel.releases[0];
    const viaApi = await request.get(new URL(first.url, base + 'api/v1/releases.json').href);
    expect(viaApi.status()).toBe(200);
    expect(await viaApi.text()).toContain(first.version);
    const feedUrl = base + 'feeds/releases.xml';
    const feed = await request.get(feedUrl);
    expect(feed.status()).toBe(200);
    expect(feed.headers()['content-type']).toContain('xml');
    const root = parseXml(await feed.text());
    const href = root.children.find((c) => c.name === 'entry')!.children.find((c) => c.name === 'link')!.attrs.href!;
    expect((await request.get(new URL(href, feedUrl).href)).status()).toBe(200);
    const badge = await (await request.get(base + 'badges/hal/state.json')).json();
    expect(badge).toMatchObject({ schemaVersion: 1, label: 'hal', message: 'active' });
  });
}

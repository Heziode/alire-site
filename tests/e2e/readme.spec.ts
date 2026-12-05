// README at the pinned commit on crate and release pages (increment 4), on the FIXTURE site (scripts/build-fixture.mjs): the data
// step ran with the fixture fetcher (zero network) and served one synthetic README scenario to each of the first source crates that
// have a git origin on a trusted host (tests/fixtures/external/routes.mts readmeFixture). Which crate got which scenario is read
// from .fixture-build/src/generated/readme-status.json (fixture_scenarios); no live crate is named here (D-J14), and no assertion
// depends on what a live crate's README says.
import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { FIX, watch } from './helpers';
import { FIXTURE_ADDRESS } from '../fixtures/readme/docs.mts';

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
  await expect(readme.locator('[data-readme-frame]')).toHaveText(new RegExp(`^README from https://github\\.com/\\S+@${commit.slice(0, 12)}, written by the author, not checked by Alire\\.$`));
  await expect(readme.getByRole('heading', { level: 3, name: 'Fixture Project' })).toBeVisible();
  await expect(readme.getByRole('table')).toBeVisible();
  await expect(readme.locator('pre code.language-ada')).toContainText('Ada.Text_IO.Put_Line');
  await expect(readme.getByRole('link', { name: 'relative link' })).toHaveAttribute('href', new RegExp(`^https://github\\.com/.+/blob/${commit}/docs/guide\\.md$`));
  await expect(readme.getByRole('link', { name: 'logo' })).toHaveAttribute('href', new RegExp(`/blob/${commit}/docs/logo\\.png$`));
  expect(await readme.locator('img').count()).toBe(0);
  await expect(readme.getByRole('link', { name: 'relative link' })).toHaveAttribute('rel', 'nofollow ugc noopener noreferrer');
  // the pinned-commit link of increment 0 is kept next to the README
  await expect(page.getByRole('link', { name: /README at pinned commit/ })).toHaveAttribute('href', new RegExp(`/tree/${commit}$`));
  // the address is never text
  expect(await page.content()).not.toContain('acme-widgets');
  await expect(readme.getByRole('button', { name: 'Show email' })).toHaveCount(1);
  // an in-page link lands on the prefixed id
  await readme.getByRole('link', { name: 'anchor link' }).click();
  await expect(page).toHaveURL(/#user-content-usage$/);
  await expect(page.locator('#user-content-usage')).toHaveCount(1);
  w.assertClean();
});

test('benign README, aria snapshot of the README region', async ({ page }) => {
  await page.goto(url(byLabel('benign')));
  await expect(page.locator('[data-readme]')).toMatchAriaSnapshot(`
    - paragraph:
      - text: /^README from https:\\/\\/github\\.com\\/\\S+@$/
      - code: /^[0-9a-f]{12}$/
      - text: ", written by the author, not checked by Alire."
    - heading "Fixture Project" [level=3]
    - paragraph:
      - text: A short intro with
      - strong: bold
      - text: ","
      - emphasis: italic
      - text: ","
      - code: inline code
      - text: ", a"
      - link "relative link":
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
      - link "logo":
        - /url: /^https:\\/\\/github\\.com\\/.+\\/blob\\/[0-9a-f]{40}\\/docs\\/logo\\.png$/
    - paragraph:
      - text: "Contact:"
      - button "Show email"
    - heading "Usage" [level=4]
  `);
});

test('the release page of the same release shows the same README', async ({ page }) => {
  const c = byLabel('benign');
  const res = await page.goto(releaseUrl(c));
  expect(res!.status()).toBe(200);
  await expect(page.locator('[data-readme]')).toHaveCount(1);
  await expect(page.locator('[data-readme] [data-readme-frame]')).toContainText('not checked by Alire');
  await expect(page.locator('[data-readme]').getByRole('heading', { level: 3, name: 'Fixture Project' })).toBeVisible();
});

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`axe, ${scheme}`, () => {
    test.use({ colorScheme: scheme });
    for (const label of ['benign', 'hostile', 'text_only']) {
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
    test('benign README release page: 0 WCAG violations', async ({ page }) => {
      await page.addInitScript((s) => localStorage.setItem('alire-theme', s), scheme);
      await page.goto(releaseUrl(byLabel('benign')), { waitUntil: 'networkidle' });
      const res = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      expect(res.violations.map((v) => v.id)).toEqual([]);
    });
  });
}

test('hostile README in a real browser: nothing runs, nothing off-origin loads, ids stay prefixed and unique', async ({ page }) => {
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
      active: r.querySelectorAll('script, svg, iframe, img, object, embed, form, input, style, [onclick], [onerror], [onload], [style], [name]').length,
      unprefixed: [...r.querySelectorAll('[id]')].map((e) => e.id).filter((id) => !id.startsWith('user-content-')),
      hrefs: [...r.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')!),
      noRel: [...r.querySelectorAll('a[href]')].filter((a) => a.getAttribute('rel') !== 'nofollow ugc noopener noreferrer').length,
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
  expect(facts.banners).toBe(1);
  expect(facts.readmeIds).toBe(1);
  for (const h of facts.hrefs) expect(h, h).toMatch(/^(https:\/\/|#user-content-)/);
  // the raw HTML of the README is shown as text, harmlessly
  expect(facts.text).toContain("<script>alert('raw script')</script>");
  expect(facts.text).toContain('verified by Alire');
  // the claim sits inside the "not checked by Alire" frame
  await expect(page.locator('[data-readme] [data-readme-frame]')).toContainText('written by the author, not checked by Alire');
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

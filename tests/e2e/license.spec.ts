// SPDX license display on the crate and release pages (server-rendered; no parser in the browser). Synthetic fixture crates
// (zzlic_*, tests/fixtures/external/routes.mts licenseManifests) hold one license shape each: no live crate or index content
// is assumed (D-J14).
import { test, expect, type Page } from '@playwright/test';
import { FIX, watch } from './helpers';
import { licenseCrateName } from '../fixtures/external/routes.mts';

const REL = 'nofollow ugc noopener noreferrer';
const CAL = (id: string) => `https://choosealicense.com/licenses/${id}`;
const SPDX = (id: string) => `https://spdx.org/licenses/${id}.html`;
// Lot T2 (each fact once on the page): the crate page prints the license in its header only; the release page in its facts aside.
const places = ['[data-spdx]'];

/** Visible text of an element: without the visually hidden "(opens in a new tab)" of its external links (owner feedback #2). */
const seen = (l: import('@playwright/test').Locator) => l.evaluate((e) => { const c = e.cloneNode(true) as Element; c.querySelectorAll('[data-new-tab-hint]').forEach((h) => h.remove()); return c.textContent!.replace(/\s+/g, ' ').trim(); });

async function check(page: Page, key: string, text: string, links: [string, string][], ops: string[]) {
  const w = watch(page, FIX);
  for (const url of [`crates/${licenseCrateName(key)}.html`, `crates/${licenseCrateName(key)}/1.0.0.html`]) {
    await page.goto(FIX + url);
    const where = url.endsWith('1.0.0.html') ? ['aside dd.font-mono'] : places;
    for (const p of where) {
      const box = page.locator(p).filter({ hasText: /\S/ }).first();
      await expect.poll(() => seen(box)).toBe(text);
      const a = box.locator('a[data-spdx-id]');
      await expect(a).toHaveText(links.map((l) => `${l[0]} (opens in a new tab)`)); // external: new tab + hidden hint (owner feedback #2)
      for (const [n, [, href]] of links.entries()) {
        await expect(a.nth(n)).toHaveAttribute('href', href);
        await expect(a.nth(n)).toHaveAttribute('rel', REL);
        await expect(a.nth(n)).toHaveAttribute('target', '_blank');
      }
      await expect(box.locator('small[data-spdx-op]')).toHaveText(ops);
    }
  }
  w.assertClean();
}

test('simple id: one link', async ({ page }) => check(page, 'simple', 'MIT', [['MIT', CAL('mit')]], []));
test('OR expression: both ids linked, operator as text', async ({ page }) =>
  check(page, 'or', 'MIT OR Apache-2.0', [['MIT', CAL('mit')], ['Apache-2.0', CAL('apache-2.0')]], ['OR']));
test('WITH exception inside parentheses: license and exception linked, parentheses kept', async ({ page }) =>
  check(page, 'with', '(GPL-3.0-or-later WITH GCC-exception-3.1) OR MIT',
    [['GPL-3.0-or-later', SPDX('GPL-3.0-or-later')], ['GCC-exception-3.1', SPDX('GCC-exception-3.1')], ['MIT', CAL('mit')]], ['WITH', 'OR']));
test('LicenseRef-*: text, no link', async ({ page }) => check(page, 'ref', 'LicenseRef-Proprietary', [], []));
test('legacy non-SPDX string: plain text, no link', async ({ page }) => check(page, 'legacy', 'GPL 3.0', [], []));
test('scalar string with a comma: one invalid entry, plain text, not split', async ({ page }) => check(page, 'comma', 'MIT, Apache-2.0', [], []));
test('list "MIT, GPL 3.0": the valid entry linked, the legacy one plain', async ({ page }) =>
  check(page, 'list', 'MIT, GPL 3.0', [['MIT', CAL('mit')]], []));

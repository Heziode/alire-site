// SPDX license display on the crate and release pages (server-rendered; no parser in the browser). The expectations are
// computed from the generated data with the same pure helper the build uses, so no live crate or count is named (D-J14).
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { FIX, watch } from './helpers';
import { licenseEntries, licenseTokens } from '../../src/lib/license.ts';

const crates = JSON.parse(readFileSync('.fixture-build/src/generated/crates.json', 'utf8')) as { name: string; licenses: string[] | string | null }[];
const text = (c: { licenses: string[] | string | null }) => (Array.isArray(c.licenses) ? c.licenses.join(', ') : c.licenses ? String(c.licenses) : '');
const valid = crates.find((c) => licenseEntries(text(c)).some((e) => licenseTokens(e) !== null));
const invalid = crates.find((c) => licenseEntries(text(c)).length > 0 && licenseEntries(text(c)).every((e) => licenseTokens(e) === null));

test('valid SPDX: header and facts link each id with the full user-link rel, operators as text', async ({ page }) => {
  expect(valid, 'the data has at least one crate with a valid SPDX license').toBeDefined();
  const w = watch(page, FIX);
  await page.goto(FIX + `crates/${valid!.name}.html`);
  const ids = licenseEntries(text(valid!)).flatMap((e) => licenseTokens(e) ?? []).filter((t) => 'href' in t && t.href !== null) as { text: string; href: string }[];
  expect(ids.length).toBeGreaterThan(0);
  for (const where of ['[data-spdx]', 'aside dd.font-mono']) {
    const links = page.locator(`${where} a[data-spdx-id]`);
    await expect(links).toHaveText(ids.map((i) => i.text));
    for (const [n, id] of ids.entries()) {
      await expect(links.nth(n)).toHaveAttribute('href', id.href);
      await expect(links.nth(n)).toHaveAttribute('rel', 'nofollow ugc noopener noreferrer');
    }
  }
  w.assertClean();
});

test('invalid / legacy license: plain text, no link', async ({ page }) => {
  expect(invalid, 'the data has at least one crate whose licenses are not SPDX (legacy names, custom-*)').toBeDefined();
  await page.goto(FIX + `crates/${invalid!.name}.html`);
  await expect(page.locator('[data-spdx]')).toHaveText(text(invalid!));
  await expect(page.locator('[data-spdx] a, aside dd.font-mono a')).toHaveCount(0);
});

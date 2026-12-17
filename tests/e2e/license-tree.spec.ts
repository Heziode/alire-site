// Lot F3, socle only (scope: Crate, CrateLicenses, Release): the markup of the socle's Licenses tab, README summary line and release section.
// The theme-independent requirements are in the contract (theme-contract.spec.ts, "C31"). Expected values come from src/generated.
import { readFileSync } from 'node:fs';
import { test, expect } from './base';
import { SUB, watch } from './helpers';

const crates: any[] = JSON.parse(readFileSync(new URL('../../src/generated/crates.json', import.meta.url), 'utf8'));
const graph: { releases: Record<string, { licenses: string[]; deps: any[] }> } =
  JSON.parse(readFileSync(new URL('../../src/generated/license-graph.json', import.meta.url), 'utf8'));
const latest = (n: string) => crates.find((c) => c.name === n)!.versions[0].version as string;

test('a crate without release (curl, system package): the Licenses tab says so, no empty section', async ({ page }) => {
  await page.goto(SUB + 'crates/curl/licenses.html');
  await expect(page.getByRole('heading', { level: 2, name: /^Declared licenses$/ })).toBeVisible();
  await expect(page.getByText('curl has no release in the index, so there is no dependency tree to show.')).toBeVisible();
  await expect(page.getByRole('list', { name: /license tree of/i })).toHaveCount(0);
});

// Lot T2 review r1 F1: the README line names the DEPENDENCIES' licenses; the crate's own license (BSD-3-Clause, in the header) is not
// repeated: functional, a dependency of tzif with that very license, reads "the same license as tzif". hal (no dependency): no license.
test('README summary (tzif): the dependencies\' licenses (not tzif\'s own), the count to verify, a link to the Licenses tab; no tree, no icon sprite', async ({ page }) => {
  await page.goto(SUB + 'crates/tzif.html');
  const line = page.locator('[data-license-summary-line]');
  await expect(line).toContainText('Dependencies\' licenses: GPL-3.0-or-later WITH GCC-exception-3.1, GPL-3.0-or-later, the same license as tzif ·');
  await expect(line).not.toContainText('BSD-3-Clause');
  await expect(line).toContainText('· 1 to verify ·'); // tzif: gnat_external (external) is the one node flagged
  const link = line.getByRole('link', { name: /License tree/ });
  expect(new URL((await link.getAttribute('href'))!, page.url()).pathname).toMatch(/\/crates\/tzif\/licenses\.html$/);
  await expect(page.locator('[data-slot="license-tree"]')).toHaveCount(0);
  await expect(page.locator('[data-slot="status-sprite"]')).toHaveCount(0);
});

test('review r1 F1: a tree with no flagged node never claims there is nothing to verify (hal: README line and Licenses tab)', async ({ page }) => {
  await page.goto(SUB + 'crates/hal.html');
  await expect(page.locator('[data-license-summary-line]')).toContainText('Dependencies\' licenses: none, hal has no dependency · 0 nodes flagged for review ·');
  await expect(page.locator('[data-license-summary-line]')).not.toContainText('BSD-3-Clause');
  await page.goto(SUB + 'crates/hal/licenses.html');
  await expect(page.locator('[data-license-to-verify="0"]')).toHaveText('0 nodes flagged for review by the automatic classification of the declarations');
  await expect(page.getByText(/nothing to verify/i)).toHaveCount(0);
});

test('Licenses tab (tzif): every reference points to an anchor of the page; statuses are an icon and a word', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'crates/tzif/licenses.html');
  const refs = await page.locator('[data-node-ref]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).getAttribute('href')!));
  expect(refs.length).toBeGreaterThan(0);
  for (const h of refs) await expect(page.locator(h), `anchor ${h}`).toHaveCount(1);
  for (const s of await page.locator('[data-slot="license-tree"] [data-slot="status"]').all()) {
    await expect(s.locator('svg use')).toHaveCount(1);
    expect((await s.innerText()).trim().length).toBeGreaterThan(0);
  }
  await expect(page.locator('[data-slot="status-sprite"]')).toHaveCount(1);
  w.assertClean();
});

test('Licenses tab without JavaScript: the whole tree is in the page (every edge of the latest release listed)', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  const v = latest('libadalang');
  await page.goto(SUB + 'crates/libadalang/licenses.html');
  const tree = page.getByRole('list', { name: `License tree of libadalang ${v}` });
  await expect(tree).toBeVisible();
  for (const d of graph.releases[`libadalang@${v}`]!.deps) await expect(tree.getByText(d.name, { exact: true }).first()).toBeVisible();
  await ctx.close();
});

test('release page (termicap): the summary is shown, the tree is folded in a native <details> and opens', async ({ page }) => {
  await page.goto(SUB + `crates/termicap/${latest('termicap')}.html`);
  const fold = page.locator('details.license-tree-fold');
  await expect(fold).toHaveCount(1);
  await expect(fold).not.toHaveAttribute('open', '');
  await fold.locator('summary').click();
  await expect(page.getByRole('list', { name: /License tree of termicap/ })).toBeVisible();
});

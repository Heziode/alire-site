// Crate-CI signals on crate and release pages.
//  - FIX (fixture site): synthetic results written by tests/fixtures/crates-ci/make.mjs for three releases that scripts/build-fixture.mjs picks
//    from whatever the live index holds (names are read from .fixture-build/ci-fixture.json, never written here; D-J14). Literal values below are
//    the synthetic fixture's own: snapshot 2026-01-05, fixture fetch instant 2026-01-07T12:00:00Z.
//  - SUB (live build): invariants only, whatever the synced results tree holds (or not).
import { readFileSync } from 'node:fs';
import { test, expect } from './base';
import AxeBuilder from '@axe-core/playwright';
import { FIX, SUB, watch } from './helpers';
import { assertCiCard } from './ci-card';

interface Pick { name: string; version: string }
const fx = JSON.parse(readFileSync('.fixture-build/ci-fixture.json', 'utf8')) as { recent: Pick; staleOnly: Pick; none: Pick; untestedOnly: Pick; snapshotAt: string };
const rel = (p: Pick) => `${FIX}crates/${p.name}/${p.version}.html`;
const crate = (p: Pick) => `${FIX}crates/${p.name}.html`;
// the crate's Builds tab (CDC C26): the matrix of its latest release, where the crate-CI results of a crate now live
const builds = (p: Pick) => `${FIX}crates/${p.name}/builds.html`;
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// A crate with no CI results has no api/v1/ci/<crate>.json (ciOutputs writes it only with results): its Builds page must link the summary
// ci.json, which exists, and never a per-crate file that would be a 404.
test('crate without CI data: the Builds page JSON link targets the summary ci.json and that file exists (no broken link)', async ({ page, request }) => {
  const w = watch(page, FIX);
  const res = await page.goto(builds(fx.none));
  expect(res!.status()).toBe(200);
  const link = page.locator('[data-ci-json]');
  await expect(link).toHaveAttribute('href', '../../api/v1/ci.json');
  expect((await request.get(new URL((await link.getAttribute('href'))!, builds(fx.none)).href)).status()).toBe(200);
  expect((await request.get(`${FIX}api/v1/ci/${fx.none.name}.json`)).status()).toBe(404); // the premise: no per-crate file
  w.assertClean();
});

test('release page with results: matrix GNAT x OS/distro, dated cells, recent / stale / untested told apart, skipped entries absent', async ({ page }) => {
  const w = watch(page, FIX);
  await page.clock.setFixedTime(new Date(Date.parse(fx.snapshotAt) + 2.5 * 24 * 3600e3)); // D-J33: dates read relative; freeze "now"
  const res = await page.goto(rel(fx.recent));
  expect(res!.status()).toBe(200);
  expect(await page.locator('astro-island').count()).toBe(0);
  const section = page.locator('[data-ci]');
  await expect(section.getByRole('heading', { level: 2, name: 'Crate-CI results' })).toBeVisible();
  await expect(section).toHaveAttribute('data-ci-state', 'recent');
  await expect(section.locator('[data-ci-summary]')).toHaveText('3 pass, 1 fail, 1 missing dependencies or unavailable across 5 recent results; 2 older than 90 days (no recent data).');
  // the mention and the false-positive caveat, with the snapshot date
  const mention = section.locator('[data-ci-mention]');
  await expect(mention).toContainText('unsigned, published by crate-CI');
  await expect(mention).toContainText('environment problem');
  await expect(mention.locator('time')).toHaveAttribute('datetime', fx.snapshotAt);
  await expect(mention.locator('time')).toHaveText('2 days ago'); // D-J33 (was the absolute date); the exact day is a sibling of <time> (owner decision 1); the absolute stays in the title
  await expect(mention.locator('time')).toHaveAttribute('title', '2026-01-05 00:00:00 UTC');
  const table = section.getByRole('table', { name: new RegExp(`Crate-CI results for ${fx.recent.name} ${fx.recent.version}`) });
  await expect(table).toBeVisible();
  await expect(table.locator('thead th')).toHaveText(['OS / distribution', 'GNAT 13.2.2', 'GNAT 14.2.1']);
  // rows are OS then distro; a combination without a result is an explicit empty cell
  await expect(table.locator('tbody th')).toHaveText([
    'linux / centos-9', 'linux / debian-12', 'linux / debian-13', 'linux / fedora-40', 'linux / ubuntu-24.04', 'macos / darwin-25.4.0', 'windows / mingw64_nt-10.0-26100',
  ]);
  await expect(table.locator('[data-ci-cell="recent"]')).toHaveCount(5);
  await expect(table.locator('[data-ci-cell="stale"]')).toHaveCount(2);
  await expect(table.locator('[data-ci-cell="untested"]')).toHaveCount(1);
  await expect(table.locator('[data-ci-cell="empty"]')).toHaveCount(14 - 8);
  // exactly 90 days before the snapshot is recent, one second more is stale
  const row = (name: string) => table.locator('tbody tr').filter({ has: page.locator('th', { hasText: name }) });
  await expect(row('centos-9').locator('td').nth(1)).toHaveAttribute('data-ci-cell', 'recent');
  await expect(row('debian-13').locator('td').nth(1)).toHaveAttribute('data-ci-cell', 'stale');
  // status is text (not colour alone); each dated cell carries its date; a stale cell says "No recent data" and keeps its old result and date
  const pass = row('ubuntu-24.04').locator('td').nth(1);
  await expect(pass).toContainText('Pass');
  await expect(pass.locator('time')).toHaveAttribute('datetime', '2026-01-04T10:00:00Z');
  await expect(pass.locator('time')).toHaveText('3 days ago'); // D-J33 (was 2026-01-04); frozen clock 2026-01-07T12:00Z
  await expect(row('ubuntu-24.04').locator('td').nth(0)).toContainText('Fail');
  await expect(row('windows').locator('td').nth(1)).toContainText('Missing dependencies');
  const stale = row('fedora-40').locator('td').nth(1);
  await expect(stale).toContainText('No recent data');
  await expect(stale).toContainText('last result: Pass');
  await expect(stale.locator('time')).toHaveAttribute('datetime', '2025-09-01T00:00:00Z');
  await expect(stale.locator('time')).toHaveText('4 months ago'); // 2025-09-01 to 2026-01-07T12:00Z = 128.5 d
  await expect(row('debian-12').locator('td').nth(1)).toContainText('Not tested');
  // the entry with an impossible date was skipped (a build warning), never shown
  await expect(table.locator('tbody th', { hasText: 'arch' })).toHaveCount(0);
  // scrollable region is keyboard reachable
  await expect(section.getByRole('region', { name: /Crate-CI matrix for .* \(scrollable\)/ })).toHaveAttribute('tabindex', '0');
  // JSON-first endpoint is linked from the page
  await expect(section.getByRole('link', { name: 'CI results JSON' })).toHaveAttribute('href', `../../api/v1/ci/${fx.recent.name}.json`);
  w.assertClean();
});

test('crate Builds tab: the summary of the latest release, the aria structure of the section, the release matrix', async ({ page, request }) => {
  await page.goto(builds(fx.recent));
  const section = page.locator('[data-ci]');
  await expect(section.locator('[data-ci-summary]')).toHaveText('3 pass, 1 fail, 1 missing dependencies or unavailable across 5 recent results; 2 older than 90 days (no recent data).');
  await expect(section).toMatchAriaSnapshot(`
    - region "Crate-CI results":
      - heading "Crate-CI results" [level=2]
  `);
  // the card of the tab: 'recent' wording, the whole mention/caveat, the snapshot <time> — the branch aria.spec.ts takes on the live build,
  // pinned here to the synthetic data the fixture writes
  await assertCiCard(page, request, { base: FIX, crate: fx.recent.name, version: fx.recent.version, expectState: 'recent' });
  // B7-5: the tab lists the results by OS and distribution (no wide matrix): every result of the latest release (5 recent, 2 stale, 1
  // untested), each a word and an icon, the stale ones "No recent data"
  const results = section.locator('[data-builds-latest] [data-ci-result]');
  await expect(results).toHaveCount(8);
  await expect(section.locator('[data-builds-latest] [data-ci-result="recent"]')).toHaveCount(5);
  await expect(section.locator('[data-builds-latest] [data-ci-result="stale"]')).toHaveCount(2);
  await expect(section.locator('[data-builds-latest] [data-ci-result="stale"]').first()).toContainText('No recent data');
  await expect(section.locator('[data-builds-latest] [data-ci-result="untested"]')).toHaveCount(1);
  for (const r of await results.all()) await expect(r.locator('[data-slot="status"] svg use')).toHaveCount(1);
  await expect(section.getByRole('link', { name: 'CI results JSON' })).toHaveAttribute('href', `../../api/v1/ci/${fx.recent.name}.json`);
});

test('release page aria snapshot: the matrix table', async ({ page }) => {
  await page.goto(rel(fx.recent));
  await expect(page.locator('table[data-ci-matrix]')).toMatchAriaSnapshot(`
    - table /Crate-CI results for .*/:
      - rowgroup:
        - row "OS / distribution GNAT 13.2.2 GNAT 14.2.1"
      - rowgroup:
        - row /linux \\/ centos-9 .*/
        - row /linux \\/ debian-12 .*Not tested.*/
        - row /linux \\/ debian-13 .*No recent data.*/
        - row /linux \\/ fedora-40 .*No recent data.*/
        - row /linux \\/ ubuntu-24.04 Fail.* Pass.*/
        - row /macos \\/ darwin-25.4.0 .*/
        - row /windows \\/ mingw64_nt-10.0-26100 .*Missing dependencies.*/
  `);
});

test('only stale results: "No recent CI data" on both pages, the old matrix is still shown, marked stale', async ({ page }) => {
  await page.goto(rel(fx.staleOnly));
  const section = page.locator('[data-ci]');
  await expect(section).toHaveAttribute('data-ci-state', 'stale');
  await expect(section.locator('[data-ci-empty]')).toHaveText(`No recent CI data for ${fx.staleOnly.name} ${fx.staleOnly.version}. Its results are older than 90 days before the snapshot (shown below for reference).`);
  await expect(section.locator('[data-ci-cell="stale"]')).toHaveCount(1);
  await expect(section.locator('[data-ci-cell="recent"]')).toHaveCount(0);
  await page.goto(builds(fx.staleOnly));
  await expect(page.locator('[data-ci] [data-ci-empty]')).toContainText(`No recent CI data for ${fx.staleOnly.name} ${fx.staleOnly.version}. Its results are older than 90 days before the snapshot (shown below for reference).`);
});

test('only untested entries: "No recent CI data" but never "older than 90 days" (F3), on both pages', async ({ page }) => {
  const p = fx.untestedOnly;
  await page.goto(rel(p));
  const section = page.locator('[data-ci]');
  await expect(section.locator('[data-ci-empty]')).toHaveText(`No recent CI data for ${p.name} ${p.version}. It has only "Not tested" entries (crate-CI has not run it yet) (shown below for reference).`);
  await expect(section.locator('[data-ci-cell="untested"]')).toHaveCount(1);
  await page.goto(builds(p));
  const empty = page.locator('[data-ci] [data-ci-empty]');
  await expect(empty).toContainText(`No recent CI data for ${p.name} ${p.version}. It has only "Not tested" entries (crate-CI has not run it yet) (shown below for reference).`);
  await expect(empty).not.toContainText('older than');
});

test('no results at all: "No recent CI data", no table, the existing chips (dates, used by) stay as they are', async ({ page, request }) => {
  await page.goto(rel(fx.none));
  const section = page.locator('[data-ci]');
  await expect(section).toHaveAttribute('data-ci-state', 'none');
  await expect(section.locator('[data-ci-empty]')).toHaveText(`No recent CI data for ${fx.none.name} ${fx.none.version}.`);
  await expect(section.locator('table')).toHaveCount(0);
  await expect(section.locator('[data-ci-mention]')).toContainText('unsigned, published by crate-CI');
  await expect(page.locator('[data-release-date]')).toBeVisible();
  await page.goto(builds(fx.none));
  await expect(page.locator('[data-ci] [data-ci-empty]')).toContainText(`No recent CI data for ${fx.none.name} ${fx.none.version}.`);
  await expect(page.locator('.freshness').first()).toBeVisible();
  await expect(page.locator('[data-tab-link="dependents"]')).toBeVisible(); // Used by is a tab of its own (D-UX1)
  // The card of the Builds tab: 'none' wording, the whole mention/caveat and the snapshot <time> — the checks the live build gets in
  // aria.spec.ts, pinned here to the state the fixture writes for this crate.
  await assertCiCard(page, request, { base: FIX, crate: fx.none.name, version: fx.none.version, expectState: 'none' });
});

test('JSON endpoints: ci.json (snapshot, threshold, notice), a crate file with stale flags, no file for a crate without results', async ({ request }) => {
  const meta = await (await request.get(`${FIX}api/v1/ci.json`)).json();
  // the synthetic tree of tests/fixtures/crates-ci/make.mjs: recent 8 + staleOnly 1 + untestedOnly 1 + grouped 3 (latest) + 1 (older)
  expect(meta).toMatchObject({ schema_version: '1.0', source: 'sync', snapshot_at: fx.snapshotAt, stale_after_days: 90, crates_with_results: 4, releases_with_results: 5, results: 14 });
  expect(meta.notice).toContain('unsigned, published by crate-CI');
  const c = await (await request.get(`${FIX}api/v1/ci/${fx.recent.name}.json`)).json();
  expect(c.releases.map((r: { version: string }) => r.version)).toEqual([fx.recent.version]);
  const results = c.releases[0].results as { os: string; distro: string; gnat: string; status: string; stale: boolean; tested_at: string | null }[];
  expect(results).toHaveLength(8);
  expect(results.filter((r) => r.stale).map((r) => r.distro).sort()).toEqual(['debian-13', 'fedora-40']);
  expect(results.find((r) => r.distro === 'debian-12')).toEqual({ gnat: '14.2.1', os: 'linux', distro: 'debian-12', status: 'untested', tested_at: null, stale: false });
  expect((await request.get(`${FIX}api/v1/ci/${fx.none.name}.json`)).status()).toBe(404);
  // the crate JSON and the badge are untouched by the new data: byte-identical to the build that has no synthetic results (same index)
  for (const path of [`api/v1/crates/${fx.recent.name}.json`, `badges/${fx.recent.name}.json`, `badges/${fx.recent.name}/state.json`]) {
    const [a, b] = await Promise.all([request.get(FIX + path), request.get(SUB + path)]);
    expect([a.status(), b.status()], path).toEqual([200, 200]);
    expect(await a.text(), path).toBe(await b.text());
  }
});

test('status.html: a crate-CI row with the snapshot date and its age at the fetch instant', async ({ page }) => {
  await page.clock.setFixedTime(new Date(Date.parse(fx.snapshotAt) + 2.5 * 24 * 3600e3)); // D-J33: freeze "now"
  await page.goto(`${FIX}status.html`);
  const row = page.locator('main tbody tr').filter({ has: page.locator('th', { hasText: 'Crate CI results' }) });
  await expect(row.locator('td').nth(0)).toContainText('Results branch of alire-crates-ci as of the sync of this build (unsigned, published by crate-CI)');
  await expect(row.locator('time')).toHaveAttribute('datetime', fx.snapshotAt);
  await expect(row.locator('td').nth(1)).toHaveText(/^2 days ago \(\d{4}-\d{2}-\d{2}\)$/); // D-J33 (was the absolute date); the exact day follows (owner decision 1)
  await expect(row.locator('time')).toHaveAttribute('title', '2026-01-05 00:00:00 UTC');
  await expect(row.locator('td').nth(2)).toHaveText('2 d'); // snapshot 2026-01-05T00:00Z, fixture fetch instant 2026-01-07T12:00Z
});

for (const scheme of ['light', 'dark'] as const) {
  for (const which of ['recent', 'staleOnly', 'none', 'untestedOnly'] as const) {
    for (const kind of ['release', 'crate'] as const) {
      test(`axe: crate-CI ${kind} page, ${which} (${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto((kind === 'release' ? rel : crate)(fx[which]), { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
        const res = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        const summary = res.violations.map((v) => `${v.id}: ${v.nodes.map((x) => x.target.join(' ')).join(' ;; ')}`);
        expect(summary, summary.join('\n')).toEqual([]);
      });
    }
  }
}

test('keyboard: Tab reaches the scrollable matrix, which then scrolls with the arrow keys', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(rel(fx.recent));
  const region = page.locator('[data-ci-scroll]');
  let reached = false;
  for (let i = 0; i < 120 && !reached; i++) {
    await page.keyboard.press('Tab');
    reached = await region.evaluate((el) => el === document.activeElement);
  }
  expect(reached, 'the matrix region must be reachable by Tab').toBe(true);
  expect(await region.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
});

test('live build invariants: ci.json is coherent; every sampled crate shows either a matrix of its JSON or "No recent CI data"', async ({ page, request }) => {
  const w = watch(page, SUB);
  const meta = await (await request.get(`${SUB}api/v1/ci.json`)).json();
  expect(['sync', 'cache', 'none']).toContain(meta.source);
  expect(meta.source === 'none').toBe(meta.snapshot_at === null);
  expect(meta.stale_after_days).toBe(90);
  const index = await (await request.get(`${SUB}api/v1/index.json`)).json();
  const sample = (index.crates as { name: string }[]).slice(0, 25).map((c) => c.name);
  let withFile = 0;
  for (const name of sample) {
    const res = await request.get(`${SUB}api/v1/ci/${name}.json`);
    await page.goto(`${SUB}crates/${name}.html`);
    const section = page.locator('[data-ci]');
    if (res.status() === 404) {
      // no result for this crate: the page must say so (system packages have no release and no section at all)
      expect(await section.count() === 0 || (await section.locator('[data-ci-empty]').count()) === 1, name).toBe(true);
      continue;
    }
    withFile++;
    expect(res.status()).toBe(200);
    const j = await res.json();
    expect(j.snapshot_at).toBe(meta.snapshot_at);
    const latest = (await page.locator('[data-meta-version]').first().innerText()).trim(); // the header names the latest release (lot T2)
    const rel = (j.releases as { version: string; results: { stale: boolean; status: string }[] }[]).find((r) => r.version === latest);
    const fresh = rel ? rel.results.filter((r) => !r.stale && r.status !== 'untested').length : 0;
    expect(await section.locator('[data-ci-empty]').count() === 0, `${name}: summary vs data`).toBe(fresh > 0);
    // the release page of any release in the JSON shows exactly its cells
    const first = j.releases[0] as { version: string; results: unknown[] };
    await page.goto(`${SUB}crates/${name}/${first.version}.html`);
    await expect(page.locator('[data-ci-cell]:not([data-ci-cell="empty"])')).toHaveCount(first.results.length);
  }
  expect(withFile).toBeLessThanOrEqual(sample.length);
  w.assertClean();
});

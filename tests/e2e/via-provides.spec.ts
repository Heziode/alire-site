// Lot F6 (socle, 00-base): dependents via provides. The Dependents page of a provider (gnat_native: 115 crates via gnat, so the list is
// folded beyond 40; gnat_external: no gnat version declared, constraints not checked; ppag: gnoga_ppag that nobody uses), the README
// summary line "+ N via provides" (lot T2; the direct count stays on the Dependents tab), and a crate that provides nothing (tzif). Values are read from
// api/v1/dependents.json (via_provides), never from the page. Full build (gnat_external and ppag are not in the demo set).
import { test, expect } from './base';
import AxeBuilder from '@axe-core/playwright';
import { SUB, watch } from './helpers';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
type Group = { name: string; versions: string[]; dependents: string[]; unchecked: string[]; unmet: { name: string; constraint: string }[] };
const viaOf = async (request: any, name: string) => {
  const j = await (await request.get(SUB + 'api/v1/dependents.json')).json();
  return { via: j.via_provides[name] as { groups: Group[]; total: number } | undefined, direct: j.crates[name].direct as string[], method: j.via_provides_method as string };
};

// Lot T2 (each fact once on the page): the direct count is the Dependents tab's; "+ N via provides →" is under the dependents of the README
// summary (RelationsSummary.astro), its only place.
test('README: gnat_native keeps the direct count on the Dependents tab and says "+ 115 via provides" under the summary\'s dependents, linking to the section; tzif has no mention', async ({ page, request }) => {
  const { via, direct } = await viaOf(request, 'gnat_native');
  await page.goto(SUB + 'crates/gnat_native.html');
  await expect(page.locator('[data-tab-link="dependents"] [data-tab-count]')).toHaveText(String(direct.length));
  const more = page.locator('[data-relations-rdeps] [data-via-provides-count] a');
  await expect(more).toHaveText(`+ ${via!.total} via provides →`);
  await expect(more).toHaveAttribute('href', /crates\/gnat_native\/dependents\.html#via-provides$/);
  // one number per page (lot F6 decision B): the Toolchain section names no count, it links to the Dependents page
  const tc = page.locator('[data-variant-section="toolchain"] p').first();
  await expect(tc).not.toContainText(/\d/);
  await expect(tc.getByRole('link', { name: 'Dependents page' })).toHaveAttribute('href', /crates\/gnat_native\/dependents\.html$/);
  await more.click();
  await expect(page).toHaveURL(/crates\/gnat_native\/dependents\.html#via-provides$/);
  await expect(page.locator('#via-provides')).toBeInViewport();
  await page.goto(SUB + 'crates/tzif.html');
  await expect(page.locator('[data-via-provides-count]')).toHaveCount(0);
});

test.describe('no JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('gnat_native: every via-gnat crate is a link, 40 shown and the rest folded, asis apart with its constraint, the rule shown', async ({ page, request }) => {
    const { via, method } = await viaOf(request, 'gnat_native');
    const g = via!.groups[0]!;
    await page.goto(SUB + 'crates/gnat_native/dependents.html');
    const sec = page.locator('[data-via-provides]');
    await expect(sec.locator('[data-count="via-provides"]')).toHaveText(String(via!.total));
    await expect(sec.locator('[data-method="via-provides"]')).toHaveText(method);
    const grp = sec.locator('[data-via-group="gnat"]');
    await expect(grp.locator('h3 [data-count]')).toHaveText(String(g.dependents.length));
    await expect(grp.locator('[data-provided-versions]')).toHaveText(`gnat_native provides ${g.versions.length} versions of gnat, ${g.versions.at(-1)} to ${g.versions[0]}.`);
    await expect(grp.locator(':scope > ul > li')).toHaveCount(40);
    await expect(grp.locator('details > summary')).toHaveText(`Show the other ${g.dependents.length - 40} of ${g.dependents.length}`);
    await expect(grp.locator('details > ul > li')).toHaveCount(g.dependents.length - 40);
    const listed = await grp.locator(':scope > ul > li > a, details > ul > li > a').allTextContents();
    expect(listed).toEqual(g.dependents);
    await expect(grp.locator('[data-unchecked]')).toHaveCount(0);
    const unmet = grp.locator('[data-via-unmet]');
    await expect(unmet.locator('h4')).toHaveText(`Constraint not met by provided versions (${g.unmet.length} ${g.unmet.length === 1 ? 'crate' : 'crates'}, not counted)`);
    await expect(unmet.locator('li')).toHaveText(g.unmet.map((u) => `${u.name} requires gnat ${u.constraint}`));
  });

  test('gnat_external: no gnat version declared, said once; every crate listed', async ({ page, request }) => {
    const { via } = await viaOf(request, 'gnat_external');
    const g = via!.groups[0]!;
    expect(g.versions).toEqual([]);
    await page.goto(SUB + 'crates/gnat_external/dependents.html');
    const grp = page.locator('[data-via-group="gnat"]');
    await expect(grp.locator('[data-provided-versions]')).toHaveText("gnat_external declares no version of gnat (the version is detected on the user's system): constraints are not checked.");
    await expect(grp.locator('h3 [data-count]')).toHaveText(String(g.dependents.length));
    await expect(grp.locator('[data-unchecked]')).toHaveCount(0); // said once for the group, not on each crate
    await expect(grp.locator('li a')).toHaveCount(g.dependents.length);
  });

  test('ppag: gnoga_ppag has no consumer: an explicit empty state, a zero count, no mention on the README page', async ({ page }) => {
    await page.goto(SUB + 'crates/ppag/dependents.html');
    const grp = page.locator('[data-via-group="gnoga_ppag"]');
    await expect(page.locator('[data-count="via-provides"]')).toHaveText('0');
    await expect(grp.locator('[data-provided-versions]')).toHaveText('ppag provides gnoga_ppag 2.2.3.');
    await expect(grp.locator('[data-empty]')).toHaveText('No crate in the index depends on gnoga_ppag.');
    await expect(grp.locator('li')).toHaveCount(0);
    await page.goto(SUB + 'crates/ppag.html');
    await expect(page.locator('[data-via-provides-count]')).toHaveCount(0);
  });

  test('tzif provides nothing: no Via provides section; the Used by section is unchanged', async ({ page }) => {
    await page.goto(SUB + 'crates/tzif/dependents.html');
    await expect(page.locator('[data-via-provides]')).toHaveCount(0);
    await expect(page.locator('[data-used-by]')).toHaveCount(1);
  });
});

for (const scheme of ['light', 'dark'] as const) {
  test(`axe: gnat_native Dependents with the via list unfolded (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const w = watch(page, SUB);
    await page.goto(SUB + 'crates/gnat_native/dependents.html', { waitUntil: 'networkidle' });
    await page.locator('[data-via-provides] details').evaluateAll((els) => els.forEach((e) => ((e as HTMLDetailsElement).open = true)));
    const res = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    const summary = res.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' ;; ')}`);
    expect(summary, summary.join('\n')).toEqual([]);
    w.assertClean();
  });
}

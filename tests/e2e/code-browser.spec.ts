// Lot F2-4: the Code tab of the socle (route /crates/<name>/code.html, kit CodeBrowser, client src/lib/code-browser/mount.ts), with the
// forges SIMULATED (stubForges of tests/e2e/base.ts: no request leaves the machine): navigation in the tree, opening a file, the shareable
// hash and Back, the rate limit and the other errors with their fallback links, files not shown (too large, binary), another release
// (`?version=`), a GitLab tree in pages, a snapshot archive, a subdir, no tab for an unreadable source, the release links, without JS, the
// per-page CSP, axe. Demo crates only (the spec also runs on the demo build of 99-smoke): hal (git, GitHub), dynamo (git, GitLab),
// ada_fuse (archive snapshot, GitHub), zipdcf (subdir), aws (release asset: not readable), gnat_native (platform-specific: not readable).
import AxeBuilder from '@axe-core/playwright';
import { test, expect, forgeRequests } from './base';
import { SUB } from './helpers';
import { crateRecord, jsdelivrTree, originOf, stubGithub, stubGitlab, type Repo } from './code-forge';
import { codeSourceOf } from '../../src/lib/code-browser/source.ts';

const HAL = codeSourceOf(originOf('hal'))!;
const HAL_REPO: Repo = {
  'README.md': '# HAL\n\nHardware abstraction layer.\n',
  'hal.gpr': 'project HAL is\nend HAL;\n',
  'src/hal.ads': 'package HAL is\n   pragma Pure;\nend HAL;\n',
  'src/hal-gpio.ads': 'package HAL.GPIO is\nend HAL.GPIO;\n',
  'docs/logo.png': { size: 2_000_000 },
  'bin/data.bin': 'AB\u0000CD',
};
const code = (name: string, q = '') => `${SUB}crates/${name}/code.html${q}`;
const tree = (page: import('@playwright/test').Page) => page.getByRole('navigation', { name: 'Files' });
const text = (page: import('@playwright/test').Page) => page.locator('[data-code-text]');
/** The names of the top level of the tree (a folder's summary or a file's link; an open folder's children are not counted). */
const top = (page: import('@playwright/test').Page) => tree(page).locator(':scope > ul > li > details > summary, :scope > ul > li > a, :scope > ul > li > span');
/** The absolute URL a link points to, from the page it is on. */
const abs = async (page: import('@playwright/test').Page, link: import('@playwright/test').Locator) => new URL((await link.getAttribute('href'))!, page.url()).href;

test('hal: the README page has the tab "Code"; the Code page lists the files, opens a folder and a file with its line numbers', async ({ page }) => {
  stubGithub(HAL.projectPath, HAL.ref, HAL_REPO);
  await page.goto(`${SUB}crates/hal.html`);
  const tab = page.getByRole('navigation', { name: 'Crate pages' }).getByRole('link', { name: 'Code', exact: true });
  expect(await abs(page, tab)).toBe(code('hal'));
  await tab.click();
  await expect(page).toHaveURL(code('hal'));
  await expect(page.getByRole('navigation', { name: 'Crate pages' }).locator('a[aria-current="page"]')).toHaveText('Code');
  await expect(page.locator('[data-code-source]')).toHaveText(`hal ${crateRecord('hal').version}: git commit ${HAL.ref.slice(0, 12)} of Fabien-Chouteau/hal on GitHub.`);
  // the root: folders first, then files, A-Z; the panel lists the root
  await expect(top(page)).toHaveText(['bin', 'docs', 'src', 'hal.gpr', 'README.md']);
  await expect(page.locator('[data-code-status]')).toHaveText('Folder hal/: 5 entries.');
  await tree(page).getByText('src', { exact: true }).click();
  await tree(page).getByRole('link', { name: 'hal.ads', exact: true }).click();
  await expect(page).toHaveURL(code('hal', '#path=src/hal.ads'));
  await expect(text(page)).toHaveText('package HAL is\n   pragma Pure;\nend HAL;');
  await expect(page.locator('.code-gutter')).toHaveText('1\n2\n3');
  await expect(page.locator('.code-gutter')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('[data-code-status]')).toHaveText('Showing src/hal.ads: 3 lines.');
  await expect(page.getByRole('navigation', { name: 'File path' }).getByRole('listitem')).toHaveText(['hal', 'src', 'hal.ads']);
  await expect(page.getByRole('link', { name: 'View file on GitHub' })).toHaveAttribute('href', `https://github.com/Fabien-Chouteau/hal/blob/${HAL.ref}/src/hal.ads`);
  await expect(page.getByRole('link', { name: 'Raw file' })).toHaveAttribute('href', `https://raw.githubusercontent.com/Fabien-Chouteau/hal/${HAL.ref}/src/hal.ads`);
  // one tree request, one file request: nothing else was asked of the forge
  expect(forgeRequests).toEqual([
    `https://api.github.com/repos/Fabien-Chouteau/hal/git/trees/${HAL.ref}?recursive=1`,
    `https://raw.githubusercontent.com/Fabien-Chouteau/hal/${HAL.ref}/src/hal.ads`,
  ]);
});

test('the file path is in the hash: a shared link opens the file in its open folder, and Back returns to the previous file', async ({ page }) => {
  stubGithub(HAL.projectPath, HAL.ref, HAL_REPO);
  await page.goto(code('hal', '#path=src/hal-gpio.ads'));
  await expect(text(page)).toHaveText('package HAL.GPIO is\nend HAL.GPIO;');
  await expect(tree(page).getByRole('link', { name: 'hal-gpio.ads' })).toHaveAttribute('aria-current', 'page');
  await expect(tree(page).locator('details[data-path="src"]')).toHaveAttribute('open', '');
  await tree(page).getByRole('link', { name: 'README.md' }).click();
  await expect(text(page)).toHaveText('# HAL\n\nHardware abstraction layer.');
  await page.goBack();
  await expect(page).toHaveURL(code('hal', '#path=src/hal-gpio.ads'));
  await expect(text(page)).toHaveText('package HAL.GPIO is\nend HAL.GPIO;');
  // a folder from the path bar, and a path that is not in the source
  await page.getByRole('navigation', { name: 'File path' }).getByRole('link', { name: 'src' }).click();
  // a folder: its count and its forge link; its entries are those of the tree (open), not listed a second time
  await expect(page.locator('[data-code-folder="src"]')).toHaveText('Choose a file in the list of files.');
  await expect(page.locator('.code-file-head')).toContainText('2 entries');
  await expect(page.getByRole('link', { name: 'View folder on GitHub' })).toHaveAttribute('href', `https://github.com/Fabien-Chouteau/hal/tree/${HAL.ref}/src`);
  await expect(tree(page).locator('details[data-path="src"]')).toHaveAttribute('open', '');
  await expect(page.locator('[data-code-content] a[href*="hal-gpio"]')).toHaveCount(0);
  await page.goto(code('hal', '#path=src/missing.adb'));
  await expect(page.getByRole('alert')).toContainText('No src/missing.adb in this source');
});

test('a file still loading when the reader goes to a folder: its late answer does not replace the folder (review F1 r1)', async ({ page }) => {
  // the forge answers src/hal.ads after 1.5 s; the reader goes to the folder src/ before that
  stubGithub(HAL.projectPath, HAL.ref, HAL_REPO, (u) => (u.hostname === 'raw.githubusercontent.com' && u.pathname.endsWith('/src/hal.ads')
    ? { body: HAL_REPO['src/hal.ads'] as string, contentType: 'text/plain', delayMs: 1500 } : null));
  await page.goto(code('hal', '#path=src/hal.ads'));
  await expect(page.locator('[data-code-status]')).toHaveText('Loading src/hal.ads…');
  await page.getByRole('navigation', { name: 'File path' }).getByRole('link', { name: 'src' }).click();
  await expect(page.locator('[data-code-folder="src"]')).toBeVisible();
  await page.waitForTimeout(2000); // the late answer has arrived by now
  expect(forgeRequests.some((u) => u.endsWith('/src/hal.ads'))).toBe(true);
  await expect(page.locator('[data-code-folder="src"]')).toBeVisible();
  await expect(text(page)).toHaveCount(0);
  await expect(page.locator('[data-code-status]')).toHaveText('Folder src/: 2 entries.');
  await expect(page.getByRole('navigation', { name: 'File path' }).locator('[aria-current]')).toHaveText('src/');
});

test('no style attribute in the code browser, after mounting and opening nested folders (review F2 r1)', async ({ page }) => {
  stubGithub(HAL.projectPath, HAL.ref, { ...HAL_REPO, 'src/a/b/c/deep.ads': 'package Deep is end Deep;\n' });
  await page.goto(code('hal', '#path=src/a/b/c/deep.ads'));
  await expect(text(page)).toHaveText('package Deep is end Deep;');
  await tree(page).getByText('docs', { exact: true }).click();
  // the code browser and everything it built (the socle's site.js sets one on <html>, --site-header-h, outside this lot)
  expect(await page.locator('[data-code-browser][style], [data-code-browser] [style]').evaluateAll((els) => els.map((e) => e.outerHTML.slice(0, 160)))).toEqual([]);
  expect(await page.locator('[data-code-browser] ul[data-depth]').count()).toBeGreaterThan(0);
  // the indent grows with the level, from the kit's rules on ul[data-depth]
  const pad = (name: string) => tree(page).getByRole('link', { name, exact: true }).evaluate((a) => parseFloat(getComputedStyle(a).paddingLeft));
  expect(await pad('deep.ads')).toBeGreaterThan(await pad('hal.ads'));
  expect(await pad('hal.ads')).toBeGreaterThan(await pad('README.md'));
  await expect(tree(page).locator('ul[data-depth="4"]')).toHaveCount(1);
});

test('rate limit (GitHub 403, quota 0): the reset time, the fallback links; "Try again" loads the tree once the forge answers', async ({ page }) => {
  const reset = 1797504072;
  let limited = true;
  stubGithub(HAL.projectPath, HAL.ref, HAL_REPO, (u) => limited && u.hostname === 'api.github.com'
    ? { status: 403, body: '{"message":"API rate limit exceeded"}', headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) } } : null);
  await page.goto(code('hal'));
  const hhmm = await page.evaluate((r) => { const d = new Date(r * 1000); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }, reset);
  const alert = page.getByRole('alert');
  await expect(alert).toContainText(`GitHub rate limit reached, retry after ${hhmm}`);
  await expect(alert).toContainText('GitHub lets a browser without an account list 60 file trees per hour');
  await expect(alert.getByRole('link', { name: 'View the code on GitHub' })).toHaveAttribute('href', HAL.webUrl);
  await expect(alert.getByRole('link', { name: 'Download the archive' })).toHaveAttribute('href', HAL.downloadUrl);
  await expect(tree(page)).toHaveText('No file list.');
  limited = false;
  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect(tree(page).getByRole('link', { name: 'README.md' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a commit the forge no longer has (404): said so, with the fallback links and no retry', async ({ page }) => {
  stubGithub(HAL.projectPath, HAL.ref, HAL_REPO, (u) => (u.hostname === 'api.github.com' ? { status: 404, body: '{"message":"Not Found"}' } : null));
  await page.goto(code('hal'));
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('GitHub cannot find this source');
  await expect(alert).toContainText(`The commit ${HAL.ref.slice(0, 12)} of Fabien-Chouteau/hal is not on GitHub`);
  await expect(alert.getByRole('link', { name: 'Download the archive' })).toBeVisible();
  await expect(alert.getByRole('button', { name: 'Try again' })).toHaveCount(0);
});

test('files that are not shown: above 1 MiB (never fetched) and binary, with the raw link', async ({ page }) => {
  stubGithub(HAL.projectPath, HAL.ref, HAL_REPO);
  await page.goto(code('hal', '#path=docs/logo.png'));
  await expect(page.locator('[data-code-skipped="too-large"]')).toHaveText('logo.png is larger than 1.0 MB (1.9 MB): it is not shown here. Open the raw file or read it on GitHub.');
  expect(forgeRequests.some((u) => u.endsWith('/docs/logo.png'))).toBe(false);
  await page.goto(code('hal', '#path=bin/data.bin'));
  await expect(page.locator('[data-code-skipped="binary"]')).toContainText('data.bin is a binary file (5 B): it is not shown here.');
  await expect(page.getByRole('link', { name: 'Raw file' })).toHaveAttribute('href', `https://raw.githubusercontent.com/Fabien-Chouteau/hal/${HAL.ref}/bin/data.bin`);
});

test('?version=: another readable release is read at its own commit; an unreadable one and an unknown one are said so', async ({ page }) => {
  const versions = crateRecord('hal').versions as any[];
  const older = versions.slice(1).find((v) => codeSourceOf(v.origin))!;
  const unreadable = versions.find((v) => !codeSourceOf(v.origin))!;
  const src = codeSourceOf(older.origin)!;
  stubGithub(src.projectPath, src.ref, HAL_REPO);
  await page.goto(code('hal', `?version=${older.version}`));
  await expect(page.locator('[data-code-source]')).toHaveText(`hal ${older.version}: git commit ${src.ref.slice(0, 12)} of ${src.projectPath} on GitHub.`);
  await expect(tree(page).getByRole('link', { name: 'README.md' })).toBeVisible();
  expect(forgeRequests[0]).toBe(`https://api.github.com/repos/${src.projectPath}/git/trees/${src.ref}?recursive=1`);
  await page.goto(code('hal', `?version=${unreadable.version}`));
  await expect(page.getByRole('alert')).toContainText(`The source of hal ${unreadable.version} cannot be read here`);
  expect(await abs(page, page.getByRole('alert').getByRole('link', { name: `Release page of hal ${unreadable.version}` }))).toBe(`${SUB}crates/hal/${unreadable.version}.html`);
  await page.goto(code('hal', '?version=9.9.9'));
  await expect(page.getByRole('alert')).toContainText('No release 9.9.9 of hal');
});

test('GitLab (dynamo): the tree is read page after page (X-Next-Page), the files from the raw endpoint', async ({ page }) => {
  const src = codeSourceOf(originOf('dynamo'))!;
  stubGitlab(src.projectPath, src.ref, { 'README.md': 'Dynamo\n', 'dynamo.gpr': 'project Dynamo is end Dynamo;\n', 'src/gen.ads': 'package Gen is end Gen;\n', 'src/gen.adb': 'package body Gen is end Gen;\n' }, 2);
  await page.goto(code('dynamo', '#path=src/gen.adb'));
  await expect(text(page)).toHaveText('package body Gen is end Gen;');
  await expect(top(page)).toHaveText(['src', 'dynamo.gpr', 'README.md']);
  const pages = forgeRequests.filter((u) => u.includes('/repository/tree?')).map((u) => new URL(u).searchParams.get('page'));
  expect(pages).toEqual(['1', '2', '3']);
  expect(forgeRequests.at(-1)).toBe(`https://gitlab.com/api/v4/projects/stcarrez%2Fdynamo/repository/files/src%2Fgen.adb/raw?ref=${src.ref}`);
});

test('a snapshot archive (ada_fuse): read from the forge at its tag, said so, with the hash note', async ({ page }) => {
  const src = codeSourceOf(originOf('ada_fuse'))!;
  stubGithub(src.projectPath, src.ref, { 'README.md': 'ada-fuse\n' });
  await page.goto(code('ada_fuse'));
  await expect(page.locator('[data-code-source]')).toHaveText(`ada_fuse ${crateRecord('ada_fuse').version}: source archive ${src.archiveName}, read from medsec/ada-fuse on GitHub at ${src.ref}.`);
  await expect(page.locator('[data-code-note]')).toHaveText('The index pins the archive by its hash; these files are read from the repository at the same ref and are not checked against that hash.');
  await expect(tree(page).getByRole('link', { name: 'README.md' })).toBeVisible();
  expect(forgeRequests[0]).toBe(`https://api.github.com/repos/medsec/ada-fuse/git/trees/${src.ref}?recursive=1`);
  await expect(page.locator('[data-code-download]')).toHaveAttribute('href', src.archiveUrl!);
});

test('a crate in a subdir (zipdcf): the tree starts at the subdir; the rest of the repository is not listed', async ({ page }) => {
  const src = codeSourceOf(originOf('zipdcf'))!;
  expect(src.subdir).toBe('zipdcf');
  stubGithub(src.projectPath, src.ref, { 'README.md': 'dcf\n', 'dcf/src/dcf.ads': 'package DCF is end DCF;\n', 'zipdcf/zipdcf.gpr': 'project Zipdcf is end Zipdcf;\n', 'zipdcf/src/zip.adb': 'procedure Zip is begin null; end Zip;\n' });
  await page.goto(code('zipdcf', '#path=src/zip.adb'));
  await expect(text(page)).toHaveText('procedure Zip is begin null; end Zip;');
  await expect(top(page)).toHaveText(['src', 'zipdcf.gpr']);
  expect(forgeRequests.at(-1)).toBe(`https://raw.githubusercontent.com/onox/dcf-ada/${src.ref}/zipdcf/src/zip.adb`);
});

test('no Code tab, no Code page where the source is not readable: aws (release asset) and gnat_native (platform-specific)', async ({ page, request }) => {
  for (const name of ['aws', 'gnat_native']) {
    await page.goto(`${SUB}crates/${name}.html`);
    await expect(page.getByRole('navigation', { name: 'Crate pages' }).getByRole('link', { name: 'Code', exact: true })).toHaveCount(0);
    expect((await request.get(code(name))).status(), name).toBe(404);
  }
});

test('release pages: "Browse code" for a readable release (?version= for an older one), none for an unreadable release', async ({ page }) => {
  const versions = crateRecord('hal').versions as any[];
  await page.goto(`${SUB}crates/hal/${versions[0].version}.html`);
  expect(await abs(page, page.getByRole('link', { name: `Browse code of hal ${versions[0].version}` }))).toBe(code('hal'));
  const older = versions.slice(1).find((v) => codeSourceOf(v.origin))!;
  await page.goto(`${SUB}crates/hal/${older.version}.html`);
  expect(await abs(page, page.getByRole('link', { name: /^Browse code/ }))).toBe(code('hal', `?version=${older.version}`));
  const unreadable = versions.find((v) => !codeSourceOf(v.origin))!;
  await page.goto(`${SUB}crates/hal/${unreadable.version}.html`);
  await expect(page.getByRole('link', { name: /^Browse code/ })).toHaveCount(0);
  await page.goto(`${SUB}crates/aws/${crateRecord('aws').version}.html`);
  await expect(page.getByRole('link', { name: /^Browse code/ })).toHaveCount(0);
});

test('without JavaScript: the provenance, a clear note and the links to the forge and the archive; no frame, no request', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto(code('hal'));
  const note = page.locator('[data-code-nojs]');
  await expect(note).toBeVisible();
  await expect(note).toContainText('The code browser needs JavaScript: your browser reads the files from GitHub itself.');
  await expect(note.getByRole('link', { name: 'View the code on GitHub' })).toHaveAttribute('href', HAL.webUrl);
  await expect(note.getByRole('link', { name: 'download the archive' })).toHaveAttribute('href', HAL.downloadUrl);
  await expect(page.locator('[data-slot="code-frame"]')).toBeHidden();
  expect(forgeRequests).toEqual([]);
  await ctx.close();
});

test('CSP: only the Code page lets its script reach the five forge hosts (connect-src, jsDelivr included); the README page keeps connect-src self', async ({ page }) => {
  await page.goto(`${SUB}crates/hal.html`);
  const readme = (await page.locator('head > meta[http-equiv="Content-Security-Policy"]').getAttribute('content'))!;
  expect(readme).toContain("connect-src 'self';");
  expect(await page.locator('script[type="module"]').count()).toBe(0);
  stubGithub(HAL.projectPath, HAL.ref, HAL_REPO);
  const violations: string[] = [];
  page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text()); });
  await page.goto(code('hal'));
  const csp = (await page.locator('head > meta[http-equiv="Content-Security-Policy"]').getAttribute('content'))!;
  expect(csp).toContain("connect-src 'self' https://api.github.com https://raw.githubusercontent.com https://gitlab.com https://codeberg.org https://data.jsdelivr.com;");
  expect(csp).not.toMatch(/unsafe-/);
  await expect(tree(page).getByRole('link', { name: 'README.md' })).toBeVisible();
  expect(violations).toEqual([]);
});

// one page per scheme, loaded in that scheme (like the contract): a scheme switched on a loaded page is measured mid-transition
for (const scheme of ['light', 'dark'] as const) {
  test(`axe: no serious or critical violation on the Code page with a folder open and a file shown (${scheme})`, async ({ page }) => {
    stubGithub(HAL.projectPath, HAL.ref, HAL_REPO);
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(code('hal', '#path=src/hal.ads'));
    await expect(text(page)).toBeVisible();
    const r = await new AxeBuilder({ page }).analyze();
    const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(' ')} ${n.html.slice(0, 160)} ${n.failureSummary ?? ''}`).join(', ')}`);
    expect(bad, scheme).toEqual([]);
  });
}

// ---- G2b: the GitHub API refused (its quota), the jsDelivr mirror gives the file list ----
test('G2b: GitHub refused (quota): the file list comes from the jsDelivr mirror, in that order; the tree and a file open', async ({ page }) => {
  stubGithub(HAL.projectPath, HAL.ref, HAL_REPO, (u) => (u.hostname === 'api.github.com'
    ? { status: 403, body: '{"message":"API rate limit exceeded"}', headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 3600) } }
    : u.hostname === 'data.jsdelivr.com' ? jsdelivrTree(HAL_REPO) : null));
  await page.goto(code('hal'));
  await expect(top(page)).toHaveText(['bin', 'docs', 'src', 'hal.gpr', 'README.md']);
  await tree(page).getByText('src', { exact: true }).click();
  await tree(page).getByRole('link', { name: 'hal.ads', exact: true }).click();
  await expect(text(page)).toHaveText('package HAL is\n   pragma Pure;\nend HAL;');
  expect(forgeRequests).toEqual([
    `https://api.github.com/repos/Fabien-Chouteau/hal/git/trees/${HAL.ref}?recursive=1`,
    `https://data.jsdelivr.com/v1/packages/gh/Fabien-Chouteau/hal@${HAL.ref}?structure=tree`,
    `https://raw.githubusercontent.com/Fabien-Chouteau/hal/${HAL.ref}/src/hal.ads`,
  ]);
});

// ---- G2a: the colouring of a file (Shiki, on the Code page only) ----
test('G2a: a file of a known language is coloured: its keywords carry the token classes, the text is unchanged; the GPR file too', async ({ page }) => {
  stubGithub(HAL.projectPath, HAL.ref, HAL_REPO);
  await page.goto(code('hal', '#path=src/hal.ads'));
  await expect(page.locator('code[data-code-coloured="Ada"]')).toBeVisible();
  expect(await page.locator('code[data-code-coloured="Ada"] .ct-keyword').count()).toBeGreaterThanOrEqual(3);
  await expect(text(page)).toHaveText('package HAL is\n   pragma Pure;\nend HAL;');
  await tree(page).getByRole('link', { name: 'hal.gpr', exact: true }).click();
  await expect(page.locator('code[data-code-coloured="GPR (Ada grammar)"]')).toBeVisible();
  await expect(text(page)).toHaveText('project HAL is\nend HAL;');
});

test('G2a: a file above 5 000 lines is shown as plain text, and the page says it is not coloured', async ({ page }) => {
  stubGithub(HAL.projectPath, HAL.ref, { ...HAL_REPO, 'src/big.ads': 'null;\n'.repeat(5001) });
  await page.goto(code('hal', '#path=src/big.ads'));
  await expect(page.locator('[data-code-syntax="skipped"]')).toContainText('Ada: not coloured');
  await expect(page.locator('code[data-code-coloured]')).toHaveCount(0);
  await expect(page.locator('.ct-keyword')).toHaveCount(0);
});

test('G2a: the colour chunk cannot load: the file stays plain text and the page says so (no silent fallback)', async ({ page }) => {
  stubGithub(HAL.projectPath, HAL.ref, HAL_REPO);
  await page.route('**/_astro/syntax*.js', (r) => r.abort());
  await page.goto(code('hal', '#path=src/hal.ads'));
  await expect(page.locator('[data-code-syntax="failed"]')).toContainText('Ada: the colours could not be applied');
  await expect(text(page)).toHaveText('package HAL is\n   pragma Pure;\nend HAL;');
  await expect(page.locator('code[data-code-coloured]')).toHaveCount(0);
});

// Lot B7-7: every link of the top menu ("Main") answers, and opens a page with its heading, on the static build (at the root and under a
// subpath, as deployed) AND with `astro dev` and `astro preview` (trailingSlash 'never', build.format 'file': the folder URL of the docs,
// `docs/`, is served by src/integrations/docs-index.mjs in dev). Runs for every theme (scope row []): the menu is the theme's Shell.
// The dev and preview servers are started here on their own ports and stopped at the end: 4411 and 4412 unless E2E_PORT is set,
// then base+4 and base+5 (tests/support/e2e-port.ts, lot P0d). Never the owner's 4400.
import { spawn, type ChildProcess } from 'node:child_process';
import { test, expect, type Page } from './base';
import { ROOT, SUB } from './helpers';
import { e2eSpecPorts } from '../support/e2e-port';

/** The menu links of the page at `url`, resolved to absolute URLs. */
async function menuTargets(page: Page, url: string): Promise<{ label: string; href: string }[]> {
  await page.goto(url);
  const links = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
  const out: { label: string; href: string }[] = [];
  for (const l of await links.all()) out.push({ label: (await l.innerText()).trim(), href: new URL((await l.getAttribute('href'))!, page.url()).href });
  expect(out.map((o) => o.label)).toEqual(expect.arrayContaining(['Docs', 'Install', 'Crates', 'Tags', 'Publish']));
  return out;
}

async function assertTargets(page: Page, from: string, where: string) {
  for (const t of await menuTargets(page, from)) {
    const res = await page.goto(t.href);
    expect(res?.status(), `${where}: "${t.label}" -> ${t.href}`).toBe(200);
    await expect(page.getByRole('heading', { level: 1 }).first(), `${where}: "${t.label}" has its page heading`).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' }), `${where}: "${t.label}" is a page of the site`).toBeVisible();
  }
}

for (const [where, base] of [['build under a subpath', SUB], ['build at the root', ROOT]] as const) {
  test(`B7-7 every menu link answers on the ${where}, from the home page and from a nested page`, async ({ page }) => {
    await assertTargets(page, base, where);
    await assertTargets(page, `${base}crates/tzif/versions.html`, `${where}, nested page`);
  });
}

/** Starts `astro <cmd>` in the foreground on `port` (--ignore-lock: never a background server) and resolves once it answers. */
async function startAstro(cmd: 'dev' | 'preview', port: number): Promise<ChildProcess> {
  const child = spawn('node_modules/.bin/astro', [cmd, '--port', String(port), '--host', '127.0.0.1', '--ignore-lock'], { // --ignore-lock: in the foreground (under an AI agent, astro otherwise detaches the server)
    env: { ...process.env, ALIRE_THEME: process.env.ALIRE_THEME || '00-base' },
    stdio: 'ignore',
    detached: true,
  });
  const deadline = Date.now() + 90_000;
  for (;;) {
    try { if ((await fetch(`http://127.0.0.1:${port}/`)).status < 500) return child; } catch { /* not up yet */ }
    if (Date.now() > deadline) { await stop(child); throw new Error(`astro ${cmd} did not answer on port ${port}`); }
    await new Promise((r) => setTimeout(r, 500));
  }
}
/** Stops the server: its process group, then the process itself, and waits for it to exit (a preview server survived the group signal). */
async function stop(child: ChildProcess) {
  const exited = child.exitCode !== null ? Promise.resolve() : new Promise<void>((r) => child.once('exit', () => r()));
  try { process.kill(-child.pid!, 'SIGTERM'); } catch { /* already gone */ }
  try { child.kill('SIGTERM'); } catch { /* already gone */ }
  const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } }, 5000);
  await exited;
  clearTimeout(t);
}

const SPEC_PORTS = e2eSpecPorts();
for (const [cmd, port] of [['dev', SPEC_PORTS.menuLinksDev], ['preview', SPEC_PORTS.menuLinksPreview]] as const) {
  test(`B7-7 every menu link answers with astro ${cmd}; B7-1 the header search suggests there too`, async ({ page }) => {
    test.setTimeout(240_000);
    const server = await startAstro(cmd, port);
    try {
      const base = `http://127.0.0.1:${port}/`;
      await assertTargets(page, base, `astro ${cmd}`);
      await assertTargets(page, `${base}crates/tzif/versions.html`, `astro ${cmd}, nested page`);
      // B7-1: the header search suggests in dev as in the build (dev never writes the hashed module name: site.js loads the source)
      await page.goto(`${base}crates/tzif.html`);
      await page.locator('header').getByRole('search').getByRole('searchbox').click();
      await page.keyboard.type('gnat', { delay: 30 });
      const list = page.locator('header').getByRole('listbox', { name: 'Crate suggestions' });
      await expect(list, `astro ${cmd}: header suggestions`).toBeVisible({ timeout: 30_000 });
      await expect(list.getByRole('option').first()).toContainText(/gnat/i);
      // H-A: with JS the header box has no Search button (Enter submits); the no-JS form keeps it (b7-pages.spec.ts)
      await expect(page.locator('header').getByRole('search').getByRole('button', { name: 'Search', exact: true })).toBeHidden();
    } finally {
      await stop(server);
    }
  });
}

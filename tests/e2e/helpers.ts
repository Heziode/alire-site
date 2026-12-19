import { expect, type Page } from '@playwright/test';
import { isImageHostAllowed } from '../../src/lib/readme-forges.ts';

import { e2eServers } from '../support/e2e-port.ts';

const PORTS = e2eServers(); // 4321–4324 by default; E2E_PORT moves the block (lot P0b)
export const SUB = `http://127.0.0.1:${PORTS.subpath}/alire/preview/v2/`;
export const ROOT = `http://127.0.0.1:${PORTS.root}/`;
export const FIX = `http://127.0.0.1:${PORTS.fixture}/`;
export const FIX_PAGES = `http://127.0.0.1:${PORTS.fixturePages}/preview/`; // fixture site under its SITE_URL path (playwright.config.ts)

/** A page.route matcher for the paths matching `path` on the origin of `base` only. A glob like '**\/x.js' matches any host, so a route
 *  that answers it (continue/fulfill/abort) could take a real-host request away from the no-real-network guard (tests/e2e/base.ts). */
export const onSite = (base: string, path: RegExp) => { const origin = new URL(base).origin; return (u: URL) => u.origin === origin && path.test(u.pathname); };

export interface Watch {
  problems: string[];
  assertClean(): void;
}

/** Records every request/response/console message; any request outside `base`, any >=400 (except the
 *  explicitly expected 404 document), any console error or uncaught page error is a problem. */
export function watch(page: Page, base: string, expected404: string[] = []): Watch {
  const problems: string[] = [];
  const baseUrl = new URL(base);
  const expected = new Set(expected404.map((p) => new URL(p, base).href));
  page.on('request', (req) => {
    const u = new URL(req.url());
    if (u.hostname === 'img.shields.io' && u.pathname === '/endpoint') return; // D-J37 crate badge: answered by tests/e2e/base.ts, asserted in badges.spec.ts
    // a README image on a forge or badge host (D-J28, owner feedback #3): answered by the tests/e2e/base.ts stub, never the real host
    if (req.resourceType() === 'image' && u.protocol === 'https:' && isImageHostAllowed(u.hostname)) return;
    if (u.origin !== baseUrl.origin || !u.pathname.startsWith(baseUrl.pathname)) problems.push(`escaped request: ${req.method()} ${req.url()}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && !expected.has(res.url())) problems.push(`HTTP ${res.status()}: ${res.url()}`);
  });
  page.on('console', (m) => {
    // Chrome logs "Failed to load resource" for the deliberately-missing document itself; ignore only that.
    if (m.type() === 'error' && !expected.has(m.location().url)) problems.push(`console.error: ${m.text().slice(0, 300)} @ ${m.location().url}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  return { problems, assertClean: () => expect(problems, problems.join('\n')).toEqual([]) };
}

export async function escapesRecordedByServer(base: string): Promise<string[]> {
  const origin = new URL(base).origin;
  return (await (await fetch(`${origin}/__escapes`)).json()) as string[];
}

export async function hydrated(page: Page) {
  // the in-page box: a combobox on /crates.html and the home page, a plain searchbox on /crates.html (no suggestion dropdown there)
  const box = page.getByRole('combobox', { name: 'Search crates' }).or(page.getByRole('searchbox', { name: 'Search crates' }));
  await expect(box).toBeVisible();
  await expect(page.getByTestId('result-count')).toContainText(/\d+ crates?/);
  return box;
}

export async function sparkEmbeddedCount(page: Page, base: string): Promise<number> {
  await page.goto(base);
  // the tile prints a compact figure (1.2K+); its tooltip carries the exact count ("1,234 SPARK + Embedded crates")
  const fig = page.locator('[data-stat="spark-embedded"] span').first();
  const t = (await fig.getAttribute('title')) ?? (await fig.innerText()); // no tooltip when the tile already shows the exact count (UX audit H1)
  return Number(t.replace(/[^\d]/g, ''));
}

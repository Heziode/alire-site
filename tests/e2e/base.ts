// D-J37: crate pages carry two shields.io badge images whenever the build is given SITE_URL (the fixture build always is; the main build is in CI).
// The browser must never reach the real internet in a test. Every browser context of every spec is covered here: the `browser` fixture (worker
// scope) wraps newContext, so the default context, `browser.newContext()` and `context.newPage()` all get the same route:
//   - an <img> from img.shields.io/endpoint or from a README image host (forge images of READMEs and long-descriptions, D-J28/D-J39): answered
//     with a 1x1 PNG (the CSP still applies first, so "loaded" proves the CSP names the host);
//   - any other non-local host: aborted AND recorded; the test fails afterwards (a page-level route, like readme.spec.ts's, takes precedence
//     and decides for itself, so a spec that expects third-party requests handles them explicitly).
// Specs import `test` and `expect` from here instead of '@playwright/test'.
import { isImageHostAllowed } from '../../src/lib/readme-forges.ts';
import { test as base, expect, type Browser, type BrowserContext } from '@playwright/test';

export const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
export const isBadgeRequest = (url: string): boolean => { const u = new URL(url); return u.protocol === 'https:' && u.hostname === 'img.shields.io' && u.pathname === '/endpoint'; };
const isLocal = (u: URL) => u.hostname === '127.0.0.1' || u.hostname === 'localhost';

const unstubbed: string[] = []; // one test at a time per worker
async function stub(ctx: BrowserContext) {
  await ctx.route((u) => !isLocal(u), (route) => {
    const url = route.request().url();
    const host = new URL(url).hostname;
    const forgeImage = route.request().resourceType() === 'image' && (isImageHostAllowed(host) || host === 'raw.githubusercontent.com');
    if (isBadgeRequest(url) || forgeImage) return route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 });
    unstubbed.push(url);
    return route.abort();
  });
}

export const test = base.extend<{ noRealNetwork: void }, { browser: Browser }>({
  browser: [async ({ browser }, use) => {
    const original = browser.newContext.bind(browser);
    browser.newContext = (async (options?: Parameters<typeof original>[0]) => { const ctx = await original(options); await stub(ctx); return ctx; }) as typeof browser.newContext;
    await use(browser);
    browser.newContext = original;
  }, { scope: 'worker' }],
  noRealNetwork: [async ({}, use) => {
    unstubbed.length = 0;
    await use();
    expect(unstubbed, 'requests to a real host that no stub answers').toEqual([]);
  }, { auto: true }],
});
export { expect };

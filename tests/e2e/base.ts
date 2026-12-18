// D-J37: crate pages carry two shields.io badge images whenever the build is given SITE_URL (the fixture build always is; the main build is in CI).
// The browser must never reach the real internet in a test. Every browser context of every spec is covered here: the `browser` fixture (worker
// scope) wraps newContext, so the default context, `browser.newContext()` and `context.newPage()` all get the same guard:
//   - a context route answers an <img> from img.shields.io/endpoint or from a README image host (forge images of READMEs and long-descriptions,
//     D-J28/D-J39) with a 1x1 PNG (the CSP still applies first, so "loaded" proves the CSP names the host), and aborts AND records any other
//     non-local request;
//   - an observer on the context's `request` event sees EVERY request the browser issues, whatever route answers it. Playwright runs page routes
//     before context routes, so a spec's page.route that calls fulfill/abort/continue never reaches the context route above; such a non-local
//     request is still seen by the observer and, since the guard route never answered it, it fails the test ("bypassed the guard"). The same holds
//     for a spec that unroutes the guard. A spec's own page route must therefore match only the local servers, or end in route.fallback().
//   - the Node-side request API of the context (page.request, context.request, route.fetch) and the `request` fixture refuse a non-local URL.
// The failure modes are proven by tests/e2e/guard.spec.ts, which runs tests/e2e-guard/bypass.spec.ts and checks each attempt fails here.
// Specs import `test` and `expect` from here instead of '@playwright/test'.
import { isImageHostAllowed } from '../../src/lib/readme-forges.ts';
import { test as base, expect, type APIRequestContext, type Browser, type BrowserContext, type Request } from '@playwright/test';

export const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
export const isBadgeRequest = (url: string): boolean => { const u = new URL(url); return u.protocol === 'https:' && u.hostname === 'img.shields.io' && u.pathname === '/endpoint'; };
const isLocal = (u: URL) => u.hostname === '127.0.0.1' || u.hostname === 'localhost';
/** A URL that would leave the machine: http(s)/ws(s) to anything but the local test servers (data:, blob:, about: never do). */
const isNonLocal = (url: string): boolean => {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  return ['http:', 'https:', 'ws:', 'wss:'].includes(u.protocol) && !isLocal(u);
};

/** F2: the hosts the Code page reads (CODE_CONNECT_HOSTS of src/lib/code-browser/source.ts). */
export const FORGE_API_HOSTS = new Set(['api.github.com', 'raw.githubusercontent.com', 'gitlab.com', 'codeberg.org', 'data.jsdelivr.com']);
/** `delayMs`: answer that long after the request (a slow forge), to test what the page does meanwhile. */
export interface ForgeAnswer { status?: number; headers?: Record<string, string>; contentType?: string; body: string | Buffer; delayMs?: number }
type ForgeStub = (url: URL) => ForgeAnswer | null;
let forgeStub: ForgeStub | null = null;
/** The forge URLs the stub answered during the current test (cleared before each test). */
export const forgeRequests: string[] = [];
/** F2: answer the forge API requests of this test with `stub` (reset before each test). Nothing leaves the machine: the guard route
 * fulfils them, so they count as answered; a request the stub returns null for is refused and fails the test as unstubbed. */
export function stubForges(stub: ForgeStub): void { forgeStub = stub; }

// one test at a time per worker
const unstubbed: string[] = []; // non-local requests the guard refused (route abort, or the request API)
const seen: Request[] = []; // every non-local request the browser issued
const answered = new WeakSet<Request>(); // the ones the guard route handled (fulfilled with a stub, or aborted and recorded above)
// Seen but not yet settled (no guard answer, not failed, not finished). A test that ends right after navigating to a page with
// badge images used to close the page while those requests were still queued for routing: no answer, no response, no failure,
// nothing left the machine, yet they counted as "bypassed" (header-search H1: 18/30 on Linux). `settle` below waits for them.
const pending = new Set<Request>();
let lastNonLocalAt = 0; // when the browser last issued a non-local request
const SETTLE_MS = 5000; // upper bound of the wait
const QUIET_MS = 300; // no new non-local request for this long, and none pending

function guardRequestApi(api: APIRequestContext) {
  // get/post/fetch of APIRequestContext and Route.fetch all go through _innerFetch (playwright-core client); guard.spec.ts proves it still does.
  const inner = (api as unknown as { _innerFetch: (o: { url?: string; request?: Request }) => Promise<unknown> });
  const original = inner._innerFetch.bind(api);
  inner._innerFetch = async (o) => {
    const url = o.url ?? o.request?.url() ?? '';
    if (isNonLocal(url)) { unstubbed.push(url); throw new Error(`no-real-network guard: refused a Node-side request to ${url}`); }
    return original(o);
  };
}

async function guard(ctx: BrowserContext) {
  ctx.on('request', (req) => { if (isNonLocal(req.url())) { seen.push(req); pending.add(req); lastNonLocalAt = Date.now(); } });
  ctx.on('requestfailed', (req) => pending.delete(req));
  ctx.on('requestfinished', (req) => pending.delete(req));
  await ctx.route((u) => !isLocal(u), async (route) => {
    const req = route.request();
    answered.add(req);
    pending.delete(req);
    const url = req.url();
    const host = new URL(url).hostname;
    const forgeImage = req.resourceType() === 'image' && (isImageHostAllowed(host) || host === 'raw.githubusercontent.com');
    if (isBadgeRequest(url) || forgeImage) return route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 });
    // F2: the Code page reads the forge APIs; a test that installed stubForges() answers them here, locally, with the CORS headers of the
    // real forges (probed 2026-12-17). A forge request the stub does not answer (null) is refused and recorded like any other.
    const forge = forgeStub && FORGE_API_HOSTS.has(host) && req.resourceType() !== 'image' ? forgeStub(new URL(url)) : null;
    if (forge) {
      forgeRequests.push(url);
      if (forge.delayMs) await new Promise((r) => setTimeout(r, forge.delayMs));
      return route.fulfill({
        status: forge.status ?? 200,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-expose-headers': 'X-Next-Page, X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After',
          'content-type': forge.contentType ?? 'application/json',
          ...forge.headers,
        },
        body: forge.body,
      });
    }
    unstubbed.push(url);
    return route.abort();
  });
  guardRequestApi(ctx.request);
}

export const test = base.extend<{ noRealNetwork: void; settle: void }, { browser: Browser }>({
  browser: [async ({ browser }, use) => {
    const original = browser.newContext.bind(browser);
    browser.newContext = (async (options?: Parameters<typeof original>[0]) => { const ctx = await original(options); await guard(ctx); return ctx; }) as typeof browser.newContext;
    await use(browser);
    browser.newContext = original;
  }, { scope: 'worker' }],
  request: async ({ request }, use) => { guardRequestApi(request); await use(request); },
  // auto and test-scoped: set up before, torn down after the test's page and contexts, so every request event has arrived
  noRealNetwork: [async ({}, use) => {
    unstubbed.length = 0;
    seen.length = 0;
    pending.clear();
    forgeStub = null;
    forgeRequests.length = 0;
    await use();
    const bypassed = seen.filter((r) => !answered.has(r)).map((r) => r.url());
    expect({ unstubbed, bypassed }, 'no-real-network guard: requests to a real host that no stub answers (unstubbed), or answered by a route that bypassed the guard (bypassed)')
      .toEqual({ unstubbed: [], bypassed: [] });
  }, { auto: true }],
  // Depends on `page`, so it is torn down BEFORE the page closes. A test that ends right after a navigation leaves a document that
  // has not even parsed its <img> yet: its badge requests would be issued while the page closes and stay queued for routing forever.
  // So: wait for every open page of the context to reach `networkidle`, then for QUIET_MS with no new non-local request and none pending
  // (bounded by SETTLE_MS). It never marks anything as answered: a request a spec's own route let through still has no guard answer
  // and noRealNetwork still reports it as "bypassed".
  settle: [async ({ page }, use) => {
    await use();
    const deadline = Date.now() + SETTLE_MS;
    for (const p of page.context().pages()) {
      // 'networkidle', not 'load': lazy images may start after load (measured: 'load' alone still failed ~1/75 on Linux)
      await p.waitForLoadState('networkidle', { timeout: Math.max(1, deadline - Date.now()) }).catch(() => {});
    }
    while (Date.now() < deadline && (pending.size > 0 || Date.now() - lastNonLocalAt < QUIET_MS)) await new Promise((r) => setTimeout(r, 20));
  }, { auto: true }],
});
export { expect };

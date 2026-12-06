// Deliberate attempts to reach a real host past the no-real-network guard (tests/e2e/base.ts). Each "bypass:" test must FAIL in the guard's
// teardown check; "control:" tests must pass. tests/e2e/guard.spec.ts runs this file and asserts each outcome and each error message.
// The target host is under .invalid (RFC 6761: never resolves), so even the attempt that really goes out (continue) reaches no host.
import { type Page } from '@playwright/test';
import { test, expect } from '../e2e/base';

const TARGET = 'https://guard-selftest.invalid/_astro/header-search.abc123.js';
const BADGE = 'https://img.shields.io/endpoint?url=https%3A%2F%2Fexample.invalid%2Fb.json';
const fetchFrom = (page: Page, url: string) => page.evaluate((u) => fetch(u, { mode: 'no-cors' }).then(() => 'ok', () => 'err'), url);

test.beforeEach(async ({ page }) => { await page.goto('about:blank'); });

test('bypass: page route with a host-less glob that continues (N2 header-search pattern)', async ({ page }) => {
  let routed = false;
  await page.route('**/_astro/header-search.*.js', async (route) => { routed = true; await route.continue(); });
  await fetchFrom(page, TARGET);
  expect(routed, 'the page route did take the request').toBe(true);
});

test('bypass: page route that aborts a non-local request itself (N1 readme pattern)', async ({ page }) => {
  let routed = false;
  await page.route((u) => u.hostname !== '127.0.0.1', (route) => { routed = true; return route.abort(); });
  expect(await fetchFrom(page, TARGET)).toBe('err');
  expect(routed).toBe(true);
});

test('bypass: page route that fulfills a non-local request itself', async ({ page }) => {
  await page.route('**/*', (route) => route.fulfill({ status: 200, body: 'fake' }));
  expect(await fetchFrom(page, TARGET)).toBe('ok');
});

test('bypass: the guard route is removed (context.unrouteAll)', async ({ page }) => {
  await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  await fetchFrom(page, TARGET);
});

test('bypass: page route that falls back for an unstubbed host (the guard aborts and records it)', async ({ page }) => {
  await page.route('**/*', (route) => route.fallback());
  expect(await fetchFrom(page, TARGET)).toBe('err');
});

test('bypass: Node-side request API of the page (page.request.get)', async ({ page }) => {
  await expect(page.request.get(TARGET)).rejects.toThrow('no-real-network guard: refused');
});

test('bypass: Node-side request fixture (request.get)', async ({ request }) => {
  await expect(request.get(TARGET)).rejects.toThrow('no-real-network guard: refused');
});

test('bypass: route.fetch() of a non-local request from a page route', async ({ page }) => {
  await page.route('**/*', async (route) => { await route.fetch().catch(() => {}); await route.abort(); });
  await fetchFrom(page, TARGET);
});

test('control: a badge request through a page route that falls back is stubbed by the guard', async ({ page }) => {
  let routed = false;
  await page.route('**/*', (route) => { routed = true; return route.fallback(); });
  expect(await fetchFrom(page, BADGE)).toBe('ok');
  expect(routed).toBe(true);
});

test('control: no request at all', async ({ page }) => {
  expect(await page.evaluate(() => 1 + 1)).toBe(2);
});

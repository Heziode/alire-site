// D-J37: every crate page of the fixture build (SITE_URL set) carries two shields.io badge images. The browser must never reach the real
// internet in a test: this `test` answers every img.shields.io request with a 1x1 PNG (the CSP still applies first, so "loaded" proves the
// CSP names the host). Specs that load fixture-site pages import `test` and `expect` from here instead of '@playwright/test'.
import { test as base, expect } from '@playwright/test';

export const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
export const isBadgeRequest = (url: string): boolean => { const u = new URL(url); return u.protocol === 'https:' && u.hostname === 'img.shields.io' && u.pathname === '/endpoint'; };

export const test = base.extend({
  page: async ({ page }, use) => {
    await page.route((u) => u.hostname === 'img.shields.io', (route) => (isBadgeRequest(route.request().url()) ? route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }) : route.abort()));
    await use(page);
  },
});
export { expect };

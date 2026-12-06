import { randomUUID } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

export const SUB = 'http://127.0.0.1:4321/alire/preview/v2/';
export const ROOT = 'http://127.0.0.1:4322/';
export const FIX = 'http://127.0.0.1:4323/'; // fixture site with synthetic tombstones (scripts/build-fixture.mjs)
// The same fixture site mounted under the path of its SITE_URL (FIXTURE_SITE_URL, /preview/), like a GitHub Pages project site:
// 404.html is built root-absolute under that path (src/integrations/relative-urls.mjs), so a nested miss is only right at that mount.
export const FIX_PAGES = 'http://127.0.0.1:4324/preview/';

// One marker per `playwright test` run, generated in the main process before workers/webServers spawn (they inherit env).
// The oracle servers only count out-of-prefix requests that carry it, so stray external clients cannot fail the run.
process.env.ORACLE_RUN ??= randomUUID();
const ORACLE_RUN = process.env.ORACLE_RUN;
const serve = (port: number, prefix: string) => `node tests/support/serve.mjs ${port} ${prefix}`;

const escapeSpec = /zz-escapes\.spec\.ts$/;

export default defineConfig({
  testDir: 'tests/e2e',
  snapshotPathTemplate: '{testDir}/__snapshots__/{testFilePath}/{arg}{ext}',
  fullyParallel: true,
  reporter: [['list']],
  projects: [
    {
      name: 'site',
      testIgnore: escapeSpec,
      use: { ...devices['Desktop Chrome'], colorScheme: 'light', reducedMotion: 'no-preference', extraHTTPHeaders: { 'x-oracle-run': ORACLE_RUN } },
    },
    {
      // Reads the servers' recorded escapes: must run only after every 'site' test has finished.
      name: 'oracle-escapes',
      testMatch: escapeSpec,
      dependencies: ['site'],
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    { command: serve(4321, '/alire/preview/v2/'), url: SUB, reuseExistingServer: false },
    { command: serve(4322, '/'), url: ROOT, reuseExistingServer: false },
    { command: serve(4323, '/'), url: FIX, reuseExistingServer: false, env: { DIST_DIR: '.fixture-build/dist' } },
    { command: serve(4324, '/preview/'), url: FIX_PAGES, reuseExistingServer: false, env: { DIST_DIR: '.fixture-build/dist' } },
  ].map((s) => ({ ...s, env: { ...(process.env as Record<string, string>), ORACLE_RUN, ...((s as { env?: Record<string, string> }).env ?? {}) } })),
});

import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';
import { specsIgnoredFor } from './tests/e2e/theme-scope.ts';
import { e2eServers } from './tests/support/e2e-port.ts';

// The four server ports: 4321–4324 unless E2E_PORT moves the block (lot P0b). Read once; an invalid value throws here, at start-up.
const PORTS = e2eServers();
export const SUB = `http://127.0.0.1:${PORTS.subpath}/alire/preview/v2/`;
export const ROOT = `http://127.0.0.1:${PORTS.root}/`;
export const FIX = `http://127.0.0.1:${PORTS.fixture}/`; // fixture site with synthetic tombstones (scripts/build-fixture.mjs)
// The same fixture site mounted under the path of its SITE_URL (FIXTURE_SITE_URL, /preview/), like a GitHub Pages project site:
// 404.html is built root-absolute under that path (src/integrations/relative-urls.mjs), so a nested miss is only right at that mount.
export const FIX_PAGES = `http://127.0.0.1:${PORTS.fixturePages}/preview/`;

// One marker per `playwright test` run, generated in the main process before workers/webServers spawn (they inherit env).
// The oracle servers only count out-of-prefix requests that carry it, so stray external clients cannot fail the run.
process.env.ORACLE_RUN ??= randomUUID();
const ORACLE_RUN = process.env.ORACLE_RUN;
const serve = (port: number, prefix: string) => `node tests/support/serve.mjs ${port} ${prefix}`;

const escapeSpec = /zz-escapes\.spec\.ts$/;

// Lot B5-6 (tests/e2e/theme-scope.ts): the page templates the active theme provides (src/themes/<ALIRE_THEME>/pages/). A spec bound to one
// of those pages tests the socle's DOM there, so it does not run for that theme. Under 00-base the directory does not exist: nothing ignored.
const THEME = process.env.ALIRE_THEME || '00-base';
const themePagesDir = `src/themes/${THEME}/pages`;
const replacedPages = existsSync(themePagesDir) ? readdirSync(themePagesDir).filter((f) => f.endsWith('.astro')).map((f) => f.slice(0, -'.astro'.length)) : [];
const scopeIgnored = specsIgnoredFor(replacedPages).map((file) => new RegExp(`/${file.replace(/\./g, '\\.')}$`));

export default defineConfig({
  testDir: 'tests/e2e',
  snapshotPathTemplate: '{testDir}/__snapshots__/{testFilePath}/{arg}{ext}',
  fullyParallel: true,
  reporter: [['list']],
  projects: [
    {
      name: 'site',
      testIgnore: [escapeSpec, ...scopeIgnored],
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
    { command: serve(PORTS.subpath, '/alire/preview/v2/'), url: SUB, reuseExistingServer: false },
    { command: serve(PORTS.root, '/'), url: ROOT, reuseExistingServer: false },
    { command: serve(PORTS.fixture, '/'), url: FIX, reuseExistingServer: false, env: { DIST_DIR: '.fixture-build/dist' } },
    { command: serve(PORTS.fixturePages, '/preview/'), url: FIX_PAGES, reuseExistingServer: false, env: { DIST_DIR: '.fixture-build/dist' } },
  ].map((s) => ({ ...s, env: { ...(process.env as Record<string, string>), ORACLE_RUN, ...((s as { env?: Record<string, string> }).env ?? {}) } })),
});

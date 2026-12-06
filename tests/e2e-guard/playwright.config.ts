// Runs ONLY from tests/e2e/guard.spec.ts (a nested `playwright test`): the attempts in bypass.spec.ts are meant to FAIL the no-real-network
// guard of tests/e2e/base.ts, so they live outside tests/e2e and are never part of the main run. No web server: the pages are about:blank.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  fullyParallel: true,
  retries: 0,
  projects: [{ name: 'guard', use: { ...devices['Desktop Chrome'] } }],
});

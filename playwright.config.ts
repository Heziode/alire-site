import { defineConfig, devices } from '@playwright/test';

export const SUB = 'http://127.0.0.1:4321/alire/preview/v2/';
export const ROOT = 'http://127.0.0.1:4322/';

export default defineConfig({
  testDir: 'tests/e2e',
  snapshotPathTemplate: '{testDir}/__snapshots__/{testFilePath}/{arg}{ext}',
  fullyParallel: true,
  reporter: [['list']],
  use: { ...devices['Desktop Chrome'], colorScheme: 'light', reducedMotion: 'no-preference' },
  webServer: [
    { command: 'node tests/support/serve.mjs 4321 /alire/preview/v2/', url: SUB, reuseExistingServer: false },
    { command: 'node tests/support/serve.mjs 4322 /', url: ROOT, reuseExistingServer: false },
  ],
});

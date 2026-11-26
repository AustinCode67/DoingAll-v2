import { defineConfig, devices } from '@playwright/test';

// Default: start/reuse `vite dev` on :5173. Set E2E_BASE_URL to test an already
// running server instead, e.g. `npm.cmd run preview` on http://localhost:4173
// (preview applies public/_headers, so the CSP is enforced there). Use
// `npm.cmd run preview:e2e` (port 5173), not plain `preview` (4173): the API only accepts
// writes whose Origin equals APP_ORIGIN (http://localhost:5173 in .dev.vars), so on 4173
// every login/register/demo request is correctly refused with 403.
const externalBaseURL = process.env.E2E_BASE_URL;
const baseURL = externalBaseURL ?? 'http://localhost:5173';

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results/e2e',
  // Deletes the users/workspaces this run created in the Neon dev branch (see the file).
  globalTeardown: './tests/e2e/global-teardown.ts',
  // A cold Neon compute can take a few seconds to wake on the first query.
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  ...(externalBaseURL
    ? {}
    : {
        webServer: {
          command: 'npm run dev',
          url: `${baseURL}/api/health`,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
      }),
});

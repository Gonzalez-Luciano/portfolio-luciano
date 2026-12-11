import { defineConfig, devices } from '@playwright/test'

/**
 * Runtime E2E against the LOCAL PRODUCTION RUNTIME started by `infra/validation/e2e-runtime.sh`
 * (real gateway, web runtime, API, MySQL and synthetic content). There is deliberately no
 * `webServer`: the stack is external and shared, so tests run serially (admin specs mutate data).
 * `E2E_BASE_URL`, `E2E_ADMIN_EMAIL` and `E2E_ADMIN_PASSWORD_FILE` are exported by the script.
 */
const baseURL = process.env.E2E_BASE_URL
if (!baseURL) throw new Error('E2E_BASE_URL is required; run `pnpm e2e:runtime` (infra/validation/e2e-runtime.sh).')

// The admin suite runs on Chromium and Firefox only (spec 4.11); the public suite runs on all projects.
const ADMIN = /admin\.spec\.ts$/

export default defineConfig({
  testDir: 'e2e/runtime',
  outputDir: 'test-results-runtime',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report-runtime', open: 'never' }]],
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 800 } } },
    { name: 'webkit', testIgnore: ADMIN, use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } } },
    { name: 'mobile-chromium', testIgnore: ADMIN, use: { ...devices['Pixel 7'] } },
  ],
})

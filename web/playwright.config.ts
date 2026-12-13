import { defineConfig, devices } from '@playwright/test'

/**
 * Browser tests for the public SPA. The state-matrix suite (`e2e/states.spec.ts`) runs against
 * `vite preview` of the production build with the API mocked at the network layer, so `pnpm build`
 * must have run first (`dist/` is what gets served). Nothing here contacts a real backend.
 */
const PORT = 4173

export default defineConfig({
  testDir: 'e2e',
  // Runtime specs need the external production stack (`pnpm e2e:runtime`), never this mocked run. The Umami ingestion proof is its own config (playwright.umami.config.ts).
  testIgnore: ['**/runtime/**', '**/analytics-ingestion.spec.ts', '**/analytics-matrix.spec.ts'],
  outputDir: 'test-results',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'on-first-retry',
  },
  webServer: {
    command: `pnpm preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 800 } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'] } },
    { name: 'mobile-webkit', use: { ...devices['iPhone 14'] } },
  ],
})

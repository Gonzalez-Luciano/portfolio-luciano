import { defineConfig, devices } from '@playwright/test'

/**
 * Local Umami ingestion proof (`e2e/analytics-ingestion.spec.ts`). Deliberately NOT part of the default
 * `playwright test` run or of CI: it needs a disposable Umami provider (Umami + PostgreSQL + a local TLS terminator, maintained in the private
 * infrastructure repository), the portfolio production runtime and `UMAMI_E2E=1`. Variables: `docs/runbooks/UMAMI.md`. There is no `webServer`; the stack is external.
 *
 *   UMAMI_E2E=1 UMAMI_WEBSITE_ID=<uuid> UMAMI_DB_CMD="<psql prefix>" pnpm e2e:umami
 */
export default defineConfig({
  testDir: 'e2e',
  testMatch: ['analytics-ingestion.spec.ts', 'analytics-matrix.spec.ts'],
  outputDir: 'test-results-umami',
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } }],
})

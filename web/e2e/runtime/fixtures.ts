import type { ConsoleMessage } from '@playwright/test'
import { expect, test as base } from '../fixtures/test'

/**
 * With analytics off the web runtime answers `/runtime-config.json` with 404 BY CONTRACT (smoke and
 * `docs/DEPLOYMENT.md`), and the SPA asks for it on every load, so the browser logs that one failed
 * resource. It is the only console error allowed in runtime tests; anything else fails.
 */
const ANALYTICS_OFF_RUNTIME_CONFIG = (message: ConsoleMessage) =>
  /Failed to load resource|404|Not Found/i.test(message.text()) && new URL(message.location().url || 'http://x/').pathname === '/runtime-config.json'

/**
 * The public API limiter allows 300 requests per minute per client IP, and one page load costs
 * about seven of them. The gateway trusts X-Forwarded-For from private ranges (the Docker bridge),
 * so each test presents its own synthetic client address (RFC 2544 benchmark range) and the suite
 * does not exhaust a single bucket. The limiter itself is not under test here.
 */
export const test = base.extend<{ analyticsOffNoise: void }>({
  extraHTTPHeaders: [
    async ({ browserName }, use) => {
      const octet = () => Math.floor(Math.random() * 254) + 1
      const engine = ['chromium', 'firefox', 'webkit'].indexOf(browserName) + 1
      await use({ 'X-Forwarded-For': `198.18.${engine}.${octet()}` })
    },
    { scope: 'test' },
  ],
  analyticsOffNoise: [
    async ({ guard }, use) => {
      guard.allowConsole.push(ANALYTICS_OFF_RUNTIME_CONFIG)
      await use()
    },
    { auto: true },
  ],
})

export { expect }

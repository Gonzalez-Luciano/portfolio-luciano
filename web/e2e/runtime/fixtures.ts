import { expect, test as base } from '../fixtures/test'

/**
 * The public API limiter allows 300 requests per minute per client IP, and one page load costs
 * about seven of them. The gateway trusts X-Forwarded-For from private ranges (the Docker bridge),
 * so each test presents its own synthetic client address (RFC 2544 benchmark range) and the suite
 * does not exhaust a single bucket. The limiter itself is not under test here.
 */
export const test = base.extend({
  extraHTTPHeaders: [
    async ({ browserName }, use) => {
      const octet = () => Math.floor(Math.random() * 254) + 1
      const engine = ['chromium', 'firefox', 'webkit'].indexOf(browserName) + 1
      await use({ 'X-Forwarded-For': `198.18.${engine}.${octet()}` })
    },
    { scope: 'test' },
  ],
})

export { expect }

import { expect, test as base, type ConsoleMessage } from '@playwright/test'

type Guard = {
  /** Console errors for which one of these returns true are expected (e.g. a deliberately mocked 503). */
  allowConsole: ((message: ConsoleMessage) => boolean)[]
}

/**
 * Every test fails on uncaught page errors and on console errors, except messages explicitly
 * allow-listed by the test (a mocked failing request makes the browser log its status).
 */
export const test = base.extend<{ guard: Guard }>({
  guard: [
    async ({ page }, use) => {
      const allowConsole: Guard['allowConsole'] = []
      const problems: string[] = []
      // A CSP violation is an event that engines do not always log as a console error; surface it as one.
      await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (event) => {
          console.error(`securitypolicyviolation: ${event.violatedDirective} blocked ${event.blockedURI || 'inline'}`)
        })
      })
      page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))
      page.on('console', (message) => {
        if (message.type() !== 'error') return
        const text = message.text()
        if (allowConsole.some((allowed) => allowed(message))) return
        problems.push(`console.error: ${text}`)
      })
      await use({ allowConsole })
      expect(problems, 'unexpected console errors / page errors').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

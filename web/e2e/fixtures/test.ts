import { expect, test as base } from '@playwright/test'

type Guard = {
  /** Console error messages matching one of these are expected (e.g. a deliberately mocked 503). */
  allowConsole: RegExp[]
}

/**
 * Every test fails on uncaught page errors and on console errors, except messages explicitly
 * allow-listed by the test (a mocked failing request makes the browser log its status).
 */
export const test = base.extend<{ guard: Guard }>({
  guard: [
    async ({ page }, use) => {
      const allowConsole: RegExp[] = []
      const problems: string[] = []
      page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))
      page.on('console', (message) => {
        if (message.type() !== 'error') return
        const text = message.text()
        if (allowConsole.some((pattern) => pattern.test(text))) return
        problems.push(`console.error: ${text}`)
      })
      await use({ allowConsole })
      expect(problems, 'unexpected console errors / page errors').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

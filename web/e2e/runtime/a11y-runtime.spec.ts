import { uiCopy, type Locale } from '../../src/content'
import { expectNoBlockingViolations } from '../fixtures/axe'
import { expect, test } from './fixtures'

/**
 * axe WCAG 2.2 A/AA on the REAL production runtime (synthetic content). Public pages and the static
 * 404 must have zero serious/critical violations; the Filament login page is third-party markup
 * whose internals the project cannot change, so only `critical` blocks and the rest is recorded in
 * docs/testing/V1_ACCESSIBILITY.md as findings.
 */

const PAGES: readonly { locale: Locale; path: string }[] = [
  { locale: 'es', path: '/' },
  { locale: 'en', path: '/en' },
]

for (const { locale, path } of PAGES) {
  const ui = uiCopy(locale)

  test(`${path}: axe on the live page and with the gallery viewer open`, async ({ page }, testInfo) => {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 2, name: ui.sections.contact.title, exact: true })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', locale)
    await expect(page.locator('h1')).toHaveCount(1)
    await page.waitForTimeout(500)
    await expectNoBlockingViolations(page, testInfo, 'initial', { overScene: true })

    await page.locator('#contact').scrollIntoViewIfNeeded()
    await page.waitForTimeout(400)
    await expectNoBlockingViolations(page, testInfo, 'contact')

    const trigger = page.locator('#projects').getByRole('button', { name: ui.projects.gallery.viewFull }).first()
    await trigger.scrollIntoViewIfNeeded()
    await trigger.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('img')).toBeVisible()
    await page.waitForTimeout(400)
    await expectNoBlockingViolations(page, testInfo, 'gallery-viewer')
  })
}

test('the static 404 page passes axe and keeps a single h1', async ({ page, guard }, testInfo) => {
  // Chromium logs the 404 status of the document it was asked to open; that one URL is expected.
  guard.allowConsole.push((message) => new URL(message.location().url || 'http://x/').pathname === '/does-not-exist-xyz')
  await page.goto('/does-not-exist-xyz')
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await expectNoBlockingViolations(page, testInfo, '404')
})

test('/admin/login (Filament): zero critical violations, the rest recorded', async ({ page }, testInfo) => {
  await page.goto('/admin/login')
  await expect(page.locator('form')).toBeVisible()
  await expectNoBlockingViolations(page, testInfo, 'admin-login', { blockingImpacts: ['critical'] })
})

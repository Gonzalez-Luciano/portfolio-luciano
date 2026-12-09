import type { Page } from '@playwright/test'
import { uiCopy, type Locale } from '../src/content'
import { expectNoBlockingViolations } from './fixtures/axe'
import { mockApi } from './fixtures/api'
import { expect, test } from './fixtures/test'

/**
 * WCAG 2.2 A/AA automation (axe-core) on the mocked SPA: both languages, both themes, the
 * viewport of each Playwright project (desktop / mobile), at every scroll state and with the
 * menu dialog, gallery viewer and an accordion open. `serious`/`critical` violations fail;
 * `moderate`/`minor` and `incomplete` results are recorded for docs/testing/V1_ACCESSIBILITY.md.
 */

type Theme = 'light' | 'dark'
const LOCALES: readonly { locale: Locale; path: string }[] = [
  { locale: 'es', path: '/' },
  { locale: 'en', path: '/en' },
]
const THEMES: readonly Theme[] = ['light', 'dark']
const SECTIONS = ['experience', 'projects', 'stack', 'about', 'contact'] as const
// Beat positions inside the 500vh scroll scene (progress 0..1 of the scrubbed range).
const BEATS = [0.08, 0.45, 0.8] as const

const isNarrow = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024

async function open(page: Page, path: string, theme: Theme, locale: Locale) {
  await page.addInitScript((value) => window.localStorage.setItem('portfolio-theme', value), theme)
  await mockApi(page, 'full')
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 2, name: uiCopy(locale).sections.contact.title, exact: true })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
}

/** Lets the scroll-driven opacity/transform updates settle before axe samples the page. */
const settle = (page: Page) => page.waitForTimeout(400)

test.describe('axe WCAG 2.2 A/AA', () => {
  for (const { locale, path } of LOCALES) {
    for (const theme of THEMES) {
      test.describe(`${path} ${theme}`, () => {
        const ui = uiCopy(locale)

        test('initial load', async ({ page }, testInfo) => {
          await open(page, path, theme, locale)
          await settle(page)
          await expectNoBlockingViolations(page, testInfo, 'initial', { overScene: true })
        })

        for (const beat of BEATS) {
          test(`scene beat at ${Math.round(beat * 100)}%`, async ({ page }, testInfo) => {
            await open(page, path, theme, locale)
            await page.evaluate((fraction) => {
              const scene = document.getElementById('top')!
              const range = scene.offsetHeight - window.innerHeight
              window.scrollTo(0, scene.offsetTop + range * fraction)
            }, beat)
            await settle(page)
            await expectNoBlockingViolations(page, testInfo, `beat-${beat}`, { overScene: true })
          })
        }

        for (const id of SECTIONS) {
          test(`section #${id}`, async ({ page }, testInfo) => {
            await open(page, path, theme, locale)
            await page.locator(`#${id}`).scrollIntoViewIfNeeded()
            await settle(page)
            await expectNoBlockingViolations(page, testInfo, `section-${id}`)
          })
        }

        test('mobile menu dialog open', async ({ page }, testInfo) => {
          test.skip(!isNarrow(page), 'the menu dialog only exists on narrow viewports')
          await open(page, path, theme, locale)
          await page.locator('header nav button[aria-haspopup="dialog"]').click()
          await expect(page.getByRole('dialog', { name: ui.menu.title })).toBeVisible()
          await settle(page)
          await expectNoBlockingViolations(page, testInfo, 'menu-dialog')
        })

        test('project gallery viewer open', async ({ page }, testInfo) => {
          await open(page, path, theme, locale)
          const trigger = page.locator('#projects').getByRole('button', { name: ui.projects.gallery.viewFull }).first()
          await trigger.scrollIntoViewIfNeeded()
          await trigger.click()
          const dialog = page.getByRole('dialog')
          await expect(dialog).toBeVisible()
          await settle(page)
          await expectNoBlockingViolations(page, testInfo, 'gallery-viewer')
        })

        test('experience case accordion expanded', async ({ page }, testInfo) => {
          await open(page, path, theme, locale)
          const trigger = page.locator('#experience button[aria-expanded="false"]').first()
          await trigger.scrollIntoViewIfNeeded()
          await trigger.click()
          await expect(page.locator('#experience button[aria-expanded="true"]').first()).toBeVisible()
          await settle(page)
          await expectNoBlockingViolations(page, testInfo, 'accordion-open')
        })
      })
    }

    test.describe(`${path} structure`, () => {
      const ui = uiCopy(locale)

      test('one h1, landmarks, lang, accessible names, alt text, heading order', async ({ page }, testInfo) => {
        await open(page, path, 'light', locale)
        await expect(page.locator('html')).toHaveAttribute('lang', locale)
        await expect(page.locator('h1')).toHaveCount(1)
        // The app structures the page as header (banner) > nav, one main, and no footer/contentinfo.
        await expect(page.getByRole('banner')).toHaveCount(1)
        await expect(page.getByRole('navigation', { name: ui.navLabel })).toHaveCount(1)
        await expect(page.getByRole('main')).toHaveCount(1)
        await expect(page.getByRole('contentinfo')).toHaveCount(0)

        // Every link and button (visible or screen-reader only) exposes a non-empty accessible name.
        const unnamed = await page.evaluate(() => {
          const bad: string[] = []
          for (const el of document.querySelectorAll<HTMLElement>('a[href], button')) {
            const labelledBy = el.getAttribute('aria-labelledby')?.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ')
            const name = (el.getAttribute('aria-label') ?? labelledBy ?? '').trim() || (el.textContent ?? '').trim() || (el.querySelector('img')?.getAttribute('alt') ?? '').trim()
            if (!name) bad.push(el.outerHTML.slice(0, 120))
          }
          return bad
        })
        expect(unnamed, 'links/buttons without an accessible name').toEqual([])

        const noAlt = await page.evaluate(() => [...document.querySelectorAll('img')].filter((img) => !img.hasAttribute('alt')).map((img) => img.outerHTML.slice(0, 120)))
        expect(noAlt, 'images without an alt attribute').toEqual([])

        // Heading order: record skipped levels (axe `heading-order` is moderate, so it never fails above).
        const levels = await page.evaluate(() => [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) => Number(h.tagName[1])))
        const skips = levels.filter((level, i) => i > 0 && level - levels[i - 1]! > 1)
        testInfo.annotations.push({ type: 'heading-skips', description: String(skips.length) })
        expect(levels[0]).toBe(1)
      })
    })
  }
})

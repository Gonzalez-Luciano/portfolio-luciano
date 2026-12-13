import type { ConsoleMessage, Locator, Page } from '@playwright/test'
import { uiCopy, type Locale } from '../src/content'
import { mockApi, mockProfile, mockRegion, mockSite, REGIONS, type Region } from './fixtures/api'
import { expect, test } from './fixtures/test'

type Theme = 'light' | 'dark'
type SectionKey = 'experience' | 'projects' | 'stack' | 'about' | 'contact'

const LOCALES: readonly { locale: Locale; path: string }[] = [
  { locale: 'es', path: '/' },
  { locale: 'en', path: '/en' },
]
const THEMES: readonly Theme[] = ['light', 'dark']
const SECTIONS: readonly SectionKey[] = ['experience', 'projects', 'stack', 'about', 'contact']

// A mocked 503 makes the browser log a failed resource; only failures of an API URL are expected, so a
// failing asset (image, video, font) still fails the test. The URL comes from the message location.
const MOCKED_API_FAILURE = (message: ConsoleMessage) =>
  /Failed to load resource|503|Service Unavailable/i.test(message.text()) && message.location().url.includes('/api/v1')

const seedTheme = (page: Page, theme: Theme) =>
  page.addInitScript((value) => window.localStorage.setItem('portfolio-theme', value), theme)

// Menu entries and the active desktop link carry the section number before the label ("01 Experience").
const navNameFor = (ui: ReturnType<typeof uiCopy>) => (id: SectionKey) => new RegExp(`(^|\\s)${ui.sections[id].nav}$`)

const isNarrow = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024

/** Mobile layouts keep the section links, language and theme controls inside the menu dialog. */
async function controlsScope(page: Page): Promise<Locator> {
  if (!isNarrow(page)) return page.locator('header')
  const dialog = page.getByRole('dialog')
  if (!(await dialog.isVisible())) {
    await page.locator('header nav button[aria-haspopup="dialog"]').click()
    await expect(dialog).toBeVisible()
  }
  return dialog
}

async function expectContentReady(page: Page, locale: Locale) {
  await expect(page.locator('#contact')).toBeAttached()
  await expect(page.getByRole('heading', { level: 2, name: uiCopy(locale).sections.contact.title, exact: true })).toBeVisible()
}

/**
 * Tab, skipping the extra stop on <body> some engines make when the page first receives focus.
 * WebKit follows Safari's default of leaving links out of the Tab order (also on Windows builds),
 * so the link order is only asserted on engines that tab through links; see `tabsThroughLinks`.
 */
async function tab(page: Page) {
  await page.keyboard.press('Tab')
  if (await page.evaluate(() => document.activeElement === document.body)) await page.keyboard.press('Tab')
}

const tabsThroughLinks = (browserName: string) => browserName !== 'webkit'

/** Counts `VideoDecoder` constructions (the WebCodecs frame bank) on engines that have it. */
async function spyOnVideoDecoder(page: Page) {
  await page.addInitScript(() => {
    const Native = Reflect.get(window, 'VideoDecoder') as (new (init: unknown) => unknown) | undefined
    Reflect.set(window, '__videoDecoders', 0)
    if (!Native) return
    Reflect.set(
      window,
      'VideoDecoder',
      new Proxy(Native, {
        construct(target, args, newTarget) {
          Reflect.set(window, '__videoDecoders', (Reflect.get(window, '__videoDecoders') as number) + 1)
          return Reflect.construct(target, args, newTarget)
        },
      }),
    )
  })
}

const videoDecoders = (page: Page) => page.evaluate(() => Reflect.get(window, '__videoDecoders') as number)

async function sectionTop(page: Page, id: string): Promise<number> {
  return page.evaluate((target) => document.getElementById(target)?.getBoundingClientRect().top ?? Number.NaN, id)
}

for (const { locale, path } of LOCALES) {
  const ui = uiCopy(locale)
  const navName = navNameFor(ui)
  const profile = mockProfile(locale)
  const site = mockSite(locale)
  const organization = (mockRegion(locale, 'experiences')[0] as { organization: string }).organization

  test.describe(`${locale.toUpperCase()}`, () => {
    for (const theme of THEMES) {
      test.describe(`${theme} theme`, () => {
        test.beforeEach(async ({ page }) => {
          await seedTheme(page, theme)
        })

        test('full content renders every section and the nav reaches each one', async ({ page }) => {
          await mockApi(page, 'full')
          await page.goto(path)
          await expectContentReady(page, locale)
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme)

          for (const id of SECTIONS) {
            await expect(page.getByRole('heading', { level: 2, name: ui.sections[id].title, exact: true })).toBeVisible()
          }
          await expect(page.getByRole('heading', { level: 1 })).toHaveText(profile.headline)

          for (const id of SECTIONS) {
            const scope = await controlsScope(page)
            await scope.getByRole('link', { name: navName(id) }).click()
            await expect(page).toHaveURL(new RegExp(`#${id}$`))
            await expect
              .poll(async () => {
                const top = await sectionTop(page, id)
                const height = page.viewportSize()?.height ?? 800
                return top <= height * 0.6 && top > -height
              })
              .toBe(true)
          }
        })

        test('zero projects keeps the projects section with the empty message and a consistent nav', async ({ page }) => {
          await mockApi(page, 'zeroProjects')
          await page.goto(path)
          await expectContentReady(page, locale)

          // `visibleSections`: projects always stays; an empty result shows site.projects_empty_message.
          const projects = page.locator('#projects')
          await expect(projects.getByRole('heading', { level: 2, name: ui.sections.projects.title, exact: true })).toBeVisible()
          await expect(projects.getByText(site.projects_empty_message)).toBeVisible()
          await expect(projects.locator('article')).toHaveCount(0)
          await expect(projects.getByRole('alert')).toHaveCount(0)

          const hrefs = await (await controlsScope(page)).locator('a[href^="#"]:visible').evaluateAll((links) => links.map((link) => link.getAttribute('href')))
          const targets = hrefs.filter((href): href is string => href !== null && href !== '#content' && href !== '#top')
          expect(targets.sort()).toEqual(SECTIONS.map((id) => `#${id}`).sort())
          for (const href of targets) {
            await expect(page.locator(href)).toBeAttached()
          }
        })

        for (const region of REGIONS) {
          const owner: SectionKey = region === 'projects' ? 'projects' : region === 'technologies' ? 'stack' : 'experience'

          test(`region failure (${region}) isolates the ${owner} section and Retry recovers`, async ({ page, guard }) => {
            guard.allowConsole.push(MOCKED_API_FAILURE)
            const api = await mockApi(page, 'regionFailure', { region })
            await page.goto(path)
            await expectContentReady(page, locale)

            const failing = page.locator(`#${owner}`)
            await expect(failing.getByRole('alert')).toContainText(ui.regionFailure)
            await expect(failing.getByRole('button', { name: ui.retry })).toBeVisible()
            await expect(page.getByRole('alert')).toHaveCount(1)

            const markers: Record<SectionKey, Locator> = {
              experience: page.locator('#experience').getByRole('heading', { name: organization }),
              projects: page.locator('#projects').getByRole('heading', { level: 3, name: /alpha/ }),
              stack: page.locator('#stack').getByRole('heading', { level: 3, name: site.technology_groups[1]!.label }),
              about: page.locator('#about').getByText(site.education[0]!.institution),
              contact: page.locator('#contact').getByText(site.contact_intro),
            }
            for (const id of SECTIONS) {
              if (id === owner) continue
              await expect(page.locator(`#${id}`)).toBeVisible()
              await expect(page.locator(`#${id}`).getByRole('alert')).toHaveCount(0)
            }
            if (owner !== 'experience') await expect(markers.experience).toBeVisible()
            if (owner !== 'projects') await expect(markers.projects).toBeVisible()
            if (owner !== 'stack') await expect(markers.stack).toBeVisible()
            await expect(markers.about).toBeVisible()
            await expect(markers.contact).toBeVisible()

            api.use('full')
            await failing.getByRole('button', { name: ui.retry }).click()
            await expect(page.getByRole('alert')).toHaveCount(0)
            await expect(markers[owner]).toBeVisible()
          })
        }

        for (const structural of ['profile', 'site'] as const) {
          test(`structural failure (${structural}) shows only the general error and Retry recovers`, async ({ page, guard }) => {
            guard.allowConsole.push(MOCKED_API_FAILURE)
            const api = await mockApi(page, 'structuralFailure', { structural })
            await page.goto(path)

            const alert = page.getByRole('alert')
            await expect(alert).toHaveCount(1)
            await expect(alert).toContainText(ui.failure)
            await expect(alert.getByRole('button', { name: ui.retry })).toBeVisible()
            for (const id of SECTIONS) await expect(page.locator(`#${id}`)).toHaveCount(0)

            api.use('full')
            await alert.getByRole('button', { name: ui.retry }).click()
            await expectContentReady(page, locale)
            await expect(page.getByRole('alert')).toHaveCount(0)
            await expect(page.getByRole('heading', { level: 1 })).toHaveText(profile.headline)
          })
        }

        test('slow responses show the loading status, then the content', async ({ page }) => {
          const api = await mockApi(page, 'slow')
          await page.goto(path)

          await expect(page.getByRole('status')).toHaveText(ui.loading)
          await expect(page.locator('main')).toHaveAttribute('aria-busy', 'true')
          for (const id of SECTIONS) await expect(page.locator(`#${id}`)).toHaveCount(0)

          api.release()
          await expectContentReady(page, locale)
          await expect(page.locator('main')).toHaveAttribute('aria-busy', 'false')
          await expect(page.getByRole('status')).toHaveCount(0)
        })

        test('slow regions show their own loading status while the page is already usable', async ({ page }) => {
          const api = await mockApi(page, 'slow', { slowOnly: 'regions' })
          await page.goto(path)

          // Structural content arrived; each regional section is still loading by itself.
          await expect(page.locator('#contact')).toBeAttached()
          await expect(page.locator('#projects').getByRole('status')).toHaveText(ui.loading)
          await expect(page.locator('#stack').getByRole('status')).toHaveText(ui.loading)
          await expect(page.locator('#experience').getByRole('status')).toHaveText(ui.loading)

          api.release()
          await expect(page.locator('#projects').getByRole('heading', { level: 3, name: /alpha/ })).toBeVisible()
          await expect(page.getByRole('status')).toHaveCount(0)
        })
      })
    }

    test('contact links, project links and CV hrefs come exactly from the API data', async ({ page }) => {
      await mockApi(page, 'full')
      await page.goto(path)
      await expectContentReady(page, locale)

      const contact = page.locator('#contact')
      const link = (key: string) => site.professional_links.find((item) => item.key === key)!

      const email = contact.locator(`a[href="${link('email').href}"]`)
      await expect(email).toHaveCount(1)
      expect(link('email').href.startsWith('mailto:')).toBe(true)
      await expect(email).not.toHaveAttribute('target', /.+/)

      for (const key of ['github', 'linkedin']) {
        const anchor = contact.locator(`a[href="${link(key).href}"]`)
        await expect(anchor).toHaveCount(1)
        await expect(anchor).toHaveAttribute('target', '_blank')
        await expect(anchor).toHaveAttribute('rel', /noopener/)
      }

      // Every CV link (nav, menu dialog, contact) targets the stable per-locale route.
      const cvHrefs = await page.locator('a[href$=".pdf"]').evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href')))
      expect(cvHrefs.length).toBeGreaterThanOrEqual(2)
      expect(new Set(cvHrefs)).toEqual(new Set([`/cv/luciano-gonzalez-${locale}.pdf`]))
      expect(site.cv.url).toBe(`/cv/luciano-gonzalez-${locale}.pdf`)

      const projects = page.locator('#projects')
      for (const external of ['https://demo.example.test/alpha', 'https://git.example.test/alpha']) {
        const anchor = projects.locator(`a[href="${external}"]`)
        await expect(anchor).toHaveAttribute('target', '_blank')
        await expect(anchor).toHaveAttribute('rel', /noopener/)
      }

      // The scene's own email link (also in the DOM) must not diverge from Contact.
      const sceneEmails = await page.locator('a[href^="mailto:"]').evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href')))
      expect(new Set(sceneEmails)).toEqual(new Set([link('email').href]))
    })

    test('language switch keeps the hash, sets html lang and switches back', async ({ page }) => {
      await mockApi(page, 'full')
      const other = locale === 'es' ? 'en' : 'es'
      const otherUi = uiCopy(other)
      const otherPath = LOCALES.find((entry) => entry.locale === other)!.path

      await page.goto(`${path}#projects`)
      await expectContentReady(page, locale)
      await expect(page.locator('html')).toHaveAttribute('lang', locale)

      let scope = await controlsScope(page)
      const switchLink = scope.getByRole('link', { name: `${other.toUpperCase()} · ${ui.language.switchTo}` })
      await expect(switchLink).toHaveAttribute('href', `${otherPath}#projects`)
      await switchLink.click()
      await expect(page).toHaveURL(new RegExp(`${otherPath === '/' ? '/' : otherPath}#projects$`))
      await expectContentReady(page, other)
      await expect(page.locator('html')).toHaveAttribute('lang', other)
      await expect(page.getByRole('heading', { level: 2, name: otherUi.sections.projects.title, exact: true })).toBeVisible()

      scope = await controlsScope(page)
      await scope.getByRole('link', { name: `${locale.toUpperCase()} · ${otherUi.language.switchTo}` }).click()
      await expect(page).toHaveURL(new RegExp(`${path === '/' ? '/' : path}#projects$`))
      await expectContentReady(page, locale)
      await expect(page.locator('html')).toHaveAttribute('lang', locale)
    })

    test.describe('theme', () => {
      test.use({ colorScheme: 'light' })

      test('toggle flips data-theme, persists across reload and is applied before the first paint', async ({ page }) => {
        await mockApi(page, 'full')
        await page.addInitScript(() => {
          document.addEventListener('DOMContentLoaded', () => {
            Reflect.set(window, '__themeAtDomContentLoaded', document.documentElement.getAttribute('data-theme'))
          })
        })
        const html = page.locator('html')
        const atDcl = () => page.evaluate(() => Reflect.get(window, '__themeAtDomContentLoaded') as string | undefined)

        await page.goto(path)
        await expectContentReady(page, locale)
        await expect(html).toHaveAttribute('data-theme', 'light')
        expect(await atDcl()).toBe('light')

        await (await controlsScope(page)).getByRole('button', { name: ui.theme.toDark }).click()
        await expect(html).toHaveAttribute('data-theme', 'dark')
        expect(await page.evaluate(() => window.localStorage.getItem('portfolio-theme'))).toBe('dark')

        await page.reload()
        expect(await atDcl()).toBe('dark')
        await expectContentReady(page, locale)
        await expect(html).toHaveAttribute('data-theme', 'dark')

        await (await controlsScope(page)).getByRole('button', { name: ui.theme.toLight }).click()
        await expect(html).toHaveAttribute('data-theme', 'light')
        expect(await page.evaluate(() => window.localStorage.getItem('portfolio-theme'))).toBe('light')
      })
    })

    for (const scheme of THEMES) {
      test.describe(`system ${scheme} preference`, () => {
        test.use({ colorScheme: scheme })

        test('without a stored choice the system preference decides, and a stored choice wins', async ({ page }) => {
          await mockApi(page, 'full')
          await page.goto(path)
          await expectContentReady(page, locale)
          await expect(page.locator('html')).toHaveAttribute('data-theme', scheme)

          const stored: Theme = scheme === 'dark' ? 'light' : 'dark'
          await page.evaluate((value) => window.localStorage.setItem('portfolio-theme', value), stored)
          await page.reload()
          await expectContentReady(page, locale)
          await expect(page.locator('html')).toHaveAttribute('data-theme', stored)
        })
      })
    }

    test.describe('keyboard', () => {
      test.use({ colorScheme: 'light' })

      test('desktop: Tab order, visible focus and Enter/Space activation', async ({ page, browserName }) => {
        test.skip(isNarrow(page), 'desktop navigation only')
        await mockApi(page, 'full')
        await page.goto(path)
        await expectContentReady(page, locale)
        await expect(page.getByRole('link', { name: profile.name })).toBeVisible()

        const expected = [
          ui.skipToContent,
          profile.name,
          ...SECTIONS.map((id) => ui.sections[id].nav),
          `${locale === 'es' ? 'EN' : 'ES'} · ${ui.language.switchTo}`,
          ui.theme.toDark,
          `${ui.cvLabel} — ${site.cv.label}`,
        ]
        const buttons = new Set([ui.theme.toDark])
        const order = tabsThroughLinks(browserName) ? expected : expected.filter((name) => buttons.has(name))
        const seen: string[] = []
        for (let index = 0; index < order.length; index += 1) {
          await tab(page)
          const focus = await page.evaluate(() => {
            const element = document.activeElement as HTMLElement
            const style = getComputedStyle(element)
            return {
              name: (element.getAttribute('aria-label') ?? element.textContent ?? '').replace(/\s+/g, ' ').trim(),
              focusVisible: element.matches(':focus-visible'),
              outlineStyle: style.outlineStyle,
              outlineWidth: style.outlineWidth,
              boxShadow: style.boxShadow,
            }
          })
          seen.push(focus.name)
          expect(focus.focusVisible, `${focus.name} matches :focus-visible`).toBe(true)
          const hasOutline = focus.outlineStyle !== 'none' && focus.outlineWidth !== '0px'
          expect(hasOutline || focus.boxShadow !== 'none', `${focus.name} has a visible focus indicator`).toBe(true)
        }
        expect(seen).toEqual(order)

        // Enter activates a link; Enter and Space activate the theme button.
        const projectsLink = page.getByRole('link', { name: navName('projects') })
        await projectsLink.focus()
        await page.keyboard.press('Enter')
        await expect(page).toHaveURL(/#projects$/)

        const html = page.locator('html')
        const themeButton = page.getByRole('button', { name: ui.theme.toDark })
        await themeButton.focus()
        await page.keyboard.press('Enter')
        await expect(html).toHaveAttribute('data-theme', 'dark')
        await page.keyboard.press('Space')
        await expect(html).toHaveAttribute('data-theme', 'light')
      })

      test('mobile: the menu button opens a focus-trapping dialog that Escape closes', async ({ page, browserName }) => {
        test.skip(!isNarrow(page), 'mobile navigation only')
        await mockApi(page, 'full')
        await page.goto(path)
        await expectContentReady(page, locale)
        const menuButton = page.locator('header nav button[aria-haspopup="dialog"]')
        await expect(menuButton).toHaveText(ui.menu.open)

        const names: string[] = []
        for (let index = 0; index < (tabsThroughLinks(browserName) ? 3 : 1); index += 1) {
          await tab(page)
          names.push(await page.evaluate(() => ((document.activeElement as HTMLElement).getAttribute('aria-label') ?? document.activeElement?.textContent ?? '').replace(/\s+/g, ' ').trim()))
        }
        expect(names).toEqual(tabsThroughLinks(browserName) ? [ui.skipToContent, profile.name, ui.menu.open] : [ui.menu.open])

        const dialog = page.getByRole('dialog', { name: ui.menu.title })
        for (const key of ['Space', 'Enter']) {
          await page.keyboard.press(key)
          await expect(dialog).toBeVisible()
          await expect(menuButton).toHaveAttribute('aria-expanded', 'true')

          // Forward past the last control and backward: focus is inside the modal or on the document/browser
          // chrome (the native modal wraps through it), never on the inert page behind.
          const behindModal = () => page.evaluate(() => document.activeElement !== document.body && document.activeElement?.closest('dialog') === null)
          for (let step = 0; step < 14; step += 1) {
            await page.keyboard.press('Tab')
            expect(await behindModal(), `Tab ${step + 1} reached the page behind the dialog`).toBe(false)
          }
          for (let step = 0; step < 14; step += 1) {
            await page.keyboard.press('Shift+Tab')
            expect(await behindModal(), `Shift+Tab ${step + 1} reached the page behind the dialog`).toBe(false)
          }
          // After the wrap-around, focus is back on a dialog control.
          await page.keyboard.press('Tab')
          await page.keyboard.press('Tab')

          await page.keyboard.press('Escape')
          await expect(dialog).toBeHidden()
          await expect(menuButton).toBeFocused()
          await expect(menuButton).toHaveAttribute('aria-expanded', 'false')
        }

        // The close button works from the keyboard too.
        await page.keyboard.press('Enter')
        await expect(dialog).toBeVisible()
        await dialog.getByRole('button', { name: ui.menu.close }).focus()
        await page.keyboard.press('Enter')
        await expect(dialog).toBeHidden()
        await expect(menuButton).toBeFocused()
      })
    })

    test.describe('motion allowed (control for reduced motion)', () => {
      test.use({ reducedMotion: 'no-preference' })

      test('the WebCodecs frame bank is disabled: no VideoDecoder and a single MP4 request (A-1)', async ({ page }) => {
        // Engine-agnostic: WebKit emits no Playwright 'request' event for the <video> media fetch, so count
        // script-initiated fetch() calls of the MP4 (the old bank path) with an init-script spy instead.
        await page.addInitScript(() => {
          const nativeFetch = window.fetch.bind(window)
          Reflect.set(window, '__mp4Fetches', 0)
          window.fetch = (input, init) => {
            const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
            if (new URL(url, location.href).pathname.endsWith('.mp4')) {
              Reflect.set(window, '__mp4Fetches', (Reflect.get(window, '__mp4Fetches') as number) + 1)
            }
            return nativeFetch(input, init)
          }
        })
        await mockApi(page, 'full')
        await spyOnVideoDecoder(page)
        await page.goto(path)
        await expectContentReady(page, locale)
        await page.waitForLoadState('networkidle')

        expect(await videoDecoders(page)).toBe(0)
        await expect(page.locator('canvas').first()).toHaveCSS('opacity', '0')
        // Only the <video> element loads the MP4; the old bank path re-fetched it a second time via fetch().
        expect(await page.evaluate(() => Reflect.get(window, '__mp4Fetches') as number)).toBe(0)
        const mp4Entries = await page.evaluate(
          () => performance.getEntriesByType('resource').filter((entry) => new URL(entry.name).pathname.endsWith('.mp4')).length,
        )
        expect(mp4Entries).toBeLessThanOrEqual(1)
      })
    })

    test.describe('reduced motion', () => {
      test.use({ reducedMotion: 'reduce' })

      test('beats stay readable without the scrub and the frame canvas stays off', async ({ page }) => {
        await mockApi(page, 'full')
        await spyOnVideoDecoder(page)
        await page.goto(path)
        await expectContentReady(page, locale)

        // The accessible copy is always in the DOM, whatever the scroll position.
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(profile.headline)
        await expect(page.locator('.sr-only').getByText(profile.name, { exact: true })).toBeAttached()
        const closing = `${profile.closing.line_one} ${profile.closing.line_two}`
        await expect(page.getByRole('heading', { level: 2, name: closing })).toBeAttached()

        // The WebCodecs frame bank is never built with reduced motion (currentTime path only): no
        // VideoDecoder is constructed even after the video had every chance to load. The
        // motion-allowed test above asserts the same while the bank is disabled in v1.0.0.
        await page.waitForLoadState('networkidle')
        expect(await videoDecoders(page)).toBe(0)
        await expect(page.locator('canvas').first()).toHaveCSS('opacity', '0')

        const beat = (text: string) => page.locator('#top section[aria-hidden="true"]').filter({ hasText: text })
        const opacityOf = (locator: Locator) => locator.evaluate((element) => Number(getComputedStyle(element).opacity))
        const scrollSceneTo = (fraction: number) =>
          page.evaluate((value) => {
            const scene = document.getElementById('top') as HTMLElement
            window.scrollTo({ top: (scene.offsetHeight - window.innerHeight) * value, behavior: 'instant' })
          }, fraction)

        await expect.poll(() => opacityOf(beat(profile.headline))).toBe(1)
        await expect(beat(profile.headline).getByText(profile.headline)).toBeVisible()

        await scrollSceneTo(0.45)
        await expect.poll(() => opacityOf(beat(profile.statement.emphasis))).toBe(1)
        await expect(beat(profile.statement.emphasis).getByText(profile.statement.emphasis)).toBeVisible()

        await scrollSceneTo(0.9)
        await expect.poll(() => opacityOf(beat(profile.closing.line_one))).toBe(1)
        await expect(beat(profile.closing.line_one).getByText(profile.closing.line_one)).toBeVisible()
        await expect(beat(profile.closing.line_one).getByText(profile.closing.line_two)).toBeVisible()

        // Everything below the scene is plain content.
        for (const id of SECTIONS) await expect(page.locator(`#${id}`)).toBeAttached()
      })
    })
  })
}

test('API requests use the root-relative contract for the page locale', async ({ page }) => {
  const api = await mockApi(page, 'full')
  await page.goto('/en')
  await expectContentReady(page, 'en')
  expect([...new Set(api.requests)].sort()).toEqual(
    ['profile', 'site', ...(['experiences', 'work-cases', 'projects', 'technologies'] satisfies Region[])].map((resource) => `/api/v1/en/${resource}`).sort(),
  )
})

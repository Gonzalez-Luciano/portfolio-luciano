import type { APIResponse, Locator, Page } from '@playwright/test'
import { uiCopy, type Locale } from '../../src/content'
import { expect, test } from './fixtures'

/**
 * Public site against the real production runtime (gateway + web runtime + API + synthetic
 * content). No request is mocked. No console error is allow-listed: with analytics off
 * `/runtime-config.json` is a 200 `{}` (P-1), and a 404 document navigation logs nothing, so any
 * console error or failed request is a real defect.
 */

const LOCALES: readonly { locale: Locale; path: string; projectTitle: string }[] = [
  { locale: 'es', path: '/', projectTitle: 'Proyecto Sintético' },
  { locale: 'en', path: '/en', projectTitle: 'Synthetic Project' },
]

const BASELINE_HEADERS: Record<string, string | RegExp> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': /camera=\(\).*microphone=\(\)/,
}

/** Every header of the baseline is present exactly once; no HSTS, no upstream server identity. */
function expectBaselineHeaders(response: APIResponse) {
  const all = response.headersArray().map((header) => header.name.toLowerCase())
  for (const [name, expected] of Object.entries(BASELINE_HEADERS)) {
    expect(all.filter((candidate) => candidate === name), `${name} appears exactly once`).toHaveLength(1)
    const value = response.headers()[name]
    if (typeof expected === 'string') expect(value).toBe(expected)
    else expect(value).toMatch(expected)
  }
  expect(all, 'no HSTS from the internal gateway').not.toContain('strict-transport-security')
  expect(all, 'no Server header').not.toContain('server')
}

function expectDocumentCsp(response: APIResponse) {
  const csp = response.headersArray().filter((header) => header.name.toLowerCase() === 'content-security-policy')
  expect(csp, 'exactly one CSP header').toHaveLength(1)
  const value = csp[0]!.value
  expect(value).toContain("default-src 'self'")
  expect(value).toContain("object-src 'none'")
  expect(value).toContain("frame-ancestors 'none'")
  const scriptSrc = value.split(';').map((directive) => directive.trim()).find((directive) => directive.startsWith('script-src')) ?? ''
  expect(scriptSrc).toContain("'self'")
  expect(value).not.toContain('unsafe-inline')
  expect(value).not.toContain('unsafe-eval')
}

const isNarrow = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024

/** Mobile layouts keep the language and theme controls inside the menu dialog. */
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
  await expect(page.getByRole('heading', { level: 2, name: uiCopy(locale).sections.contact.title, exact: true })).toBeVisible()
}

/** Scrolls through the whole page (and therefore the whole scroll-tied scene), then back to the top. */
async function scrollWholePage(page: Page) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  const viewport = await page.evaluate(() => window.innerHeight)
  for (let y = 0; y < height; y += Math.max(200, Math.floor(viewport * 0.6))) {
    await page.evaluate((top) => window.scrollTo(0, top), y)
    await page.waitForTimeout(40)
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await page.waitForTimeout(150)
  await page.evaluate(() => window.scrollTo(0, 0))
}

test.describe('public pages render real synthetic content', () => {
  for (const { locale, path, projectTitle } of LOCALES) {
    const ui = uiCopy(locale)

    test(`${path} (${locale}): content, sections, headers, zero console errors`, async ({ page, request }) => {
      const response = await page.goto(path)
      expect(response?.status()).toBe(200)
      await expectContentReady(page, locale)
      await expect(page.locator('html')).toHaveAttribute('lang', locale)
      for (const id of ['experience', 'projects', 'stack', 'about', 'contact'] as const) {
        await expect(page.getByRole('heading', { level: 2, name: ui.sections[id].title, exact: true })).toBeVisible()
      }
      await expect(page.locator('#projects').getByRole('heading', { level: 3, name: projectTitle })).toBeVisible()
      await expect(page.locator('#projects').getByText(/Synthetic|sintétic/i).first()).toBeVisible()

      await scrollWholePage(page)

      const headers = await request.get(path)
      expect(headers.status()).toBe(200)
      expectBaselineHeaders(headers)
      expectDocumentCsp(headers)
    })

    test(`${path} (${locale}): the project gallery viewer opens and closes with the keyboard and returns focus`, async ({ page }) => {
      await page.goto(path)
      await expectContentReady(page, locale)

      const trigger = page.locator('#projects').getByRole('button', { name: ui.projects.gallery.viewFull })
      await trigger.scrollIntoViewIfNeeded()
      const dialog = page.getByRole('dialog', { name: projectTitle })
      await expect(dialog).toBeHidden()

      await trigger.focus()
      await page.keyboard.press('Enter')
      await expect(dialog).toBeVisible()
      const image = dialog.getByRole('img')
      await expect(image).toBeVisible()
      await expect(image).toHaveJSProperty('complete', true)
      expect(await image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0)

      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
      await expect(trigger).toBeFocused()

      // The close button works from the keyboard as well.
      await page.keyboard.press('Enter')
      await expect(dialog).toBeVisible()
      await dialog.getByRole('button', { name: ui.projects.gallery.close }).focus()
      await page.keyboard.press('Enter')
      await expect(dialog).toBeHidden()
      await expect(trigger).toBeFocused()
    })

    test(`${path} (${locale}): CV links point to the stable per-locale route`, async ({ page }) => {
      await page.goto(path)
      await expectContentReady(page, locale)
      const hrefs = await page.locator('a[href$=".pdf"]').evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href')))
      expect(hrefs.length).toBeGreaterThanOrEqual(2)
      expect(new Set(hrefs)).toEqual(new Set([`/cv/luciano-gonzalez-${locale}.pdf`]))
      const contactLink = page.locator('#contact a[href$=".pdf"]').first()
      await contactLink.scrollIntoViewIfNeeded()
      await expect(contactLink).toBeVisible()
    })

    test(`${path} (${locale}): theme toggle flips the theme on real content`, async ({ page }) => {
      await page.addInitScript(() => window.localStorage.setItem('portfolio-theme', 'light'))
      await page.goto(path)
      await expectContentReady(page, locale)
      const html = page.locator('html')
      await expect(html).toHaveAttribute('data-theme', 'light')
      await (await controlsScope(page)).getByRole('button', { name: ui.theme.toDark }).click()
      await expect(html).toHaveAttribute('data-theme', 'dark')
      await expect(page.locator('#projects').getByRole('heading', { level: 3, name: projectTitle })).toBeVisible()
    })

    test(`${path} (${locale}): language switch reaches the other locale with its own content`, async ({ page }) => {
      await page.goto(path)
      await expectContentReady(page, locale)
      const other: Locale = locale === 'es' ? 'en' : 'es'
      const otherUi = uiCopy(other)
      const scope = await controlsScope(page)
      await scope.getByRole('link', { name: `${other.toUpperCase()} · ${ui.language.switchTo}` }).click()
      await expect(page.locator('html')).toHaveAttribute('lang', other)
      await expect(page.getByRole('heading', { level: 2, name: otherUi.sections.projects.title, exact: true })).toBeVisible()
      const otherTitle = LOCALES.find((entry) => entry.locale === other)!.projectTitle
      await expect(page.locator('#projects').getByRole('heading', { level: 3, name: otherTitle })).toBeVisible()
    })
  }
})

test.describe('redirects, 404 and operational paths', () => {
  test('/es and /es/ redirect to / with 308; /en/ redirects to /en with 308', async ({ request }) => {
    for (const [from, to] of [['/es', '/'], ['/es/', '/'], ['/en/', '/en']] as const) {
      const response = await request.get(from, { maxRedirects: 0 })
      expect(response.status(), from).toBe(308)
      expect(response.headers()['location'], from).toBe(to)
    }
  })

  test('an unknown path is a real 404 with the static bilingual page, no tracker and the headers', async ({ page, request, guard }) => {
    // Chromium logs the 404 status of the document it was asked to open; that one URL is expected.
    guard.allowConsole.push((message) => new URL(message.location().url || 'http://x/').pathname === '/does-not-exist-xyz')
    const headers = await request.get('/does-not-exist-xyz')
    expect(headers.status()).toBe(404)
    expect(headers.headers()['x-robots-tag']).toBe('noindex, nofollow')
    expect(headers.headers()['content-type']).toContain('text/html')
    expectBaselineHeaders(headers)
    expectDocumentCsp(headers)

    const response = await page.goto('/does-not-exist-xyz')
    expect(response?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1, name: 'Página no encontrada' })).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: 'Page not found' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Volver al inicio' })).toHaveAttribute('href', '/')
    await expect(page.getByRole('link', { name: 'Back to the English homepage' })).toHaveAttribute('href', '/en')
    expect(await page.locator('script').count(), 'the static 404 loads no script at all (no tracker)').toBe(0)
    expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toMatch(/umami|runtime-config/i)
  })

  test('/runtime-config.json is 200 {} and no-store while analytics is off', async ({ request }) => {
    const response = await request.get('/runtime-config.json')
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('application/json')
    expect(response.headers()['cache-control']).toBe('no-store')
    expect(response.headers()['x-robots-tag']).toBe('noindex, nofollow')
    expect(await response.json()).toEqual({})
  })

  test('a disabled-analytics page load has no failed request and no console error', async ({ page }) => {
    const failed: string[] = []
    page.on('requestfailed', (request) => failed.push(`${request.url()} ${request.failure()?.errorText}`))
    page.on('response', (response) => {
      if (response.status() >= 400) failed.push(`${response.url()} ${response.status()}`)
    })

    const configResponse = page.waitForResponse((response) => new URL(response.url()).pathname === '/runtime-config.json')
    await page.goto('/')
    expect((await configResponse).status()).toBe(200)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.waitForLoadState('networkidle')

    expect(failed, 'failed requests (4xx/5xx or network errors)').toEqual([])
    // Console errors fail the test through the shared guard fixture (nothing is allow-listed).
  })

  test('/sitemap.xml and /robots.txt are the real SEO files, not the SPA fallback', async ({ request }) => {
    const sitemap = await request.get('/sitemap.xml')
    expect(sitemap.status()).toBe(200)
    expect(sitemap.headers()['content-type']).toContain('xml')
    const xml = await sitemap.text()
    expect(xml).toContain('<urlset')
    expect(xml).toContain('<loc>https://lucianogonzalez.dev/</loc>')
    expect(xml).toContain('<loc>https://lucianogonzalez.dev/en</loc>')
    expect(xml).toContain('hreflang="x-default"')
    expect(xml).not.toContain('<div id="root">')

    const robots = await request.get('/robots.txt')
    expect(robots.status()).toBe(200)
    expect(robots.headers()['content-type']).toContain('text/plain')
    const text = await robots.text()
    expect(text).toContain('User-agent: *')
    expect(text).toContain('Sitemap: https://lucianogonzalez.dev/sitemap.xml')
    expect(text).not.toContain('<div id="root">')
  })

  for (const locale of ['es', 'en'] as const) {
    test(`CV download (${locale}) is an attachment PDF with nosniff`, async ({ request }) => {
      const response = await request.get(`/cv/luciano-gonzalez-${locale}.pdf`)
      expect(response.status()).toBe(200)
      expect(response.headers()['content-type']).toBe('application/pdf')
      expect(response.headers()['content-disposition']).toMatch(new RegExp(`^attachment; filename=.?luciano-gonzalez-${locale}\\.pdf`))
      expect(response.headers()['x-content-type-options']).toBe('nosniff')
      const body = await response.body()
      expect(body.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    })
  }
})

test.describe('public API through the gateway', () => {
  test('/api/v1/es/projects lists the synthetic project and leaks no draft state', async ({ request }) => {
    const response = await request.get('/api/v1/es/projects')
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('application/json')
    const text = await response.text()
    const body = JSON.parse(text) as { data: Record<string, unknown>[] }
    expect(Array.isArray(body.data)).toBe(true)
    expect(body.data.map((project) => project['title'])).toContain('Proyecto Sintético')
    expect(text).not.toMatch(/draft|unpublished|is_visible|published_at|private_path/i)
  })

  test('an unsupported locale returns the documented error envelope', async ({ request }) => {
    const response = await request.get('/api/v1/xx/projects')
    expect(response.status()).toBe(404)
    expect(await response.json()).toEqual({
      error: { code: 'unsupported_locale', message: 'The requested locale is not supported.', details: {} },
    })
  })

  test('CORS: a foreign origin is never allowed (neither echoed nor wildcarded)', async ({ request, baseURL }) => {
    const foreign = await request.get('/api/v1/es/projects', { headers: { Origin: 'https://evil.example' } })
    expect(foreign.status()).toBe(200)
    // The single configured origin is the only value the API ever emits: never the caller's, never '*'.
    expect(foreign.headers()['access-control-allow-origin']).not.toBe('https://evil.example')
    expect(foreign.headers()['access-control-allow-origin']).not.toBe('*')
    expect([undefined, baseURL]).toContain(foreign.headers()['access-control-allow-origin'])

    const own = await request.get('/api/v1/es/projects', { headers: { Origin: baseURL! } })
    expect(own.headers()['access-control-allow-origin']).toBe(baseURL)
  })
})

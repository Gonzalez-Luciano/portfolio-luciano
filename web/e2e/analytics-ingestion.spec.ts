import { execSync } from 'node:child_process'
import { chromium, expect, test, type BrowserContext, type ConsoleMessage, type Page, type Request } from '@playwright/test'

/**
 * Local Umami ingestion proof (spec 4.9 of the v1.0.0 release-readiness design). Skipped unless
 * `UMAMI_E2E=1`. Needs a disposable Umami provider and the portfolio production runtime (contract: `docs/runbooks/UMAMI.md`; evidence: `docs/testing/V1_UMAMI_LOCAL.md`):
 *
 *   E2E_SITE_URL        https://lucianogonzalez.dev:<port>   (required; TLS terminator on loopback)
 *   UMAMI_WEBSITE_ID    the disposable website UUID (never committed)
 *   UMAMI_DB_CMD        a psql prefix reading SQL from stdin, e.g.
 *                       <command running psql against the Umami database> -At -F "|"
 *
 * Chromium resolves the two production hostnames to 127.0.0.1 through --host-resolver-rules (no hosts
 * file edits) and every other hostname is made unresolvable, so nothing can reach the real internet.
 * Evidence is read straight from Umami's PostgreSQL `website_event` / `event_data` tables.
 */
const ENABLED = process.env.UMAMI_E2E === '1'
// UMAMI_E2E_MODE=off runs only the analytics-OFF proof against a web container recreated without (or with invalid) analytics values.
const OFF_MODE = process.env.UMAMI_E2E_MODE === 'off'
// Required (no default): the port belongs to whichever local stack is under test, never guess it.
const SITE = (process.env.E2E_SITE_URL ?? '').replace(/\/$/, '')
if (ENABLED && SITE === '') {
  throw new Error('E2E_SITE_URL is required with UMAMI_E2E=1 (portfolio origin, e.g. https://lucianogonzalez.dev:<port>); see docs/runbooks/UMAMI.md.')
}
const WEBSITE_ID = process.env.UMAMI_WEBSITE_ID ?? ''
const DB_CMD = process.env.UMAMI_DB_CMD ?? ''
const SITE_HOST = 'lucianogonzalez.dev'
const ANALYTICS_HOST = 'analytics.lucianogonzalez.dev'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SETTLE_MS = 2500

type Row = { type: number; name: string; path: string; query: string; hostname: string; utmSource: string }

function sql(statement: string): string {
  return execSync(DB_CMD, { input: statement, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
}

function rows(): Row[] {
  const out = sql(
    `select event_type, coalesce(event_name,''), url_path, coalesce(url_query,''), coalesce(hostname,''), coalesce(utm_source,'') ` +
      `from website_event where website_id = '${WEBSITE_ID}' order by created_at, event_id;`,
  )
  if (out === '') return []
  return out.split('\n').map((line) => {
    const [type, name, path, query, hostname, utmSource] = line.split('|')
    return { type: Number(type), name, path, query, hostname, utmSource }
  })
}

function eventDataRows(): number {
  return Number(sql(`select count(*) from event_data where website_id = '${WEBSITE_ID}';`))
}

test.describe('Umami ingestion (local, disposable)', () => {
  test.skip(!ENABLED || OFF_MODE, 'Set UMAMI_E2E=1 with a disposable Umami provider (see docs/runbooks/UMAMI.md).')
  test.describe.configure({ mode: 'serial' })

  let context: BrowserContext
  let page: Page
  let closeBrowser: () => Promise<void>
  const problems: string[] = []
  const hostsSeen = new Set<string>()
  const sendBodies: string[] = []
  const trackerStatuses: number[] = []
  const interceptedExternal: string[] = []
  let known = 0
  const log: string[] = []

  /** Waits for the exact pageview delta, then proves nothing extra arrives during a settle window. */
  async function expectDelta(label: string, expected: Partial<Row>[]): Promise<Row[]> {
    await expect
      .poll(() => rows().length - known, { message: `${label}: waiting for ${expected.length} new row(s)`, timeout: 15_000 })
      .toBeGreaterThanOrEqual(expected.length)
    await page.waitForTimeout(SETTLE_MS)
    const all = rows()
    const delta = all.slice(known)
    known = all.length
    log.push(`${label}: expected ${expected.length}, observed ${delta.length} ${JSON.stringify(delta.map((r) => `${r.type}:${r.name}${r.path}${r.query ? '?' + r.query : ''}`))}`)
    expect(delta, `${label}: exact delta (no duplicates, no extras)`).toHaveLength(expected.length)
    expected.forEach((want, index) => expect(delta[index]).toMatchObject(want))
    return delta
  }

  test.beforeAll(async () => {
    if (!ENABLED || OFF_MODE) return
    expect(WEBSITE_ID, 'UMAMI_WEBSITE_ID must be a UUID').toMatch(UUID)
    expect(DB_CMD, 'UMAMI_DB_CMD is required').not.toBe('')
    const browser = await chromium.launch({
      args: [
        // Required mapping first; everything else is unresolvable so no request can leave the machine.
        `--host-resolver-rules=MAP ${SITE_HOST} 127.0.0.1,MAP ${ANALYTICS_HOST} 127.0.0.1,MAP * ~NOTFOUND,EXCLUDE 127.0.0.1`,
      ],
    })
    closeBrowser = () => browser.close()
    context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' })
    // Destinations of the real UI clicks: answered inside the browser, never fetched.
    await context.route('**/cv/**', (route) => route.fulfill({ status: 204 }))
    await context.route(/^https:\/\/(www\.)?(github|linkedin)\.com\//, (route) => {
      interceptedExternal.push(new URL(route.request().url()).hostname)
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>stub</title>' })
    })
    page = await context.newPage()
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (event) => {
        console.error(`securitypolicyviolation: ${event.violatedDirective} blocked ${event.blockedURI || 'inline'}`)
      })
    })
    page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))
    page.on('console', (message: ConsoleMessage) => {
      if (message.type() === 'error') problems.push(`console.error: ${message.text()}`)
    })
    const onRequest = (request: Request) => {
      // mailto:/blob:/data: navigations have no network host; only http(s) can leave the machine.
      if (/^https?:/.test(request.url())) hostsSeen.add(new URL(request.url()).hostname)
      if (new URL(request.url()).pathname === '/api/send' && request.method() === 'POST') sendBodies.push(request.postData() ?? '')
    }
    context.on('request', onRequest)
    context.on('response', (response) => {
      const url = new URL(response.url())
      if (url.hostname === ANALYTICS_HOST && url.pathname === '/script.js') trackerStatuses.push(response.status())
    })
    known = rows().length
  })

  test.afterAll(async () => {
    if (!ENABLED || OFF_MODE) return
    console.log(['--- observed deltas', ...log].join('\n'))
    await closeBrowser?.()
  })

  test('tracker script loads and the site is quiet (no console errors, no CSP violations)', async () => {
    await page.goto(`${SITE}/`)
    await expect(page.locator('script[data-portfolio-analytics="umami"]')).toHaveCount(1)
    await expect(page.locator('script[data-portfolio-analytics="umami"]')).toHaveAttribute('data-website-id', WEBSITE_ID)
    await expectDelta('open /', [{ type: 1, path: '/', query: '', hostname: SITE_HOST }])
    expect(trackerStatuses).toEqual([200])
  })

  test('pageview contract', async () => {
    // click EN: full navigation, +1 /en
    await page.locator('nav a[hreflang="en"]').first().click()
    await page.waitForURL(`${SITE}/en**`)
    await expectDelta('click EN', [{ type: 1, path: '/en', query: '' }])

    // refresh /en: +1 /en
    await page.reload()
    await expectDelta('refresh /en', [{ type: 1, path: '/en', query: '' }])

    // /es: 308 to /, +1 / and never an /es row
    const response = await page.goto(`${SITE}/es`)
    expect(response?.request().redirectedFrom()?.url()).toBe(`${SITE}/es`)
    expect((await response?.request().redirectedFrom()?.response())?.status()).toBe(308)
    expect(new URL(page.url()).pathname).toBe('/')
    const es = await expectDelta('open /es', [{ type: 1, path: '/', query: '' }])
    expect(es.some((row) => row.path.startsWith('/es'))).toBe(false)

    // /?utm_source=x: +1 /, no query stored
    await page.goto(`${SITE}/?utm_source=x`)
    const utm = await expectDelta('open /?utm_source=x', [{ type: 1, path: '/', query: '' }])
    log.push(`  (utm_source column observed: ${JSON.stringify(utm[0].utmSource)})`)

    // in-page navigation: desktop hash link and the mobile menu (pushState + hashchange): +0
    const before = known
    await page.locator('nav ul a[href="#contact"]').first().click()
    await expect(page).toHaveURL(/#contact$/)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.locator('nav button[aria-haspopup="dialog"]').click()
    await page.locator('dialog a[href="#skills"], dialog ol a').first().click()
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.waitForTimeout(SETTLE_MS)
    expect(rows().length - before, 'in-page navigation adds no rows').toBe(0)
    log.push('in-page nav (desktop hash link + mobile-menu pushState): expected 0, observed 0')

    // /en#contact directly: +1 /en, no hash stored
    await page.goto(`${SITE}/en#contact`)
    const hash = await expectDelta('open /en#contact', [{ type: 1, path: '/en', query: '' }])
    expect(hash[0].path).not.toContain('#')
  })

  test('four fixed custom events, exactly once per click, with no event_data', async () => {
    await page.goto(`${SITE}/en`)
    await expectDelta('open /en (events setup)', [{ type: 1, path: '/en', query: '' }])
    const contact = page.locator('#contact')
    await contact.scrollIntoViewIfNeeded()

    const email = contact.locator('a[data-umami-event="email-click"]')
    const github = contact.locator('a[data-umami-event="github-click"]')
    const linkedin = contact.locator('a[data-umami-event="linkedin-click"]')
    const cv = contact.locator('a[data-umami-event="cv-download"]')
    const emailAddress = ((await email.getAttribute('href')) ?? '').replace(/^mailto:/, '').split('?')[0]
    const cvHref = (await cv.getAttribute('href')) ?? ''
    expect(emailAddress).toContain('@')
    expect(cvHref).toMatch(/^\/cv\//)

    for (const [locator, name, popup] of [
      [github, 'github-click', true],
      [linkedin, 'linkedin-click', true],
      [email, 'email-click', false],
      [cv, 'cv-download', false],
    ] as const) {
      if (popup) {
        const [opened] = await Promise.all([context.waitForEvent('page'), locator.click()])
        await opened.close()
      } else {
        await locator.click()
      }
      await expectDelta(`click ${name}`, [{ type: 2, name, path: '/en', query: '' }])
      expect(eventDataRows(), `${name}: no event_data rows`).toBe(0)
      await page.goto(`${SITE}/en`)
      await expectDelta(`reopen /en after ${name}`, [{ type: 1, path: '/en', query: '' }])
      await contact.scrollIntoViewIfNeeded()
    }

    // The language-independent nav CV link (a second element carrying the same fixed event).
    await page.locator('nav a[data-umami-event="cv-download"]').first().click()
    await expectDelta('click nav CV', [{ type: 2, name: 'cv-download', path: '/en', query: '' }])
    expect(eventDataRows()).toBe(0)

    // Only fixed names are in the table.
    const names = sql(`select distinct event_name from website_event where website_id = '${WEBSITE_ID}' and event_type = 2 order by 1;`).split('\n')
    expect(names).toEqual(['cv-download', 'email-click', 'github-click', 'linkedin-click'])

    // Payload hygiene: no email, CV file name, query or hash anywhere in what was sent.
    expect(sendBodies.length).toBeGreaterThan(0)
    const joined = sendBodies.join('\n')
    expect(joined).not.toContain(emailAddress)
    expect(joined).not.toContain(cvHref)
    expect(joined).not.toMatch(/luciano-gonzalez-|\.pdf|mailto/i)
    for (const body of sendBodies) {
      const payload = (JSON.parse(body) as { payload: { url?: string; data?: unknown } }).payload
      expect(payload.url ?? '').not.toMatch(/[?#]/)
      // The tracker sends an empty `data` object for fixed-name events; it must carry no keys.
      expect(Object.keys((payload.data as object | undefined) ?? {})).toEqual([])
    }
    log.push(`payload keys: ${[...new Set(sendBodies.flatMap((b) => Object.keys((JSON.parse(b) as { payload: object }).payload)))].sort().join(',')}`)
    log.push(`payloads inspected: ${sendBodies.length}; external stub navigations: ${[...interceptedExternal].sort().join(',')}`)
  })

  test('no cookies, no errors, and no request left the loopback mapping', async () => {
    const cookies = await context.cookies()
    expect(cookies.filter((cookie) => /lucianogonzalez\.dev$/.test(cookie.domain))).toEqual([])
    expect(await page.evaluate(() => document.cookie)).toBe('')
    expect(problems, 'console / page errors (includes CSP violations)').toEqual([])
    const unexpected = [...hostsSeen].filter((host) => ![SITE_HOST, ANALYTICS_HOST, 'github.com', 'www.linkedin.com', 'linkedin.com', 'www.github.com'].includes(host))
    expect(unexpected, 'only the two mapped hosts (plus stubbed external click targets) were requested').toEqual([])
    log.push(`hosts requested: ${[...hostsSeen].sort().join(', ')}; cookies: ${cookies.length}`)
  })
})

test.describe('Umami OFF contract (local, disposable)', () => {
  test.skip(!ENABLED || !OFF_MODE, 'Set UMAMI_E2E=1 UMAMI_E2E_MODE=off after recreating the web container without valid analytics values.')

  test('/runtime-config.json is 200 {} no-store, no tracker, no analytics requests, CSP without the origin, site renders', async () => {
    const browser = await chromium.launch({
      args: [`--host-resolver-rules=MAP ${SITE_HOST} 127.0.0.1,MAP ${ANALYTICS_HOST} 127.0.0.1,MAP * ~NOTFOUND,EXCLUDE 127.0.0.1`],
    })
    try {
      const off = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: 'block' })
      const offPage = await off.newPage()
      const analyticsRequests: string[] = []
      const errors: string[] = []
      off.on('request', (request) => {
        if (/^https?:/.test(request.url()) && new URL(request.url()).hostname === ANALYTICS_HOST) analyticsRequests.push(request.url())
      })
      offPage.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text())
      })
      offPage.on('pageerror', (error) => errors.push(error.message))
      const seenConfigs: string[] = []
      offPage.on('response', async (res) => {
        if (new URL(res.url()).pathname === '/runtime-config.json') seenConfigs.push(res.status() + ' ' + (await res.text().catch(() => '?')).trim().replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<id>'))
      })

      const before = rows().length
      const response = await offPage.goto(`${SITE}/en`)
      await expect(offPage.locator('h1').first()).toBeVisible()
      await offPage.waitForTimeout(SETTLE_MS)
      console.log('config responses seen by the page: ' + JSON.stringify(seenConfigs))
      expect(await offPage.locator('script[data-portfolio-analytics]').evaluateAll((nodes) => nodes.map((node) => node.outerHTML.replace(/data-website-id="[^"]*"/, 'data-website-id="<id>"')))).toEqual([])
      expect(await offPage.locator('script[src*="script.js"]').count()).toBe(0)
      // Fetched from inside the browser: Node-side requests would bypass --host-resolver-rules and reach the real domain.
      const config = await offPage.evaluate(async () => {
        const res = await fetch('/runtime-config.json', { cache: 'no-store' })
        return { status: res.status, cacheControl: res.headers.get('cache-control'), body: (await res.text()).trim() }
      })
      expect(config).toEqual({ status: 200, cacheControl: 'no-store', body: '{}' })
      expect(analyticsRequests).toEqual([])
      const csp = response?.headers()['content-security-policy']
      expect(csp, 'the CSP header must exist').toBeTruthy()
      expect(csp).not.toContain(ANALYTICS_HOST)
      expect(errors).toEqual([])
      expect(rows().length - before, 'no pageview ingested while OFF').toBe(0)
      console.log(`OFF run: config=200 {} no-store; analytics requests=${analyticsRequests.length}; csp-has-origin=false; new rows=0`)
    } finally {
      await browser.close()
    }
  })
})

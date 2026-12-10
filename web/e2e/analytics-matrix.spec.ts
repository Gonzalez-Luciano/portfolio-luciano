import { execSync } from 'node:child_process'
import { chromium, expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'

/**
 * Phase D3 analytics matrix (local, disposable Umami; contract in docs/runbooks/UMAMI.md, evidence in docs/testing/V1_UMAMI_LOCAL.md). Skipped unless
 * `UMAMI_E2E=1`; never part of the default run or CI.
 *
 * Unlike `analytics-ingestion.spec.ts` (whole-table deltas), every row here is attributed to this run's own Umami
 * session: the visitor uses a per-run user agent, Umami derives the session ID from (IP, user agent, website,
 * salt), and the spec reads the `sessionId` from its own `/api/send` responses. Other data in the database
 * (earlier runs, manual tests) cannot leak into the counts.
 *
 *   E2E_SITE_URL          https://lucianogonzalez.dev:<port>   (required)
 *   UMAMI_WEBSITE_ID      disposable website UUID (never committed)
 *   UMAMI_DB_CMD          psql prefix reading SQL from stdin
 *   UMAMI_ADMIN_PASSWORD  optional; enables the Realtime and Umami API checks (never committed)
 *
 * The browser resolves only the two production hostnames, to 127.0.0.1; everything else is unresolvable. All
 * HTTP goes through the browser (Node-side requests would ignore --host-resolver-rules).
 */
const ENABLED = process.env.UMAMI_E2E === '1'
const OFF_MODE = process.env.UMAMI_E2E_MODE === 'off'
// Required (no default): the port belongs to whichever local stack is under test, never guess it.
const SITE = (process.env.E2E_SITE_URL ?? '').replace(/\/$/, '')
if (ENABLED && SITE === '') {
  throw new Error('E2E_SITE_URL is required with UMAMI_E2E=1 (portfolio origin, e.g. https://lucianogonzalez.dev:<port>); see docs/runbooks/UMAMI.md.')
}
const UMAMI = SITE.replace('://lucianogonzalez.dev', '://analytics.lucianogonzalez.dev')
const WEBSITE_ID = process.env.UMAMI_WEBSITE_ID ?? ''
const DB_CMD = process.env.UMAMI_DB_CMD ?? ''
const ADMIN_PASSWORD = process.env.UMAMI_ADMIN_PASSWORD ?? ''
const SITE_HOST = 'lucianogonzalez.dev'
const ANALYTICS_HOST = 'analytics.lucianogonzalez.dev'
const RULES = `--host-resolver-rules=MAP ${SITE_HOST} 127.0.0.1,MAP ${ANALYTICS_HOST} 127.0.0.1,MAP * ~NOTFOUND,EXCLUDE 127.0.0.1`
const SETTLE_MS = 2500
const FIXED_EVENTS = ['cv-download', 'email-click', 'github-click', 'linkedin-click']
// Ordinary desktop Chrome user agent, unique per run (and per context) so the Umami session is new. Umami
// silently drops bot user agents (`isbot`, e.g. "HeadlessChrome") with `{"beep":"boop"}`.
const userAgent = (salt: number) =>
  `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.${(Date.now() + salt) % 100000}.0 Safari/537.36`

type Row = { type: number; name: string; path: string; query: string; hostname: string }
type Send = { kind: string; path: string; status?: number; response?: string; keys: string[]; dataKeys: string[] }

function sql(statement: string): string {
  return execSync(DB_CMD, { input: statement, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
}

function sessionRows(sessions: ReadonlySet<string>): Row[] {
  if (sessions.size === 0) return []
  const ids = [...sessions].map((id) => `'${id.replace(/[^0-9a-f-]/gi, '')}'`).join(',')
  const out = sql(
    `select event_type, coalesce(event_name,''), url_path, coalesce(url_query,''), coalesce(hostname,'') from website_event ` +
      `where website_id = '${WEBSITE_ID}' and session_id in (${ids}) order by created_at, event_id;`,
  )
  if (out === '') return []
  return out.split('\n').map((line) => {
    const [type, name, path, query, hostname] = line.split('|')
    return { type: Number(type), name, path, query, hostname }
  })
}

/** Records every POST /api/send of a context, plus the Umami session IDs from the responses. */
function watchSends(context: BrowserContext, sends: Send[], sessions: Set<string>) {
  context.on('request', (request) => {
    if (!/^https?:/.test(request.url())) return
    const url = new URL(request.url())
    if (url.hostname !== ANALYTICS_HOST || url.pathname !== '/api/send' || request.method() !== 'POST') return
    const body = JSON.parse(request.postData() ?? '{}') as { payload?: { name?: string; url?: string; data?: object } }
    const payload = body.payload ?? {}
    const send: Send = {
      kind: payload.name ?? 'pageview',
      path: payload.url ? new URL(payload.url).pathname + new URL(payload.url).search + new URL(payload.url).hash : '',
      keys: Object.keys(payload).sort(),
      dataKeys: Object.keys(payload.data ?? {}),
    }
    sends.push(send)
    void request.response().then(async (response) => {
      send.status = response?.status()
      send.response = (await response?.text().catch(() => '')) ?? ''
      const sessionId = (JSON.parse(send.response || '{}') as { sessionId?: string }).sessionId
      if (sessionId) sessions.add(sessionId)
    })
  })
}

async function launch(): Promise<Browser> {
  return chromium.launch({ args: [RULES] })
}

async function visitorContext(browser: Browser, salt: number): Promise<BrowserContext> {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 800 },
    serviceWorkers: 'block',
    userAgent: userAgent(salt),
  })
  await context.route('**/cv/**', (route) => route.fulfill({ status: 204 }))
  await context.route(/^https:\/\/(www\.)?(github|linkedin)\.com\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>stub</title>' }),
  )
  return context
}

test.describe('Umami matrix: pageviews, four events, Realtime (local, disposable)', () => {
  test.skip(!ENABLED || OFF_MODE, 'Set UMAMI_E2E=1 with a disposable Umami provider (see docs/runbooks/UMAMI.md).')
  test.describe.configure({ mode: 'serial' })

  let browser: Browser
  let context: BrowserContext
  let page: Page
  const sends: Send[] = []
  const sessions = new Set<string>()
  const problems: string[] = []
  const table: string[] = []
  let known = 0

  const fmt = (r: Row) => (r.type === 2 ? `event ${r.name} @${r.path}` : `pageview ${r.path}${r.query ? '?' + r.query : ''}`)

  /** One user action: exactly `expected` requests (HTTP 200, accepted) and exactly `expected` persisted rows. */
  async function step(action: string, expectedRequest: string, expected: Partial<Row>[], run: () => Promise<unknown>) {
    const sendsBefore = sends.length
    await run()
    await expect
      .poll(() => sessionRows(sessions).length - known, { message: `${action}: waiting for ${expected.length} row(s)`, timeout: 15_000 })
      .toBeGreaterThanOrEqual(expected.length)
    await page.waitForTimeout(SETTLE_MS)
    const fresh = sends.slice(sendsBefore)
    await expect.poll(() => fresh.every((send) => send.status !== undefined), { timeout: 10_000 }).toBe(true)
    const all = sessionRows(sessions)
    const delta = all.slice(known)
    known = all.length
    const observed = fresh.length === 0 ? 'none' : fresh.map((s) => `POST /api/send ${s.kind} ${s.path} -> ${s.status}`).join('; ')
    table.push(`| ${action} | ${expectedRequest} | ${observed} | ${delta.map(fmt).join('; ') || 'none'} | ${known} |`)
    expect(fresh, `${action}: exactly ${expected.length} /api/send request(s)`).toHaveLength(expected.length)
    for (const send of fresh) {
      expect(send.status, `${action}: HTTP status`).toBe(200)
      // `{"beep":"boop"}` is Umami's 200 for a dropped (bot) request; an accepted one returns the session.
      expect(send.response, `${action}: accepted by Umami`).toContain('"sessionId"')
    }
    expect(delta, `${action}: exact persisted delta`).toHaveLength(expected.length)
    expected.forEach((want, index) => expect(delta[index]).toMatchObject({ hostname: SITE_HOST, query: '', ...want }))
    return { fresh, delta }
  }

  test.beforeAll(async () => {
    if (!ENABLED || OFF_MODE) return
    expect(WEBSITE_ID).toMatch(/^[0-9a-f-]{36}$/i)
    expect(DB_CMD).not.toBe('')
    browser = await launch()
    context = await visitorContext(browser, 0)
    watchSends(context, sends, sessions)
    page = await context.newPage()
    page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(`console.error: ${message.text()}`)
    })
  })

  test.afterAll(async () => {
    if (!ENABLED || OFF_MODE) return
    console.log(['--- Action | Expected request | Observed request | Persisted rows | Session total', ...table].join('\n'))
    await browser?.close()
  })

  test('pageview matrix: one pageview per document navigation, none for in-page/hash navigation', async () => {
    const pv = (path: string) => [{ type: 1, path }]
    const PV = (path: string) => `1x POST /api/send pageview ${path}`

    await step('first entry `/` (fresh context)', PV('/'), pv('/'), () => page.goto(`${SITE}/`))
    expect(await page.evaluate(() => navigator.userAgent)).not.toMatch(/headless/i)

    await step('click language link EN', PV('/en'), pv('/en'), async () => {
      await page.locator('nav a[hreflang="en"]').first().click()
      await page.waitForURL(`${SITE}/en**`)
    })
    // Cross-document Back/Forward: a new document (or a bfcache restore) per traversal.
    await step('Back (to `/`)', PV('/'), pv('/'), async () => {
      await page.goBack()
      expect(new URL(page.url()).pathname).toBe('/')
    })
    await step('Forward (to `/en`)', PV('/en'), pv('/en'), async () => {
      await page.goForward()
      expect(new URL(page.url()).pathname).toBe('/en')
    })
    await step('refresh `/en`', PV('/en'), pv('/en'), () => page.reload())

    // In-page (SPA) navigation inside the single-page language route: hash link and mobile-menu pushState.
    await step('in-page nav: desktop `#contact` link', 'none (hash only)', [], async () => {
      await page.locator('nav ul a[href="#contact"]').first().click()
      await expect(page).toHaveURL(/\/en#contact$/)
    })
    // Every hash-only step asserts the URL really changed, so a no-op click or traversal cannot pass with 0 rows.
    let menuHash = ''
    await step('in-page nav: mobile menu (pushState `#…`)', 'none (hash only)', [], async () => {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.locator('nav button[aria-haspopup="dialog"]').click()
      const target = page.locator('dialog ol a').first()
      menuHash = new URL((await target.getAttribute('href')) ?? '', page.url()).hash
      expect(menuHash).toMatch(/^#\w/)
      expect(menuHash).not.toBe('#contact')
      await target.click()
      await expect(page).toHaveURL(new RegExp(`/en${menuHash}$`))
      await page.setViewportSize({ width: 1280, height: 800 })
    })
    await step('Back (hash-only entry)', 'none (hash only)', [], async () => {
      await page.goBack()
      await expect(page).toHaveURL(/\/en#contact$/)
    })
    await step('Forward (hash-only entry)', 'none (hash only)', [], async () => {
      await page.goForward()
      await expect(page).toHaveURL(new RegExp(`/en${menuHash}$`))
    })

    await step('open `/es` (308 to `/`)', PV('/'), pv('/'), async () => {
      const response = await page.goto(`${SITE}/es`)
      expect((await response?.request().redirectedFrom()?.response())?.status()).toBe(308)
    })
    await step('open `/en` directly', PV('/en'), pv('/en'), () => page.goto(`${SITE}/en`))
    const query = await step('open `/?utm_source=x&ref=y`', PV('/') + ' (no query)', pv('/'), () => page.goto(`${SITE}/?utm_source=x&ref=y`))
    expect(query.fresh[0].path).toBe('/')
    const hash = await step('open `/en#contact`', PV('/en') + ' (no hash)', pv('/en'), () => page.goto(`${SITE}/en#contact`))
    expect(hash.fresh[0].path).toBe('/en')
  })

  test('four fixed events: one real click = one request = one persisted event, no properties', async () => {
    const contact = page.locator('#contact')
    await contact.scrollIntoViewIfNeeded()
    const cases = [
      ['github-click', true],
      ['linkedin-click', true],
      ['email-click', false],
      ['cv-download', false],
    ] as const
    for (const [name, popup] of cases) {
      const link = contact.locator(`a[data-umami-event="${name}"]`)
      await expect(link).toHaveCount(1)
      const { fresh } = await step(`click \`${name}\` (contact)`, `1x POST /api/send ${name}`, [{ type: 2, name, path: '/en' }], async () => {
        if (popup) {
          const [opened] = await Promise.all([context.waitForEvent('page'), link.click()])
          await opened.close()
        } else {
          await link.click()
        }
      })
      expect(fresh[0].kind).toBe(name)
      expect(fresh[0].dataKeys, `${name}: no event properties`).toEqual([])
      expect(fresh[0].keys).toEqual(['data', 'hostname', 'language', 'name', 'referrer', 'screen', 'title', 'url', 'website'])
      if (new URL(page.url()).pathname !== '/en' || new URL(page.url()).hash !== '#contact') {
        await step('reopen `/en#contact`', '1x POST /api/send pageview /en', [{ type: 1, path: '/en' }], () => page.goto(`${SITE}/en#contact`))
        await contact.scrollIntoViewIfNeeded()
      }
    }
    // The two hero email links in the scroll scene (ScrollScene): the keyboard skip link, then the beat-3 link.
    await step('reopen `/en` (hero)', '1x POST /api/send pageview /en', [{ type: 1, path: '/en' }], () => page.goto(`${SITE}/en`))
    const skip = page.locator('a.sr-only[data-umami-event="email-click"]')
    await step('hero skip link `email-click` (Tab + Enter)', '1x POST /api/send email-click', [{ type: 2, name: 'email-click', path: '/en' }], async () => {
      for (let i = 0; i < 40 && !(await skip.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
      await expect(skip).toBeFocused()
      await expect(skip).toBeVisible()
      await page.keyboard.press('Enter')
    })
    const beat3 = page.locator('a[data-umami-event="email-click"][tabindex="-1"]')
    await step('hero beat-3 link `email-click` (scroll + click)', '1x POST /api/send email-click', [{ type: 2, name: 'email-click', path: '/en' }], async () => {
      await page.mouse.move(640, 400)
      for (let i = 0; i < 60 && !((await beat3.getAttribute('class')) ?? '').includes('pointer-events-auto'); i++) {
        await page.mouse.wheel(0, 250)
        await page.waitForTimeout(120)
      }
      expect(await beat3.getAttribute('class')).toContain('pointer-events-auto')
      await beat3.click()
    })

    const ids = [...sessions].map((id) => `'${id.replace(/[^0-9a-f-]/gi, '')}'`).join(',')
    expect(Number(sql(`select count(*) from event_data where website_id='${WEBSITE_ID}' and website_event_id in (select event_id from website_event where session_id in (${ids}));`))).toBe(0)
    const names = sessionRows(sessions).filter((r) => r.type === 2).map((r) => r.name).sort()
    expect([...new Set(names)]).toEqual([...FIXED_EVENTS].sort())
    expect(names.filter((n) => n === 'email-click')).toHaveLength(3)
    expect(problems, 'console / page errors').toEqual([])
  })

  test('Umami sees it: API stats for the run window and the default 24 h range, and Realtime updates', async () => {
    test.skip(ADMIN_PASSWORD === '', 'Set UMAMI_ADMIN_PASSWORD for the dashboard checks.')
    const dashBrowser = await launch()
    try {
      const dash = await (await dashBrowser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1400, height: 900 } })).newPage()
      // Real login form, then the API calls the dashboard itself makes (same-origin, bearer token from login).
      await dash.goto(`${UMAMI}/login`)
      await dash.locator('input[name="username"]').fill('admin')
      await dash.locator('input[name="password"]').fill(ADMIN_PASSWORD)
      await dash.locator('button[type="submit"]').click()
      await dash.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30_000 })
      // Settle on the website page so the post-login redirect cannot destroy the evaluation context.
      await dash.goto(`${UMAMI}/websites/${WEBSITE_ID}`)
      await dash.waitForLoadState('networkidle')
      const api = async <T,>(path: string): Promise<T> =>
        dash.evaluate(async ({ password, path }) => {
          const login = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password }) })
          const { token } = (await login.json()) as { token: string }
          return (await fetch(path, { headers: { authorization: `Bearer ${token}` } })).json()
        }, { password: ADMIN_PASSWORD, path })

      // Umami API vs PostgreSQL for this run's window. The window is bounded by the session's own first/last
      // `created_at` (Umami's clock), not the host clock, so host/container clock skew cannot clip the first row.
      const ids = [...sessions].map((id) => `'${id.replace(/[^0-9a-f-]/gi, '')}'`).join(',')
      const [from, to] = sql(`select floor(extract(epoch from min(created_at))*1000), ceil(extract(epoch from max(created_at))*1000) from website_event where session_id in (${ids});`).split('|').map(Number)
      const now = Date.now()
      const stats = await api<{ pageviews: number }>(`/api/websites/${WEBSITE_ID}/stats?startAt=${from}&endAt=${to}`)
      const dbPageviews = Number(sql(`select count(*) from website_event where website_id='${WEBSITE_ID}' and event_type=1 and created_at between to_timestamp(${from / 1000}) and to_timestamp(${to / 1000});`))
      const mine = sessionRows(sessions)
      expect(stats.pageviews).toBe(dbPageviews)
      expect(stats.pageviews).toBeGreaterThanOrEqual(mine.filter((r) => r.type === 1).length)
      const events = await api<{ x: string; y: number }[]>(`/api/websites/${WEBSITE_ID}/metrics?type=event&startAt=${from}&endAt=${to}`)
      for (const name of FIXED_EVENTS) expect(events.find((e) => e.x === name)?.y ?? 0, `${name} in Umami event metrics`).toBeGreaterThanOrEqual(1)
      // Goals (when configured on the instance): a Goal counts converted *sessions*, not events. For every fixed event
      // the Goal's `num` equals the distinct sessions with that event in the window (PostgreSQL), and a session that
      // fired the event several times converts once.
      const goals = (await api<{ data?: { id: string; parameters?: { type?: string; value?: string } }[] }>(`/api/websites/${WEBSITE_ID}/goals?pageSize=100`)).data ?? []
      const goalLog: string[] = []
      for (const name of FIXED_EVENTS) {
        const goal = goals.find((g) => g.parameters?.type === 'event' && g.parameters.value === name)
        if (!goal) continue
        const { num, total } = await api<{ num: number; total: number }>(`/api/websites/${WEBSITE_ID}/goals/${goal.id}/stats?startAt=${from}&endAt=${to}`)
        const distinct = Number(sql(`select count(distinct session_id) from website_event where website_id='${WEBSITE_ID}' and event_type=2 and event_name='${name}' and created_at between to_timestamp(${from / 1000}) and to_timestamp(${to / 1000});`))
        const totalEvents = events.find((e) => e.x === name)?.y ?? 0
        const ownEvents = mine.filter((r) => r.type === 2 && r.name === name).length
        expect(num, `Goal for ${name}: converted sessions equal distinct sessions in PostgreSQL`).toBe(distinct)
        expect(num, `Goal for ${name}: at least this run's session converted`).toBeGreaterThanOrEqual(1)
        // Each extra click of the same session adds an event but no conversion.
        expect(num, `Goal for ${name}: repeated clicks of one session are not extra conversions`).toBeLessThanOrEqual(totalEvents - (ownEvents - 1))
        goalLog.push(`${name}: goal ${num}/${total}, events ${totalEvents}, own-session events ${ownEvents}`)
      }
      if (goalLog.length > 0) table.push(`| (Umami API) Goals run window | | ${goalLog.join('; ')} | | |`)
      // The dashboard's default range ("Last 24 hours": start of the hour 24 h ago .. end of the current hour).
      const hour = 3_600_000
      const day = await api<{ pageviews: number }>(`/api/websites/${WEBSITE_ID}/stats?startAt=${Math.floor(now / hour) * hour - 24 * hour}&endAt=${Math.floor(now / hour) * hour + hour - 1}`)
      expect(day.pageviews).toBeGreaterThanOrEqual(stats.pageviews)
      table.push(`| (Umami API) stats run window | | pageviews=${stats.pageviews} (PostgreSQL ${dbPageviews}); event metrics ${JSON.stringify(events)} | default 24 h range pageviews=${day.pageviews} | |`)

      // Realtime: the page polls /api/realtime every 10 s (last 30 min). A brand-new visitor shows up, then its navigation and event.
      const realtime: { at: number; events: { __type: string; sessionId: string; eventName: string | null; urlPath: string }[]; totals: Record<string, number> }[] = []
      dash.on('response', async (response) => {
        if (new URL(response.url()).pathname === `/api/realtime/${WEBSITE_ID}`) realtime.push({ at: Date.now(), ...(await response.json()) })
      })
      await dash.goto(`${UMAMI}/websites/${WEBSITE_ID}/realtime`)
      await expect.poll(() => realtime.length, { timeout: 20_000 }).toBeGreaterThan(0)
      const before = realtime.at(-1)!.totals

      const visitorSends: Send[] = []
      const visitorSessions = new Set<string>()
      const visitor = await visitorContext(browser, 7)
      watchSends(visitor, visitorSends, visitorSessions)
      const vpage = await visitor.newPage()
      const seen = (urlPath: string, eventName: string | null) => () =>
        realtime.some((r) => r.events.some((e) => visitorSessions.has(e.sessionId) && e.urlPath === urlPath && e.eventName === eventName))
      const t0 = Date.now()
      await vpage.goto(`${SITE}/`)
      await expect.poll(seen('/', null), { timeout: 25_000, message: 'Realtime shows the first pageview' }).toBe(true)
      const firstSeen = Date.now() - t0
      await vpage.goto(`${SITE}/en`)
      await expect.poll(seen('/en', null), { timeout: 25_000, message: 'Realtime shows the navigation' }).toBe(true)
      const contact = vpage.locator('#contact')
      await contact.scrollIntoViewIfNeeded()
      const [opened] = await Promise.all([visitor.waitForEvent('page'), contact.locator('a[data-umami-event="github-click"]').click()])
      await opened.close()
      await expect.poll(seen('/en', 'github-click'), { timeout: 25_000, message: 'Realtime shows the event' }).toBe(true)
      const after = realtime.at(-1)!.totals
      // Window-wide totals slide (last 30 min: old rows drop out), so the proof is per session: the visitor's own
      // entries in the latest Realtime payload are exactly 2 pageviews and 1 event. Totals are only logged.
      const own = realtime.at(-1)!.events.filter((e) => visitorSessions.has(e.sessionId))
      // The log also carries one `__type: 'session'` entry per visitor; count pageview and event entries only.
      expect(own.filter((e) => e.__type === 'pageview').map((e) => e.urlPath).sort()).toEqual(['/', '/en'])
      expect(own.filter((e) => e.__type === 'event').map((e) => e.eventName)).toEqual(['github-click'])
      expect(own.filter((e) => e.__type === 'session')).toHaveLength(1)
      await expect(dash.locator('body')).toContainText('github-click')
      await visitor.close()
      table.push(`| (Realtime) new visitor: open /, open /en, click github-click | 3x POST /api/send | ${visitorSends.map((s) => `${s.kind} ${s.path} -> ${s.status}`).join('; ')} | first pageview visible in Realtime after ${Math.round(firstSeen / 1000)} s; totals ${JSON.stringify(before)} -> ${JSON.stringify(after)} | |`)
    } finally {
      await dashBrowser.close()
    }
  })
})

test.describe('Umami OFF: the four event links send nothing (local, disposable)', () => {
  test.skip(!ENABLED || !OFF_MODE, 'Set UMAMI_E2E=1 UMAMI_E2E_MODE=off after recreating the web container without valid analytics values.')

  test('no tracker, no window.umami, clicks and navigation send no analytics request and persist nothing', async () => {
    const browser = await launch()
    try {
      const context = await visitorContext(browser, 3)
      const analytics: string[] = []
      const errors: string[] = []
      context.on('request', (request) => {
        if (/^https?:/.test(request.url()) && new URL(request.url()).hostname === ANALYTICS_HOST) analytics.push(request.url())
      })
      const page = await context.newPage()
      page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
      page.on('pageerror', (error) => errors.push(error.message))
      const before = Number(sql(`select count(*) from website_event where website_id='${WEBSITE_ID}';`))
      await page.goto(`${SITE}/`)
      await page.goto(`${SITE}/en#contact`)
      await expect(page.locator('h1').first()).toBeVisible()
      const contact = page.locator('#contact')
      await contact.scrollIntoViewIfNeeded()
      for (const name of FIXED_EVENTS) {
        const link = contact.locator(`a[data-umami-event="${name}"]`)
        if ((await link.getAttribute('target')) === '_blank') {
          const [opened] = await Promise.all([context.waitForEvent('page'), link.click()])
          await opened.close()
        } else {
          await link.click()
        }
      }
      await page.waitForTimeout(SETTLE_MS)
      expect(await page.evaluate(() => typeof (window as { umami?: unknown }).umami)).toBe('undefined')
      expect(await page.locator('script[data-portfolio-analytics]').count()).toBe(0)
      expect(analytics).toEqual([])
      expect(errors).toEqual([])
      expect(Number(sql(`select count(*) from website_event where website_id='${WEBSITE_ID}';`)) - before).toBe(0)
      console.log('OFF clicks: 4 event links clicked, analytics requests=0, window.umami=undefined, new rows=0, console errors=0')
    } finally {
      await browser.close()
    }
  })
})

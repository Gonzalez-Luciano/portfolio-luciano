import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { CDPSession, Locator, Page, TestInfo } from '@playwright/test'
import { uiCopy } from '../src/content'
import { mockApi, mockProfile } from './fixtures/api'
import { expect, test } from './fixtures/test'

/**
 * Animation matrix for the scroll-video scene (spec §4.11), automated part. Runs against the production
 * build served by `vite preview` with the API mocked (`pnpm build` first). Observables, chosen from
 * `useVideoScrub.ts` (the scroll progress is React state and not exposed in the DOM):
 *  - beat state: the inline `opacity` of the three `#top section[aria-hidden]` beats (pure function of progress);
 *  - nav tone: `header nav` carries `text-scene-light` from progress 0.70 (navLightText);
 *  - frame: (the WebCodecs frame bank is disabled in v1.0.0, so the `fallback` path is the one in use; the `bank` branch is kept for v1.0.1) the `<canvas>` (pixel hash of its backing store);
 *    otherwise the hook drives `video.currentTime`, which is read directly.
 * Per-engine limits are recorded in docs/testing/V1_QA_MATRIX.md.
 */

const profile = mockProfile('es')

// Hashes of the V4 scroll video assets at tag v0.9.2 (`git show v0.9.2:web/public/media/scroll/<file> | sha256sum`).
const V4_VIDEO_SHA256 = '925bd290d5add7007917a314082ae0ed12ceb9a08ee87a72918e7578cce5bc18'
const V4_POSTER_SHA256 = '653298dd36eb1904b01f33a3500630848d6623766a4aef30be03224cf1a5f7ad'
const V4_VIDEO_BYTES = 2_328_248
const V4_POSTER_BYTES = 14_012

const BEATS = [
  { name: 'beat 1', fraction: 0.08, index: 0 },
  { name: 'beat 2', fraction: 0.45, index: 1 },
  { name: 'beat 3', fraction: 0.8, index: 2 },
] as const

const beatLocator = (page: Page, index: number): Locator => page.locator('#top section[aria-hidden="true"]').nth(index)
const beatOpacity = (page: Page, index: number) => beatLocator(page, index).evaluate((element) => Number(getComputedStyle(element).opacity))
/** Measurements are attached to the report and echoed so they can be copied into docs/testing/V1_QA_MATRIX.md. */
const record = (info: TestInfo, text: string) => {
  info.annotations.push({ type: 'measurement', description: text })
  console.log(`[${info.project.name}] ${text}`)
}
const isMobileProject = (name: string) => name.startsWith('mobile-')

async function openScene(page: Page, theme?: 'light' | 'dark') {
  if (theme) await page.addInitScript((value) => window.localStorage.setItem('portfolio-theme', value), theme)
  await mockApi(page, 'full')
  await page.goto('/')
  await expect(page.locator('#contact')).toBeAttached()
  await expect(page.getByRole('heading', { level: 2, name: uiCopy('es').sections.contact.title, exact: true })).toBeVisible()
  await expect.poll(() => beatOpacity(page, 0)).toBe(1)
}

/** Counts rAF callbacks and records which callbacks were scheduled; `__rafStart` marks a measurement window. */
async function spyOnRaf(page: Page) {
  await page.addInitScript(() => {
    const native = window.requestAnimationFrame.bind(window)
    Reflect.set(window, '__raf', 0)
    window.requestAnimationFrame = (callback: FrameRequestCallback) =>
      native((time) => {
        Reflect.set(window, '__raf', (Reflect.get(window, '__raf') as number) + 1)
        callback(time)
      })
  })
}
const rafCount = (page: Page) => page.evaluate(() => Reflect.get(window, '__raf') as number)

async function rafOver(page: Page, ms: number) {
  const before = await rafCount(page)
  await page.waitForTimeout(ms)
  return (await rafCount(page)) - before
}

/**
 * Mouse wheel. Playwright does not implement `mouse.wheel` for mobile WebKit; there the same delta is applied
 * with `window.scrollBy` (native scroll, no wheel event: recorded as a per-engine limit in the QA matrix).
 */
async function wheel(page: Page, deltaY: number) {
  if (page.context().browser()?.browserType().name() === 'webkit' && (page.viewportSize()?.width ?? 1024) < 600) {
    await page.evaluate((dy) => window.scrollBy({ top: dy, behavior: 'instant' }), deltaY)
    return
  }
  await page.mouse.wheel(0, deltaY)
}

const sceneSpan = (page: Page) =>
  page.evaluate(() => (document.getElementById('top') as HTMLElement).offsetHeight - window.innerHeight)

async function scrollSceneTo(page: Page, fraction: number) {
  await page.evaluate((value) => {
    const scene = document.getElementById('top') as HTMLElement
    window.scrollTo({ top: (scene.offsetHeight - window.innerHeight) * value, behavior: 'instant' })
  }, fraction)
}

const navIsLight = (page: Page) => page.locator('header nav').evaluate((element) => element.classList.contains('text-scene-light'))

/**
 * The nav turns light at progress 0.70. Probing 0.69 / 0.71 right after a resize detects a span that was not
 * re-measured: a few percent of stale span moves one of the two probes across the threshold.
 */
async function expectNavThreshold(page: Page) {
  await scrollSceneTo(page, 0.685)
  await expect.poll(() => navIsLight(page)).toBe(false)
  await scrollSceneTo(page, 0.715)
  await expect.poll(() => navIsLight(page)).toBe(true)
}

async function expectBeat(page: Page, index: number, text: string) {
  await expect.poll(() => beatOpacity(page, index)).toBe(1)
  await expect(beatLocator(page, index).getByText(text, { exact: false }).first()).toBeVisible()
  for (const other of [0, 1, 2].filter((i) => i !== index)) await expect.poll(() => beatOpacity(page, other)).toBe(0)
}

const BEAT_TEXT = [profile.headline, `${profile.statement.lead}`, `${profile.closing.line_one}`]

/**
 * Frame observable. `bank`: canvas pixels (hash). `fallback`: video.currentTime. The hook draws the
 * canvas only after `canvasLive` flips (opacity 1), so the CSS opacity tells which path the engine took.
 */
async function frameState(page: Page): Promise<{ path: 'bank' | 'fallback'; hash: string; time: number; seeking: boolean }> {
  return page.evaluate(() => {
    const canvas = document.querySelector('#top canvas') as HTMLCanvasElement
    const video = document.querySelector('#top video') as HTMLVideoElement
    const live = Number(getComputedStyle(canvas).opacity) > 0.5
    let hash = ''
    if (live) {
      const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
      let h = 2166136261
      for (let i = 0; i < data.length; i += 61) h = Math.imul(h ^ data[i], 16777619)
      hash = String(h >>> 0)
    }
    return { path: live ? ('bank' as const) : ('fallback' as const), hash, time: video.currentTime, seeking: video.seeking }
  })
}

/** Waits until the frame observable stops changing for ~400 ms (the lerp has converged). */
async function settledFrame(page: Page) {
  let previous = ''
  let stable = 0
  for (let i = 0; i < 60 && stable < 4; i++) {
    await page.waitForTimeout(120)
    const state = await frameState(page)
    const key = `${state.path}:${state.hash}:${state.time.toFixed(3)}:${state.seeking}`
    stable = key === previous ? stable + 1 : 0
    previous = key
  }
  return frameState(page)
}

async function expectTopFrame(page: Page, initial: Awaited<ReturnType<typeof frameState>>) {
  await expect
    .poll(
      async () => {
        const state = await frameState(page)
        if (initial.path === 'bank') return state.path === 'bank' && state.hash === initial.hash
        return !state.seeking && state.time < 0.1
      },
      { timeout: 15_000, message: 'the last drawn frame converges to the frame of the final (top) position' },
    )
    .toBe(true)
}

const noHorizontalOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

test.describe('V4 scroll video assets', () => {
  test('are served byte-identical to tag v0.9.2', async ({ page, request }) => {
    const video = await request.get('/media/scroll/ink-tree-network-v4.mp4')
    const poster = await request.get('/media/scroll/ink-tree-network-v4-poster.webp')
    expect(video.ok()).toBe(true)
    expect(poster.ok()).toBe(true)
    const videoBody = await video.body()
    const posterBody = await poster.body()
    expect(videoBody.length).toBe(V4_VIDEO_BYTES)
    expect(posterBody.length).toBe(V4_POSTER_BYTES)
    expect(createHash('sha256').update(videoBody).digest('hex')).toBe(V4_VIDEO_SHA256)
    expect(createHash('sha256').update(posterBody).digest('hex')).toBe(V4_POSTER_SHA256)

    // The source files the build copies are the same bytes (a stale dist/ would be caught above).
    const source = fileURLToPath(new URL('../public/media/scroll/ink-tree-network-v4.mp4', import.meta.url))
    expect(statSync(source).size).toBe(V4_VIDEO_BYTES)
    expect(createHash('sha256').update(readFileSync(source)).digest('hex')).toBe(V4_VIDEO_SHA256)
    void page
  })
})

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('beats stay readable at several scroll positions', async ({ page }) => {
    await openScene(page)
    for (const { fraction, index } of BEATS) {
      await scrollSceneTo(page, fraction)
      await expectBeat(page, index, BEAT_TEXT[index])
    }
    // Back to the top: no leftover state from the later beats.
    await scrollSceneTo(page, 0)
    await expectBeat(page, 0, BEAT_TEXT[0])
  })

  test('MEASUREMENT: idle rAF rate after settling (runaway cap only, does not prove the loop is idle)', async ({ page }, info) => {
    await spyOnRaf(page)
    await openScene(page)
    await scrollSceneTo(page, 0.45)
    await expectBeat(page, 1, BEAT_TEXT[1])
    await page.waitForTimeout(500)
    const idle = await rafOver(page, 1000)
    record(info, `reduced-motion idle rAF callbacks per second: ${idle}`)
    // Runaway cap only; the real idle requirement (<= 5/s) is asserted in the A-2 tests below.
    expect(idle).toBeLessThanOrEqual(130)
  })
})

test.describe('idle loop (A-2: no permanent rAF loop)', () => {
  test.use({ reducedMotion: 'reduce' })

  test('no rAF scheduling once the scroll has settled', async ({ page }) => {
    await spyOnRaf(page)
    await openScene(page)
    await scrollSceneTo(page, 0.45)
    await expectBeat(page, 1, BEAT_TEXT[1])
    await page.waitForTimeout(500)
    expect(await rafOver(page, 1000)).toBeLessThanOrEqual(5)
  })

  test('no rAF scheduling once the eased scroll has converged (full motion), and a later scroll wakes the loop', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await spyOnRaf(page)
    await openScene(page)
    await scrollSceneTo(page, 0.45)
    await expectBeat(page, 1, BEAT_TEXT[1])
    const settled = await settledFrame(page)
    expect(settled.time).toBeGreaterThan(0.5) // the final settle frame was rendered (video reached the target)
    await page.waitForTimeout(500)
    expect(await rafOver(page, 1000)).toBeLessThanOrEqual(5)

    // Wake after settle: a new scroll must move the scene again and then settle again.
    await scrollSceneTo(page, 0.8)
    await expectBeat(page, 2, BEAT_TEXT[2])
    await expect.poll(async () => (await frameState(page)).time, { timeout: 15_000 }).toBeGreaterThan(settled.time + 0.2)
    await settledFrame(page)
    await page.waitForTimeout(500)
    expect(await rafOver(page, 1000)).toBeLessThanOrEqual(5)
  })

  test('no rAF scheduling while the scene is out of the viewport, and scrolling back renders the top frame', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await spyOnRaf(page)
    await openScene(page)
    const initial = await settledFrame(page)
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
    await page.waitForTimeout(800)
    expect(await rafOver(page, 1000)).toBeLessThanOrEqual(5)
    await scrollSceneTo(page, 0)
    await expectBeat(page, 0, BEAT_TEXT[0])
    await expectTopFrame(page, initial)
  })
})

test.describe('fast scroll', () => {
  test.use({ reducedMotion: 'no-preference' })

  test('after a burst of programmatic scrolls (bottom, top, bottom, top, mid, top) the final frame matches the top position', async ({ page }, info) => {
    await openScene(page)
    const initial = await settledFrame(page)
    // v1.0.0: the WebCodecs frame bank is disabled (A-1); the scene is always the currentTime path.
    expect(initial.path).toBe('fallback')

    await scrollSceneTo(page, 1)
    await expect.poll(() => beatOpacity(page, 2)).toBe(1)
    const bottom = await settledFrame(page)
    // The observable really moves with the scroll (otherwise "equals the top state" would be vacuous).
    if (bottom.path === 'bank') expect(bottom.hash).not.toBe(initial.hash)
    else expect(bottom.time).toBeGreaterThan(initial.time + 0.5)

    const started = Date.now()
    await page.evaluate(async () => {
      const scene = document.getElementById('top') as HTMLElement
      const span = scene.offsetHeight - window.innerHeight
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
      for (const target of [span, 0, span, 0, span * 0.5, 0]) {
        window.scrollTo({ top: target, behavior: 'instant' })
        await frame()
      }
    })
    // The burst is short by construction (six jumps, one frame each); wall-clock is driver latency, so it is recorded only.
    console.log(`[${test.info().project.name}] fast-scroll burst took ${Date.now() - started} ms`)

    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
    await expectBeat(page, 0, BEAT_TEXT[0])
    expect(await navIsLight(page)).toBe(false)
    // Engines on the currentTime path seek asynchronously (WebKit needs ~1 s after a burst): poll, never a fixed sleep.
    await expectTopFrame(page, initial)
    const final = await settledFrame(page)
    expect(final.path).toBe(initial.path)
    record(info, `frame path: ${final.path}`)
  })

  test('mouse wheel with large deltas down, then up, ends in the matching state', async ({ page }) => {
    await openScene(page)
    await page.mouse.move(200, 300)
    const initial = await settledFrame(page)
    const started = Date.now()
    for (let i = 0; i < 6; i++) await wheel(page, 4000)
    for (let i = 0; i < 8; i++) await wheel(page, -4000)
    console.log(`[${test.info().project.name}] wheel burst took ${Date.now() - started} ms`)
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 15_000 }).toBe(0)
    await expectBeat(page, 0, BEAT_TEXT[0])
    expect(await navIsLight(page)).toBe(false)
    await expectTopFrame(page, initial)
  })
})

test.describe('resize and rotation', () => {
  test('desktop -> mobile -> desktop keeps the layout, the active beat and the scene responsive', async ({ page }) => {
    await openScene(page)
    const original = page.viewportSize()!
    const sizes = [{ width: 390, height: 844 }, original, { width: 1280, height: 800 }]
    for (const size of sizes) {
      await scrollSceneTo(page, 0.45)
      await expectBeat(page, 1, BEAT_TEXT[1])
      await page.setViewportSize(size)
      await page.waitForTimeout(300)
      expect(await noHorizontalOverflow(page), `no horizontal overflow at ${size.width}x${size.height}`).toBe(true)
      // The span is re-measured on resize: the same scroll fraction still maps to the same beat.
      await expectNavThreshold(page)
      await scrollSceneTo(page, 0.45)
      await expectBeat(page, 1, BEAT_TEXT[1])
      await scrollSceneTo(page, 0.8)
      await expectBeat(page, 2, BEAT_TEXT[2])
      expect(await navIsLight(page)).toBe(true)
      await scrollSceneTo(page, 0)
      await expectBeat(page, 0, BEAT_TEXT[0])
      expect(await navIsLight(page)).toBe(false)
    }
  })

  test('mobile rotation portrait -> landscape -> portrait', async ({ page }, info) => {
    test.skip(!isMobileProject(info.project.name), 'rotation only applies to the mobile projects')
    await openScene(page)
    for (const size of [{ width: 844, height: 390 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size)
      await page.evaluate(() => window.dispatchEvent(new Event('orientationchange')))
      await page.waitForTimeout(300)
      expect(await noHorizontalOverflow(page), `no horizontal overflow at ${size.width}x${size.height}`).toBe(true)
      await expectNavThreshold(page)
      await scrollSceneTo(page, 0.45)
      await expectBeat(page, 1, BEAT_TEXT[1])
      await scrollSceneTo(page, 0.8)
      await expectBeat(page, 2, BEAT_TEXT[2])
      await scrollSceneTo(page, 0)
      await expectBeat(page, 0, BEAT_TEXT[0])
    }
  })
})

test.describe('background tab', () => {
  test.use({ reducedMotion: 'no-preference' })

  test('stubbed hidden state: rAF activity is measured and the scene stays correct on return', async ({ page }, info) => {
    await spyOnRaf(page)
    await openScene(page)
    await scrollSceneTo(page, 0.45)
    await expectBeat(page, 1, BEAT_TEXT[1])
    const visible = await rafOver(page, 1000)

    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    const hidden = await rafOver(page, 1000)
    await page.evaluate(() => {
      Reflect.deleteProperty(document, 'hidden')
      Reflect.deleteProperty(document, 'visibilityState')
      document.dispatchEvent(new Event('visibilitychange'))
    })
    // The loop is on demand: resuming is measured from the scroll that wakes it.
    const beforeResume = await rafCount(page)
    await scrollSceneTo(page, 0.8)
    await expectBeat(page, 2, BEAT_TEXT[2])
    await page.waitForTimeout(700)
    const resumed = (await rafCount(page)) - beforeResume
    record(info, `rAF/s visible=${visible} stubbed-hidden=${hidden} resumed=${resumed}`)
    expect(resumed).toBeGreaterThan(0)
    // The loop stops while hidden: asserted in the next test (A-2).
  })

  test('no rAF scheduling while the document is hidden (stubbed), and it resumes once visible', async ({ page }) => {
    await spyOnRaf(page)
    await openScene(page)
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await page.waitForTimeout(300)
    expect(await rafOver(page, 1000)).toBeLessThanOrEqual(5)
    // Scrolling while hidden must not restart the loop either.
    await scrollSceneTo(page, 0.45)
    await page.waitForTimeout(300)
    expect(await rafOver(page, 500)).toBeLessThanOrEqual(5)
    await page.evaluate(() => {
      Reflect.deleteProperty(document, 'hidden')
      Reflect.deleteProperty(document, 'visibilityState')
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expectBeat(page, 1, BEAT_TEXT[1])
    const resumed = await frameState(page)
    await scrollSceneTo(page, 0.8)
    await expectBeat(page, 2, BEAT_TEXT[2])
    await expect.poll(async () => (await frameState(page)).time, { timeout: 15_000 }).toBeGreaterThan(resumed.time + 0.2)
  })

  test('real hidden tab (second page brought to front): no rAF while hidden, resumes when visible', async ({ page, context, browserName }, info) => {
    test.skip(browserName !== 'chromium', 'bringToFront only changes document.visibilityState reliably in Chromium')
    await spyOnRaf(page)
    await openScene(page)
    await scrollSceneTo(page, 0.45)
    await expectBeat(page, 1, BEAT_TEXT[1])
    const visible = await rafOver(page, 1000)

    const other = await context.newPage()
    await other.goto('about:blank')
    await other.bringToFront()
    await page.waitForTimeout(500)
    const state = await page.evaluate(() => ({ hidden: document.hidden, visibility: document.visibilityState }))
    const hiddenRaf = await rafOver(page, 1000)

    await page.bringToFront()
    await other.close()
    await expect.poll(() => page.evaluate(() => document.visibilityState)).toBe('visible')
    // The loop is on demand: resuming is measured from the scroll that wakes it.
    const beforeResume = await rafCount(page)
    await scrollSceneTo(page, 0.8)
    await expectBeat(page, 2, BEAT_TEXT[2])
    await page.waitForTimeout(700)
    const resumed = (await rafCount(page)) - beforeResume
    record(info, `real tab switch: state=${JSON.stringify(state)} rAF/s visible=${visible} hidden=${hiddenRaf} resumed=${resumed}`)
    expect(resumed).toBeGreaterThan(0)
    // Only meaningful when the engine really reported the page as hidden.
    if (state.hidden) expect(hiddenRaf).toBeLessThanOrEqual(5)
  })
})

test.describe('CPU throttling (Chromium)', () => {
  test.use({ reducedMotion: 'no-preference' })

  for (const rate of [4, 6]) {
    test(`scroll the whole scene in 30 wheel steps at ${rate}x CPU slowdown`, async ({ page, browserName }, info) => {
      test.skip(info.project.name !== 'chromium' || browserName !== 'chromium', 'CDP CPU throttling is Chromium-only (desktop project)')
      test.setTimeout(90_000)
      await page.addInitScript(() => {
        const longTasks: number[] = []
        Reflect.set(window, '__longTasks', longTasks)
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) longTasks.push(entry.duration)
        }).observe({ type: 'longtask', buffered: true })
        const frames: number[] = []
        Reflect.set(window, '__frames', frames)
        let last = 0
        const loop = (now: number) => {
          if (Reflect.get(window, '__measure')) {
            if (last) frames.push(now - last)
            last = now
          } else last = 0
          requestAnimationFrame(loop)
        }
        requestAnimationFrame(loop)
      })
      await openScene(page)
      const cdp: CDPSession = await page.context().newCDPSession(page)
      await cdp.send('Emulation.setCPUThrottlingRate', { rate })
      try {
        await page.evaluate(() => {
          ;(Reflect.get(window, '__longTasks') as number[]).length = 0
          ;(Reflect.get(window, '__frames') as number[]).length = 0
          Reflect.set(window, '__measure', true)
        })
        const span = await sceneSpan(page)
        const started = Date.now()
        await page.mouse.move(300, 300)
        for (let i = 0; i < 30; i++) {
          await wheel(page, span / 30)
          await page.waitForTimeout(40)
        }
        await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 20_000 }).toBeGreaterThanOrEqual(span - 2)
        const elapsed = Date.now() - started
        await expect.poll(() => beatOpacity(page, 2), { timeout: 20_000 }).toBe(1)
        const result = await page.evaluate(() => {
          Reflect.set(window, '__measure', false)
          return { frames: Reflect.get(window, '__frames') as number[], longTasks: Reflect.get(window, '__longTasks') as number[] }
        })
        const sorted = [...result.frames].sort((a, b) => a - b)
        const pct = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0
        const maxLong = result.longTasks.length ? Math.max(...result.longTasks) : 0
        const summary = `CPU ${rate}x: scroll ${elapsed} ms, frames=${sorted.length}, p50=${pct(0.5).toFixed(1)} ms, p95=${pct(0.95).toFixed(1)} ms, long tasks=${result.longTasks.length}, max long task=${maxLong.toFixed(0)} ms`
        record(info, summary)
        expect(elapsed).toBeLessThan(20_000)
        expect(sorted.length).toBeGreaterThan(5)
        if (rate === 4) expect(pct(0.95)).toBeLessThan(250)
      } finally {
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
      }
    })
  }
})

test.describe('themes', () => {
  test.use({ reducedMotion: 'no-preference' })

  for (const theme of ['light', 'dark'] as const) {
    test(`scene beats are readable in ${theme} mode`, async ({ page }) => {
      await openScene(page, theme)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      for (const { fraction, index } of BEATS) {
        await scrollSceneTo(page, fraction)
        await expectBeat(page, index, BEAT_TEXT[index])
      }
    })
  }
})

test.describe('input modalities', () => {
  test.use({ reducedMotion: 'no-preference' })

  /** Records `preventDefault()` calls on the events that would constitute scroll-jacking. */
  async function spyOnPreventDefault(page: Page) {
    await page.addInitScript(() => {
      const calls: string[] = []
      Reflect.set(window, '__prevented', calls)
      const native = Event.prototype.preventDefault
      Event.prototype.preventDefault = function (this: Event) {
        const key = this instanceof KeyboardEvent ? `:${this.key}` : ''
        calls.push(`${this.type}${key}`)
        return native.call(this)
      }
    })
  }
  const prevented = (page: Page) => page.evaluate(() => Reflect.get(window, '__prevented') as string[])
  const SCROLL_EVENTS = /^(wheel|touchmove|touchstart|touchend|scroll|mousewheel|keydown:(PageDown|PageUp| |ArrowDown|ArrowUp|End|Home))$/

  test('mouse wheel and touchpad-like small continuous deltas scroll natively and are never prevented', async ({ page }) => {
    await spyOnPreventDefault(page)
    await openScene(page)
    await page.mouse.move(300, 300)

    for (let i = 0; i < 6; i++) await wheel(page, 100) // notch-like
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300)
    const afterNotches = await page.evaluate(() => window.scrollY)

    for (let i = 0; i < 60; i++) {
      await wheel(page, 6) // touchpad-like
      await page.waitForTimeout(8)
    }
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(afterNotches + 150)
    await scrollSceneTo(page, 0.45)
    await expectBeat(page, 1, BEAT_TEXT[1])
    expect((await prevented(page)).filter((type) => SCROLL_EVENTS.test(type))).toEqual([])
  })

  test('keyboard scrolls the scene (PageDown, Space, ArrowDown, End, Home) without trapping focus', async ({ page }) => {
    await spyOnPreventDefault(page)
    await openScene(page)
    const y = () => page.evaluate(() => window.scrollY)
    await page.locator('body').click({ position: { x: 5, y: 400 } })

    // Keyboard scrolling is animated by the engine: let each press finish before the next baseline.
    const idle = async () => {
      let last = -1
      await expect.poll(async () => {
        const now = await y()
        const stable = now === last
        last = now
        return stable
      }).toBe(true)
    }
    for (const key of ['PageDown', 'Space', 'ArrowDown']) {
      await idle()
      const before = await y()
      await page.keyboard.press(key)
      await expect.poll(y, { message: `${key} scrolls` }).toBeGreaterThan(before)
    }
    await page.keyboard.press('End')
    await expect.poll(async () => (await y()) + (await page.evaluate(() => window.innerHeight))).toBeGreaterThanOrEqual(
      await page.evaluate(() => document.documentElement.scrollHeight - 2),
    )
    await page.keyboard.press('Home')
    await expect.poll(y).toBe(0)
    await expectBeat(page, 0, BEAT_TEXT[0])

    // Focus can still leave the scene: Tab reaches an interactive control.
    await idle()
    await expect
      .poll(async () => {
        await page.keyboard.press('Tab')
        return page.evaluate(() => document.activeElement !== document.body)
      })
      .toBe(true)
    expect((await prevented(page)).filter((type) => SCROLL_EVENTS.test(type))).toEqual([])
  })

  test('touch swipe scrolls the scene on mobile projects', async ({ page, browserName }, info) => {
    test.skip(!isMobileProject(info.project.name), 'touch swipes only apply to the mobile projects')
    await spyOnPreventDefault(page)
    await openScene(page)
    const before = await page.evaluate(() => window.scrollY)
    if (browserName === 'chromium') {
      // Real touch events through CDP (Input.synthesizeScrollGesture is a no-op in headless mobile emulation).
      const cdp = await page.context().newCDPSession(page)
      const points = (y: number) => [{ x: 200, y }]
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(700) })
      for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(700 - i * 40) })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      record(info, 'touch swipe via CDP Input.dispatchTouchEvent')
    } else {
      // Playwright has no touch-swipe primitive for WebKit: native scrolling by scrollBy is the fallback (a limit).
      for (let i = 0; i < 4; i++) await wheel(page, 400)
      record(info, 'touch swipe not synthesizable in WebKit: window.scrollBy fallback')
    }
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before + 200)
    await scrollSceneTo(page, 0.8)
    await expectBeat(page, 2, BEAT_TEXT[2])
    expect((await prevented(page)).filter((type) => SCROLL_EVENTS.test(type))).toEqual([])
  })
})

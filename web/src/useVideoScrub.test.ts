import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FRAME_BANK_ENABLED, shouldStartFrameBank } from './useVideoScrub'

describe('v1.0.0 frame bank disablement (A-1)', () => {
  it('keeps the WebCodecs frame bank disabled', () => {
    expect(FRAME_BANK_ENABLED).toBe(false)
  })

  it('never starts the bank, even with motion allowed and VideoDecoder available', () => {
    expect(shouldStartFrameBank(false, true)).toBe(false)
    expect(shouldStartFrameBank(true, true)).toBe(false)
    expect(shouldStartFrameBank(false, false)).toBe(false)
  })

  it('does not bundle mp4box statically (only a dynamic import behind the flag)', () => {
    const source = readFileSync(new URL('./useVideoScrub.ts', import.meta.url), 'utf8')
    expect(source).not.toMatch(/^import\s+MP4Box\b/m)
    expect(source).not.toMatch(/^import\s+(?!type\b)[^\n]*from 'mp4box'/m)
    expect(source).toMatch(/await import\('mp4box'\)/)
  })

  it('startBank is guarded by shouldStartFrameBank, so the video is fetched only by the <video> element', () => {
    const source = readFileSync(new URL('./useVideoScrub.ts', import.meta.url), 'utf8')
    const guard = source.indexOf('shouldStartFrameBank(reducedMotion.matches')
    const fetchCall = source.indexOf('await fetch(videoSrc')
    expect(guard).toBeGreaterThan(-1)
    expect(fetchCall).toBeGreaterThan(guard)
  })
})

describe('on-demand frame loop (A-2)', () => {
  const source = readFileSync(new URL('./useVideoScrub.ts', import.meta.url), 'utf8')

  it('does not keep a permanent requestAnimationFrame loop inside the hook', () => {
    expect(source).not.toMatch(/rafId\s*=\s*requestAnimationFrame/)
    expect(source).toMatch(/createFrameLoop\(/)
  })

  it('wakes on scroll, resize, seeked, visibility and intersection, and stops while hidden', () => {
    expect(source).toMatch(/addEventListener\('scroll', wake/)
    expect(source).toMatch(/addEventListener\('resize', onResize/)
    expect(source).toMatch(/addEventListener\('seeked', wake/)
    expect(source).toMatch(/addEventListener\('visibilitychange', onVisibility/)
    expect(source).toMatch(/canRun: \(\) => !document\.hidden/)
    expect(source).toMatch(/loop\.dispose\(\)/)
  })
})

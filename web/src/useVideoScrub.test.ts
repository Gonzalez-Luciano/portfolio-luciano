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

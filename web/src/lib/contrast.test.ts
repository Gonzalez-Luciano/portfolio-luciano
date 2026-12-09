import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrastRatio, hexToRgb, triplet, type Rgb } from '@/lib/contrast'

/**
 * Gates the design-token contrast against the REAL sources (src/index.css, tailwind.config.js,
 * ScrollScene.tsx). This covers token pairs only: text drawn over the scene video/canvas/SVG is not
 * evaluated pixel by pixel here or by axe (see docs/testing/V1_ACCESSIBILITY.md).
 */
const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
const tailwind = readFileSync(new URL('../../tailwind.config.js', import.meta.url), 'utf8')
const scene = readFileSync(new URL('../components/ScrollScene.tsx', import.meta.url), 'utf8')

function block(selector: string): string {
  const start = css.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`${selector} block not found`)
  return css.slice(start, css.indexOf('}', start))
}
function themeTokens(selector: string): Record<string, Rgb> {
  const out: Record<string, Rgb> = {}
  for (const m of block(selector).matchAll(/--color-([a-z-]+):\s*([\d\s]+);/g)) out[m[1]!] = triplet(m[2]!)
  return out
}
function sceneToken(name: string): Rgb {
  const m = new RegExp(`${name}: *'(#[0-9A-Fa-f]{6})'`).exec(tailwind)
  if (!m) throw new Error(`scene.${name} not found`)
  return hexToRgb(m[1]!)
}
const sceneLightBase = hexToRgb(/bg-\[(#[0-9A-Fa-f]{6})\]/.exec(scene)![1]!)

describe('contrast helper', () => {
  it('matches known WCAG values', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5)
    expect(contrastRatio([255, 255, 255], [255, 255, 255])).toBeCloseTo(1, 5)
  })
})

describe('theme tokens (normal text needs >= 4.5:1)', () => {
  for (const [name, selector] of [['light', ':root'], ['dark', "[data-theme='dark']"]] as const) {
    const t = themeTokens(selector)
    for (const fg of ['text', 'text-muted', 'accent']) {
      for (const bg of ['canvas', 'surface']) {
        it(`${name}: ${fg} on ${bg}`, () => {
          expect(contrastRatio(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(4.5)
        })
      }
    }
    // Borders are UI component boundaries (WCAG 1.4.11), 3:1.
    it(`${name}: border on surface (UI, >= 3:1)`, () => {
      expect(contrastRatio(t['border']!, t['surface']!)).toBeGreaterThanOrEqual(3)
    })
  }

  it('code values equal the documented palette', () => {
    const light = themeTokens(':root')
    const dark = themeTokens("[data-theme='dark']")
    expect(light['canvas']).toEqual(hexToRgb('#F5EFE6'))
    expect(light['text']).toEqual(hexToRgb('#2D251B'))
    expect(light['accent']).toEqual(hexToRgb('#9A4E2A'))
    expect(dark['canvas']).toEqual(hexToRgb('#1A1411'))
    expect(dark['text']).toEqual(hexToRgb('#F3E9DD'))
    expect(dark['accent']).toEqual(hexToRgb('#E08E5E'))
  })
})

describe('scene tokens (theme independent, normal text >= 4.5:1)', () => {
  const dark = sceneToken('veil')
  it.each(['ink', 'accent', 'muted'] as const)('scene-%s on the light scene base', (fg) => {
    expect(contrastRatio(sceneToken(fg), sceneLightBase)).toBeGreaterThanOrEqual(4.5)
  })
  it.each(['light', 'glow'] as const)('scene-%s on the dark veil', (fg) => {
    expect(contrastRatio(sceneToken(fg), dark)).toBeGreaterThanOrEqual(4.5)
  })
})

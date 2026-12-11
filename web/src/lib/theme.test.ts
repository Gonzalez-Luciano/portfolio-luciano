import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { THEME_STORAGE_KEY, nextTheme, resolveTheme } from '@/lib/theme'

describe('resolveTheme', () => {
  it('uses a valid stored choice over the system preference', () => {
    expect(resolveTheme('dark', false)).toBe('dark')
    expect(resolveTheme('light', true)).toBe('light')
  })

  it('falls back to the system preference for a missing or invalid choice', () => {
    expect(resolveTheme(null, true)).toBe('dark')
    expect(resolveTheme(null, false)).toBe('light')
    expect(resolveTheme('sepia', true)).toBe('dark')
  })

  it('toggles between the two themes', () => {
    expect(nextTheme('light')).toBe('dark')
    expect(nextTheme('dark')).toBe('light')
  })
})

describe('index.html pre-paint script', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
  const script = readFileSync(new URL('../../public/theme-init.js', import.meta.url), 'utf8')

  it('loads a same-origin, synchronous theme script before the app', () => {
    expect(html).toContain('<script src="/theme-init.js"></script>')
    expect(html.indexOf('/theme-init.js')).toBeLessThan(html.indexOf('/src/main.tsx'))
    expect(html).not.toMatch(/<script(?![^>]*src=)[^>]*>/)
  })

  it('sets data-theme with the same storage key', () => {
    expect(script).toContain(`'${THEME_STORAGE_KEY}'`)
    expect(script).toContain("setAttribute('data-theme'")
  })

  it('requests no external font stylesheet', () => {
    const stylesheets = html.match(/<link[^>]+stylesheet[^>]*>/g) ?? []
    expect(stylesheets.filter((tag) => !tag.includes('href="/noscript.css"'))).toEqual([])
  })
})

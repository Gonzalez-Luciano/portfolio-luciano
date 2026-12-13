import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('../public/theme-init.js', import.meta.url), 'utf8')

// Evaluates the real pre-paint script against a stubbed window/document.
const run = (options: { stored?: string | null; dark?: boolean; storageThrows?: boolean; matchMediaThrows?: boolean }) => {
  const attributes: Record<string, string> = {}
  const win = {
    matchMedia: () => {
      if (options.matchMediaThrows) throw new Error('unsupported')
      return { matches: options.dark ?? false }
    },
    localStorage: {
      getItem: (key: string) => {
        if (options.storageThrows) throw new Error('blocked')
        return key === 'portfolio-theme' ? (options.stored ?? null) : null
      },
    },
  }
  const doc = { documentElement: { setAttribute: (name: string, value: string) => { attributes[name] = value } } }
  new Function('window', 'document', source)(win, doc)
  return attributes['data-theme']
}

describe('theme-init.js (pre-paint theme, no flash)', () => {
  it('uses the stored theme over the system preference', () => {
    expect(run({ stored: 'light', dark: true })).toBe('light')
    expect(run({ stored: 'dark', dark: false })).toBe('dark')
  })

  it('falls back to prefers-color-scheme when nothing valid is stored', () => {
    expect(run({ dark: true })).toBe('dark')
    expect(run({ dark: false })).toBe('light')
    expect(run({ stored: 'sepia', dark: true })).toBe('dark')
  })

  it('still sets a theme when storage or matchMedia are unavailable', () => {
    expect(run({ storageThrows: true, dark: true })).toBe('dark')
    expect(run({ matchMediaThrows: true, stored: 'dark' })).toBe('dark')
    expect(run({ storageThrows: true, matchMediaThrows: true })).toBe('light')
  })
})

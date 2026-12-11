import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createAnalyticsBootstrap,
  loadRuntimeConfig,
  parseRuntimeConfig,
  trackerAttributes,
  type RuntimeConfig,
} from '@/lib/analytics'

const validConfig: RuntimeConfig = {
  umami: {
    trackerUrl: 'https://analytics.example.test/script.js',
    websiteId: '11111111-1111-4111-8111-111111111111',
  },
}

describe('runtime analytics configuration', () => {
  it('accepts the complete public schema and ignores unknown properties', () => {
    expect(
      parseRuntimeConfig({
        umami: {
          ...validConfig.umami,
          ignored: true,
        },
      }),
    ).toEqual(validConfig)
  })

  it.each([
    { umami: { trackerUrl: 'javascript:alert(1)', websiteId: validConfig.umami.websiteId } },
    { umami: { trackerUrl: 'https://user:pass@analytics.example.test/script.js', websiteId: validConfig.umami.websiteId } },
    { umami: { trackerUrl: validConfig.umami.trackerUrl, websiteId: '00000000-0000-0000-0000-000000000000' } },
    { umami: { trackerUrl: validConfig.umami.trackerUrl } },
  ])('rejects invalid or partial config %#', (value) => {
    expect(parseRuntimeConfig(value)).toBeNull()
  })

  it('loads runtime config without caching or credentials', async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => validConfig })

    await expect(loadRuntimeConfig(fetcher as unknown as typeof fetch)).resolves.toEqual(validConfig)
    expect(fetcher).toHaveBeenCalledWith('/runtime-config.json', { cache: 'no-store', credentials: 'omit' })
  })

  it.each([
    () => Promise.reject(new Error('offline')),
    () => Promise.resolve({ ok: false }),
    () => Promise.resolve({ ok: true, json: () => Promise.reject(new Error('bad json')) }),
    () => Promise.resolve({ ok: true, json: async () => ({ umami: { trackerUrl: validConfig.umami.trackerUrl } }) }),
  ])('turns config retrieval failures into off %#', async (factory) => {
    await expect(loadRuntimeConfig(vi.fn(factory) as unknown as typeof fetch)).resolves.toBeNull()
  })

  it('treats the analytics-off document {} as off without any error', async () => {
    expect(parseRuntimeConfig({})).toBeNull()
    expect(parseRuntimeConfig({ umami: {} })).toBeNull()
    expect(parseRuntimeConfig({ other: { trackerUrl: validConfig.umami.trackerUrl } })).toBeNull()
    expect(parseRuntimeConfig(null)).toBeNull()
    expect(parseRuntimeConfig([])).toBeNull()

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const fetcher = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })
    await expect(loadRuntimeConfig(fetcher as unknown as typeof fetch)).resolves.toBeNull()
    await expect(createAnalyticsBootstrap({ loadConfig: () => loadRuntimeConfig(fetcher as unknown as typeof fetch), mountTracker: vi.fn() })()).resolves.toBe('off')
    expect(consoleError).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })

  it('uses the exact privacy-preserving tracker attributes', () => {
    expect(trackerAttributes(validConfig.umami)).toEqual({
      'data-website-id': validConfig.umami.websiteId,
      'data-domains': 'lucianogonzalez.dev',
      'data-do-not-track': 'true',
      'data-exclude-search': 'true',
      'data-exclude-hash': 'true',
    })
  })

  it('shares one initialization and never retries after a tracker failure', async () => {
    let resolveConfig: ((value: RuntimeConfig | null) => void) | undefined
    const loadConfig = vi.fn(
      () =>
        new Promise<RuntimeConfig | null>((resolve) => {
          resolveConfig = resolve
        }),
    )
    const mountTracker = vi.fn().mockRejectedValue(new Error('tracker unavailable'))
    const bootstrap = createAnalyticsBootstrap({ loadConfig, mountTracker })

    const first = bootstrap()
    const second = bootstrap()
    expect(first).toBe(second)
    expect(loadConfig).toHaveBeenCalledOnce()

    resolveConfig?.(validConfig)
    await expect(first).resolves.toBe('off')
    await expect(bootstrap()).resolves.toBe('off')
    expect(mountTracker).toHaveBeenCalledOnce()
  })
})

type FakeScript = {
  tag: string
  async: boolean
  defer: boolean
  src: string
  attrs: Map<string, string>
  listeners: Map<string, () => void>
  removed: boolean
  setAttribute: (name: string, value: string) => void
  addEventListener: (type: string, listener: () => void) => void
  remove: () => void
}

function stubBrowser(configBody: unknown) {
  const head: FakeScript[] = []
  const created: FakeScript[] = []
  const fakeDocument = {
    head: {
      querySelector: (selector: string) =>
        head.find((script) => selector === `script[data-portfolio-analytics="umami"]` && script.attrs.get('data-portfolio-analytics') === 'umami') ?? null,
      append: (script: FakeScript) => head.push(script),
    },
    createElement: (tag: string): FakeScript => {
      const script: FakeScript = {
        tag,
        async: false,
        defer: false,
        src: '',
        attrs: new Map(),
        listeners: new Map(),
        removed: false,
        setAttribute: (name, value) => void script.attrs.set(name, value),
        addEventListener: (type, listener) => void script.listeners.set(type, listener),
        remove: () => {
          script.removed = true
          const index = head.indexOf(script)
          if (index >= 0) head.splice(index, 1)
        },
      }
      created.push(script)
      return script
    },
  }
  vi.stubGlobal('document', fakeDocument)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => configBody }))
  return { head, created }
}

async function freshBootstrap() {
  vi.resetModules()
  return (await import('@/lib/analytics')).bootstrapAnalytics
}

describe('tracker script mounting', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('injects one tracker script with exactly the contract attributes and runs once', async () => {
    const { head, created } = stubBrowser(validConfig)
    const bootstrap = await freshBootstrap()

    const first = bootstrap()
    const second = bootstrap()
    expect(second).toBe(first)
    await vi.waitFor(() => expect(created).toHaveLength(1))
    created[0]?.listeners.get('load')?.()
    await expect(first).resolves.toBe('enabled')
    await expect(bootstrap()).resolves.toBe('enabled')

    expect(head).toHaveLength(1)
    const script = head[0]!
    expect(script.src).toBe(validConfig.umami.trackerUrl)
    expect(script.async).toBe(true)
    expect(script.defer).toBe(true)
    expect(Object.fromEntries(script.attrs)).toEqual({
      'data-portfolio-analytics': 'umami',
      ...trackerAttributes(validConfig.umami),
    })
    expect([...script.attrs.keys()].some((name) => name.startsWith('data-umami-event'))).toBe(false)
  })

  it('goes off and removes the script when the tracker fails to load', async () => {
    const { head, created } = stubBrowser(validConfig)
    const bootstrap = await freshBootstrap()

    const status = bootstrap()
    await vi.waitFor(() => expect(created).toHaveLength(1))
    created[0]?.listeners.get('error')?.()

    await expect(status).resolves.toBe('off')
    expect(created[0]?.removed).toBe(true)
    expect(head).toHaveLength(0)
  })

  it.each([{}, { umami: { trackerUrl: 'javascript:alert(1)', websiteId: validConfig.umami.websiteId } }])(
    'adds no analytics script when analytics is off %#',
    async (body) => {
      const { head, created } = stubBrowser(body)
      const bootstrap = await freshBootstrap()

      await expect(bootstrap()).resolves.toBe('off')
      expect(created).toHaveLength(0)
      expect(head).toHaveLength(0)
    },
  )
})

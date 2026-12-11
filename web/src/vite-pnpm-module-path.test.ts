import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Connect, ViteDevServer } from 'vite'
import { isVitePnpmModuleFile, runtimeConfigContractPlugin } from '../vite/runtime-config-plugin'

const temporaryRoots: string[] = []

const fixtureRoot = () => {
  const root = mkdtempSync(join(tmpdir(), 'portfolio-vite-pnpm-'))
  temporaryRoots.push(root)
  return root
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { force: true, recursive: true })
})

describe('isVitePnpmModuleFile', () => {
  it('allows only regular pnpm module files inside the project node_modules root', () => {
    const root = fixtureRoot()
    const packageRoot = join(root, 'node_modules', '.pnpm', 'package@1.0.0', 'node_modules', 'package')
    const moduleFile = join(packageRoot, 'module.js')
    const outsideFile = join(root, 'private-module.js')

    mkdirSync(packageRoot, { recursive: true })
    writeFileSync(moduleFile, 'export {}')
    writeFileSync(outsideFile, 'private')

    expect(isVitePnpmModuleFile('/node_modules/.pnpm/package@1.0.0/node_modules/package/module.js', root)).toBe(true)
    expect(isVitePnpmModuleFile('/node_modules/.pnpm/package@1.0.0/node_modules/package/missing.js', root)).toBe(false)
    expect(isVitePnpmModuleFile('/node_modules/.pnpm/package@1.0.0/node_modules/package', root)).toBe(false)
    expect(isVitePnpmModuleFile('/node_modules/.pnpm/%2e%2e/%2e%2e/private-module.js', root)).toBe(false)
  })
})

describe('runtimeConfigContractPlugin (dev server)', () => {
  const run = (publicDir: string) => {
    const middlewares: Connect.NextHandleFunction[] = []
    const plugin = runtimeConfigContractPlugin()
    const configureServer = plugin.configureServer as (server: ViteDevServer) => void
    configureServer({ config: { publicDir }, middlewares: { use: (handler: Connect.NextHandleFunction) => middlewares.push(handler) } } as unknown as ViteDevServer)

    const headers: Record<string, string> = {}
    let body: string | undefined
    let nextCalled = false
    const response = {
      statusCode: 0,
      setHeader: (name: string, value: string) => void (headers[name.toLowerCase()] = value),
      end: (chunk?: string) => void (body = chunk),
    }
    middlewares[0]({ url: '/runtime-config.json', method: 'GET' } as never, response as never, () => void (nextCalled = true))

    return { headers, body, nextCalled, status: response.statusCode }
  }

  it('answers 200 {} with no-store when analytics is off (no public file), never a 404', () => {
    const result = run(fixtureRoot())

    expect(result.status).toBe(200)
    expect(result.body?.trim()).toBe('{}')
    expect(result.headers['content-type']).toBe('application/json')
    expect(result.headers['cache-control']).toBe('no-store')
    expect(result.headers['x-robots-tag']).toBe('noindex, nofollow')
    expect(result.nextCalled).toBe(false)
  })

  it('defers to the static public file when it exists, keeping no-store', () => {
    const root = fixtureRoot()
    writeFileSync(join(root, 'runtime-config.json'), '{"umami":{}}')
    const result = run(root)

    expect(result.nextCalled).toBe(true)
    expect(result.headers['cache-control']).toBe('no-store')
  })
})

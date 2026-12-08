import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readJpegInfo } from '../scripts/lib/jpeg.mjs'
import { collectShellAssetPaths, findMissingAssets } from '../scripts/lib/shell-assets.mjs'

const root = resolve(__dirname, '../..')

describe('readJpegInfo', () => {
  it('reads the committed social card', () => {
    const buffer = readFileSync(resolve(root, 'web/public/social/luciano-gonzalez-social.jpg'))
    expect(readJpegInfo(buffer)).toEqual({ width: 1200, height: 630, hasExif: false })
  })

  it('reads the source portrait dimensions', () => {
    const buffer = readFileSync(resolve(root, 'docs/design/social/portrait-source.jpg'))
    expect(readJpegInfo(buffer)).toMatchObject({ width: 1254, height: 1254 })
  })
})

describe('shell asset references', () => {
  const poster = '/media/scroll/ink-tree-network-v4-poster.webp'

  it('collects noscript assets and ignores document routes', () => {
    const html = `<link rel="alternate" href="/"><link rel="alternate" href="/en">
      <noscript><img src="${poster}" alt="" /></noscript>`
    expect(collectShellAssetPaths(html)).toEqual([poster])
  })

  it('maps absolute site meta values to paths and skips external URLs', () => {
    const html = `<meta property="og:image" content="https://lucianogonzalez.dev/social/a.jpg">
      <meta property="og:url" content="https://lucianogonzalez.dev/en">
      <a href="https://example.com/x"></a><a href="//cdn.example/x"></a>
      <script type="module" src="/assets/index-abc.js"></script>`
    expect(collectShellAssetPaths(html)).toEqual(['/social/a.jpg', '/assets/index-abc.js'])
  })

  it('flags a reference to an asset that does not exist', () => {
    const broken = '<noscript><img src="/media/scroll/ink-tree-network-v3-poster.webp" alt=""></noscript>'
    const existing = new Set([poster])
    expect(findMissingAssets(broken, (path) => existing.has(path))).toEqual([
      '/media/scroll/ink-tree-network-v3-poster.webp',
    ])
  })
})

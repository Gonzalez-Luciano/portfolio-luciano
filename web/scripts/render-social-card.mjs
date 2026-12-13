// Renders docs/design/social/card.html to a 1200x630 JPEG with Playwright Chromium.
// Manual developer tool: node scripts/render-social-card.mjs [--source <path>] [--out <path>]
import { chromium } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readJpegInfo } from './lib/jpeg.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] ? resolve(args[i + 1]) : fallback
}
const source = opt('--source', resolve(here, '../../docs/design/social/portrait-source.jpg'))
const out = opt('--out', resolve(here, '../public/social/luciano-gonzalez-social.jpg'))
const template = resolve(here, '../../docs/design/social/card.html')
const QUALITY = 88

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })
  await page.goto(pathToFileURL(template).href)
  await page.evaluate(async (src) => {
    const img = document.getElementById('photo')
    img.src = src
    await img.decode()
  }, pathToFileURL(source).href)
  await page.evaluate(() => document.fonts.ready)
  const buf = await page.screenshot({ type: 'jpeg', quality: QUALITY, fullPage: false })
  const { width, height, hasExif } = readJpegInfo(buf)
  if (hasExif) throw new Error('APP1/EXIF segment present')
  if (width !== 1200 || height !== 630) throw new Error(`unexpected size ${width}x${height}`)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, buf)
  console.log(`wrote ${out} ${width}x${height} ${buf.length} bytes (quality ${QUALITY})`)
} catch (err) {
  console.error(err.message)
  process.exitCode = 1
} finally {
  await browser.close()
}

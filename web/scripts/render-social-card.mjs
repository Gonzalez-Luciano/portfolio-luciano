// Renders docs/design/social/card.html to a 1200x630 JPEG with Playwright Chromium.
// Manual developer tool: node scripts/render-social-card.mjs [--source <path>] [--out <path>]
import { chromium } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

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

function inspectJpeg(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('not a JPEG')
  let i = 2
  let size = null
  while (i < buf.length) {
    if (buf[i] !== 0xff) throw new Error('bad JPEG marker stream')
    const marker = buf[i + 1]
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { i += 2; continue }
    if (marker === 0xd9 || marker === 0xda) break
    const len = buf.readUInt16BE(i + 2)
    if (marker === 0xe1) throw new Error('APP1/EXIF segment present')
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      size = { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) }
    }
    i += 2 + len
  }
  if (!size) throw new Error('no SOF marker found')
  return size
}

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
  const { width, height } = inspectJpeg(buf)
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

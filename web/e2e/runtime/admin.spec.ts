import { readFileSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'
import type { ConsoleMessage, Page } from '@playwright/test'
import { expect, test } from './fixtures'

/**
 * Administration flows against the real production runtime, with the disposable administrator
 * created by `infra/validation/e2e-runtime.sh`. Traces, videos and screenshots are OFF for this
 * file: the password is typed into a form and must never land in an artifact. The password is read
 * from a file outside the repository and never logged.
 */
test.use({ trace: 'off', video: 'off', screenshot: 'off' })
test.describe.configure({ mode: 'serial' })

const EMAIL = process.env.E2E_ADMIN_EMAIL ?? ''
const PASSWORD_FILE = process.env.E2E_ADMIN_PASSWORD_FILE ?? ''
const password = () => readFileSync(PASSWORD_FILE, 'utf8').trim()

/** A failed upload is a 422 and the browser logs it as a failed resource; nothing else is expected. */
const EXPECTED_UPLOAD_422 = (message: ConsoleMessage) =>
  /Failed to load resource|422|Unprocessable/i.test(message.text()) && message.location().url.includes('upload-file')

function pngBuffer(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const checksum = Buffer.alloc(4)
    checksum.writeUInt32BE(crc32(body) >>> 0)
    return Buffer.concat([length, body, checksum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8) // 8-bit RGB, no interlace
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x7a)])
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** Fills the password field; a failure is rethrown without the typed value (it could appear in an error message). */
async function typePassword(page: Page, value: string) {
  try {
    await page.locator('input[type="password"]').fill(value)
  } catch {
    throw new Error('could not fill the password field')
  }
}

async function login(page: Page) {
  await page.goto('/admin/login')
  await page.locator('input[type="email"]').fill(EMAIL)
  await typePassword(page, password())
  await page.getByRole('button', { name: /sign in/i }).click()
  await expect(page).toHaveURL(/\/admin\/?$/)
}

/** The repeater item just added: the only one still labelled "New screenshot". */
const newScreenshot = (page: Page) => page.locator('.fi-fo-repeater-item').filter({ hasText: /New screenshot/ })

/** Waits until FilePond has initialised on the new item; setting files earlier is silently ignored (flaky on Firefox). */
async function readyDropzone(page: Page) {
  await expect(newScreenshot(page).locator('.filepond--root .filepond--drop-label')).toBeVisible()
}

async function openSyntheticProject(page: Page) {
  await page.goto('/admin/projects')
  await page.getByRole('link', { name: /Synthetic Project|synthetic-project/ }).first().click()
  await expect(page).toHaveURL(/\/admin\/projects\/\d+\/edit/)
  await expect(page.getByRole('button', { name: 'Add screenshot' })).toBeVisible()
}

const publicImageUrls = async (page: Page): Promise<string[]> => {
  const response = await page.request.get('/api/v1/es/projects')
  const body = (await response.json()) as { data: { images: { url: string }[] }[] }
  return body.data.flatMap((project) => project.images.map((image) => image.url))
}

test('an unauthenticated /admin redirects to the login page', async ({ page }) => {
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/admin\/login$/)
  await expect(page.getByRole('button', { name: /sign in/i })).toBeVisible()
})

test('an invalid login shows a generic error and stays on the login page', async ({ page }) => {
  await page.goto('/admin/login')
  await page.locator('input[type="email"]').fill(EMAIL)
  await typePassword(page, 'definitely-not-the-password')
  await page.getByRole('button', { name: /sign in/i }).click()
  const error = page.locator('.fi-fo-field-wrp-error-message, [data-validation-error]').first()
  await expect(error).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/login$/)

  // The same generic message for an unknown account. A fresh page load guarantees the message
  // read below belongs to the second attempt and cannot be the first one still on screen.
  const known = await error.innerText()
  await page.goto('/admin/login')
  await expect(error).toHaveCount(0)
  await page.locator('input[type="email"]').fill('nobody@example.test')
  await typePassword(page, 'definitely-not-the-password')
  await page.getByRole('button', { name: /sign in/i }).click()
  await expect(error).toBeVisible()
  expect(await error.innerText()).toBe(known)
  expect(known).not.toMatch(/not found|no user|does not exist|unknown/i)
})

test('login works, the session cookie is Secure, HttpOnly and SameSite=Lax, and the dashboard renders', async ({ page, context }) => {
  await login(page)
  await expect(page.locator('main, .fi-main').first()).toBeVisible()
  const cookies = await context.cookies()
  const session = cookies.find((cookie) => /session$/.test(cookie.name))
  expect(session, 'a session cookie was issued').toBeDefined()
  expect(session!.secure).toBe(true)
  expect(session!.httpOnly).toBe(true)
  expect(session!.sameSite).toBe('Lax')
})

test('a gallery image uploaded through the Filament form is saved and served from /storage', async ({ page }) => {
  await login(page)
  const before = await publicImageUrls(page)
  await openSyntheticProject(page)

  await page.getByRole('button', { name: 'Add screenshot' }).click()
  await readyDropzone(page)
  const upload = page.waitForResponse((response) => response.url().includes('upload-file'))
  await newScreenshot(page).locator('input[type="file"]').setInputFiles({ name: 'e2e-shot.png', mimeType: 'image/png', buffer: pngBuffer(64, 48) })
  expect((await upload).status()).toBe(200)
  await expect(page.locator('.filepond--file-info-main', { hasText: 'e2e-shot.png' })).toBeVisible()
  await newScreenshot(page).getByLabel('Alt text (ES)').fill('Captura de prueba E2E')
  await newScreenshot(page).getByLabel('Alt text (EN)').fill('E2E test screenshot')
  await page.getByRole('button', { name: /^save changes$/i }).first().click()
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible()

  await expect.poll(async () => (await publicImageUrls(page)).length).toBe(before.length + 1)
  const added = (await publicImageUrls(page)).filter((url) => !before.includes(url))
  expect(added).toHaveLength(1)
  expect(added[0]).toContain('/storage/')
  const image = await page.request.get(added[0]!)
  expect(image.status()).toBe(200)
  expect(image.headers()['content-type']).toMatch(/^image\//)
})

test('a PHP file renamed .png is rejected on upload and nothing is stored', async ({ page, guard }) => {
  guard.allowConsole.push(EXPECTED_UPLOAD_422)
  await login(page)
  const before = await publicImageUrls(page)
  await openSyntheticProject(page)

  await page.getByRole('button', { name: 'Add screenshot' }).click()
  await readyDropzone(page)
  const upload = page.waitForResponse((response) => response.url().includes('upload-file'))
  await newScreenshot(page).locator('input[type="file"]').setInputFiles({
    name: 'evil.png',
    mimeType: 'image/png',
    buffer: Buffer.from('<?php echo "pwned"; ?>\n'),
  })
  expect((await upload).status()).toBe(422)
  // FilePond keeps the rejected entry on screen, flagged as an error; it is never attached to the form.
  await expect(page.locator('.filepond--item[data-filepond-item-state*="error"]')).toHaveCount(1)

  // Saving with the rejected entry still on screen must not add anything either.
  const saved = page.waitForResponse((response) => /\/livewire-[^/]+\/update$/.test(response.url()) && response.request().method() === 'POST')
  await page.getByRole('button', { name: /^save changes$/i }).first().click()
  await saved
  await page.waitForTimeout(1000)
  expect(await publicImageUrls(page)).toEqual(before)
})

test('logout returns to the login page and /admin redirects again', async ({ page }) => {
  await login(page)
  await page.getByRole('button', { name: /user menu/i }).click()
  await page.getByRole('button', { name: /sign out/i }).click()
  await expect(page).toHaveURL(/\/admin\/login$/)
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/admin\/login$/)
})

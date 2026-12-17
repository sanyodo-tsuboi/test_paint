import { strict as assert } from 'node:assert'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'

const directory = await mkdtemp(join(tmpdir(), 'framecut-'))
const app = await electron.launch({
  executablePath: resolve(process.argv[2]),
  args: [`--user-data-dir=${directory}`, ...process.argv.slice(3)],
  timeout: 30000,
})

try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  await page.locator('#filename:not(:empty)').waitFor()
  await page.locator('.properties [data-act=apply]').click()
  assert.equal(await page.locator('#size').textContent(), '284 × 199 px')
  const saved = join(directory, 'cropped.psd')
  await app.evaluate(({ session }, destination) => {
    // Supply the save-dialog destination on unattended runners.
    globalThis.exportResult = new Promise(resolve => {
      const timer = setTimeout(() => resolve('timeout'), 15000)
      session.defaultSession.once('will-download', (_event, item) => {
        item.setSavePath(destination)
        item.once('done', (_event, state) => {
          clearTimeout(timer)
          resolve(state)
        })
      })
    })
  }, saved)
  await page.locator('header [data-act=save]').click()
  assert.equal(await app.evaluate(() => globalThis.exportResult), 'completed')
  const bytes = await readFile(saved)
  assert.equal(bytes.toString('ascii', 0, 4), '8BPS')
  assert.equal(bytes.readUInt32BE(14), 199)
  assert.equal(bytes.readUInt32BE(18), 284)

  await page.keyboard.press('Control+z')
  assert.equal(await page.locator('#size').textContent(), '1000 × 1000 px')
  await page.locator('#file').setInputFiles(saved)
  await page.locator('#filename', { hasText: 'cropped.psd' }).waitFor()
  assert.equal(await page.locator('#size').textContent(), '284 × 199 px')
  assert.equal(await page.locator('.layer').count(), 2)
  const sample = () => page.locator('#picture').evaluate(canvas =>
    Array.from(canvas.getContext('2d').getImageData(200, 150, 1, 1).data))
  assert.deepEqual(await sample(), [153, 172, 57, 255])
  await page.locator('.layer button').first().click()
  assert.deepEqual(await sample(), [255, 255, 255, 255])
  console.log('Desktop launch, crop, PSD export, reopen and layer visibility passed.')
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
}

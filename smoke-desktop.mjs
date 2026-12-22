import { strict as assert } from 'node:assert'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'

// Two page sizes and a solid blue second page make page choice and scale observable.
function testPdf() {
  const paint = '0 0 1 rg 0 0 144 72 re f\n'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] /Resources << >> >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 144 72] /Resources << >> /Contents 5 0 R >>',
    '<< /Length ' + paint.length + ' >>\nstream\n' + paint + 'endstream',
  ]
  let pdf = '%PDF-1.4\n'
  let table = 'xref\n0 6\n0000000000 65535 f \n'
  objects.forEach((obj, i) => {
    table += String(pdf.length).padStart(10, '0') + ' 00000 n \n'
    pdf += i + 1 + ' 0 obj\n' + obj + '\nendobj\n'
  })
  return Buffer.from(
    pdf + table + 'trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n' + pdf.length + '\n%%EOF',
  )
}

const directory = await mkdtemp(join(tmpdir(), 'framecut-'))
const app = await electron.launch({
  executablePath: resolve(process.argv[2]),
  args: [`--user-data-dir=${directory}`, ...process.argv.slice(3)],
  timeout: 30000,
})

try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  const sample = (y = 100) =>
    page
      .locator('#picture')
      .evaluate((canvas, y) => Array.from(canvas.getContext('2d').getImageData(200, y, 1, 1).data), y)
  async function exportPSD(filename) {
    const saved = join(directory, filename)
    await app.evaluate(({ session }, destination) => {
      // Supply the save-dialog destination on unattended runners.
      globalThis.exportResult = new Promise((resolve) => {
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
    return saved
  }
  const start = page.locator('#start')
  await start.waitFor()
  assert.equal(await page.locator('#filename').textContent(), '')
  assert.equal(await page.locator('.layer').count(), 0)
  await page.locator('#newWidth').fill('300')
  await page.locator('#newHeight').fill('200')
  await page.locator('#create').click()
  assert.equal(await page.locator('#size').textContent(), '300 × 200 px')
  assert.deepEqual(await sample(), [255, 255, 255, 255])
  await page.keyboard.press('Control+n')
  await page.locator('#backToEditor').click()
  assert.equal(await page.locator('#size').textContent(), '300 × 200 px')
  await page.keyboard.press('Control+w')
  await start.waitFor()
  assert.equal(await page.locator('#filename').textContent(), '')

  await page.locator('#file').setInputFiles({
    name: 'test.pdf',
    mimeType: 'application/pdf',
    buffer: testPdf(),
  })
  await page.locator('#pdfPreview canvas').waitFor()
  assert.equal(await page.locator('#pdfSize').textContent(), '150 × 150 px')
  await page.locator('#nextPage').click()
  await page.locator('#pdfPpi').fill('144')
  await page.locator('#pdfConfirm').click()
  await page.locator('#filename', { hasText: 'test_p2.psd' }).waitFor()
  const checkPage = async () => {
    assert.equal(await page.locator('#size').textContent(), '288 × 144 px')
    assert.equal(await page.locator('#resolution').textContent(), '144 ppi')
    assert.equal(await page.locator('.layer').count(), 1)
    assert.deepEqual(await sample(), [0, 0, 255, 255])
  }
  await checkPage()
  const imported = await exportPSD('imported.psd')
  await page.keyboard.press('Control+w')
  await start.waitFor()
  await page.locator('#file').setInputFiles(imported)
  await page.locator('#filename', { hasText: 'imported.psd' }).waitFor()
  await checkPage()
  await page.keyboard.press('Control+w')
  await start.waitFor()
  console.log('New document, PDF page selection, resolution, pixels and PSD round trip passed.')

  await page.locator('.start-links [data-act=sample]').click()

  await page.locator('#filename:not(:empty)').waitFor()
  await page.locator('.properties [data-act=apply]').click()
  assert.equal(await page.locator('#size').textContent(), '284 × 199 px')
  const saved = await exportPSD('cropped.psd')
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
  assert.deepEqual(await sample(150), [153, 172, 57, 255])
  await page.locator('.layer button').first().click()
  assert.deepEqual(await sample(150), [255, 255, 255, 255])
  console.log('Desktop launch, crop, PSD export, reopen and layer visibility passed.')
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
}

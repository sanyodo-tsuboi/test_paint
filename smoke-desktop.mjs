import { strict as assert } from 'node:assert'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'

// Two page sizes and a solid blue second page make page choice and scale observable.
function testPdf(a4 = false) {
  const paint = '0 0 1 rg 0 0 600 850 re f\n'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] /Resources << >> >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' +
      (a4 ? '595.27559 841.88976' : '144 72') +
      '] /Resources << >> /Contents 5 0 R >>',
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

async function testEditing(page, saveAs) {
  const find = (selector) => page.locator(selector)
  const key = (name) => page.keyboard.press(name)
  const input = (name) => find('#controls [name="' + name + '"]')
  const panel = (action) => find('#adjustments [data-act="' + action + '"]').click()
  const apply = () => find('#settings [type=submit]').click()
  const toggle = async () => {
    await find('[data-menu=window]').click()
    await find('#menu [data-act=toggleAdjustments]').click()
  }
  const point = async (x, y) => {
    const box = await find('#picture').boundingBox()
    await page.mouse.click(box.x + x * box.width, box.y + y * box.height)
  }
  const drag = async (locator, dx, dy) => {
    const rect = await locator.boundingBox()
    const x = rect.x + rect.width / 2,
      y = rect.y + rect.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 4 })
    await page.mouse.up()
  }
  await find('#create').click()
  await toggle()
  assert.ok(await find('#adjustments').isHidden())
  await find('[data-tool=text]').click()
  await point(0.25, 0.25)
  await input('font').selectOption('Meiryo')
  await find('.font-tools button').first().click()
  await find('#cancel').click()
  await page.reload()
  await find('#create').click()
  assert.ok(await find('#adjustments').isHidden())
  await toggle()
  await find('[data-tool=text]').click()
  await point(0.25, 0.25)
  await find('.font-tools button').last().click()
  assert.equal(await input('font').inputValue(), 'Meiryo')
  assert.equal(await find('[name=font] option:not([hidden])').count(), 1)
  await find('#cancel').click()
  await find('[data-tool=pen]').click()
  for (const [x, y] of [
    [0.2, 0.2],
    [0.6, 0.2],
    [0.6, 0.6],
    [0.2, 0.6],
    [0.2, 0.2],
  ])
    await point(x, y)
  assert.equal(await find('.layer').count(), 2)
  await key('Control+t')
  const originalRatio =
    Number(await input('width').inputValue()) / Number(await input('height').inputValue())
  await drag(find('#transformBox [data-dir=se]'), 36, 36)
  assert.ok(+(await input('width').inputValue()) > 280)
  assert.ok(
    Math.abs(
      Number(await input('width').inputValue()) -
        Number(await input('height').inputValue()) * originalRatio,
    ) < 1,
  )
  await drag(find('#transformBox [data-dir=rotate]'), 64, 24)
  assert.ok(+(await input('angle').inputValue()) > 10)
  await drag(find('#transformBox'), 20, 20)
  await key('Enter')
  await find('#transformArea').waitFor({ state: 'detached' })
  await key('Control+t')
  assert.ok(+(await input('width').inputValue()) > 280)
  await key('Escape')
  await find('#transformArea').waitFor({ state: 'detached' })
  await panel('brightness/contrast')
  await find('#cancel').click()
  await panel('hue/saturation')
  await find('.tone-body select').selectOption({ index: 5 })
  await input('h').fill('45')
  await apply()
  await panel('levels')
  await find('.tone-body select').selectOption({ index: 1 })
  await input('outBlack').fill('60')
  await input('mid').fill('1.25')
  await apply()
  const sample = () =>
    find('#picture').evaluate((c) => Array.from(c.getContext('2d').getImageData(300, 300, 1, 1).data))
  const before = await sample()
  assert.ok(before[0] >= 60 && before[3] === 255)
  const saved = await saveAs('tone.psd')
  await find('#file').setInputFiles(saved)
  await find('#filename', { hasText: 'tone.psd' }).waitFor()
  assert.deepEqual(await sample(), before)
  await find('.layer').first().dblclick()
  await find('.tone-body select').selectOption({ index: 1 })
  assert.equal(await input('outBlack').inputValue(), '60')
  assert.equal(await input('mid').inputValue(), '1.25')
  await find('#cancel').click()
  await find('.layer').nth(1).dblclick()
  await find('.tone-body select').selectOption({ index: 5 })
  assert.equal(await input('h').inputValue(), '45')
  await find('#cancel').click()
  await key('Control+w')
  for (let i = 0; i < 4; i++) await key('Control+z')
  assert.equal(await find('.layer').count(), 1)
  await key('Control+w')
  await find('#start').waitFor()
  console.log('Preferences, path closure, direct transform and editable color adjustments passed.')
}

async function testLayerDrag(page, pixels, roundtrip) {
  const key = (k) => page.keyboard.press(k)
  const row = (path) => page.locator('.layer[data-path="' + path + '"]')
  const paths = (selector = '.layer') =>
    page.locator(selector).evaluateAll((rows) => rows.map((r) => r.dataset.path))
  const selected = () => paths('.layer.active')
  const order = async () => (await pixels())[1]
  const blue = [0, 0, 255, 255],
    red = [255, 0, 0, 255]
  async function drag(from, to, fraction, expected, cancel = false) {
    await page.locator('.sidebar').evaluate((sidebar) => (sidebar.scrollTop = sidebar.scrollHeight))
    const a = await row(from).boundingBox(),
      b = await row(to).boundingBox()
    await page.mouse.move(a.x + a.width * 0.6, a.y + a.height * 0.5)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * fraction, { steps: 6 })
    assert.equal(await page.locator('.layer-drag-badge').count(), 1)
    if (expected) assert.equal(await row(to).getAttribute('data-drop'), expected)
    else assert.equal(await page.locator('.layer[data-drop]').count(), 0)
    if (cancel) await key('Escape')
    await page.mouse.up()
    assert.equal(await page.locator('.layer-drag-badge').count(), 0)
  }
  // Each shape has different pixels in the overlap. Verify actual compositing
  // as well as the panel structure after each drag and history change.
  const initial = ['1', '1/1', '1/0', '0']
  assert.deepEqual(await paths(), initial)
  assert.deepEqual(await order(), blue)
  await drag('1', '1/0', 0.5, null)
  await drag('1/0', '1', 0.12, 'above', true)
  assert.deepEqual(await paths(), initial)
  await drag('1/0', '1', 0.12, 'above')
  assert.deepEqual(await paths(), ['2', '1', '1/0', '0'])
  assert.deepEqual(await order(), red)
  await row('1/0').click({ modifiers: ['Control'] })
  assert.deepEqual(await selected(), ['2', '1/0'])
  await page.locator('#opacity').fill('50')
  await page.locator('#opacity').press('Tab')
  for (const i of [0, 2]) assert.ok(Math.abs((await pixels())[i][3] - 128) <= 1)
  await key('Control+z')
  await key('Control+j')
  assert.deepEqual(await selected(), ['3', '1/1'])
  await key('Control+z')
  await drag('2', '1', 0.5, 'inside')
  assert.deepEqual(await selected(), ['1/1', '1/0'])
  assert.deepEqual(await order(), red)
  await key('Control+z')
  assert.deepEqual(await selected(), ['2', '1/0'])
  await row('2').click()
  await row('1/0').click({ modifiers: ['Shift'] })
  assert.deepEqual(await selected(), ['2', '1/0'])
  await key('Control+Shift+z')
  assert.deepEqual(await selected(), ['1/1', '1/0'])
  await row('1/1').click()
  await drag('1/1', '1/0', 0.8, 'below')
  assert.deepEqual(await order(), blue)
  await roundtrip('reordered.psd')
  assert.deepEqual(await paths(), initial)
  assert.deepEqual(await order(), blue)
  console.log(
    'Cross-folder selection, reordering, moving in and out of groups, undo and PSD round trip passed.',
  )
}

async function testLayers(page, saveAs, app, directory) {
  const find = (selector) => page.locator(selector)
  const key = (name) => page.keyboard.press(name)
  async function menu(name, action) {
    await find('[data-menu=' + name + ']').click()
    await find('#menu [data-act=' + action + ']').click()
  }
  await key('Control+n')
  await page.locator('#presets button', { hasText: '600 × 600' }).dblclick()
  assert.equal(await find('#size').textContent(), '600 × 600 px')
  await find('[data-tool=pen]').click()
  async function square(a, b, color) {
    await find('#color').evaluate((input, value) => (input.value = value), color)
    const box = await find('#picture').boundingBox()
    for (const [x, y] of [
      [a, a],
      [a, b],
      [b, b],
      [b, a],
      [a, a],
    ])
      await page.mouse.click(box.x + x * box.width, box.y + y * box.height)
  }
  const pixels = () =>
    find('#picture').evaluate((c) =>
      [120, 300, 480].map((p) => Array.from(c.getContext('2d').getImageData(p, p, 1, 1).data)),
    )
  const coverage = async () => (await pixels()).map((p) => Number(p[3] > 0))
  async function roundtrip(name) {
    const saved = await saveAs(name)
    await find('#file').setInputFiles(saved)
    await page.locator('#filename', { hasText: name }).waitFor()
  }
  await square(0.1, 0.6, '#ff0000')
  await square(0.4, 0.9, '#0000ff')
  await find('.layer')
    .nth(1)
    .click({ modifiers: ['Control'] })
  assert.equal(await find('.layer.active').count(), 2)
  await find('#opacity').fill('50')
  await find('#opacity').press('Tab')
  const faded = await pixels()
  for (const i of [0, 2]) assert.ok(Math.abs(faded[i][3] - 128) <= 1)
  await key('Control+z')
  await key('Control+t')
  await find('#controls [name=width]').fill('240')
  await find('#settings [type=submit]').click()
  assert.equal((await coverage())[2], 0)
  await key('Control+z')
  await key('Control+g')
  assert.equal(await find('.group-row').count(), 1)
  await roundtrip('group.psd')
  assert.equal(await find('.group-row').count(), 1)
  await testLayerDrag(page, pixels, roundtrip)
  await key('Control+Shift+g')
  assert.equal(await find('.layer.active').count(), 2)
  await key('Control+c')
  await key('Control+v')
  assert.equal(await find('.layer').count(), 5)
  await key('Control+z')
  await find('.layer').first().click()
  await find('.layer')
    .nth(1)
    .click({ modifiers: ['Shift'] })
  assert.equal(await find('.layer.active').count(), 2)
  await menu('layer', 'geometry')
  await find('[data-act=left]').click()
  assert.deepEqual(await coverage(), [1, 1, 0])
  await key('Control+z')
  for (const [op, expected] of [
    ['combine', [1, 1, 1]],
    ['subtract', [1, 0, 0]],
    ['intersect', [0, 1, 0]],
    ['exclude', [1, 0, 1]],
  ]) {
    if (!(await find('#geometryPanel').isVisible())) await menu('layer', 'geometry')
    await find('[data-act=' + op + ']').click()
    assert.equal(await find('.layer').count(), 2)
    assert.deepEqual(await coverage(), expected)
    await key('Control+z')
  }
  await key('Escape')
  await find('.layer').first().click()
  await key('Control+Alt+g')
  const clipped = [
    [255, 0, 0, 255],
    [0, 0, 255, 255],
    [0, 0, 0, 0],
  ]
  assert.deepEqual(await pixels(), clipped)
  await roundtrip('mask.psd')
  assert.deepEqual(await pixels(), clipped)
  await key('Control+e')
  assert.equal(await find('.layer').count(), 2)
  assert.deepEqual(await pixels(), clipped)
  await key('Control+z')
  console.log(
    'Preset double-click, grouping, copy, alignment, vector operations, clipping and merge passed.',
  )
  for (const ext of ['jpg', 'png', 'pdf']) {
    const saved = join(directory, 'preview.' + ext)
    await menu('file', 'export')
    await find('#exportFormat').selectOption(ext)
    await find('#exportZoom').click()
    await find('#exportWidth').fill('300')
    assert.equal(await find('#exportHeight').inputValue(), '300')
    if (ext === 'pdf') await find('#exportCompression').selectOption('jpeg')
    if (ext !== 'png') await find('#exportQuality').fill('80')
    if (ext === 'jpg') {
      await find('#exportLimit').fill('1')
      await find('#exportError:not(:empty)').waitFor()
      assert.ok(await find('#exportSubmit').isDisabled())
      await find('#exportLimit').fill('10')
    }
    await find('#exportSubmit:enabled').waitFor()
    const amount = await find('#exportBytes').getAttribute('title')
    await app.evaluate(({ session }, path) => {
      globalThis.exportResult = new Promise((resolve) => {
        const timer = setTimeout(() => resolve('timeout'), 30000)
        session.defaultSession.once('will-download', (_event, item) => {
          item.setSavePath(path)
          item.once('done', (_e, result) => {
            clearTimeout(timer)
            resolve(result)
          })
        })
      })
    }, saved)
    await find('#exportSubmit').click()
    assert.equal(await app.evaluate(() => globalThis.exportResult), 'completed')
    const bytes = await readFile(saved)
    assert.equal(bytes.length, Number(amount.replace(/\D/g, '')))
    if (ext === 'png') {
      assert.equal(bytes.readUInt32BE(0), 0x89504e47)
      assert.equal(bytes.readUInt32BE(16), 300)
    } else if (ext === 'jpg') {
      assert.equal(bytes.readUInt16BE(0), 0xffd8)
      assert.ok(bytes.length <= 10000)
    } else assert.ok(bytes.includes('/DCTDecode'))
  }
  console.log('JPG, PNG and PDF export previews match actual file sizes.')
}

const directory = await mkdtemp(join(tmpdir(), 'framecut-'))
const app = await electron.launch({
  executablePath: resolve(process.argv[2]),
  args: [`--user-data-dir=${directory}`, ...process.argv.slice(3)],
  timeout: 30000,
})

try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(45000)
  const sample = (y = 100) =>
    page
      .locator('#picture')
      .evaluate((canvas, y) => Array.from(canvas.getContext('2d').getImageData(200, y, 1, 1).data), y)
  async function saveAs(filename) {
    const saved = join(directory, filename)
    await app.evaluate(({ session, dialog }, destination) => {
      // Stub only the user's choice. The real main process must route and write the download.
      dialog.showSaveDialog = async (_window, options) => {
        globalThis.extensions = options.filters.flatMap((f) => f.extensions)
        return { filePath: destination, canceled: false }
      }
      globalThis.exportResult = new Promise((resolve) => {
        const timer = setTimeout(() => resolve('timeout'), 60000)
        session.defaultSession.once('will-download', (_event, item) => {
          if (item.getSavePath() !== destination) {
            item.cancel()
            clearTimeout(timer)
            resolve('wrong path: ' + item.getSavePath())
            return
          }
          item.once('done', (_event, state) => {
            clearTimeout(timer)
            resolve(state)
          })
        })
      })
    }, saved)
    if (filename.endsWith('.png')) {
      await page.locator('button[data-menu=file]').click()
      await page.locator('#menu [data-act=save]').click()
    } else if (filename.endsWith('.jpg')) {
      await page.keyboard.press('Control+Shift+s')
    } else await page.locator('header [data-act=save]').click()
    assert.equal(await app.evaluate(() => globalThis.exportResult), 'completed')
    assert.deepEqual(await app.evaluate(() => globalThis.extensions), ['psd', 'jpg', 'jpeg', 'png', 'pdf'])
    return saved
  }
  const start = page.locator('#start')
  await start.waitFor()
  await testEditing(page, saveAs)
  assert.equal(await page.locator('#filename').textContent(), '')
  assert.equal(await page.locator('.layer').count(), 0)
  assert.equal(await page.locator('#newWidth').inputValue(), '700')
  assert.equal(await page.locator('#newHeight').inputValue(), '700')
  assert.equal(await page.locator('.swatches input:checked').inputValue(), 'transparent')
  assert.equal(
    await page.locator('link[rel=icon]').evaluate((link) => link.href.startsWith('data:image/png')),
    true,
  )
  await page.locator('#categories button', { hasText: 'オリジナルサイズ' }).click()
  await page.locator('#presets button', { hasText: '600 × 600' }).click()
  assert.equal(await page.locator('#newWidth').inputValue(), '600')
  assert.equal(await page.locator('#newHeight').inputValue(), '600')
  await page.locator('#newWidth').fill('300')
  await page.locator('#newHeight').fill('200')
  await page.locator('#create').click()
  assert.equal(await page.locator('#size').textContent(), '300 × 200 px')
  assert.deepEqual(await sample(), [0, 0, 0, 0])
  const png = await saveAs('transparent.png')
  assert.equal((await readFile(png)).readUInt32BE(0), 0x89504e47)
  const jpg = await saveAs('white.jpg')
  assert.equal((await readFile(jpg)).readUInt16BE(0), 0xffd8)
  for (const [path, expected] of [
    [png, [0, 0, 0, 0]],
    [jpg, [255, 255, 255, 255]],
  ]) {
    await page.locator('#file').setInputFiles(path)
    await page.locator('#filename', { hasText: path === png ? 'transparent.png' : 'white.jpg' }).waitFor()
    assert.deepEqual(await sample(), expected)
    await page.keyboard.press('Control+w')
  }
  console.log('Original sizes, default transparency, PNG alpha and JPEG white background passed.')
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
  const imported = await saveAs('imported.psd')
  await page.keyboard.press('Control+w')
  await start.waitFor()
  await page.locator('#file').setInputFiles(imported)
  await page.locator('#filename', { hasText: 'imported.psd' }).waitFor()
  await checkPage()
  await page.keyboard.press('Control+w')
  await start.waitFor()
  console.log('New document, PDF page selection, resolution, pixels and PSD round trip passed.')

  await page
    .locator('#file')
    .setInputFiles({ name: 'a4.pdf', mimeType: 'application/pdf', buffer: testPdf(true) })
  await page.locator('#nextPage').click()
  await page.locator('#pdfPpi').fill('700')
  await page.locator('#pdfError:not(:empty)').waitFor()
  assert.ok(await page.locator('#pdfConfirm').isDisabled())
  await page.locator('#pdfPpi').fill('600')
  await page.locator('#pdfConfirm').click()
  await page.locator('#filename', { hasText: 'a4_p2.psd' }).waitFor()
  async function checkA4() {
    assert.equal(await page.locator('#size').textContent(), '4961 × 7016 px')
    assert.equal(await page.locator('#resolution').textContent(), '600 ppi')
    assert.deepEqual(await sample(), [0, 0, 255, 255])
  }
  await checkA4()
  const pdf = await saveAs('export.pdf')
  assert.equal((await readFile(pdf)).toString('ascii', 0, 5), '%PDF-')
  await page.keyboard.press('Control+w')
  await start.waitFor()
  await page.locator('#file').setInputFiles(pdf)
  await page.locator('#pdfPpi').fill('600')
  await page.locator('#pdfConfirm').click()
  await page.locator('#filename', { hasText: 'export_p1.psd' }).waitFor()
  await checkA4()
  await page.keyboard.press('Control+w')
  await start.waitFor()
  console.log('600 ppi A4 PDF import, PDF save, re-open and oversized page rejection passed.')
  await page.locator('.start-links [data-act=sample]').click()

  await page.locator('#filename:not(:empty)').waitFor()
  await page.locator('.properties [data-act=apply]').click()
  assert.equal(await page.locator('#size').textContent(), '284 × 199 px')
  const saved = await saveAs('cropped.psd')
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
  await testLayers(page, saveAs, app, directory)
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
}

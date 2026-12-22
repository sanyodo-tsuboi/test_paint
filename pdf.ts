import {
  getDocument,
  PDFWorker,
  type PDFDocumentProxy,
  type PDFPageProxy,
  type RenderTask,
} from 'pdfjs-dist'
import workerSource from 'pdfjs-dist/build/pdf.worker.min.mjs?raw'
import { surface, validateSize, type Surface } from './pixels'
import { el } from './view'

// Keep all worker resources in the packaged HTML, including CMaps for Japanese PDFs.
const resources = import.meta.glob<string>(
  [
    '/node_modules/pdfjs-dist/cmaps/*.bcmap',
    '/node_modules/pdfjs-dist/standard_fonts/*.{ttf,pfb}',
    '/node_modules/pdfjs-dist/wasm/{jbig2,openjpeg,qcms_bg}.wasm',
  ],
  { eager: true, query: '?url&inline', import: 'default' },
)
const folders = { cMapUrl: 'cmaps', standardFontDataUrl: 'standard_fonts', wasmUrl: 'wasm' }
class LocalData {
  async fetch({ kind, filename }: { kind: keyof typeof folders; filename: string }) {
    const url = resources['/node_modules/pdfjs-dist/' + folders[kind] + '/' + filename]
    if (!url?.startsWith('data:')) throw Error('PDF の描画データが見つかりません。')
    return Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0))
  }
}

export const pdfDialog = el<HTMLDialogElement>('pdfImport')
const form = el<HTMLFormElement>('pdfForm')
const number = el<HTMLInputElement>('pageNumber')
const ppi = el<HTMLInputElement>('pdfPpi')
const previous = el<HTMLButtonElement>('previousPage')
const next = el<HTMLButtonElement>('nextPage')
const submit = el<HTMLButtonElement>('pdfConfirm')
const preview = el('pdfPreview')
const output = el('pdfSize')
const error = el('pdfError')

type Result = { canvas: Surface; title: string; ppi: number }

function choosePage(pdf: PDFDocumentProxy, name: string): Promise<Result | undefined> {
  let current: PDFPageProxy | undefined
  let task: RenderTask | undefined
  let request = 0
  let result: Result | undefined
  form.reset()
  number.max = String(pdf.numPages)
  el('pageCount').textContent = '/ ' + pdf.numPages
  el('pdfName').textContent = name
  function dimensions() {
    output.textContent = ''
    submit.disabled = true
    if (!current || !ppi.validity.valid) return
    error.textContent = ''
    const viewport = current.getViewport({ scale: ppi.valueAsNumber / 72 })
    const w = Math.round(viewport.width),
      h = Math.round(viewport.height)
    output.textContent = w + ' × ' + h + ' px'
    try {
      validateSize(w, h)
      if (w * h > 25_000_000) {
        const mib = Math.ceil((w * h * 4) / 1024 ** 2)
        output.textContent +=
          '（1レイヤーの画素データだけで約' + mib + ' MiB。メモリ不足の場合は解像度を下げてください）'
      }
      submit.disabled = false
      return { w, h, viewport }
    } catch (e) {
      error.textContent = (e as Error).message + ' 解像度を下げてください。'
    }
  }
  async function showPage() {
    const id = ++request
    task?.cancel()
    current?.cleanup()
    current = undefined
    const page = number.valueAsNumber
    previous.disabled = !number.validity.valid || page <= 1
    next.disabled = !number.validity.valid || page >= pdf.numPages
    submit.disabled = true
    error.textContent = output.textContent = ''
    preview.textContent = ''
    if (!number.validity.valid) return
    preview.textContent = '読み込み中…'
    try {
      const loaded = await pdf.getPage(page)
      if (id !== request) return
      const base = loaded.getViewport({ scale: 1 })
      const viewport = loaded.getViewport({ scale: Math.min(660 / base.width, 460 / base.height) })
      const canvas = surface(
        Math.max(1, Math.round(viewport.width)),
        Math.max(1, Math.round(viewport.height)),
      )
      task = loaded.render({ canvas, viewport })
      await task.promise
      if (id !== request) return
      current = loaded
      preview.replaceChildren(canvas)
      dimensions()
    } catch {
      if (id !== request) return
      preview.textContent = ''
      error.textContent = 'このページを描画できません。'
    }
  }
  previous.onclick = () => {
    number.stepDown()
    showPage()
  }
  next.onclick = () => {
    number.stepUp()
    showPage()
  }
  number.oninput = showPage
  ppi.oninput = dimensions
  el('pdfCancel').onclick = () => pdfDialog.close()

  form.onsubmit = async (e) => {
    e.preventDefault()
    const page = current
    const size = dimensions()
    if (!page || !size) return
    const id = ++request
    submit.disabled = number.disabled = ppi.disabled = previous.disabled = next.disabled = true
    submit.textContent = '読み込み中…'
    try {
      const canvas = surface(size.w, size.h)
      task = page.render({ canvas, viewport: size.viewport })
      await task.promise
      if (id !== request) return
      result = {
        canvas,
        title: name.replace(/\.pdf$/i, '') + '_p' + page.pageNumber + '.psd',
        ppi: ppi.valueAsNumber,
      }
      pdfDialog.close()
    } catch {
      if (id !== request) return
      number.disabled = ppi.disabled = submit.disabled = false
      previous.disabled = page.pageNumber <= 1
      next.disabled = page.pageNumber >= pdf.numPages
      submit.textContent = '開く'
      error.textContent = '描画できません。解像度を下げてお試しください。'
    }
  }
  return new Promise((resolve) => {
    pdfDialog.onclose = () => {
      request++
      task?.cancel()
      preview.replaceChildren()
      number.disabled = ppi.disabled = false
      submit.textContent = '開く'
      form.onsubmit =
        previous.onclick =
        next.onclick =
        number.oninput =
        ppi.oninput =
        pdfDialog.onclose =
          null
      resolve(result)
    }
    pdfDialog.showModal()
    showPage()
  })
}

export async function importPdf(file: File) {
  const data = await file.arrayBuffer()
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
  const port = new Worker(url, { type: 'module' })
  const worker = PDFWorker.create({ port })
  const loading = getDocument({
    data,
    worker,
    useWorkerFetch: false,
    BinaryDataFactory: LocalData,
    useSystemFonts: true,
  })
  try {
    const failed = new Promise<never>((_, reject) => {
      port.onerror = () => reject(Error('PDF worker failed to start'))
    })
    const pdf = await Promise.race([loading.promise, failed])
    return await choosePage(pdf, file.name)
  } catch (e) {
    if ((e as Error).name === 'PasswordException') throw Error('パスワード保護された PDF は開けません。')
    throw Error('PDF を読み取れません。ファイルを確認してください。')
  } finally {
    try {
      await loading.destroy()
    } finally {
      worker.destroy()
      port.terminate()
      URL.revokeObjectURL(url)
    }
  }
}

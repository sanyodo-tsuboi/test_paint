import { pdfFile, rasterFile } from './export'
import { surface, ctx, validateSize, type Surface } from './pixels'
import { el } from './view'

export const exportDialog = el<HTMLDialogElement>('exportDialog')
const form = el<HTMLFormElement>('exportForm')
const field = (id: string) => el<HTMLInputElement>('export' + id)
const format = el<HTMLSelectElement>('exportFormat')
const compression = el<HTMLSelectElement>('exportCompression')
const width = field('Width'),
  height = field('Height'),
  scale = field('Scale')
const ppi = field('Resolution'),
  quality = field('Quality'),
  slider = field('Slider'),
  limit = field('Limit')
const output = el('exportBytes'),
  error = el('exportError'),
  submit = el<HTMLButtonElement>('exportSubmit')
const preview = el<Surface>('exportImage')

export function download(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}
function formatSize(size: number) {
  return size >= 1000000 ? (size / 1000000).toFixed(2) + ' MB' : (size / 1000).toFixed(2) + ' KB'
}
function showRow(id: string, visible: boolean) {
  const row = el(id)
  row.hidden = !visible
  row.querySelectorAll<HTMLInputElement>('input,select').forEach((f) => (f.disabled = !visible))
}

export function exportImage(source: Surface, base: string, resolution: number) {
  let timer = 0,
    request = 0,
    busy = false
  let result: Blob | undefined
  const ratio = source.width / source.height
  const viewport = el('exportPreview')
  const zoom = el('exportZoom')
  function setZoom(actual: boolean) {
    viewport.classList.toggle('actual', actual)
    zoom.textContent = actual ? '全体表示' : '100%'
  }
  zoom.onclick = () => {
    setZoom(!viewport.classList.contains('actual'))
    update()
  }
  function reset() {
    setZoom(false)
    form.reset()
    width.valueAsNumber = source.width
    height.valueAsNumber = source.height
    ppi.valueAsNumber = resolution
    update()
  }
  function update() {
    const type = format.value
    const compressed = type === 'jpg' || (type === 'pdf' && compression.value === 'jpeg')
    showRow('exportAlphaRow', type === 'png')
    showRow('exportCompressionRow', type === 'pdf')
    showRow('qualityRow', compressed)
    showRow('limitRow', type === 'jpg')
    showRow('exportResolutionRow', type === 'pdf')
    el('exportName').textContent = base + '_編集.' + type
    el('exportHint').textContent =
      type === 'pdf'
        ? '1ページのRGB画像として出力します。透明部分は白になります。'
        : type === 'png'
          ? 'PNG は可逆圧縮です。'
          : '容量の上限を指定すると、設定画質を上限に自動調整します。1 KB = 1,000 バイト。'
    result = undefined
    submit.disabled = true
    output.title = ''
    output.textContent = '計算中…'
    error.textContent = ''
    clearTimeout(timer)
    const id = ++request
    if (!form.checkValidity()) {
      output.textContent = '—'
      error.textContent = '赤枠の項目を確認してください。'
      return
    }
    timer = window.setTimeout(() => render(id), 180)
  }
  async function render(id: number) {
    if (id !== request) return
    if (busy) {
      timer = window.setTimeout(() => render(id), 100)
      return
    }
    busy = true
    try {
      const w = width.valueAsNumber,
        h = height.valueAsNumber
      validateSize(w, h)
      const type = format.value as 'png' | 'jpg' | 'pdf'
      const transparent = type === 'png' && field('Alpha').checked
      let image = source
      if (w !== source.width || h !== source.height || !transparent) {
        image = surface(w, h)
        const g = ctx(image)
        if (!transparent) {
          g.fillStyle = 'white'
          g.fillRect(0, 0, w, h)
        }
        g.imageSmoothingQuality = 'high'
        g.drawImage(source, 0, 0, w, h)
      }
      const factor = viewport.classList.contains('actual') ? 1 : Math.min(1, 1200 / w, 1100 / h)
      preview.width = Math.max(1, Math.round(w * factor))
      preview.height = Math.max(1, Math.round(h * factor))
      const g = ctx(preview)
      g.drawImage(image, 0, 0, preview.width, preview.height)
      let q = quality.valueAsNumber
      const jpeg = type === 'jpg' || (type === 'pdf' && compression.value === 'jpeg')
      const pdfJpeg = type === 'pdf' && jpeg ? await rasterFile(image, 'jpg', q / 100, true) : undefined
      if (id !== request) return
      let bytes = await (type === 'pdf'
        ? pdfFile(image, ppi.valueAsNumber, pdfJpeg)
        : rasterFile(image, type, q / 100, true))
      if (type === 'jpg' && limit.value && bytes.size > limit.valueAsNumber * 1000) {
        const max = limit.valueAsNumber * 1000
        let low = 1,
          high = q - 1,
          best: Blob | undefined
        while (low <= high && id === request) {
          const test = Math.floor((low + high) / 2)
          const blob = await rasterFile(image, 'jpg', test / 100, true)
          if (blob.size <= max) {
            best = blob
            q = test
            low = test + 1
          } else high = test - 1
        }
        if (!best) throw Error('指定容量に収まりません。幅・高さを小さくしてください。')
        bytes = best
      }
      if (id !== request) return
      if (jpeg) {
        const decoded = await createImageBitmap(pdfJpeg ?? bytes, {
          resizeWidth: preview.width,
          resizeHeight: preview.height,
        })
        if (id === request) g.drawImage(decoded, 0, 0)
        decoded.close()
      }
      if (id !== request) return
      result = bytes
      output.textContent = (jpeg ? '画質 ' + q + '%  ·  ' : '') + formatSize(bytes.size)
      output.title = bytes.size.toLocaleString() + ' バイト'
      submit.disabled = false
    } catch (e) {
      if (id === request) {
        error.textContent = (e as Error).message
        output.textContent = '—'
      }
    } finally {
      busy = false
    }
  }
  form.oninput = (e) => {
    const target = e.target
    if (target === slider) quality.value = slider.value
    if (target === quality) slider.value = quality.value
    if (target === scale && scale.valueAsNumber > 0) {
      width.valueAsNumber = Math.max(1, Math.round((source.width * scale.valueAsNumber) / 100))
      height.valueAsNumber = Math.max(1, Math.round((source.height * scale.valueAsNumber) / 100))
    }
    if (target === width || target === height || target === field('Lock')) {
      if (field('Lock').checked) {
        if (target === height) width.valueAsNumber = Math.max(1, Math.round(height.valueAsNumber * ratio))
        else height.valueAsNumber = Math.max(1, Math.round(width.valueAsNumber / ratio))
      }
      scale.value = String(+((width.valueAsNumber / source.width) * 100).toFixed(3))
    }
    update()
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    if (!result) return
    download(result, el('exportName').textContent!)
    exportDialog.close()
  }
  el('exportReset').onclick = reset
  el('exportCancel').onclick = el('exportClose').onclick = () => exportDialog.close()
  exportDialog.onclose = () => {
    request++
    clearTimeout(timer)
    zoom.onclick = null
    preview.width = 0
    result = undefined
    form.onsubmit = form.oninput = el('exportReset').onclick = exportDialog.onclose = null
  }
  reset()
  exportDialog.showModal()
}

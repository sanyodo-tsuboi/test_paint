import { el, picture } from './view'
import { ctx, data } from './pixels'
type Control = [string, string, number | string | boolean, (number | string[] | string)?, number?, number?]
export type Values = Record<string, string>
export const settings = el<HTMLDialogElement>('settings')
export function ask(
  title: string,
  controls: Control[],
  accept: (values: Values) => void,
  preview?: (values: Values) => void,
) {
  const form = settings.querySelector('form')!
  const body = el('controls')
  const error = el('error')
  el('title').textContent = title
  error.textContent = ''
  body.replaceChildren()
  for (const [key, label, value, kind, max, step] of controls) {
    const row = document.createElement('label')
    const name = document.createElement('span')
    name.textContent = label
    if (kind === 'histogram') {
      const histogram = document.createElement('canvas')
      histogram.width = 256
      histogram.height = 80
      const freq = new Uint32Array(256)
      const rgba = data(picture).data
      for (let i = 0; i < rgba.length; i += 4)
        if (rgba[i + 3]) freq[Math.round(rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114)]++
      const peak = Math.log1p(Math.max(1, ...freq))
      const g = ctx(histogram)
      g.fillStyle = '#65e2c0'
      freq.forEach((n, i) => g.fillRect(i, 80, 1, (-78 * Math.log1p(n)) / peak))
      body.append(histogram)
      continue
    }
    const field = Array.isArray(kind)
      ? document.createElement('select')
      : kind === 'multiline'
        ? document.createElement('textarea')
        : document.createElement('input')
    field.name = key
    if (field instanceof HTMLSelectElement && Array.isArray(kind)) {
      for (const text of kind) field.add(new Option(text, text))
    }
    if (field instanceof HTMLInputElement) {
      field.type =
        typeof value === 'number'
          ? preview && typeof kind === 'number' && key !== 'angle'
            ? 'range'
            : 'number'
          : typeof value === 'boolean'
            ? 'checkbox'
            : kind === 'color'
              ? 'color'
              : 'text'
      if (typeof kind === 'number') field.min = String(kind)
      if (max !== undefined) field.max = String(max)
      field.step = String(step ?? 1)
      if (typeof value === 'boolean') field.checked = value
      if (field.type === 'range') {
        const output = document.createElement('output')
        output.value = String(value)
        name.append(output)
        field.oninput = () => (output.value = field.value)
      }
    }
    field.value = String(value)
    field.required = typeof value !== 'boolean'
    row.append(name, field)
    body.append(row)
  }
  const values = () => Object.fromEntries(new FormData(form)) as Values
  const width = form.querySelector<HTMLInputElement>('[name=width]')
  const height = form.querySelector<HTMLInputElement>('[name=height]')
  const lock = form.querySelector<HTMLInputElement>('[name=lock]')
  if (width && height && lock) {
    const ratio = Number(width.value) / Number(height.value)
    width.oninput = () => {
      if (lock.checked) height.value = String(Math.max(1, Math.round(Number(width.value) / ratio)))
    }
    height.oninput = () => {
      if (lock.checked) width.value = String(Math.max(1, Math.round(Number(height.value) * ratio)))
    }
  }
  const restore = () => {
    if (preview) preview({})
  }
  form.oninput = () => {
    error.textContent = ''
    if (preview && form.checkValidity())
      try {
        preview(values())
      } catch (e) {
        error.textContent = (e as Error).message
      }
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    try {
      restore()
      accept(values())
      settings.close()
    } catch (e) {
      error.textContent = (e as Error).message
    }
  }
  el('cancel').onclick = () => {
    restore()
    settings.close()
  }
  settings.oncancel = restore
  settings.classList.toggle('preview', !!preview)
  settings.showModal()
  form.querySelector('textarea')?.focus()
}

import { settings, type Values } from './controls'
import { el, stage, view, layout, clamp } from './view'

const directions = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const radians = (angle: number) => (angle * Math.PI) / 180
function rotate(x: number, y: number, angle: number) {
  const sin = Math.sin(radians(angle)),
    cos = Math.cos(radians(angle))
  return { x: x * cos - y * sin, y: x * sin + y * cos }
}

// A separate viewport overlay keeps the handles at a constant screen size at every zoom.
export function transformHandles() {
  const form = settings.querySelector('form')!
  const field = (key: string) => form.elements.namedItem(key) as HTMLInputElement
  const values = () => Object.fromEntries(new FormData(form)) as Values
  const area = document.createElement('div')
  area.id = 'transformArea'
  area.title = '枠外をドラッグで回転 · Shift で15°刻み'
  const box = document.createElement('div')
  box.id = 'transformBox'
  box.title = 'ドラッグで移動 · ダブルクリックで確定'
  area.append(box)
  for (const dir of [...directions, 'rotate']) {
    const h = document.createElement('span')
    h.dataset.dir = dir
    h.title = dir === 'rotate' ? area.title : 'ドラッグで拡大・縮小 · Shift で縦横比の固定を切り替え'
    h.style.left = dir === 'rotate' ? '50%' : dir.includes('e') ? '100%' : dir.includes('w') ? '0' : '50%'
    h.style.top = dir === 'rotate' ? '-26px' : dir.includes('n') ? '0' : dir.includes('s') ? '100%' : '50%'
    box.append(h)
  }
  const hint = document.createElement('small')
  hint.textContent =
    '枠内で移動、ハンドルで拡大・縮小、枠外で回転。Shift で比率の固定を切り替え、回転は15°刻み。'
  el('controls').append(hint)
  stage.append(area)
  const inactive = document.querySelectorAll<HTMLElement>(
    'header, .options, .rail, .sidebar, .tabs, footer',
  )
  inactive.forEach((element) => (element.inert = true))
  document.body.classList.add('transforming')
  function sync() {
    const v = values(),
      s = view.scale
    layout(box, view.x + +v.x * s, view.y + +v.y * s, +v.width * s, +v.height * s)
    box.style.transform = 'rotate(' + v.angle + 'deg)'
    directions.forEach((_, i) => {
      const idx = (i + Math.round(+v.angle / 45) + 8) % 8
      const handle = box.children[i] as HTMLElement
      handle.style.cursor = directions[idx] + '-resize'
    })
  }
  function change(next: Record<string, number>) {
    for (const key in next) field(key).value = String(Math.round(next[key] * 10) / 10)
    form.dispatchEvent(new Event('input'))
  }
  function point(e: PointerEvent) {
    const rect = stage.getBoundingClientRect()
    return {
      x: (e.clientX - rect.left - view.x) / view.scale,
      y: (e.clientY - rect.top - view.y) / view.scale,
    }
  }
  area.onpointercancel = (e) => e.stopPropagation()
  area.onpointerdown = (e) => {
    e.stopPropagation()
    if (e.button !== 0 || area.onpointermove) return
    const dir = (e.target as HTMLElement).dataset.dir || (e.target === area ? 'rotate' : 'move')
    const start = point(e),
      v = values()
    const w = +v.width,
      h = +v.height,
      a = +v.angle
    const cx = +v.x + w / 2,
      cy = +v.y + h / 2
    const rotation = (p: typeof start) => (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI
    area.setPointerCapture(e.pointerId)
    area.onpointermove = (ev) => {
      ev.stopPropagation()
      if (ev.pointerId !== e.pointerId) return
      const p = point(ev),
        dx = p.x - start.x,
        dy = p.y - start.y
      if (dir === 'move') return change({ x: +v.x + dx, y: +v.y + dy })
      if (dir === 'rotate') {
        const raw = a + rotation(p) - rotation(start)
        const degrees = ev.shiftKey ? Math.round(raw / 15) * 15 : raw
        return change({ angle: ((degrees + 900) % 360) - 180 })
      }
      const delta = rotate(dx, dy, -a)
      const sx = dir.includes('w') ? -1 : dir.includes('e') ? 1 : 0
      const sy = dir.includes('n') ? -1 : dir.includes('s') ? 1 : 0
      let width = w + sx * delta.x,
        height = h + sy * delta.y
      if (!!v.lock !== ev.shiftKey) {
        const scale = clamp(
          (sx * w * delta.x + sy * h * delta.y) / (sx * sx * w * w + sy * sy * h * h) + 1,
          1 / Math.min(w, h),
          16384 / Math.max(w, h),
        )
        width = w * scale
        height = h * scale
      }
      width = clamp(Math.round(width), 1, 16384)
      height = clamp(Math.round(height), 1, 16384)
      const shift = rotate((sx * (width - w)) / 2, (sy * (height - h)) / 2, a)
      change({ x: cx + shift.x - width / 2, y: cy + shift.y - height / 2, width, height })
    }
    area.onlostpointercapture = () => {
      area.onpointermove = null
    }
    area.onpointercancel = (ev) => {
      ev.stopPropagation()
      change({ x: +v.x, y: +v.y, width: w, height: h, angle: a })
      area.onpointermove = null
    }
  }
  area.ondblclick = (e) => {
    e.stopPropagation()
    form.requestSubmit()
  }
  function keys(e: KeyboardEvent) {
    if (e.isComposing || !settings.open) return
    if (e.key === 'Escape') {
      e.preventDefault()
      el('cancel').click()
    }
    if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault()
      form.requestSubmit()
    }
  }
  document.addEventListener('keydown', keys)
  form.addEventListener('input', sync)
  const observer = new ResizeObserver(sync)
  observer.observe(stage)
  stage.addEventListener('wheel', sync)
  sync()
  settings.addEventListener(
    'close',
    () => {
      document.removeEventListener('keydown', keys)
      form.removeEventListener('input', sync)
      stage.removeEventListener('wheel', sync)
      observer.disconnect()
      inactive.forEach((element) => (element.inert = false))
      document.body.classList.remove('transforming')
      area.remove()
    },
    { once: true },
  )
}

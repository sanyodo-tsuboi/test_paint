import type { Rect } from './psd'

export const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi))
export const stage = el('stage')
export const picture = el<HTMLCanvasElement>('picture')
export const slider = el<HTMLInputElement>('zoom')
export const mini = el('mini')
export const view = { scale: 1, x: 0, y: 0, fitted: true }
const preview = el('preview')
const thumb = el<HTMLCanvasElement>('thumbnail')

export function layout(node: HTMLElement, x: number, y: number, w: number, h: number) {
  Object.assign(node.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' })
}

function ruler(id: string, offset: number, length: number, vertical = false) {
  const canvas = el<HTMLCanvasElement>(id)
  const dpr = window.devicePixelRatio
  canvas.width = canvas.clientWidth * dpr
  canvas.height = canvas.clientHeight * dpr
  const ctx = canvas.getContext('2d')!
  ctx.scale(dpr, dpr)
  ctx.font = '10px Arial'
  ctx.fillStyle = '#a4a8b0'
  const unit = 65 / view.scale
  const power = 10 ** Math.floor(Math.log10(unit))
  const step = Math.max(1, power * [1, 2, 5, 10].find((n) => n * power >= unit)!)
  const spacing = (step * view.scale) / 10
  for (let i = Math.ceil(-offset / spacing); i * spacing + offset < length; i++) {
    const pos = Math.round(i * spacing + offset)
    const tick = i % 10 === 0 ? 9 : i % 5 === 0 ? 6 : 3
    ctx.fillStyle = '#62666e'
    if (vertical) ctx.fillRect(21 - tick, pos, tick, 1)
    else ctx.fillRect(pos, 21 - tick, 1, tick)
    if (i % 10 === 0) {
      ctx.save()
      ctx.fillStyle = '#b1b5bd'
      if (vertical) {
        ctx.translate(0, pos)
        ctx.rotate(-Math.PI / 2)
      }
      ctx.fillText(String((i / 10) * step), vertical ? 3 : pos + 3, 11)
      ctx.restore()
    }
  }
}

export function thumbnail() {
  const scale = Math.min(
    (preview.clientWidth - 20) / picture.width,
    (preview.clientHeight - 20) / picture.height,
  )
  if (scale <= 0) return
  const w = Math.max(1, Math.round(picture.width * scale))
  const h = Math.max(1, Math.round(picture.height * scale))
  mini.style.width = w + 'px'
  mini.style.height = h + 'px'
  thumb.width = w * 2
  thumb.height = h * 2
  thumb.getContext('2d')!.drawImage(picture, 0, 0, w * 2, h * 2)
}

export function renderView() {
  const sw = stage.clientWidth,
    sh = stage.clientHeight
  if (view.fitted) {
    const padding = Math.min(48, Math.min(sw, sh) * 0.085)
    view.scale = clamp(
      Math.min((sw - 2 * padding) / picture.width, (sh - 2 * padding) / picture.height),
      1 / 128,
      16,
    )
    view.x = (sw - picture.width * view.scale) / 2
    view.y = (sh - picture.height * view.scale) / 2
  }
  const w = picture.width * view.scale,
    h = picture.height * view.scale
  view.x = clamp(view.x, Math.min(30, w / 2) - w, sw - Math.min(30, w / 2))
  view.y = clamp(view.y, Math.min(30, h / 2) - h, sh - Math.min(30, h / 2))
  layout(el('paper'), view.x, view.y, w, h)
  picture.style.imageRendering = view.scale > 2 ? 'pixelated' : 'auto'
  ruler('horizontal', view.x, sw)
  ruler('vertical', view.y, sh, true)
  const mw = mini.clientWidth,
    mh = mini.clientHeight
  const x = Math.max(0, -view.x / w) * mw,
    y = Math.max(0, -view.y / h) * mh
  layout(
    el('viewport'),
    x,
    y,
    Math.min(mw, ((sw - view.x) / w) * mw) - x,
    Math.min(mh, ((sh - view.y) / h) * mh) - y,
  )
  const percent = +(view.scale * 100).toFixed(1) + '%'
  el('tabZoom').textContent = '@ ' + percent
  el('percentage').textContent = el('zoomText').textContent = percent
  slider.value = String(Math.log2(view.scale))
  const fill = ((Number(slider.value) + 7) / 11) * 100 + '%'
  slider.style.background = 'linear-gradient(90deg,var(--mint) ' + fill + ',#494d54 ' + fill + ')'
}

export function zoom(scale: number, x = stage.clientWidth / 2, y = stage.clientHeight / 2) {
  const next = clamp(scale, 1 / 128, 16)
  view.fitted = false
  view.x = x - ((x - view.x) * next) / view.scale
  view.y = y - ((y - view.y) * next) / view.scale
  view.scale = next
}

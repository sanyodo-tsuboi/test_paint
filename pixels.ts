import type { AdjustmentLayer, Layer, PixelData } from 'ag-psd'
import type { Rect } from './psd'
export type Surface = HTMLCanvasElement
export type Point = { x: number; y: number }

export function validateSize(w: number, h: number) {
  if (!Number.isFinite(w * h) || w < 1 || h < 1 || w > 16384 || h > 16384 || w * h > 40_000_000)
    throw Error('サイズは各辺 1〜16,384 px、合計 4,000 万画素以内にしてください。')
}
export function surface(w: number, h: number) {
  validateSize(w, h)
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}
export function ctx(c: Surface) {
  return c.getContext('2d', { willReadFrequently: true })!
}
export function data(c: Surface) {
  return ctx(c).getImageData(0, 0, c.width, c.height)
}
export function copy(c: Surface) {
  const result = surface(c.width, c.height)
  ctx(result).drawImage(c, 0, 0)
  return result
}
const cache = new WeakMap<object, Surface>()
export function pixels(layer: Layer) {
  const buffer = layer.imageData
  if (!buffer) return surface(1, 1)
  let image = cache.get(buffer)
  if (!image) {
    image = surface(buffer.width, buffer.height)
    ctx(image).putImageData(buffer as ImageData, 0, 0)
    cache.set(buffer, image)
  }
  return image
}
// The caller hands over the finished canvas. Reuse it for display instead of
// allocating a second full-size canvas when the layer is first painted.
export function layerFrom(canvas: Surface, name: string, x = 0, y = 0): Layer {
  const imageData = data(canvas)
  cache.set(imageData, canvas)
  return {
    name,
    left: x,
    top: y,
    right: x + canvas.width,
    bottom: y + canvas.height,
    imageData,
    blendMode: 'normal',
    opacity: 1,
  }
}
export function maskCanvas(layer: Layer, frame: Rect) {
  const mask = layer.mask
  const c = surface(frame.w, frame.h)
  const g = ctx(c)
  g.fillStyle = mask?.defaultColor === 0 ? 'black' : 'white'
  g.fillRect(0, 0, frame.w, frame.h)
  if (mask?.imageData) g.drawImage(pixels(mask), mask.left ?? 0, mask.top ?? 0)
  return c
}
export function toAlpha(gray: Surface) {
  const c = surface(gray.width, gray.height)
  const im = data(gray)
  for (let i = 0; i < im.data.length; i += 4) im.data[i + 3] = im.data[i]
  ctx(c).putImageData(im, 0, 0)
  return c
}
export function withMask(layer: Layer, gray: Surface): Layer {
  return {
    ...layer,
    mask: {
      left: 0,
      top: 0,
      right: gray.width,
      bottom: gray.height,
      defaultColor: 0,
      imageData: data(gray),
    },
  }
}
export function rectMask(frame: Rect, rect?: Rect, ellipse = false) {
  const c = surface(frame.w, frame.h)
  const g = ctx(c)
  g.fillStyle = 'white'
  if (!rect) g.fillRect(0, 0, frame.w, frame.h)
  else if (ellipse) {
    g.ellipse(rect.x + rect.w / 2, rect.y + rect.h / 2, rect.w / 2, rect.h / 2, 0, 0, 2 * Math.PI)
    g.fill()
  } else g.fillRect(rect.x, rect.y, rect.w, rect.h)
  return c
}
export function combine(a: Surface, b: Surface, mode: GlobalCompositeOperation) {
  const result = copy(a)
  const g = ctx(result)
  g.globalCompositeOperation = mode
  g.drawImage(b, 0, 0)
  return result
}
export function maskBounds(mask: Surface): Rect | undefined {
  return alphaBounds(data(mask))
}
export function alphaBounds(image: PixelData): Rect | undefined {
  const { width: w, height: h, data: rgba } = image
  if (rgba[3] && rgba[rgba.length - 1]) return { x: 0, y: 0, w, h }
  let x = w,
    y = h,
    r = -1,
    b = -1
  for (let i = 3; i < rgba.length; i += 4) {
    if (!rgba[i]) continue
    const px = (i >> 2) % w,
      py = Math.floor((i >> 2) / w)
    x = Math.min(x, px)
    y = Math.min(y, py)
    r = Math.max(r, px)
    b = py
  }
  if (r >= 0) return { x, y, w: r - x + 1, h: b - y + 1 }
}
export function border(mask: Surface) {
  const { width: w, height: h, data: rgba } = data(mask)
  const result = surface(w, h)
  const edges = ctx(result).createImageData(w, h)
  const stride = w * 4
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 128) continue
    const x = (i >> 2) % w
    if (
      x &&
      x < w - 1 &&
      rgba[i - 4] >= 128 &&
      rgba[i + 4] >= 128 &&
      rgba[i - stride] >= 128 &&
      rgba[i + stride] >= 128
    )
      continue
    const white = (x + Math.floor(i / stride)) % 10 < 5
    if (white) edges.data.fill(255, i - 3, i)
    edges.data[i] = 255
  }
  ctx(result).putImageData(edges, 0, 0)
  return result
}
export function flood(source: Surface, point: Point, tolerance: number, contiguous: boolean) {
  const { data: src, width: w, height: h } = data(source)
  const result = surface(w, h)
  const output = ctx(result).createImageData(w, h)
  const start = Math.floor(point.y) * w + Math.floor(point.x)
  const visited = new Uint8Array(w * h)
  const queue = new Int32Array(w * h)
  let end = 0
  function visit(i: number) {
    if (visited[i]) return
    visited[i] = 1
    for (let k = 0; k < 4; k++) if (Math.abs(src[i * 4 + k] - src[start * 4 + k]) > tolerance) return
    output.data.fill(255, i * 4, i * 4 + 4)
    queue[end++] = i
  }
  if (!contiguous) {
    for (let i = 0; i < w * h; i++) visit(i)
  } else {
    visit(start)
    for (let n = 0; n < end; n++) {
      const i = queue[n]
      if (i % w) visit(i - 1)
      if (i % w < w - 1) visit(i + 1)
      if (i >= w) visit(i - w)
      if (i < w * (h - 1)) visit(i + w)
    }
  }
  ctx(result).putImageData(output, 0, 0)
  return result
}
export const hueBands = ['reds', 'yellows', 'greens', 'cyans', 'blues', 'magentas'] as const
function hueWeight(hue: number, band: { a: number; b: number; c: number; d: number }) {
  const pos = (angle: number) => (angle - band.a + 360) % 360
  const t = pos(hue),
    b = pos(band.b),
    c = pos(band.c),
    d = pos(band.d)
  if (t > d) return 0
  if (t < b) return t / b
  if (t <= c) return 1
  return (d - t) / (d - c)
}
export function adjust(image: ImageData, adjustment: AdjustmentLayer) {
  const rgb = image.data
  if (adjustment.type === 'hue/saturation') {
    const tint = adjustment.colorize
    const base = (tint ? adjustment.colorization : adjustment.master) ?? {
      hue: 0,
      saturation: 0,
      lightness: 0,
    }
    const bands = hueBands.flatMap((key) => {
      const v = adjustment[key]
      return v && (v.hue || v.saturation || v.lightness) ? [v] : []
    })
    for (let i = 0; i < rgb.length; i += 4) {
      const r = rgb[i] / 255,
        g = rgb[i + 1] / 255,
        b = rgb[i + 2] / 255
      const max = Math.max(r, g, b),
        min = Math.min(r, g, b),
        d = max - min
      const h = d === 0 ? 0 : max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d
      const l = tint ? r * 0.299 + g * 0.587 + b * 0.114 : (max + min) / 2
      const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
      let { hue, saturation, lightness } = base
      if (!tint && d && bands.length) {
        for (const band of bands) {
          const weight = hueWeight((h * 60 + 360) % 360, band)
          hue += weight * band.hue
          saturation += weight * band.saturation
          lightness += weight * band.lightness
        }
      }
      const amplitude =
        Math.min(1, Math.max(0, tint ? saturation / 100 : s * (1 + saturation / 100))) * Math.min(l, 1 - l)
      for (let channel = 0; channel < 3; channel++) {
        const k = ((tint ? 0 : 2 * h) + hue / 30 + 60 - 4 * channel) % 12
        const v = l - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1))
        rgb[i + channel] = 255 * (v + ((lightness >= 0 ? 1 - v : v) * lightness) / 100)
      }
    }
  } else {
    function level(n: number, index: number) {
      if (adjustment.type !== 'levels') return n
      const v = adjustment.channels?.[index]
      if (!v) return n
      const range = Math.max(1, v.highlightInput - v.shadowInput)
      const fraction = Math.min(1, Math.max(0, (n - v.shadowInput) / range))
      return v.shadowOutput + (v.highlightOutput - v.shadowOutput) * fraction ** (1 / v.midtoneInput)
    }
    const maps = [0, 1, 2].map((c) => {
      const map = new Uint8ClampedArray(256)
      for (let n = 0; n < 256; n++) {
        if (adjustment.type === 'brightness/contrast') {
          const contrast = adjustment.contrast ?? 0
          map[n] = ((n - 128) * (101 + contrast)) / (101 - contrast) + 128 + (adjustment.brightness ?? 0)
        } else if (adjustment.type === 'levels') map[n] = level(level(n, c + 1), 0)
        else throw Error('未対応の調整レイヤーです。')
      }
      return map
    })
    for (let i = 0; i < rgb.length; i += 4) for (let c = 0; c < 3; c++) rgb[i + c] = maps[c][rgb[i + c]]
  }
  return image
}
export function paintStroke(
  c: Surface,
  start: Point,
  end: Point,
  diameter: number,
  hardness: number,
  color: string,
) {
  const g = ctx(c)
  const r = diameter / 2
  const count = Math.ceil(Math.hypot(end.x - start.x, end.y - start.y) / Math.max(0.5, r / 4))
  for (let i = 0; i <= count; i++) {
    const t = count ? i / count : 0
    const x = start.x + (end.x - start.x) * t,
      y = start.y + (end.y - start.y) * t
    if (hardness === 100) g.fillStyle = color
    else {
      const gradient = g.createRadialGradient(x, y, (r * hardness) / 100, x, y, r)
      gradient.addColorStop(0, color)
      gradient.addColorStop(1, color + '00')
      g.fillStyle = gradient
    }
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    g.fill()
  }
}

import type { Layer, Color, LayerEffectsInfo } from 'ag-psd'
import { ctx, surface, data, type Surface } from './pixels'
import { ask } from './controls'
import { hex, rgb } from './objects'

function paintColor(color?: Color) {
  return hex(color, '#000000')
}
export function styled(source: Surface, effects: LayerEffectsInfo) {
  const shadow = effects.dropShadow?.[0],
    stroke = effects.stroke?.[0]
  const width = stroke?.enabled ? (stroke.size?.value ?? 0) : 0
  const radius = shadow?.enabled ? (shadow.size?.value ?? 0) : 0
  const offset = shadow?.enabled ? (shadow.distance?.value ?? 0) : 0
  const pad = Math.ceil(width + offset + radius * 2)
  const canvas = surface(source.width + pad * 2, source.height + pad * 2)
  const g = ctx(canvas)
  if (shadow?.enabled) {
    const angle = ((shadow.angle ?? 120) * Math.PI) / 180
    g.save()
    g.shadowColor = paintColor(shadow.color)
    g.shadowBlur = radius
    g.shadowOffsetX = -Math.cos(angle) * offset
    g.shadowOffsetY = Math.sin(angle) * offset
    g.globalAlpha = shadow.opacity ?? 1
    g.drawImage(source, pad, pad)
    g.restore()
    g.globalCompositeOperation = 'destination-out'
    g.drawImage(source, pad, pad)
    g.globalCompositeOperation = 'source-over'
  }
  if (width && stroke) {
    const outline = surface(canvas.width, canvas.height),
      o = ctx(outline)
    const steps = Math.ceil(2 * Math.PI * width)
    for (let i = 0; i < steps; i++) {
      const a = (2 * Math.PI * i) / steps
      o.drawImage(source, pad + Math.cos(a) * width, pad + Math.sin(a) * width)
    }
    o.globalCompositeOperation = 'source-in'
    o.fillStyle = paintColor(stroke.color)
    o.fillRect(0, 0, outline.width, outline.height)
    g.globalAlpha = stroke.opacity ?? 1
    g.drawImage(outline, 0, 0)
    g.globalAlpha = 1
  }
  g.drawImage(source, pad, pad)
  return { canvas, pad }
}
export function styleDialog(layer: Layer, update: (l: Layer, preview: boolean) => void) {
  const stroke = layer.effects?.stroke?.[0],
    shadow = layer.effects?.dropShadow?.[0]
  const pixels = (value: number) => ({ value, units: 'Pixels' as const })
  function changed(v: Record<string, string>): Layer {
    const effects: LayerEffectsInfo = {}
    if (+v.width)
      effects.stroke = [
        {
          enabled: true,
          position: 'outside',
          size: pixels(+v.width),
          fillType: 'color',
          color: rgb(v.color),
          opacity: 1,
          blendMode: 'normal',
        },
      ]
    if (+v.opacity)
      effects.dropShadow = [
        {
          enabled: true,
          angle: 120,
          useGlobalLight: false,
          blendMode: 'multiply',
          size: pixels(+v.blur),
          distance: pixels(+v.distance),
          color: rgb(v.shadow),
          opacity: +v.opacity / 100,
        },
      ]
    return { ...layer, effects: +v.width || +v.opacity ? effects : undefined }
  }
  ask(
    'レイヤースタイル',
    [
      ['width', '外側の境界線', stroke?.size?.value ?? 0, 0, 20],
      ['color', '線の色', paintColor(stroke?.color), 'color'],
      ['opacity', '影の濃さ (%)', Math.round((shadow?.opacity ?? 0) * 100), 0, 100],
      ['shadow', '影の色', paintColor(shadow?.color), 'color'],
      ['distance', '影の距離', shadow?.distance?.value ?? 10, 0, 100],
      ['blur', 'ぼかし', shadow?.size?.value ?? 12, 0, 80],
    ],
    (v) => update(changed(v), false),
    (v) => update(v.width ? changed(v) : layer, true),
  )
}

// Propagate colors inward one ring at a time, keeping source pixels intact.
export function repair(source: Surface, selection: Surface) {
  const { width: w, height: h, data: rgba } = data(source)
  const mask = data(selection)
  const pending = new Uint8Array(w * h)
  const queue = new Int32Array(w * h)
  let end = 0
  const neighbors = [-1, 1, -w, w]
  function outside(i: number, offset: number) {
    return (
      (offset === -1 && i % w === 0) ||
      (offset === 1 && i % w === w - 1) ||
      i + offset < 0 ||
      i + offset >= w * h
    )
  }
  for (let i = 0; i < pending.length; i++) pending[i] = mask.data[i * 4 + 3] ? 1 : 0
  for (let i = 0; i < pending.length; i++) {
    if (pending[i] === 1 && neighbors.some((o) => !outside(i, o) && !pending[i + o])) {
      pending[i] = 2
      queue[end++] = i
    }
  }
  if (!end) throw Error('選択範囲の周囲に参照できる画像が必要です。')
  for (let k = 0; k < end; k++) {
    const i = queue[k]
    let count = 0,
      r = 0,
      g = 0,
      b = 0
    for (const offset of neighbors) {
      if (outside(i, offset)) continue
      const j = i + offset
      if (pending[j] === 1) {
        pending[j] = 2
        queue[end++] = j
      } else if (!pending[j]) {
        count++
        r += rgba[j * 4]
        g += rgba[j * 4 + 1]
        b += rgba[j * 4 + 2]
      }
    }
    const pos = i * 4
    rgba[pos] = mask.data[pos] = r / count
    rgba[pos + 1] = mask.data[pos + 1] = g / count
    rgba[pos + 2] = mask.data[pos + 2] = b / count
    pending[i] = 0
  }
  const out = surface(w, h)
  ctx(out).putImageData(mask, 0, 0)
  return out
}

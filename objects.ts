import type { Layer, BezierKnot, BezierPath } from 'ag-psd'
import { surface, ctx, layerFrom, maskBounds, type Point } from './pixels'
import { ask } from './controls'
import type { Rect } from './psd'

export function rgb(hex: string) {
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  }
}
export function hex(color: unknown, fallback: string) {
  if (color && typeof color === 'object' && 'r' in color && 'g' in color && 'b' in color)
    return (
      '#' +
      [color.r, color.g, color.b].map((n) => Math.round(Number(n)).toString(16).padStart(2, '0')).join('')
    )
  return fallback
}

export function textEditor(p: Point, color: string, onSave: (l: Layer) => void, layer?: Layer) {
  const style = layer?.text?.style
  const fonts = [
    'YuGothic-Regular',
    'Meiryo',
    'MS-Gothic',
    'YuMincho-Regular',
    'ArialMT',
    'TimesNewRomanPSMT',
  ]
  const family = ['Yu Gothic', 'Meiryo', 'MS Gothic', 'Yu Mincho', 'Arial', 'Times New Roman']
  const font = style?.font?.name ?? fonts[0]
  const old = layer?.text?.transform
  ask(
    '文字レイヤー',
    [
      ['value', 'テキスト', layer?.text?.text ?? '', 'multiline'],
      ['font', 'フォント', font, fonts.includes(font) ? fonts : [font, ...fonts]],
      ['size', 'サイズ (px)', Math.round(style?.fontSize ?? 48), 1, 2000],
      ['spacing', '字間 (1/1000 em)', style?.tracking ?? 0, -500, 2000],
      ['color', '文字色', hex(style?.fillColor, color), 'color'],
    ],
    (v) => {
      const size = Number(v.size),
        spacing = Number(v.spacing)
      const lines = v.value.split('\n')
      const baseline = Math.round(old?.[5] ?? p.y + size)
      const left = Math.round(old?.[4] ?? p.x)
      const fontName = family[fonts.indexOf(v.font)] ?? v.font
      const font = size + 'px "' + fontName + '",sans-serif'
      const measure = ctx(surface(1, 1))
      measure.font = font
      measure.letterSpacing = (spacing * size) / 1000 + 'px'
      const width = Math.ceil(Math.max(...lines.map((l) => measure.measureText(l).width)) + size)
      const c = surface(width, Math.ceil((lines.length + 1) * size * 1.35))
      const g = ctx(c)
      g.font = font
      g.letterSpacing = measure.letterSpacing
      g.fillStyle = v.color
      const pad = Math.ceil(size / 2)
      lines.forEach((line, i) => g.fillText(line, pad, size + pad + i * size * 1.35))
      const next = layerFrom(
        c,
        v.value.split('\n')[0].slice(0, 32) || '文字',
        left - pad,
        baseline - size - pad,
      )
      next.text = {
        text: v.value,
        transform: [1, 0, 0, 1, left, baseline],
        style: {
          font: { name: v.font },
          fontSize: size,
          tracking: spacing,
          fillColor: rgb(v.color),
          autoLeading: false,
          leading: size * 1.35,
        },
      }
      onSave(next)
    },
  )
}

export function tracePath(
  g: CanvasRenderingContext2D,
  knots: BezierKnot[],
  close: boolean,
  append = false,
) {
  const first = knots[0].points
  if (!append) g.beginPath()
  g.moveTo(first[2], first[3])
  for (let i = 1; i < knots.length + (close ? 1 : 0); i++) {
    const prev = knots[i - 1].points
    const p = knots[i % knots.length].points
    g.bezierCurveTo(prev[4], prev[5], p[0], p[1], p[2], p[3])
  }
  if (close) g.closePath()
}
export function pathShape(knots: BezierKnot[], frame: Rect, color: string): Layer {
  return compoundShape(
    [{ open: false, operation: 'combine', fillRule: 'even-odd', knots: structuredClone(knots) }],
    frame,
    color,
  )
}
export function compoundShape(paths: BezierPath[], frame: Rect, color: string): Layer {
  const c = surface(frame.w, frame.h),
    g = ctx(c)
  paths.forEach((p, i) => tracePath(g, p.knots, true, i > 0))
  g.fillStyle = color
  g.fill('evenodd')
  const bounds = maskBounds(c)
  if (!bounds) throw Error('面積があるパスを作成してください。')
  const { x, y, w, h } = bounds
  const result = surface(w, h)
  ctx(result).drawImage(c, -x, -y)
  return {
    ...layerFrom(result, 'シェイプ', x, y),
    vectorFill: { type: 'color', color: rgb(color) },
    vectorMask: {
      paths,
    },
  }
}

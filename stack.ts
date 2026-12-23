import type { Layer } from 'ag-psd'
import { alphaBounds, ctx, data, layerFrom, surface } from './pixels'
import { draw, move, type Rect } from './psd'

export interface Stack {
  layers: Layer[]
  folder: number[]
  active: number
  picked: number[]
  anchor: number
  frame: Rect
}
export function peers(s: Stack, folder = s.folder) {
  return folder.reduce((a, i) => a[i].children!, s.layers)
}
// Only folder containers are mutable. History snapshots can share all pixel buffers.
export function copyTree(layers: Layer[]): Layer[] {
  return layers.map((l) => (l.children ? { ...l, children: copyTree(l.children) } : l))
}
export function selectRows(s: Stack, indices: number[], folder = s.folder) {
  s.folder = folder
  s.active = indices[indices.length - 1]
  s.anchor = s.active
  s.picked = indices
}
export function clickRow(s: Stack, folder: number[], index: number, e: MouseEvent) {
  if (s.folder.join('/') === folder.join('/')) {
    if (e.shiftKey) {
      const start = Math.min(s.anchor, index)
      s.picked = Array.from({ length: Math.abs(index - s.anchor) + 1 }, (_, i) => start + i)
      s.active = index
      return
    }
    if (e.ctrlKey || e.metaKey) {
      const next = s.picked.includes(index) ? s.picked.filter((i) => i !== index) : [...s.picked, index]
      if (next.length) selectRows(s, next)
      return
    }
  }
  selectRows(s, [index], folder)
}
export function ordered(s: Stack) {
  return [...s.picked].sort((a, b) => a - b)
}
export function replaceRows(s: Stack, indices: number[], result: Layer[]) {
  const stack = peers(s)
  const top = Math.max(...indices) - indices.length + 1
  for (const i of [...indices].sort((a, b) => b - a)) stack.splice(i, 1)
  stack.splice(top, 0, ...result)
  if (stack[0]?.clipping) stack[0] = { ...stack[0], clipping: false }
  if (stack.length) selectRows(s, result.length ? result.map((_, i) => top + i) : [Math.max(0, top - 1)])
  else selectRows(s, [s.folder[s.folder.length - 1]], s.folder.slice(0, -1))
}
export function duplicate(layer: Layer, guid: () => string, rename = true): Layer {
  const { id, protected: locks, nameSource, transparencyProtected, children, ...copy } = layer
  if (copy.placedLayer) copy.placedLayer = { ...copy.placedLayer, placed: guid() }
  const nested = children?.map((l) => duplicate(l, guid, false))
  if (rename) copy.name = (layer.name ?? 'レイヤー') + ' のコピー'
  return { ...copy, children: nested }
}
export function merged(layers: Layer[], frame: Rect, name: string) {
  const canvas = surface(frame.w, frame.h)
  draw(layers, frame, canvas)
  const box = alphaBounds(data(canvas))
  if (!box) throw Error('表示されている画素がありません。')
  const { x, y, w, h } = box
  if (w === frame.w && h === frame.h) return layerFrom(canvas, name)
  const part = surface(w, h)
  ctx(part).drawImage(canvas, -x, -y)
  return layerFrom(part, name, x, y)
}
function union(rects: Rect[]) {
  const x = Math.min(...rects.map((r) => r.x)),
    y = Math.min(...rects.map((r) => r.y))
  return {
    x,
    y,
    w: Math.max(...rects.map((r) => r.x + r.w)) - x,
    h: Math.max(...rects.map((r) => r.y + r.h)) - y,
  }
}
export function extent(layer: Layer): Rect | undefined {
  if (layer.children) {
    const rects = layer.children.flatMap((l) => extent(l) ?? [])
    return rects.length ? union(rects) : undefined
  }
  if (!layer.imageData) return
  const box = alphaBounds(layer.imageData)
  if (!box) return
  return { ...box, x: box.x + (layer.left ?? 0), y: box.y + (layer.top ?? 0) }
}
export function align(s: Stack, action: string, reference?: Rect) {
  const layers = peers(s)
  const items = ordered(s).map((i) => {
    const box = extent(layers[i])
    if (!box) throw Error('描画内容のあるレイヤーを選択してください。')
    return { box, i }
  })
  const vertical = ['top', 'middle', 'bottom', 'distributeY'].includes(action)
  const axis = vertical ? 'y' : 'x',
    size = vertical ? 'h' : 'w'
  const center = (r: Rect) => r[axis] + r[size] / 2
  const target = reference ?? union(items.map((item) => item.box))
  items.sort((a, b) => center(a.box) - center(b.box))
  const first = center(items[0].box),
    last = center(items[items.length - 1].box)
  items.forEach(({ box, i }, n) => {
    const fraction = ['left', 'top'].includes(action) ? 0 : ['right', 'bottom'].includes(action) ? 1 : 0.5
    const offset = action.startsWith('distribute')
      ? first + ((last - first) * n) / (items.length - 1) - center(box)
      : target[axis] - box[axis] + (target[size] - box[size]) * fraction
    layers[i] = move(
      layers[i],
      vertical ? 0 : Math.round(offset),
      vertical ? Math.round(offset) : 0,
      s.frame,
    )
  })
}

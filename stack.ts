import type { Layer } from 'ag-psd'
import { alphaBounds, ctx, data, layerFrom, surface } from './pixels'
import { draw, move, type Rect } from './psd'
import { ordered, type LayerTree } from './layer-tree'
type Stack = LayerTree & { frame: Rect }
// Only folder containers are mutable. History snapshots can share all pixel buffers.
export function copyTree(layers: Layer[]): Layer[] {
  return layers.map((l) => (l.children ? { ...l, children: copyTree(l.children) } : l))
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
  const items = ordered(s).map((row) => {
    const box = extent(row.layer)
    if (!box) throw Error('描画内容のあるレイヤーを選択してください。')
    return { box, row }
  })
  const vertical = ['top', 'middle', 'bottom', 'distributeY'].includes(action)
  const axis = vertical ? 'y' : 'x',
    size = vertical ? 'h' : 'w'
  const center = (r: Rect) => r[axis] + r[size] / 2
  const target = reference ?? union(items.map((item) => item.box))
  items.sort((a, b) => center(a.box) - center(b.box))
  const first = center(items[0].box),
    last = center(items[items.length - 1].box)
  items.forEach(({ box, row }, n) => {
    const fraction = ['left', 'top'].includes(action) ? 0 : ['right', 'bottom'].includes(action) ? 1 : 0.5
    const offset = action.startsWith('distribute')
      ? first + ((last - first) * n) / (items.length - 1) - center(box)
      : target[axis] - box[axis] + (target[size] - box[size]) * fraction
    row.list[row.index] = move(
      row.layer,
      vertical ? 0 : Math.round(offset),
      vertical ? Math.round(offset) : 0,
      s.frame,
    )
  })
}

import paper from 'paper/dist/paper-core'
import type { Layer, BezierPath, BooleanOperation } from 'ag-psd'
import { hex, compoundShape } from './objects'
import type { Rect } from './psd'

const methods = {
  combine: 'unite',
  subtract: 'subtract',
  intersect: 'intersect',
  exclude: 'exclude',
} as const
function contour(path: BezierPath) {
  const shape = new paper.Path({ insert: false, closed: true })
  for (const { points: p } of path.knots) {
    shape.add(new paper.Segment([p[2], p[3]], [p[0] - p[2], p[1] - p[3]], [p[4] - p[2], p[5] - p[3]]))
  }
  return shape
}
function combine(items: paper.PathItem[], op: BooleanOperation) {
  return items.reduce((a, b) => a[methods[op]](b, { insert: false }))
}
function geometry(l: Layer) {
  const paths = l.vectorMask!.paths
  return paths
    .slice(1)
    .reduce<paper.PathItem>((a, p) => combine([a, contour(p)], p.operation ?? 'exclude'), contour(paths[0]))
}
export function isShape(l: Layer) {
  return (
    l.vectorFill?.type === 'color' &&
    !!l.vectorMask?.paths.length &&
    l.vectorMask.paths.every((p) => !p.open) &&
    !l.vectorStroke?.strokeEnabled
  )
}
export function pathfinder(layers: Layer[], op: BooleanOperation, frame: Rect) {
  if (!paper.project) paper.setup(new paper.Size(1, 1))
  const top = layers[layers.length - 1]
  if (top.vectorFill?.type !== 'color' || !layers.every(isShape))
    throw Error('閉じた単色シェイプを複数選択してください。')
  const result = combine(layers.map(geometry), op)
  const parts = result instanceof paper.Path ? [result] : (result.children as paper.Path[])
  const paths: BezierPath[] = parts
    .filter((p) => p.segments.length >= 2)
    .map((p, i) => ({
      open: false,
      operation: i ? 'exclude' : 'combine',
      fillRule: 'even-odd',
      knots: p.segments.map((s) => {
        const a = s.point.add(s.handleIn),
          b = s.point.add(s.handleOut)
        return { linked: s.isSmooth(), points: [a.x, a.y, s.point.x, s.point.y, b.x, b.y] }
      }),
    }))
  if (!paths.length) throw Error('結果が空になります。重なるシェイプを選択してください。')
  const fill = op === 'subtract' ? layers[0].vectorFill : top.vectorFill
  return {
    ...compoundShape(paths, frame, hex(fill?.type === 'color' ? fill.color : null, '#000000')),
    name: '複合シェイプ',
  }
}

import type { Layer } from 'ag-psd'

// Each path is a sequence of bottom-to-top PSD indices. The last pick is active.
export type Path = readonly number[]
export interface LayerTree {
  layers: Layer[]
  picked: Path[]
  anchor: Path
}
export function isBackground(l: Layer) {
  return (
    !l.vectorMask && (l.nameSource === 'bgnd' || (!!l.protected?.position && !!l.transparencyProtected))
  )
}
export function activePath(s: LayerTree) {
  // Editing the selection applies to its topmost selected ancestors.
  const last = s.picked.at(-1)!
  return s.picked.reduce((p, next) => (contains(next, p) ? next : p), last)
}
export function peers(s: LayerTree, folder: Path = activePath(s).slice(0, -1)) {
  return folder.reduce((a, i) => a[i].children!, s.layers)
}
export function rowAt(s: LayerTree, path = activePath(s)) {
  const list = peers(s, path.slice(0, -1))
  const index = path.at(-1)!
  return { path, list, index, layer: list[index] }
}
export type Row = ReturnType<typeof rowAt>
export function selectPaths(s: LayerTree, paths: Path[], anchor = paths.at(-1)!) {
  if (!paths.length) return
  s.picked = paths
  s.anchor = anchor
}
function contains(parent: Path, path: Path) {
  return parent.length <= path.length && parent.every((i, n) => i === path[n])
}
export function collapseSelection(s: LayerTree, path: Path) {
  const others = s.picked.filter((p) => !contains(path, p))
  if (others.length < s.picked.length) selectPaths(s, [...others, path])
}
// Select visible rows in panel order. Passing an expanded folder heading must
// not implicitly include its children beyond the clicked endpoint.
function* visible(list: Layer[], parent: Path = []): Generator<Path> {
  for (let i = list.length - 1; i >= 0; i--) {
    const path = [...parent, i]
    yield path
    const layer = list[i]
    if (layer.children && layer.opened !== false) yield* visible(layer.children, path)
  }
}
export function clickRow(
  s: LayerTree,
  path: Path,
  e: Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>,
) {
  const additive = e.ctrlKey || e.metaKey
  const key = path.join('/')
  if (e.shiftKey) {
    const rows = [...visible(s.layers)]
    const a = rows.findIndex((p) => p.join('/') === s.anchor.join('/'))
    const b = rows.findIndex((p) => p.join('/') === key)
    if (a !== -1 && b !== -1) {
      const range = rows.slice(Math.min(a, b), Math.max(a, b) + 1)
      if (b < a) range.reverse()
      const selected = range.filter((p, n) => {
        if (n === 0 || n === range.length - 1) return true
        const l = rowAt(s, p).layer
        return !l.children?.length || l.opened === false
      })
      const included = new Set(selected.map((p) => p.join('/')))
      const prior = additive ? s.picked.filter((p) => !included.has(p.join('/'))) : []
      return selectPaths(s, [...prior, ...selected], s.anchor)
    }
  }
  if (additive) {
    const others = s.picked.filter((p) => p.join('/') !== key)
    return selectPaths(s, others.length === s.picked.length ? [...others, path] : others)
  }
  selectPaths(s, [path])
}

function compare(a: Path, b: Path) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i]
  return a.length - b.length
}
// When both a folder and its contents are selected, process the subtree once.
export function ordered(s: LayerTree, paths = s.picked) {
  const rows: Row[] = []
  for (const path of [...paths].sort(compare)) {
    if (!rows.length || !contains(rows.at(-1)!.path, path)) rows.push(rowAt(s, path))
  }
  return rows
}
function byParent(rows: Row[]) {
  const groups = new Map<Layer[], Row[]>()
  for (const r of rows) {
    const group = groups.get(r.list)
    if (group) group.push(r)
    else groups.set(r.list, [r])
  }
  return groups
}

type Position = { list: Layer[]; index: number }
function commonPosition(s: LayerTree, rows: Row[]): Position {
  const first = rows[0].path,
    last = rows.at(-1)!.path
  let depth = 0
  while (depth < first.length - 1 && first[depth] === last[depth]) depth++
  return { list: peers(s, last.slice(0, depth)), index: last[depth] + 1 }
}
function findFolder(root: Layer[], target: Layer[]): number[] | undefined {
  if (root === target) return []
  for (const [i, layer] of root.entries()) {
    if (!layer.children) continue
    const nested = findFolder(layer.children, target)
    if (nested) return [i, ...nested]
  }
}
function releaseBottom(list: Layer[]) {
  if (list[0]?.clipping) list[0] = { ...list[0], clipping: false }
}
// Capture the destination array before removing rows. Ancestor indices may
// change, so resolve the destination path only after all splices are complete.
export function replaceRows(s: LayerTree, rows: Row[], result: Layer[], dest = commonPosition(s, rows)) {
  const { list } = dest
  let at = dest.index
  const groups = byParent(rows)
  for (const row of [...rows].reverse()) {
    if (row.list === list && row.index < dest.index) at--
    row.list.splice(row.index, 1)
  }
  list.splice(at, 0, ...result)
  for (const stack of groups.keys()) releaseBottom(stack)
  releaseBottom(list)
  const parent = findFolder(s.layers, list)
  if (!parent) throw Error('移動先のグループが見つかりません。')
  if (result.length)
    selectPaths(
      s,
      result.map((_, i) => [...parent, at + i]),
    )
  else if (list.length) selectPaths(s, [[...parent, Math.max(0, at - 1)]])
  else if (parent.length) selectPaths(s, [parent])
  else throw Error('最後のレイヤーは削除できません。')
}

export type Placement = 'above' | 'inside' | 'below'
export function dropPosition(
  s: LayerTree,
  rows: Row[],
  target: Path,
  placement: Placement,
): Position | undefined {
  if (rows.some((r) => isBackground(r.layer) || contains(r.path, target))) return
  const { layer, list, index } = rowAt(s, target)
  if (placement === 'inside' && !layer.children) return
  if (placement === 'below' && isBackground(layer)) return
  const dest =
    placement === 'inside'
      ? { list: layer.children!, index: layer.children!.length }
      : { list, index: index + Number(placement === 'above') }
  const first = rows[0].index
  if (
    (dest.index === first || dest.index === first + rows.length) &&
    rows.every((r, n) => r.list === dest.list && r.index === first + n)
  )
    return
  return dest
}
export function relocate(s: LayerTree, rows: Row[], target: Path, placement: Placement) {
  const dest = dropPosition(s, rows, target, placement)
  if (!dest) return
  if (placement === 'inside') {
    const { list, index, layer } = rowAt(s, target)
    list[index] = { ...layer, opened: true }
  }
  replaceRows(
    s,
    rows,
    rows.map((r) => r.layer),
    dest,
  )
}
export function canStep(rows: Row[], delta: number) {
  return rows.every(({ list, index, layer }) => {
    const neighbor = list[index + delta]
    return neighbor && !isBackground(layer) && !isBackground(neighbor)
  })
}
export function stepRows(s: LayerTree, rows: Row[], delta: number) {
  if (!canStep(rows, delta)) return
  // Track each moved layer's array by identity. A different selected sibling
  // of its parent may change the parent path during the same operation.
  for (const { list, index } of delta > 0 ? [...rows].reverse() : rows) {
    const j = index + delta
    ;[list[index], list[j]] = [list[j], list[index]]
  }
  const paths: Path[] = []
  for (const [list, group] of byParent(rows)) {
    releaseBottom(list)
    const folder = findFolder(s.layers, list)!
    for (const r of group) paths.push([...folder, r.index + delta])
  }
  selectPaths(s, paths)
}
export function insertCopies(s: LayerTree, rows: Row[], copy: (l: Layer) => Layer) {
  const groups = byParent(rows)
  const paths: Path[] = []
  for (const [list, group] of groups) {
    const at = group.at(-1)!.index + 1
    list.splice(at, 0, ...group.map((r) => copy(r.layer)))
  }
  for (const [list, group] of groups) {
    const parent = findFolder(s.layers, list)!
    group.forEach((_, i) => paths.push([...parent, group.at(-1)!.index + 1 + i]))
  }
  selectPaths(s, paths)
}

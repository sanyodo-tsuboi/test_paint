import {
  isBackground,
  peers,
  clickRow,
  selectPaths,
  ordered,
  replaceRows,
  type LayerTree,
  activePath,
  rowAt,
  collapseSelection,
  insertCopies,
  canStep,
  stepRows,
} from './layer-tree'
import { attachLayerDrag } from './layer-drag'
import { copyTree, duplicate, merged, align, extent } from './stack'
import { isShape, pathfinder } from './pathfinder'
import { exportDialog, exportImage, download } from './export-ui'
import { editTone } from './tone'
import { transformHandles } from './transform-ui'
import { preference, rememberPreference } from './preferences'
import { pdfFile, rasterFile, type Format } from './export'
import { onCreate, start, hideStart, showStart } from './start'
import { importPdf, pdfDialog } from './pdf'
import { repair, styleDialog } from './effects'
import {
  createElement,
  createIcons,
  Crop,
  SquareDashed,
  Hand,
  ZoomIn,
  Maximize,
  Undo2,
  Redo2,
  FolderOpen,
  Folder,
  CornerDownRight,
  Layers2,
  Group,
  AlignHorizontalJustifyStart,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
  Download,
  ChevronDown,
  CircleHelp,
  FileImage,
  PanelRight,
  Minus,
  Plus,
  Scan,
  RotateCcw,
  Check,
  Layers,
  X,
  Eye,
  EyeOff,
  LockKeyhole,
  VectorSquare,
  Move,
  CircleDashed,
  Lasso,
  WandSparkles,
  Paintbrush,
  Eraser,
  Pipette,
  PaintBucket,
  PenTool,
  Type,
  SquarePlus,
  Copy,
  Trash2,
  ArrowUp,
  ArrowDown,
  CircleDot,
  ArrowLeftRight,
  Contrast,
  ArrowLeft,
  SlidersHorizontal,
  FileText,
  ChevronLeft,
  ChevronRight,
  Sun,
  Palette,
  ChartNoAxesColumn,
} from 'lucide'
import type { Layer, AdjustmentLayer, BezierKnot } from 'ag-psd'
import sample from './sample.psd?inline'
import {
  draw,
  encode,
  load,
  walk,
  reframe,
  fromImage,
  modes,
  move,
  transform,
  type DocumentData,
  type Rect,
} from './psd'
import { el, clamp, layout, mini, picture, renderView, slider, stage, thumbnail, view, zoom } from './view'
import {
  pixels,
  ctx,
  surface,
  validateSize,
  data,
  rectMask,
  layerFrom,
  maskCanvas,
  withMask,
  paintStroke,
  border,
  combine,
  maskBounds,
  alphaBounds,
  flood,
  type Surface,
  type Point,
} from './pixels'
import { ask, settings, type Values } from './controls'
import { textEditor, tracePath, pathShape, compoundShape, hex } from './objects'
createIcons({
  icons: {
    Crop,
    SquareDashed,
    Hand,
    ZoomIn,
    Maximize,
    Undo2,
    Redo2,
    FolderOpen,
    Folder,
    CornerDownRight,
    Layers2,
    Group,
    AlignHorizontalJustifyStart,
    AlignHorizontalJustifyCenter,
    AlignHorizontalJustifyEnd,
    AlignVerticalJustifyStart,
    AlignVerticalJustifyCenter,
    AlignVerticalJustifyEnd,
    AlignHorizontalDistributeCenter,
    AlignVerticalDistributeCenter,
    Download,
    ChevronDown,
    CircleHelp,
    FileImage,
    PanelRight,
    Minus,
    Plus,
    Scan,
    RotateCcw,
    Check,
    Layers,
    X,
    SquarePlus,
    Copy,
    Trash2,
    ArrowUp,
    ArrowDown,
    CircleDot,
    ArrowLeftRight,
    ArrowLeft,
    SlidersHorizontal,
    FileText,
    ChevronLeft,
    ChevronRight,
    Sun,
    Palette,
    ChartNoAxesColumn,
  },
})
const tools = {
  move: ['移動', Move, 'V'],
  select: ['長方形選択', SquareDashed, 'M'],
  ellipse: ['楕円形選択', CircleDashed, 'Shift+M'],
  lasso: ['なげなわ', Lasso, 'L'],
  wand: ['自動選択', WandSparkles, 'W'],
  crop: ['切り抜き', Crop, 'C'],
  pick: ['スポイト', Pipette, 'I'],
  brush: ['ブラシ', Paintbrush, 'B'],
  erase: ['消しゴム', Eraser, 'E'],
  fill: ['塗りつぶし', PaintBucket, 'G'],
  pen: ['ペン', PenTool, 'P'],
  text: ['文字', Type, 'T'],
  hand: ['手のひら', Hand, 'H'],
  zoom: ['ズーム', ZoomIn, 'Z'],
} as const
type Tool = keyof typeof tools
for (const [id, [name, icon, key]] of Object.entries(tools)) {
  if (['pick', 'hand'].includes(id)) el('tools').append(document.createElement('hr'))
  const b = document.createElement('button')
  b.dataset.tool = id
  b.title = name + ' (' + key + ')'
  b.append(createElement(icon))
  el('tools').append(b)
}
const input = (id: string) => el<HTMLInputElement>(id)
const color = input('color'),
  secondary = input('secondary')
const blend = el<HTMLSelectElement>('blend'),
  opacity = input('opacity')
const overlay = el<Surface>('overlay')
for (const [mode, title] of Object.entries(modes)) blend.add(new Option(title, mode))
type State = LayerTree & {
  frame: Rect
  selection?: Rect
  mask?: Surface
  ppi: number
  dirty: boolean
}
type Tab = { doc: DocumentData; state: State; undo: State[]; redo: State[] }
const tabs: Tab[] = []
let tab: Tab | undefined
let maskMode = false
let pen: BezierKnot[] = []
let editingComponent = 0
let editingPath = false
let stroke: Surface | undefined
let anchor = 0
let handleIndex = 2
let pathPoints: Point[] = []
let diameter = 36,
  hardness = 80,
  strength = 100,
  tolerance = 24,
  contiguous = true
let selectionMode = 'replace'
const active = () => rowAt(state).layer
const sampleCrop = { x: 216, y: 185, w: 284, h: 199 }
const file = el<HTMLInputElement>('file')
const grid = el<HTMLInputElement>('grid')
const ratio = el<HTMLSelectElement>('ratio')
const box = el('box')
const menu = el('menu')
const help = document.querySelector('dialog')!
const status = document.querySelector<HTMLElement>('[role=status]')!
const adjustmentPanel = el('adjustments')
adjustmentPanel.hidden = preference('adjustments') === 'off'
const fields = ['x', 'y', 'w', 'h'] as const
let undo: State[] = [],
  redo: State[] = []
let doc: DocumentData
let state: State
let tool: Tool = 'crop'

let space = false
let timer = 0

function message(text: string) {
  clearTimeout(timer)
  status.textContent = text
  status.hidden = false
  timer = window.setTimeout(() => (status.hidden = true), 3200)
}

function snapshot(s: State): State {
  return {
    ...s,
    layers: copyTree(s.layers),
    picked: [...s.picked],
    selection: s.selection ? { ...s.selection } : undefined,
  }
}
function switchTab(next: Tab) {
  hideStart()
  if (tab) tab.state = state
  selectionMode = 'replace'
  tab = next
  doc = tab.doc
  state = tab.state
  undo = tab.undo
  redo = tab.redo
  maskMode = false
  pen = []
  editingPath = false
  drag = undefined
  stroke = undefined
  status.hidden = true
  ratio.value = '0'
  tool = 'crop'
  view.fitted = true
  refresh()
}
function addTab(
  next: DocumentData,
  demo = false,
  ppi = next.psd.imageResources?.resolutionInfo?.horizontalResolution ?? 72,
) {
  const { width: w, height: h } = next.psd
  const t: Tab = {
    doc: next,
    state: {
      frame: { x: 0, y: 0, w, h },
      layers: copyTree(next.layers),
      picked: [[next.layers.length - 1]],
      anchor: [next.layers.length - 1],
      selection: demo ? { ...sampleCrop } : undefined,
      ppi,
      dirty: false,
    },
    undo: [],
    redo: [],
  }
  tabs.push(t)
  switchTab(t)
}
function documents() {
  const list = el('documents')
  list.replaceChildren()
  for (const t of tabs) {
    if (tab === t) continue
    const b = document.createElement('button')
    const title = document.createElement('span')
    title.textContent = t.doc.name + (t.state.dirty ? ' *' : '')
    b.append(title)
    b.onclick = () => switchTab(t)
    list.append(b)
  }
  el('filename').textContent = doc.name + (state.dirty ? ' *' : '')
  el('resolution').textContent = +state.ppi.toFixed(1) + ' ppi'
}
function refresh() {
  maskMode = maskMode && !!active().mask
  documents()
  const { frame, layers } = state
  draw(layers, frame, picture)
  el('size').textContent = frame.w + ' × ' + frame.h + ' px'
  el('count').textContent =
    (state.picked.length > 1 ? state.picked.length + ' / ' : '') + String(Array.from(walk(layers)).length)
  const selectionLayers = selectedLayers()
  const pass = blend.querySelector<HTMLOptionElement>('[value="pass through"]')
  if (selectionLayers.every((l) => l.children) && !pass) blend.add(new Option('通過', 'pass through'), 0)
  if (!selectionLayers.every((l) => l.children)) pass?.remove()
  blend.value = active().blendMode ?? 'normal'
  blend.disabled = selectionLayers.some((l) => !!l.adjustment || isBackground(l))
  opacity.value = String(Math.round((active().opacity ?? 1) * 100))
  opacity.disabled = selectionLayers.some(isBackground)
  const list = el('layerList')
  const selected = new Set(state.picked.map((p) => p.join('/')))
  const focused = activePath(state).join('/')
  list.replaceChildren()
  function rows(stack: Layer[], folder: number[]) {
    stack.forEach((layer, i) => {
      const path = [...folder, i]
      const current = selected.has(path.join('/'))
      if (layer.children && layer.opened !== false) rows(layer.children, [...folder, i])
      const row = document.createElement('div')
      row.className = 'layer' + (current ? ' active' : '') + (layer.children ? ' group-row' : '')
      row.style.paddingLeft = 4 + folder.length * 13 + 'px'
      row.dataset.path = path.join('/')
      row.title = (layer.name ?? 'レイヤー') + ' · Ctrl で複数選択、Shift で範囲選択、ドラッグで移動'
      const button = document.createElement('button')
      button.title = layer.name + (layer.hidden ? ' を表示' : ' を非表示')
      button.append(createElement(layer.hidden ? EyeOff : Eye))
      button.onclick = (e) => {
        e.stopPropagation()
        commit(() => (stack[i] = { ...layer, hidden: !layer.hidden }))
      }
      row.append(button)
      function thumb(img: Surface, x: number, y: number, mask = false) {
        const c = surface(78, 68)
        const scale = Math.min(78 / frame.w, 68 / frame.h)
        ctx(c).drawImage(
          img,
          (78 - frame.w * scale) / 2 + x * scale,
          (68 - frame.h * scale) / 2 + y * scale,
          img.width * scale,
          img.height * scale,
        )
        if (row.dataset.path === focused && mask === maskMode) c.className = 'selected'
        c.title = mask ? 'マスクを編集' : 'レイヤーを編集'
        c.dataset.mask = String(mask)
        row.append(c)
      }
      if (layer.clipping) row.append(createElement(CornerDownRight))
      if (layer.children) {
        const toggle = document.createElement('button')
        toggle.className = 'expand'
        toggle.title = 'グループを開閉'
        toggle.ariaExpanded = String(layer.opened !== false)
        toggle.append(createElement(layer.opened === false ? ChevronRight : ChevronDown))
        toggle.onclick = (e) => {
          e.stopPropagation()
          if (layer.opened !== false) collapseSelection(state, path)
          stack[i] = { ...layer, opened: layer.opened === false }
          refresh()
        }
        row.append(toggle, createElement(layer.opened === false ? Folder : FolderOpen))
      } else if (layer.adjustment) row.append(createElement(Contrast))
      else thumb(pixels(layer), layer.left ?? 0, layer.top ?? 0)
      if (layer.mask) thumb(maskCanvas(layer, frame), 0, 0, true)
      const label = document.createElement('span')
      label.textContent = layer.name || 'レイヤー ' + (i + 1)
      row.append(label)
      if (layer.vectorMask) row.append(createElement(VectorSquare))
      if (layer.placedLayer) row.append(createElement(FileImage))
      if (layer.text) row.append(createElement(Type))
      if (isBackground(layer)) row.append(createElement(LockKeyhole))
      row.onclick = (e) => {
        const mask = (e.target as HTMLElement).dataset.mask === 'true'
        if (e.altKey && i > 0) {
          commit(() => {
            stack[i] = { ...layer, clipping: !layer.clipping }
          })
          return
        }
        if (!current || state.picked.length > 1 || e.ctrlKey || e.shiftKey || mask !== maskMode) {
          pen = []
          editingPath = false
          clickRow(state, path, e)
          maskMode = mask && state.picked.length === 1
          refresh()
        }
      }
      row.ondblclick = () => editLayer()
      row.oncontextmenu = (e) => {
        e.preventDefault()
        if (!current) selectPaths(state, [path])
        maskMode = false
        refresh()
        showMenu(document.querySelector('[data-menu=layer]')!)
      }
      list.prepend(row)
    })
  }
  rows(layers, [])
  thumbnail()
  renderView()
  setTool(tool)
}
attachLayerDrag(
  el('layerList'),
  () => state,
  () => !drag && !settings.open && !pen.length && start.hidden,
  (move) => {
    maskMode = false
    commit(move)
    el('layerList').querySelector('.active')?.scrollIntoView({ block: 'nearest' })
  },
  message,
)
function remember(previous: State) {
  undo.push(snapshot(previous))
  // Image data is shared until a layer is edited.
  const budget = Math.max(
    3,
    Math.min(60, Math.floor(160000000 / (previous.frame.w * previous.frame.h * 4))),
  )
  while (undo.length > budget) undo.shift()
  redo.length = 0
}
function commit(action: () => void) {
  const before = snapshot(state)
  try {
    action()
    state.dirty = true
    refresh()
    remember(before)
    updateSelection()
  } catch (error) {
    state = before
    refresh()
    throw error
  }
}
function restore(from: State[], to: State[]) {
  const prev = from.pop()
  if (!prev) return
  to.push(state)
  state = prev
  if (tab) tab.state = state
  ratio.value = '0'
  view.fitted = true
  maskMode = false
  pen = []
  editingPath = false
  refresh()
}
function put(layer: Layer) {
  const row = rowAt(state)
  row.list[row.index] = layer
}
function insert(layer: Layer) {
  insertMany([layer])
  maskMode = false
}
function editLayer() {
  const l = active()
  if (l.adjustment) return correction(l.adjustment.type, l.adjustment)
  if (l.text)
    return textEditor(
      { x: 0, y: 0 },
      color.value,
      (next) => {
        const old = l.text?.transform
        if (old) {
          const matrix = new DOMMatrix(old).translate(-next.text!.transform![4], -next.text!.transform![5])
          next = transform(next, matrix, state.frame)
        }
        commit(() => put({ ...l, ...next, opacity: l.opacity, blendMode: l.blendMode }))
      },
      l,
    )
  if (l.vectorMask?.paths.length && l.vectorFill?.type === 'color') {
    if (!isShape(l)) return message('線付きシェイプや開いたパスは移動・変形に対応しています。')
    const paths = l.vectorMask.paths
    const fill = hex(l.vectorFill.color, color.value)
    function begin(index: number) {
      setTool('pen')
      editingPath = true
      editingComponent = index
      pen = structuredClone(paths[index].knots)
      color.value = fill
      paintOverlay()
    }
    if (paths.length === 1) begin(0)
    else if (paths.slice(1).every((path) => path.operation === 'exclude')) {
      const options = paths.map((path, i) => i + 1 + '  (' + path.knots.length + ' 点)')
      ask('複合シェイプを編集', [['part', '輪郭', options[0], options]], (v) =>
        begin(options.indexOf(v.part)),
      )
    } else message('この複合パスは移動・変形に対応しています。')
    return
  }
  act('rename')
}
blend.onchange = () =>
  commit(() => {
    for (const { list, index, layer } of ordered(state))
      list[index] = { ...layer, blendMode: blend.value as Layer['blendMode'] }
  })
opacity.onchange = () =>
  commit(() => {
    for (const { list, index, layer } of ordered(state))
      list[index] = { ...layer, opacity: clamp(+opacity.value, 0, 100) / 100 }
  })
function addMask(layer: Layer, selection: Surface) {
  const gray = surface(selection.width, selection.height)
  const g = ctx(gray)
  // Convert selection alpha to luminance independent of its RGB.
  const alpha = data(selection)
  for (let i = 0; i < alpha.data.length; i += 4) {
    alpha.data.fill(alpha.data[i + 3], i, i + 3)
    alpha.data[i + 3] = 255
  }
  g.putImageData(alpha, 0, 0)
  return withMask(layer, gray)
}
function clearSelection() {
  state.selection = undefined
  state.mask = undefined
}
function selection() {
  return state.mask ?? rectMask(state.frame, state.selection)
}
function useMask(mask: Surface) {
  const bounds = maskBounds(mask)
  state.mask = bounds ? mask : undefined
  state.selection = bounds
}
function select(selection?: Rect) {
  remember(state)
  state.selection = selection
  state.mask = selection && tool === 'ellipse' ? rectMask(state.frame, selection, true) : undefined
  updateSelection()
}
function apply() {
  if (!state.selection) return
  const area = state.selection
  commit(() => {
    state.layers = reframe(state.layers, state.frame, area)
    state.frame = { ...area, x: 0, y: 0 }
    clearSelection()
    view.fitted = true
  })
  message(area.w + ' × ' + area.h + ' px に切り抜きました')
}
const saving = el<HTMLDialogElement>('saving')
async function save(format: Format | 'choose' | 'export' = 'choose', quality = 0.95) {
  if (pen.length) return message('Enter でパスを確定してから保存してください。')
  if (saving.open) return
  const base = doc.name.replace(/\.[^.]*$/, '')
  const current = tab
  let ticket: string | undefined
  try {
    if (format === 'choose') {
      if (window.framecut) {
        const choice = await window.framecut.chooseSave(base)
        if (!choice || current !== tab) return
        format = choice.format
        ticket = choice.ticket
      } else {
        ask('名前を付けて保存', [['format', 'ファイル形式', 'PSD', ['PSD', 'JPG', 'PNG', 'PDF']]], (v) =>
          save(v.format.toLowerCase() as Format),
        )
        return
      }
    }
    const area = state.selection && tool === 'crop' ? state.selection : undefined
    const layers = area ? reframe(state.layers, state.frame, area) : state.layers
    const canvas = area ? surface(area.w, area.h) : picture
    if (area) draw(layers, area, canvas)
    if (format === 'export') return exportImage(canvas, base, state.ppi)
    let blob: Blob
    if (format === 'psd' || format === 'cmyk') {
      blob = new Blob([encode(doc, layers, canvas, state.ppi, format === 'cmyk')], {
        type: 'image/vnd.adobe.photoshop',
      })
    } else if (format === 'pdf') {
      saving.showModal()
      blob = await pdfFile(canvas, state.ppi)
    } else {
      blob = await rasterFile(canvas, format, quality)
    }
    download(blob, ticket ?? base + (format === 'cmyk' ? '_CMYK.psd' : '_編集.' + format))
  } catch (error) {
    message('保存に失敗しました。' + (error as Error).message)
  } finally {
    if (saving.open) saving.close()
  }
}
function disabled(action: string, rows = ordered(state)) {
  const items = rows.map((r) => r.layer)
  const locked = items.some(isBackground)
  const many = state.picked.length > 1
  if (alignActions.includes(action))
    return (
      locked || items.some((l) => l.adjustment) || (action.startsWith('distribute') && items.length < 3)
    )
  if (pathActions.some((a) => a === action)) return !many || !items.every(isShape)
  if (many && ['style', 'rename', 'editLayer', 'raster', 'mask', 'clip', 'ungroup'].includes(action))
    return true
  if (active().children && ['style', 'raster', 'remove'].includes(action)) return true
  switch (action) {
    case 'group':
      return locked
    case 'ungroup':
      return !active().children || !active().children?.length
    case 'clip':
      return rowAt(state).index === 0 || locked
    case 'merge':
      return rows.length === 1 && !rows[0].layer.children && rows[0].index === 0
    case 'pasteLayers':
      return !clipboard
    case 'repair':
      return !state.selection
    case 'style':
      return !!active().adjustment || isBackground(active())
    case 'deleteLayer':
      return rows.filter((r) => r.list === state.layers).length === state.layers.length
    case 'up':
      return !canStep(rows, 1)
    case 'down':
      return !canStep(rows, -1)
    case 'mask':
      return isBackground(active()) && !active().mask
    case 'invert':
    case 'remove':
    case 'apply':
    case 'clear':
      return !state.selection
    case 'undo':
      return !undo.length
    case 'redo':
      return !redo.length
    default:
      return false
  }
}
function updateSelection() {
  const { frame, selection: s } = state
  document
    .querySelector('header [data-act=save]')!
    .setAttribute(
      'title',
      s && tool === 'crop' ? '選択範囲に名前を付けて保存 (Ctrl+S)' : '名前を付けて保存 (Ctrl+S)',
    )
  for (const key of fields) {
    const field = el<HTMLInputElement>(key)
    field.value = String(s?.[key] ?? (key === 'x' || key === 'y' ? 0 : frame[key]))
    field.max = String({ x: frame.w - 1, y: frame.h - 1, w: frame.w, h: frame.h }[key])
  }
  const rows = ordered(state)
  document
    .querySelectorAll<HTMLButtonElement>('[data-act]')
    .forEach((b) => (b.disabled = disabled(b.dataset.act!, rows)))
  paintOverlay()
  box.hidden = !s || (!!state.mask && tool !== 'crop')
  el('shade').hidden = !s || tool !== 'crop'
  if (!s) return
  const { scale } = view
  layout(box, s.x * scale, s.y * scale, s.w * scale, s.h * scale)
  box.classList.toggle('marquee', tool !== 'crop')
  box.querySelector<HTMLElement>('.guides')!.hidden = !grid.checked
  const label = el('dimensions')
  label.textContent = s.w + ' × ' + s.h + ' px'
  label.style.bottom = view.y + s.y * scale < 40 ? '-38px' : ''
  const left = (s.x / frame.w) * 100 + '%',
    right = ((s.x + s.w) / frame.w) * 100 + '%'
  const top = (s.y / frame.h) * 100 + '%',
    bottom = ((s.y + s.h) / frame.h) * 100 + '%'
  el('shade').style.clipPath =
    `polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,${left} ${top},${right} ${top},${right} ${bottom},${left} ${bottom},${left} ${top})`
}

function options() {
  const pane = el('options')
  pane.replaceChildren()
  el('cropOptions').hidden = !['crop', 'select', 'ellipse'].includes(tool)
  grid.parentElement!.hidden = tool !== 'crop'
  function field(name: string, value: number | boolean, max: number, update: (v: number) => void, min = 0) {
    const label = document.createElement('label')
    const field = document.createElement('input')
    field.type = typeof value === 'boolean' ? 'checkbox' : 'number'
    field.min = String(min)
    field.max = String(max)
    field.checked = !!value
    field.value = String(value)
    field.onchange = () => {
      const result =
        field.type === 'checkbox' ? Number(field.checked) : clamp(Math.round(+field.value), min, max)
      field.value = String(result)
      update(result)
    }
    label.append(name, field)
    pane.append(label)
  }
  function command(text: string, id: string) {
    const b = document.createElement('button')
    b.textContent = text
    b.dataset.act = id
    pane.append(b)
  }
  if (['select', 'ellipse', 'lasso', 'wand'].includes(tool)) {
    const mode = document.createElement('select')
    for (const [id, name] of Object.entries({
      replace: '新規選択',
      add: '選択に追加',
      remove: '選択から削除',
    }))
      mode.add(new Option(name, id))
    mode.value = selectionMode
    mode.onchange = () => (selectionMode = mode.value)
    pane.append(mode)
  }
  if (['brush', 'erase'].includes(tool)) {
    field('直径 px', diameter, 1500, (n) => (diameter = n), 1)
    field('硬さ %', hardness, 100, (n) => (hardness = n))
  }
  if (['wand', 'fill'].includes(tool)) {
    field('許容値', tolerance, 255, (n) => (tolerance = n))
    field('隣接', contiguous, 1, (n) => (contiguous = !!n))
  }
  if (['brush', 'fill', 'erase'].includes(tool)) {
    field('不透明度 %', strength, 100, (n) => (strength = n), 1)
    pane.append(maskMode ? 'マスク編集中' : '')
  }
  if (tool === 'pen') {
    command('パスを確定', 'finish')
    command('1点戻る', 'pop')
    command('取消', 'stop')
    pane.append('ドラッグで曲線 · 始点の○をクリックまたは Enter で閉じる')
  }
  if (tool === 'move') {
    command('自由変形', 'transform')
    command('複製', 'duplicate')
  }
  if (tool === 'text') pane.append('クリックで文字を追加 · レイヤーをダブルクリックで再編集')
  if (tool === 'pick') pane.append(color.value.toUpperCase())
  if (tool === 'zoom') {
    command('100%', 'actual')
    command('画面に合わせる', 'fit')
  }
  if (tool === 'hand') pane.append('ドラッグで表示位置を移動')
}
let lastMask: Surface | undefined, edges: Surface | undefined
function paintOverlay() {
  const { frame, mask } = state
  if (!mask) lastMask = edges = undefined
  if (
    !(mask && tool !== 'crop') &&
    !(tool === 'pen' && pen.length) &&
    !(tool === 'lasso' && pathPoints.length)
  ) {
    // A full-page transparent overlay alone would consume 133 MiB for A4 at 600 ppi.
    if (overlay.width) overlay.width = 0
    return
  }
  if (overlay.width !== frame.w || overlay.height !== frame.h) {
    overlay.width = frame.w
    overlay.height = frame.h
  }
  const g = ctx(overlay)
  g.clearRect(0, 0, frame.w, frame.h)
  if (mask) {
    if (lastMask !== mask) {
      lastMask = mask
      edges = border(mask)
    }
    if (edges) g.drawImage(edges, 0, 0)
  }
  g.lineWidth = 1.6 / view.scale
  g.strokeStyle = '#1985ff'
  g.fillStyle = '#fff'
  if (tool === 'pen' && pen.length) {
    tracePath(g, pen, editingPath)
    g.stroke()
    const size = 7 / view.scale
    for (const { points } of pen) {
      g.beginPath()
      g.moveTo(points[0], points[1])
      g.lineTo(points[4], points[5])
      g.stroke()
      for (let k = 0; k < 6; k += 2) {
        const x = points[k] - size / 2,
          y = points[k + 1] - size / 2
        g.fillRect(x, y, size, size)
        g.strokeRect(x, y, size, size)
      }
    }
  }
  if (tool === 'pen' && canClosePath()) {
    g.beginPath()
    g.arc(pen[0].points[2], pen[0].points[3], 8 / view.scale, 0, Math.PI * 2)
    g.strokeStyle = '#65e2c0'
    g.lineWidth = 2.5 / view.scale
    g.stroke()
  }
  if (tool === 'lasso' && pathPoints.length) {
    g.beginPath()
    for (const p of pathPoints) g.lineTo(p.x, p.y)
    g.stroke()
  }
}
function setTool(next: Tool) {
  if (tool !== next) {
    pen = []
    editingPath = false
    pathPoints = []
  }
  tool = next
  const [label, icon] = tools[tool]
  el('currentTool').replaceChildren(createElement(icon), label)
  document
    .querySelectorAll<HTMLElement>('[data-tool]')
    .forEach((b) => (b.ariaPressed = String(b.dataset.tool === next)))
  stage.style.cursor =
    space || tool === 'hand'
      ? 'grab'
      : tool === 'zoom'
        ? 'zoom-in'
        : tool === 'move'
          ? 'move'
          : tool === 'text'
            ? 'text'
            : 'crosshair'
  box.style.pointerEvents = space || !['crop', 'select'].includes(tool) ? 'none' : 'auto'
  options()
  updateSelection()
}
function updateView() {
  renderView()
  updateSelection()
}
function selectionAction(e: PointerEvent) {
  return e.altKey ? 'remove' : e.shiftKey ? 'add' : selectionMode
}
function mergeSelection(mask: Surface, previous: State, mode: string) {
  if (mode === 'replace' || !previous.selection) return useMask(mask)
  const base = previous.mask ?? rectMask(previous.frame, previous.selection)
  useMask(combine(base, mask, mode === 'add' ? 'source-over' : 'destination-out'))
}
function asCanvas(layer: Layer) {
  const c = surface(state.frame.w, state.frame.h)
  ctx(c).drawImage(pixels(layer), layer.left ?? 0, layer.top ?? 0)
  return c
}
function raster(layer: Layer) {
  if (layer.adjustment) throw Error('調整レイヤーはラスタライズできません。')
  const {
    placedLayer,
    text,
    vectorFill,
    vectorStroke,
    vectorMask,
    vectorOrigination,
    vowv,
    referencePoint,
    nameSource,
    ...other
  } = layer
  return { ...other, nameSource: isBackground(layer) ? 'bgnd' : undefined }
}
function paint(layer: Layer, marks: Surface, erase = false) {
  const clipped = state.selection ? combine(marks, selection(), 'destination-in') : marks
  if (maskMode) {
    const gray = maskCanvas(layer, state.frame),
      g = ctx(gray)
    const mask = data(clipped)
    for (let i = 0; i < mask.data.length; i += 4) {
      const v = erase
        ? 0
        : Math.round(mask.data[i] * 0.299 + mask.data[i + 1] * 0.587 + mask.data[i + 2] * 0.114)
      mask.data.fill(v, i, i + 3)
    }
    ctx(clipped).putImageData(mask, 0, 0)
    g.globalAlpha = strength / 100
    g.drawImage(clipped, 0, 0)
    return withMask(layer, gray)
  }
  if (layer.children || layer.placedLayer || layer.text || layer.vectorMask || layer.adjustment)
    throw Error('新規ピクセルレイヤーを追加するか、レイヤーメニューからラスタライズしてください。')
  const x = Math.min(0, layer.left ?? 0),
    y = Math.min(0, layer.top ?? 0)
  const w = Math.max(state.frame.w, layer.right ?? 0) - x,
    h = Math.max(state.frame.h, layer.bottom ?? 0) - y
  const c = surface(w, h),
    g = ctx(c)
  g.drawImage(pixels(layer), (layer.left ?? 0) - x, (layer.top ?? 0) - y)
  g.globalAlpha = strength / 100
  if (erase && isBackground(layer)) {
    const background = combine(rectMask(state.frame), clipped, 'destination-in')
    const brush = ctx(background)
    brush.globalCompositeOperation = 'source-in'
    brush.fillStyle = secondary.value
    brush.fillRect(0, 0, state.frame.w, state.frame.h)
    g.drawImage(background, -x, -y)
    return { ...layer, imageData: data(c) }
  }
  if (erase) g.globalCompositeOperation = 'destination-out'
  g.drawImage(clipped, -x, -y)
  return { ...layer, left: x, top: y, right: x + w, bottom: y + h, imageData: data(c) }
}
function imagePoint(e: MouseEvent) {
  const p = pointer(e)
  return {
    x: clamp((p.x - view.x) / view.scale, 0, state.frame.w - 0.0001),
    y: clamp((p.y - view.y) / view.scale, 0, state.frame.h - 0.0001),
  }
}
function canClosePath() {
  return (
    !editingPath &&
    (pen.length >= 3 ||
      (pen.length === 2 &&
        pen.some(({ points: p }) => p[0] !== p[2] || p[1] !== p[3] || p[4] !== p[2] || p[5] !== p[3])))
  )
}
function nearStart(p: Point) {
  if (!canClosePath()) return false
  const a = pen[0].points
  return Math.hypot(p.x - a[2], p.y - a[3]) * view.scale <= 8
}
function penDown(p: Point) {
  for (let i = 0; i < pen.length; i++) {
    const points = pen[i].points
    for (const k of [2, 0, 4]) {
      if (Math.hypot(p.x - points[k], p.y - points[k + 1]) * view.scale < 7) {
        anchor = i
        handleIndex = k
        return
      }
    }
  }
  anchor = pen.length
  handleIndex = 4
  pen.push({ linked: true, points: [p.x, p.y, p.x, p.y, p.x, p.y] })
}
function penDrag(p: Point) {
  const a = pen[anchor].points
  if (handleIndex === 2) {
    const dx = p.x - a[2],
      dy = p.y - a[3]
    for (let i = 0; i < 6; i += 2) {
      a[i] += dx
      a[i + 1] += dy
    }
  } else {
    const k = handleIndex
    a[k] = p.x
    a[k + 1] = p.y
    a[4 - k] = 2 * a[2] - p.x
    a[5 - k] = 2 * a[3] - p.y
  }
  paintOverlay()
}
function finishPath() {
  if (pen.length < 2) return message('アンカーを追加してください。')
  const paths = editingPath ? active().vectorMask?.paths : undefined
  if (editingPath && !paths?.[editingComponent]) return message('パスを選択し直してください。')
  const shape =
    paths && paths.length > 1
      ? compoundShape(
          paths.map((p, i) => (i === editingComponent ? { ...p, knots: structuredClone(pen) } : p)),
          state.frame,
          color.value,
        )
      : pathShape(pen, state.frame, color.value)
  commit(() => {
    if (editingPath) {
      const { vectorOrigination, vectorStroke, referencePoint, ...base } = active()
      put({ ...base, ...shape, name: base.name, opacity: base.opacity, blendMode: base.blendMode })
    } else insert(shape)
    pen = []
    editingPath = false
  })
}
function beginEdit(e: PointerEvent, start: Point) {
  if (
    start.x < view.x ||
    start.y < view.y ||
    start.x >= view.x + picture.width * view.scale ||
    start.y >= view.y + picture.height * view.scale
  )
    return
  const p = imagePoint(e)
  const layer = active()
  if (tool === 'text') return textEditor(p, color.value, (l) => commit(() => insert(l)))
  if (tool === 'pick') {
    const rgb = ctx(picture).getImageData(p.x, p.y, 1, 1).data
    color.value =
      '#' +
      Array.from(rgb.slice(0, 3))
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('')
    options()
    return
  }
  if (tool === 'wand' || tool === 'fill') {
    const region = flood(picture, p, tolerance, contiguous)
    if (tool === 'wand') {
      const before = snapshot(state)
      mergeSelection(region, before, selectionAction(e))
      remember(before)
      updateSelection()
    } else {
      const g = ctx(region)
      g.globalCompositeOperation = 'source-in'
      g.fillStyle = color.value
      g.fillRect(0, 0, region.width, region.height)
      commit(() => put(paint(layer, region)))
    }
    return
  }
  if (tool === 'move' && selectedLayers().some((l) => isBackground(l) || l.adjustment))
    return message('移動する画像レイヤーを選んでください。')
  if (tool === 'pen') {
    if (nearStart(p)) {
      anchor = 0
      handleIndex = 2
    } else penDown(p)
  }
  if (tool === 'lasso') pathPoints = [p]
  if (tool === 'brush' || tool === 'erase') {
    if (layer.hidden) return message('レイヤーを表示してください。')
    if (
      !maskMode &&
      (layer.children || layer.placedLayer || layer.text || layer.vectorMask || layer.adjustment)
    )
      return message('ピクセルレイヤーを選択するか、右下の ＋ で描画用レイヤーを追加してください。')
    stroke = surface(picture.width, picture.height)
    paintStroke(stroke, p, p, diameter, hardness, color.value)
    put(paint(layer, stroke, tool === 'erase'))
    draw(state.layers, state.frame, picture)
  }
  return p
}
function continueEdit(d: Drag, e: PointerEvent) {
  const p = imagePoint(e),
    layer = rowAt(d.before).layer
  if (tool === 'lasso') {
    pathPoints.push(p)
    paintOverlay()
    return
  }
  if (tool === 'pen') return penDrag(p)
  if (tool === 'move') {
    const a = pointer(e)
    for (const { path, list, index } of ordered(state)) {
      const l = rowAt(d.before, path).layer
      if (!isBackground(l) && !l.adjustment)
        list[index] = move(
          l,
          Math.round((a.x - d.startX) / view.scale),
          Math.round((a.y - d.startY) / view.scale),
          state.frame,
        )
    }
  } else if (stroke) {
    paintStroke(stroke, d.last!, p, diameter, hardness, color.value)
    put(paint(layer, stroke, tool === 'erase'))
    d.last = p
  }
  draw(state.layers, state.frame, picture)
}
function sizeDialog(action: string) {
  const { w, h } = state.frame
  const canvas = action === 'canvas'
  ask(
    canvas ? 'カンバスサイズ' : '画像解像度',
    [
      ['width', '幅 (px)', w, 1, 16384],
      ['height', '高さ (px)', h, 1, 16384],
      ['lock', '縦横比を固定', action === 'resize'],
      ['ppi', '解像度 (ppi)', Math.round(state.ppi), 1, 9600],
      ...(canvas
        ? [
            [
              'origin',
              '基準位置',
              '中央',
              ['中央', '左上', '上', '右上', '左', '右', '左下', '下', '右下'],
            ] as Parameters<typeof ask>[1][number],
          ]
        : []),
    ],
    (v) => {
      const width = Number(v.width),
        height = Number(v.height)
      validateSize(width, height)
      commit(() => {
        const next = { x: 0, y: 0, w: width, h: height }
        if (canvas) {
          const align = (first: string, last: string) =>
            v.origin.includes(first) ? 0 : v.origin.includes(last) ? 1 : 0.5
          state.layers = reframe(state.layers, state.frame, {
            ...next,
            x: Math.round((w - width) * align('左', '右')),
            y: Math.round((h - height) * align('上', '下')),
          })
        } else if (width !== w || height !== h) {
          const matrix = new DOMMatrix().scale(width / w, height / h)
          state.layers = state.layers.map((l) => transform(l, matrix, next))
        }
        clearSelection()
        state.frame = next
        state.ppi = Number(v.ppi)
        view.fitted = true
      })
    },
  )
}
function changeImage(angle: number, flipX = false, flipY = false) {
  const { w, h } = state.frame
  const radians = (angle * Math.PI) / 180,
    c = Math.abs(Math.cos(radians)),
    s = Math.abs(Math.sin(radians))
  const width = Math.ceil(w * c + h * s - 1e-7),
    height = Math.ceil(h * c + w * s - 1e-7)
  surface(width, height)
  const matrix = new DOMMatrix()
    .translate(width / 2, height / 2)
    .rotate(angle)
    .scale(flipX ? -1 : 1, flipY ? -1 : 1)
    .translate(-w / 2, -h / 2)
  const next = { x: 0, y: 0, w: width, h: height }
  commit(() => {
    state.layers = state.layers.map((l) => {
      const result = transform(l, matrix, next)
      if (isBackground(result) && angle % 90 !== 0) {
        const c = surface(width, height),
          g = ctx(c)
        g.fillStyle = 'white'
        g.fillRect(0, 0, width, height)
        g.drawImage(pixels(result), result.left ?? 0, result.top ?? 0)
        return { ...result, ...layerFrom(c, result.name ?? '背景') }
      }
      return result
    })
    clearSelection()
    state.frame = next
    view.fitted = true
  })
}
function freeTransform() {
  const layer = active()
  const items = selectedLayers()
  const multi = items.length > 1
  if (items.some((l) => isBackground(l) || l.adjustment))
    return message('画像レイヤーを選択してください。背景は複製してから変形できます。')
  if (items.some((l) => l.hidden)) return message('レイヤーを表示してから変形してください。')
  // Fit ordinary painted layers to their visible pixels, ignoring transparent padding.
  const image = pixels(layer)
  const bounds = multi
    ? extent({ children: items })
    : layer.children
      ? extent(layer)
      : layer.imageData && !layer.placedLayer && !layer.vectorMask && !layer.text
        ? alphaBounds(layer.imageData)
        : undefined
  const x = (multi || layer.children ? 0 : (layer.left ?? 0)) + (bounds?.x ?? 0),
    y = (multi || layer.children ? 0 : (layer.top ?? 0)) + (bounds?.y ?? 0)
  const w = bounds?.w ?? image.width,
    h = bounds?.h ?? image.height
  function matrix(v: Values) {
    return new DOMMatrix()
      .translate(+v.x + +v.width / 2, +v.y + +v.height / 2)
      .rotate(+v.angle)
      .scale(
        ((v.horizontal ? -1 : 1) * Number(v.width)) / w,
        ((v.vertical ? -1 : 1) * Number(v.height)) / h,
      )
      .translate(-x - w / 2, -y - h / 2)
  }
  ask(
    '自由変形',
    [
      ['x', 'X (px)', x, -32768, 32768, 0.1],
      ['y', 'Y (px)', y, -32768, 32768, 0.1],
      ['width', '幅 (px)', w, 1, 16384],
      ['height', '高さ (px)', h, 1, 16384],
      ['lock', '縦横比を固定', true],
      ['angle', '回転 (°)', 0, -360, 360, 0.1],
      ['horizontal', '左右反転', false],
      ['vertical', '上下反転', false],
    ],
    (v) => {
      if (multi) {
        const m = matrix(v)
        return commit(() => {
          for (const { list, index, layer } of ordered(state))
            list[index] = transform(layer, m, state.frame)
        })
      }
      const source =
        !layer.children && bounds && (w !== image.width || h !== image.height)
          ? {
              ...layer,
              left: x,
              top: y,
              right: x + w,
              bottom: y + h,
              imageData: ctx(image).getImageData(bounds.x, bounds.y, w, h),
            }
          : layer
      commit(() => put(transform(source, matrix(v), state.frame)))
    },
    (v) => {
      if (!v.width) return draw(state.layers, state.frame, picture)
      validateSize(+v.width, +v.height)
      draw(state.layers, state.frame, picture, { layers: new Set(items), matrix: matrix(v) })
    },
    true,
  )
  transformHandles()
}
function correction(kind: string, old?: AdjustmentLayer) {
  const title =
    kind === 'levels' ? 'レベル補正' : kind === 'hue/saturation' ? '色相・彩度' : '明るさ・コントラスト'
  const base: Layer = old
    ? active()
    : state.selection
      ? addMask({ name: title }, selection())
      : { name: title }
  function applyValue(adjustment: AdjustmentLayer) {
    commit(() => {
      const next = { ...base, adjustment }
      if (old) put(next)
      else insert(next)
    })
  }
  function preview(adjustment?: AdjustmentLayer) {
    const layers = copyTree(state.layers)
    if (adjustment)
      peers({ ...state, layers }).splice(rowAt(state).index + (old ? 0 : 1), old ? 1 : 0, {
        ...base,
        adjustment,
      })
    draw(layers, state.frame, picture)
  }
  if (kind === 'brightness/contrast') {
    const previous = old?.type === kind ? old : undefined
    const value = (v: Values): AdjustmentLayer => ({
      type: 'brightness/contrast',
      brightness: +v.b,
      contrast: +v.c,
      useLegacy: true,
    })
    ask(
      title,
      [
        ['b', '明るさ', previous?.brightness ?? 0, -150, 150],
        ['c', 'コントラスト', previous?.contrast ?? 0, -100, 100],
      ],
      (v) => applyValue(value(v)),
      (v) => preview(v.b === undefined ? undefined : value(v)),
    )
    return
  }
  const initial =
    old?.type === 'levels' || old?.type === 'hue/saturation'
      ? old
      : kind === 'levels'
        ? { type: 'levels' as const }
        : { type: 'hue/saturation' as const }
  // Histogram reflects only layers below the adjustment being edited.
  const below = rowAt(state).index + (old ? 0 : 1)
  const isolate = kind === 'levels' && below < peers(state).length
  if (isolate) draw(peers(state).slice(0, below), state.frame, picture)
  try {
    editTone(initial, !!old, applyValue, preview)
  } finally {
    if (isolate) preview()
  }
}
const alignActions = ['left', 'center', 'right', 'top', 'middle', 'bottom', 'distributeX', 'distributeY']
const pathActions = ['combine', 'subtract', 'intersect', 'exclude'] as const
let clipboard: { layers: Layer[]; links: DocumentData['psd']['linkedFiles']; frame: Rect } | undefined
function selectedLayers() {
  return ordered(state).map((r) => r.layer)
}
function insertMany(items: Layer[]) {
  const list = peers(state)
  const folder = activePath(state).slice(0, -1)
  const start =
    ordered(state)
      .filter((r) => r.list === list)
      .at(-1)!.index + 1
  list.splice(start, 0, ...items)
  selectPaths(
    state,
    items.map((_, n) => [...folder, start + n]),
  )
  maskMode = false
}
function stackAction(action: string): boolean {
  const rows = ordered(state)
  const items = rows.map((r) => r.layer)
  const layer = active()
  if (alignActions.includes(action)) {
    const target = el<HTMLSelectElement>('alignTo').value
    if (target === 'selection' && !state.selection) throw Error('先に選択範囲を作成してください。')
    const rect =
      target === 'selection'
        ? state.selection
        : target === 'canvas' || items.length === 1
          ? state.frame
          : undefined
    commit(() => align(state, action, rect))
  } else if (pathActions.some((a) => a === action)) {
    const shape = pathfinder(items, action as (typeof pathActions)[number], state.frame)
    commit(() => replaceRows(state, rows, [shape]))
  } else
    switch (action) {
      case 'group':
        {
          const children = items.map((item, i) =>
            !i && item.clipping ? { ...item, clipping: false } : item,
          )
          commit(() =>
            replaceRows(state, rows, [
              {
                name: 'グループ',
                opened: true,
                children,
                clipping: items[0].clipping,
                blendMode: 'pass through',
              },
            ]),
          )
        }
        break
      case 'ungroup':
        if (layer.mask || layer.effects)
          throw Error('グループのマスク・効果を解除してから実行してください。')
        commit(() =>
          replaceRows(
            state,
            rows,
            layer.children!.map((l) => ({
              ...l,
              hidden: layer.hidden || l.hidden,
              clipping: layer.clipping || l.clipping,
              opacity: (layer.opacity ?? 1) * (l.opacity ?? 1),
            })),
          ),
        )
        break
      case 'clip':
        commit(() => put({ ...layer, clipping: !layer.clipping }))
        break
      case 'merge': {
        const top = rows[0]
        const range =
          items.length > 1 || top.layer.children
            ? rows
            : [rowAt(state, [...top.path.slice(0, -1), top.index - 1]), top]
        const parts = range.map((r) => r.layer)
        const result = merged(parts, state.frame, parts[0].name ?? '結合レイヤー')
        commit(() => replaceRows(state, range, [result]))
        break
      }
      case 'copyLayers':
        clipboard = {
          layers: copyTree(items),
          frame: { ...state.frame },
          links: doc.psd.linkedFiles?.filter((file) =>
            Array.from(walk(items)).some((l) => l.placedLayer?.id === file.id),
          ),
        }
        message(items.length + ' レイヤーをコピーしました。Ctrl+V で貼り付けます。')
        break
      case 'pasteLayers': {
        const saved = clipboard!
        const pasted = saved.layers.map((l) => move(duplicate(l, guid), 0, 0, state.frame, saved.frame))
        const links = doc.psd.linkedFiles ?? []
        doc.psd.linkedFiles = [
          ...links,
          ...(saved.links ?? []).filter((f) => !links.some((item) => item.id === f.id)),
        ]
        commit(() => insertMany(pasted))
        break
      }
      case 'duplicate':
        if (state.picked.length === 1 && state.selection && !layer.adjustment && !layer.children)
          return false
        commit(() => insertCopies(state, rows, (l) => duplicate(l, guid)))
        break
      case 'deleteLayer':
        commit(() => replaceRows(state, rows, []))
        break
      case 'up':
      case 'down':
        commit(() => stepRows(state, rows, action === 'up' ? 1 : -1))
        break
      default:
        return false
    }
  maskMode = false
  return true
}

function layerAction(action: string) {
  if (
    editingPath &&
    [
      'group',
      'ungroup',
      'merge',
      'duplicate',
      'pasteLayers',
      'deleteLayer',
      'transform',
      'newLayer',
      ...pathActions,
    ].includes(action)
  )
    return message('先に Enter でパスを確定するか、Esc で取り消してください。')
  if (stackAction(action)) return
  const layer = active()
  const { w, h } = state.frame
  switch (action) {
    case 'embed':
      input('embed').click()
      break
    case 'style':
      styleDialog(layer, (next, preview) => {
        if (!preview) return commit(() => put(next))
        const layers = copyTree(state.layers)
        peers({ ...state, layers })[rowAt(state).index] = next
        draw(layers, state.frame, picture)
      })
      break
    case 'repair':
      commit(() => {
        const patch = repair(picture, selection())
        insert(layerFrom(patch, '周囲の色で補完'))
        clearSelection()
      })
      break
    case 'cmyk':
      if (
        confirm(
          '簡易CMYK変換で別名保存します。ICCプロファイルを使った印刷用の色合わせには対応していません。続けますか？',
        )
      )
        save('cmyk')
      break
    case 'newLayer':
      commit(() => insert(layerFrom(surface(w, h), 'レイヤー ' + (state.layers.length + 1))))
      break
    case 'duplicate':
      commit(() => {
        if (state.selection && !layer.adjustment) {
          const selected = combine(asCanvas(layer), selection(), 'destination-in')
          const { x, y, w, h } = state.selection
          const part = surface(w, h)
          ctx(part).drawImage(selected, -x, -y)
          insert(layerFrom(part, (layer.name ?? '') + ' のコピー', x, y))
          clearSelection()
        }
      })
      break
    case 'rename':
      ask('レイヤー名', [['name', '名前', layer.name ?? 'レイヤー']], (v) =>
        commit(() => put({ ...layer, name: v.name })),
      )
      break
    case 'mask':
      commit(() => {
        if (layer.mask) {
          put({ ...layer, mask: undefined })
          maskMode = false
        } else {
          put(addMask(layer, selection()))
          clearSelection()
          maskMode = true
          color.value = '#000000'
          setTool('brush')
        }
      })
      break
    case 'raster':
      commit(() => put(raster(layer)))
      break
    case 'remove': {
      const previous = strength
      strength = 100
      try {
        commit(() => put(paint(layer, selection(), true)))
      } finally {
        strength = previous
      }
      break
    }
    case 'transform':
      freeTransform()
      break
    case 'editLayer':
      editLayer()
      break
    case 'canvas':
    case 'resize':
      sizeDialog(action)
      break
    case 'rotate':
      ask('画像の回転', [['angle', '時計回り (°)', 90, -360, 360, 0.1]], (v) => changeImage(+v.angle))
      break
    case 'flipX':
      changeImage(0, true)
      break
    case 'flipY':
      changeImage(0, false, true)
      break
    case 'levels':
    case 'brightness/contrast':
    case 'hue/saturation':
      correction(action)
      break
    case 'export':
      save('export')
      break
    case 'invert':
      remember(state)
      useMask(combine(rectMask(state.frame), selection(), 'destination-out'))
      updateSelection()
      break
    case 'swap':
      ;[color.value, secondary.value] = [secondary.value, color.value]
      break
    case 'finish':
      finishPath()
      break
    case 'stop':
      pen = []
      editingPath = false
      paintOverlay()
      break
    case 'pop':
      pen.pop()
      paintOverlay()
      break
    case 'closeTab':
      if (tab && (!state.dirty || confirm('保存していない変更も閉じますか？'))) {
        tabs.splice(tabs.indexOf(tab), 1)
        if (tabs.length) switchTab(tabs[tabs.length - 1])
        else {
          tab = undefined
          undo.length = redo.length = 0
          picture.width = overlay.width = 0
          lastMask = edges = undefined
          clearSelection()
          state.layers = []
          doc.layers = []
          doc.psd = { width: 0, height: 0 }
          el('filename').textContent = ''
          el('layerList').replaceChildren()
          el('geometryPanel').hidePopover()
          showStart(false)
        }
      }
      break
  }
}
function fitRatio(s: Rect, r: number, byHeight = false) {
  const { w, h } = state.frame
  if (r) {
    const width = Math.min(w, h * r, byHeight ? s.h * r : s.w)
    s.w = Math.max(1, Math.round(width))
    s.h = Math.max(1, Math.round(width / r))
  }
  s.x = Math.min(s.x, w - s.w)
  s.y = Math.min(s.y, h - s.h)
  return s
}
function current(): Rect {
  return state.selection ? { ...state.selection } : { x: 0, y: 0, w: state.frame.w, h: state.frame.h }
}
ratio.onchange = () => {
  if (Number(ratio.value)) select(fitRatio(current(), Number(ratio.value)))
}
grid.onchange = updateSelection
for (const key of fields) {
  const input = el<HTMLInputElement>(key)
  input.onchange = () => {
    if (!Number.isFinite(input.valueAsNumber)) return updateSelection()
    const s = current()
    s[key] = clamp(Math.round(input.valueAsNumber), Number(input.min), Number(input.max))
    if (key === 'x' || key === 'y') {
      s.w = Math.min(s.w, state.frame.w - s.x)
      s.h = Math.min(s.h, state.frame.h - s.y)
      if (s.w !== current().w || s.h !== current().h) ratio.value = '0'
    }
    select(fitRatio(s, Number(ratio.value), key === 'h'))
  }
  input.onfocus = () => input.select()
}

for (const dir of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
  const handle = document.createElement('div')
  handle.className = 'handle'
  handle.dataset.dir = dir
  handle.style.left = dir.includes('w') ? '0' : dir.includes('e') ? '100%' : '50%'
  handle.style.top = dir.includes('n') ? '0' : dir.includes('s') ? '100%' : '50%'
  handle.style.cursor = dir + '-resize'
  box.append(handle)
}

type Drag = {
  id: number
  dir: string
  startX: number
  startY: number
  x: number
  y: number
  before: State
  last?: Point
  mode: string
  closePath?: boolean
}
let drag: Drag | undefined

function pointer(e: MouseEvent) {
  const rect = stage.getBoundingClientRect()
  return { x: e.clientX - rect.left, y: e.clientY - rect.top }
}

stage.onpointerdown = (e) => {
  if (drag || e.button > 1) return
  const start = pointer(e)
  const pan = tool === 'hand' || space || e.button === 1
  if (!pan && tool === 'zoom') {
    zoom(view.scale * (e.altKey ? 0.8 : 1.25), start.x, start.y)
    updateView()
    return
  }
  const before = snapshot(state)
  const target = e.target as HTMLElement
  const mode = tool === 'crop' ? 'replace' : selectionAction(e)
  let dir = pan ? 'pan' : mode === 'replace' && box.contains(target) ? target.dataset.dir || 'move' : 'draw'
  let last: Point | undefined
  if (!pan && !['crop', 'select', 'ellipse'].includes(tool)) {
    dir = 'edit'
    last = beginEdit(e, start) || undefined
    if (!last) return
  }
  stage.setPointerCapture(e.pointerId)
  drag = {
    id: e.pointerId,
    closePath: dir === 'edit' && tool === 'pen' && anchor === 0 && handleIndex === 2 && canClosePath(),
    dir,
    startX: start.x,
    startY: start.y,
    x: view.x,
    y: view.y,
    before,
    last,
    mode,
  }
  if (dir === 'edit') paintOverlay()
}
stage.onpointermove = (e) => {
  if (!drag && tool === 'pen') stage.style.cursor = nearStart(imagePoint(e)) ? 'pointer' : 'crosshair'
  if (drag?.closePath && drag.id === e.pointerId) {
    const p = pointer(e)
    if (Math.hypot(p.x - drag.startX, p.y - drag.startY) < 4) return
    drag.closePath = false
  }
  if (!drag || e.pointerId !== drag.id) return
  if (drag.dir === 'edit') return continueEdit(drag, e)
  const { dir, startX, startY, before } = drag
  const { x, y } = pointer(e)
  const dx = x - startX,
    dy = y - startY
  if (dir === 'pan') {
    view.fitted = false
    view.x = drag.x + dx
    view.y = drag.y + dy
    updateView()
    return
  }
  const { frame, selection: initial } = before
  const { scale } = view
  if (dir === 'move' && initial) {
    state.selection = {
      ...initial,
      x: clamp(initial.x + Math.round(dx / scale), 0, frame.w - initial.w),
      y: clamp(initial.y + Math.round(dy / scale), 0, frame.h - initial.h),
    }
  } else {
    let ax = clamp(Math.round((startX - view.x) / scale), 0, frame.w)
    let ay = clamp(Math.round((startY - view.y) / scale), 0, frame.h)
    let bx = clamp(Math.round((x - view.x) / scale), 0, frame.w)
    let by = clamp(Math.round((y - view.y) / scale), 0, frame.h)
    if (initial && dir !== 'draw') {
      ax = initial.x + (dir.includes('w') ? initial.w : 0)
      ay = initial.y + (dir.includes('n') ? initial.h : 0)
      bx = /[we]/.test(dir)
        ? clamp(ax + (dir.includes('w') ? -initial.w : initial.w) + Math.round(dx / scale), 0, frame.w)
        : ax + initial.w
      by = /[ns]/.test(dir)
        ? clamp(ay + (dir.includes('n') ? -initial.h : initial.h) + Math.round(dy / scale), 0, frame.h)
        : ay + initial.h
    }
    const r = e.shiftKey && tool === 'crop' ? 1 : Number(ratio.value)
    let w = Math.abs(bx - ax),
      h = Math.abs(by - ay)
    if (r) {
      const maxW = bx < ax ? ax : frame.w - ax
      const maxH = by < ay ? ay : frame.h - ay
      const width = Math.min(maxW, maxH * r, /^[ns]$/.test(dir) ? h * r : w)
      w = Math.round(width)
      h = Math.round(width / r)
    }
    if (!w || !h) return
    state.selection = { x: bx < ax ? ax - w : ax, y: by < ay ? ay - h : ay, w, h }
  }
  state.mask = undefined
  if (tool === 'ellipse') state.mask = rectMask(frame, state.selection, true)
  updateSelection()
}

stage.onpointerup = (e) => {
  if (!drag || drag.id !== e.pointerId) return
  const { before, dir, mode, closePath } = drag
  drag = undefined
  if (closePath) return finishPath()
  if (dir === 'pan' || (dir === 'edit' && tool === 'pen')) return
  if (dir === 'edit' && tool === 'lasso') {
    if (pathPoints.length < 3) {
      pathPoints = []
      paintOverlay()
      return
    }
    const mask = surface(state.frame.w, state.frame.h),
      g = ctx(mask)
    g.fillStyle = 'white'
    g.beginPath()
    for (const p of pathPoints) g.lineTo(p.x, p.y)
    g.closePath()
    g.fill()
    mergeSelection(mask, before, mode)
    pathPoints = []
  } else if (dir === 'edit') {
    state.dirty = true
    stroke = undefined
  } else {
    if (JSON.stringify(state.selection) === JSON.stringify(before.selection) && before.mask === state.mask)
      return
    if (mode !== 'replace') mergeSelection(selection(), before, mode)
  }
  remember(before)
  refresh()
}
function cancelDrag() {
  if (!drag) return
  state = drag.before
  drag = undefined
  pathPoints = []
  stroke = undefined
  refresh()
}
stage.onpointercancel = cancelDrag
stage.ondblclick = (e) => {
  if (tool === 'crop' && box.contains(e.target as Node)) apply()
}
stage.onwheel = (e) => {
  e.preventDefault()
  if (drag) return
  const { x, y } = pointer(e)
  zoom(view.scale * Math.exp(-e.deltaY * 0.002), x, y)
  updateView()
}
slider.oninput = () => {
  zoom(2 ** Number(slider.value))
  updateView()
}
function navigate(e: PointerEvent) {
  const bounds = mini.getBoundingClientRect()
  view.fitted = false
  view.x = stage.clientWidth / 2 - ((e.clientX - bounds.x) / bounds.width) * picture.width * view.scale
  view.y = stage.clientHeight / 2 - ((e.clientY - bounds.y) / bounds.height) * picture.height * view.scale
  updateView()
}
mini.onpointerdown = (e) => {
  mini.setPointerCapture(e.pointerId)
  navigate(e)
}
mini.onpointermove = (e) => {
  if (mini.hasPointerCapture(e.pointerId)) navigate(e)
}
const menus: Record<string, string[][]> = {
  file: [
    ['new', '新規作成', 'Ctrl N'],
    ['open', '開く', 'Ctrl O'],
    ['closeTab', '書類を閉じる', 'Ctrl W'],
    ['save', '名前を付けて保存…', 'Ctrl S'],
    ['embed', '画像を埋め込み配置'],
    ['cmyk', 'CMYK PSD 書き出し（簡易）'],
    ['export', '書き出し形式…', 'Ctrl Alt Shift W'],
    ['sample', 'サンプルを開く'],
  ],
  edit: [
    ['undo', '元に戻す', 'Ctrl Z'],
    ['redo', 'やり直す', 'Ctrl Shift Z'],
    ['apply', '切り抜きを適用', 'Enter'],
    ['copyLayers', 'レイヤーをコピー', 'Ctrl C'],
    ['pasteLayers', '貼り付け', 'Ctrl V'],
    ['transform', '自由変形', 'Ctrl T'],
    ['repair', '周囲の色で補完'],
    ['remove', '選択範囲を消去', 'Del'],
  ],
  image: [
    ['resize', '画像解像度'],
    ['canvas', 'カンバスサイズ'],
    ['rotate', '画像の回転'],
    ['flipX', '左右反転'],
    ['flipY', '上下反転'],
    ['brightness/contrast', '明るさ・コントラスト'],
    ['hue/saturation', '色相・彩度', 'Ctrl U'],
    ['levels', 'レベル補正', 'Ctrl L'],
  ],
  layer: [
    ['newLayer', '新規レイヤー', 'Ctrl Shift N'],
    ['duplicate', 'レイヤーの複製・選択範囲のコピー', 'Ctrl J'],
    ['group', 'レイヤーをグループ化', 'Ctrl G'],
    ['ungroup', 'グループ解除', 'Ctrl Shift G'],
    ['clip', 'クリッピングマスクを作成', 'Ctrl Alt G'],
    ['merge', 'レイヤーを結合', 'Ctrl E'],
    ['geometry', '整列・パスファインダー…'],
    ['editLayer', 'レイヤーを編集'],
    ['rename', '名前を変更'],
    ['style', 'レイヤースタイル'],
    ['raster', 'ラスタライズ'],
    ['mask', 'レイヤーマスクの追加・削除'],
    ['up', '上へ移動'],
    ['down', '下へ移動'],
    ['deleteLayer', 'レイヤーを削除'],
  ],
  selection: [
    ['all', 'すべてを選択', 'Ctrl A'],
    ['invert', '選択範囲を反転', 'Ctrl Shift I'],
    ['clear', '選択を解除', 'Esc'],
  ],
  window: [
    ['toggleAdjustments', '色調補正'],
    ['geometry', '整列・パスファインダー…'],
    ['panels', 'パネルを表示・非表示'],
  ],
  view: [
    ['plus', '拡大', '+'],
    ['minus', '縮小', '−'],
    ['actual', '100% で表示', 'Ctrl 1'],
    ['fit', '画面に合わせる', 'Ctrl 0'],
    ['panels', 'パネルを表示・非表示'],
  ],
}
function showMenu(button: HTMLElement) {
  const bounds = button.getBoundingClientRect()
  menu.replaceChildren()
  const rows = ordered(state)
  for (const [act, title, key] of menus[button.dataset.menu!]) {
    const item = document.createElement('button')
    item.dataset.act = act
    item.disabled = disabled(act, rows)
    item.textContent =
      act === 'clip' && active().clipping
        ? 'クリッピングマスクを解除'
        : act === 'merge' && state.picked.length === 1 && !active().children
          ? '下のレイヤーと結合'
          : title
    if (act === 'toggleAdjustments') {
      const visible = !adjustmentPanel.hidden && !document.body.classList.contains('collapsed')
      item.setAttribute('role', 'menuitemcheckbox')
      item.setAttribute('aria-checked', String(visible))
      if (visible) item.append(createElement(Check))
    }
    if (key) {
      const hint = document.createElement('kbd')
      hint.textContent = key
      item.append(hint)
    }
    menu.append(item)
  }
  menu.style.top = bounds.bottom + 5 + 'px'
  menu.style.left = bounds.left + 'px'
  menu.showPopover()
  button.ariaExpanded = 'true'
  menu.onbeforetoggle = (e) => {
    if ((e as ToggleEvent).newState === 'closed') button.ariaExpanded = 'false'
  }
}

function act(action: string) {
  if (drag || (start.hidden && disabled(action))) return
  switch (action) {
    default:
      try {
        layerAction(action)
      } catch (e) {
        message((e as Error).message)
      }
      break
    case 'new':
      el('geometryPanel').hidePopover()
      showStart(!!tab)
      break
    case 'open':
      file.click()
      break
    case 'sample': {
      const demoBytes = Uint8Array.from(atob(sample.split(',')[1]), (c) => c.charCodeAt(0)).buffer
      addTab(load(demoBytes, '作業前.psd'), true)
      break
    }
    case 'save':
      save()
      break
    case 'apply':
      apply()
      break
    case 'clear':
      select()
      break
    case 'undo':
      restore(undo, redo)
      break
    case 'redo':
      restore(redo, undo)
      break
    case 'all':
      setTool('select')
      select({ x: 0, y: 0, w: state.frame.w, h: state.frame.h })
      break
    case 'geometry':
      el('geometryPanel').togglePopover()
      break
    case 'toggleAdjustments':
      adjustmentPanel.hidden = !adjustmentPanel.hidden && !document.body.classList.contains('collapsed')
      document.body.classList.remove('collapsed')
      rememberPreference('adjustments', adjustmentPanel.hidden ? 'off' : 'on')
      if (!adjustmentPanel.hidden) adjustmentPanel.scrollIntoView({ block: 'nearest' })
      break
    case 'panels':
      document.body.classList.toggle('collapsed')
      break
    case 'fit':
      view.fitted = true
      updateView()
      break
    case 'plus':
      zoom(view.scale * 1.25)
      updateView()
      break
    case 'minus':
      zoom(view.scale / 1.25)
      updateView()
      break
    case 'actual':
      zoom(1)
      updateView()
      break
    case 'help':
      help.showModal()
      break
    case 'close':
      help.close()
      break
  }
}
document.addEventListener('click', (e) => {
  const button = (e.target as Element).closest('button')
  if (!button) return
  const { menu: key, act: action, tool: next } = button.dataset
  if (key) showMenu(button)
  if (next && !drag) setTool(next as Tool)
  if (action) {
    menu.hidePopover()
    act(action)
  }
})
document.addEventListener('keydown', (e) => {
  if (
    saving.open ||
    pdfDialog.open ||
    exportDialog.open ||
    settings.open ||
    help.open ||
    e.isComposing ||
    menu.matches(':popover-open')
  )
    return
  if (!start.hidden) {
    if (e.key === 'Escape' && tab) hideStart()
    if ((e.ctrlKey || e.metaKey) && ['o', 'n'].includes(e.key.toLowerCase())) {
      e.preventDefault()
      if (e.key.toLowerCase() === 'o') file.click()
    }
    return
  }
  if (e.target instanceof HTMLInputElement && ['number', 'text'].includes(e.target.type)) {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.target.blur()
    }
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's') return
    e.target.blur()
  }
  const key = e.key.toLowerCase()
  if (drag) {
    if (key === 'escape') cancelDrag()
    return
  }
  if (e.ctrlKey || e.metaKey) {
    const shortcuts: Record<string, string> = {
      s: 'save',
      n: e.shiftKey ? 'newLayer' : 'new',
      j: 'duplicate',
      g: e.altKey ? 'clip' : e.shiftKey ? 'ungroup' : 'group',
      e: 'merge',
      c: 'copyLayers',
      v: 'pasteLayers',
      w: e.altKey && e.shiftKey ? 'export' : 'closeTab',
      t: 'transform',
      u: 'hue/saturation',
      l: 'levels',
      i: 'invert',
      o: 'open',
      a: 'all',
      d: 'clear',
      z: e.shiftKey ? 'redo' : 'undo',
      y: 'redo',
      0: 'fit',
      1: 'actual',
    }
    if (shortcuts[key]) {
      e.preventDefault()
      act(shortcuts[key])
    }
    return
  }
  if (key === 'x') act('swap')
  if (key === 'delete') act('remove')
  if (tool === 'pen' && key === 'backspace') act('pop')
  const keys: Record<string, Tool> = {
    m: e.shiftKey ? 'ellipse' : 'select',
    c: 'crop',
    h: 'hand',
    z: 'zoom',
    l: 'lasso',
    t: 'text',
    p: 'pen',
    b: 'brush',
    g: 'fill',
    e: 'erase',
    w: 'wand',
    i: 'pick',
    v: 'move',
  }
  if (keys[key]) setTool(keys[key])
  if (key === ' ') {
    e.preventDefault()
    space = true
    setTool(tool)
  }
  if (key === 'enter') {
    e.preventDefault()
    act(tool === 'pen' ? 'finish' : 'apply')
  }
  if (key === 'escape') act(tool === 'pen' && pen.length ? 'stop' : 'clear')
  if (key === '+' || key === '=') act('plus')
  if (key === '-') act('minus')
  if (key.startsWith('arrow') && state.selection && !state.mask) {
    e.preventDefault()
    const s = current()
    const step = e.shiftKey ? 10 : 1
    s.x = clamp(
      s.x + step * (Number(key === 'arrowright') - Number(key === 'arrowleft')),
      0,
      state.frame.w - s.w,
    )
    s.y = clamp(
      s.y + step * (Number(key === 'arrowdown') - Number(key === 'arrowup')),
      0,
      state.frame.h - s.h,
    )
    select(s)
  }
})
function releaseHand() {
  if (space) {
    space = false
    setTool(tool)
  }
}
window.onkeyup = (e) => {
  if (e.key === ' ') releaseHand()
}
window.onblur = () => {
  releaseHand()
  cancelDrag()
}

function guid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  return Array.from(
    bytes,
    (n, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + n.toString(16).padStart(2, '0'),
  ).join('')
}
input('embed').onchange = async () => {
  const file = input('embed').files?.[0]
  input('embed').value = ''
  if (!file) return
  const target = tab
  try {
    if (!/\.(png|jpg|jpeg)$/i.test(file.name)) throw Error('PNG または JPEG を選択してください。')
    const bitmap = await createImageBitmap(file)
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (tab !== target) {
      bitmap.close()
      return
    }
    const scale = Math.min(1, state.frame.w / bitmap.width, state.frame.h / bitmap.height)
    const width = Math.max(1, Math.round(bitmap.width * scale)),
      height = Math.max(1, Math.round(bitmap.height * scale))
    const c = surface(width, height)
    ctx(c).drawImage(bitmap, 0, 0, width, height)
    const x = Math.round((state.frame.w - width) / 2),
      y = Math.round((state.frame.h - height) / 2)
    const layer = layerFrom(c, file.name, x, y)
    const id = guid()
    layer.placedLayer = {
      type: 'raster',
      id,
      placed: guid(),
      width: bitmap.width,
      height: bitmap.height,
      transform: [x, y, x + width, y, x + width, y + height, x, y + height],
    }
    bitmap.close()
    doc.psd.linkedFiles = [...(doc.psd.linkedFiles ?? []), { id, name: file.name, data: bytes }]
    commit(() => {
      insert(layer)
      clearSelection()
    })
    setTool('move')
  } catch (e) {
    message((e as Error).message)
  }
}
async function readFiles(files: File[]) {
  for (const source of files) {
    try {
      if (/\.pdf$/i.test(source.name) || source.type === 'application/pdf') {
        const result = await importPdf(source)
        if (result) {
          addTab(fromImage(result.canvas, result.title), false, result.ppi)
          setTool('move')
        }
      } else if (/\.(png|jpg|jpeg)$/i.test(source.name)) {
        const bitmap = await createImageBitmap(source)
        const c = surface(bitmap.width, bitmap.height)
        ctx(c).drawImage(bitmap, 0, 0)
        bitmap.close()
        addTab(fromImage(c, source.name))
        setTool('move')
      } else {
        const next = load(await source.arrayBuffer(), source.name)
        addTab(next)
        if (next.psd.colorMode === 4) message('CMYK を RGB に簡易変換しました。通常の保存は RGB です。')
      }
    } catch (e) {
      message('読み込みに失敗しました。' + (e as Error).message)
    }
  }
}
window.addEventListener('error', (event) => {
  if (drag) cancelDrag()
  message(event.message.replace(/^Uncaught Error: /, ''))
})
window.onbeforeunload = (e) => {
  if (tabs.some((t) => (t === tab ? state.dirty : t.state.dirty))) {
    e.preventDefault()
    e.returnValue = true
  }
}
let pending = Promise.resolve()
function enqueue(files?: FileList | null) {
  const batch = Array.from(files ?? [])
  pending = pending.then(() => readFiles(batch))
}
file.onchange = () => {
  enqueue(file.files)
  file.value = ''
}
window.ondragover = (e) => {
  e.preventDefault()
  document.body.classList.add('dragging')
}
window.ondragleave = () => document.body.classList.remove('dragging')
window.ondrop = (e) => {
  e.preventDefault()
  document.body.classList.remove('dragging')
  if (!saving.open && !settings.open && !exportDialog.open) enqueue(e.dataTransfer?.files)
}
el('backToEditor').onclick = hideStart
onCreate((canvas, title, ppi) => {
  addTab(fromImage(canvas, title), false, ppi)
  setTool('brush')
})
showStart(false)
new ResizeObserver(() => {
  if (!tab || !start.hidden) return
  thumbnail()
  updateView()
}).observe(stage)

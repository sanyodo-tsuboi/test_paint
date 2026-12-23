import { styled } from './effects'
import { readPsd, writePsd, ColorMode, type Layer, type Psd } from 'ag-psd'
import {
  validateSize,
  pixels,
  ctx,
  surface,
  data,
  adjust,
  maskCanvas,
  toAlpha,
  layerFrom,
  type Surface,
} from './pixels'

export type Rect = { x: number; y: number; w: number; h: number }
export type DocumentData = { name: string; psd: Psd; layers: Layer[] }
export const modes = {
  normal: '通常',
  multiply: '乗算',
  screen: 'スクリーン',
  overlay: 'オーバーレイ',
  darken: '比較（暗）',
  lighten: '比較（明）',
  'soft light': 'ソフトライト',
  'hard light': 'ハードライト',
  'color dodge': '覆い焼きカラー',
  'color burn': '焼き込みカラー',
  difference: '差の絶対値',
  exclusion: '除外',
  hue: '色相',
  saturation: '彩度',
  color: 'カラー',
  luminosity: '輝度',
}
export function isBackground(l: Layer) {
  return (
    !l.vectorMask && (l.nameSource === 'bgnd' || (!!l.protected?.position && !!l.transparencyProtected))
  )
}
export function* walk(layers: Layer[]): Generator<Layer> {
  for (const layer of layers) {
    yield layer
    if (layer.children) yield* walk(layer.children)
  }
}
export function load(bytes: ArrayBuffer, name: string): DocumentData {
  const header = new DataView(bytes)
  if (bytes.byteLength < 26 || header.getUint32(0) !== 0x38425053 || header.getUint16(4) !== 1)
    throw Error('PSD / PDF / PNG / JPEGを指定してください。')
  if (header.getUint16(22) !== 8 || ![ColorMode.RGB, ColorMode.CMYK].includes(header.getUint16(24)))
    throw Error('RGB または CMYK 8 bit のPSDを開いてください。')
  validateSize(header.getUint32(18), header.getUint32(14))
  const psd = readPsd(bytes, { useImageData: true, skipThumbnail: true })
  const layers: Layer[] = psd.children?.length
    ? psd.children
    : [{ name: '背景', left: 0, top: 0, imageData: psd.imageData, nameSource: 'bgnd' }]
  for (const l of walk(layers)) {
    const complexStyle =
      l.effects &&
      Object.keys(l.effects).some((k) => !['disabled', 'scale', 'stroke', 'dropShadow'].includes(k))
    const smart = l.placedLayer
    if (
      complexStyle ||
      (smart &&
        (smart.external || smart.filter || !psd.linkedFiles?.some((f) => f.id === smart.id && f.data))) ||
      l.realMask ||
      l.mask?.positionRelativeToLayer ||
      (l.blendMode && !(l.blendMode in modes) && !(l.children && l.blendMode === 'pass through')) ||
      (l.vectorMask && !l.vectorFill) ||
      (l.vectorFill && !l.imageData) ||
      (l.adjustment && !['brightness/contrast', 'hue/saturation', 'levels'].includes(l.adjustment.type))
    )
      throw Error('外部リンク、複雑な効果など未対応のレイヤーがあります。')
  }
  return { name, psd, layers }
}
export function fromImage(canvas: Surface, name: string): DocumentData {
  return {
    name,
    psd: { width: canvas.width, height: canvas.height },
    layers: [layerFrom(canvas, 'レイヤー 1')],
  }
}

export function draw(
  layers: Layer[],
  frame: Rect,
  canvas: Surface,
  preview?: { layers: Set<Layer>; matrix: DOMMatrix },
) {
  canvas.width = frame.w
  canvas.height = frame.h
  paintStack(layers, canvas)
  function paintStack(stack: Layer[], target: Surface) {
    for (let i = 0; i < stack.length; i++) {
      const layer = stack[i]
      let end = i + 1
      while (end < stack.length && stack[end].clipping) end++
      if (!layer.hidden) {
        const clipped = end > i + 1
        if (
          !clipped &&
          !preview?.layers.has(layer) &&
          layer.children &&
          layer.blendMode === 'pass through' &&
          !layer.mask &&
          !layer.effects &&
          (layer.opacity ?? 1) === 1
        ) {
          paintStack(layer.children, target)
        } else if (clipped) {
          // Use the base layer's alpha just once, including on antialiased edges.
          const group = surface(frame.w, frame.h)
          paintLayer(layer, group, false, true)
          for (let j = i + 1; j < end; j++) if (!stack[j].hidden) paintLayer(stack[j], group, true)
          const g = ctx(target)
          g.save()
          g.globalAlpha = layer.opacity ?? 1
          g.globalCompositeOperation = blend(layer)
          g.drawImage(group, 0, 0)
          g.restore()
        } else paintLayer(layer, target)
      }
      i = end - 1
    }
  }
  function blend(layer: Layer): GlobalCompositeOperation {
    return layer.blendMode && layer.blendMode !== 'normal' && layer.blendMode !== 'pass through'
      ? (layer.blendMode.replaceAll(' ', '-') as GlobalCompositeOperation)
      : 'source-over'
  }
  function paintLayer(layer: Layer, canvas: Surface, clip = false, base = false) {
    const g = ctx(canvas)
    let x = layer.left ?? 0,
      y = layer.top ?? 0
    let image = pixels(layer)
    if (layer.children) {
      x = y = 0
      image = surface(frame.w, frame.h)
      paintStack(layer.children, image)
    } else if (layer.adjustment) {
      x = y = 0
      image = surface(frame.w, frame.h)
      ctx(image).putImageData(adjust(data(canvas), layer.adjustment), 0, 0)
    }
    if (layer.mask && !layer.mask.disabled) {
      const masked = surface(frame.w, frame.h)
      const m = ctx(masked)
      m.drawImage(image, x, y)
      m.globalCompositeOperation = 'destination-in'
      m.drawImage(toAlpha(maskCanvas(layer, frame)), 0, 0)
      image = masked
      x = y = 0
    }
    if (layer.effects && !layer.effects.disabled) {
      const result = styled(image, layer.effects)
      image = result.canvas
      x -= result.pad
      y -= result.pad
    }
    g.globalAlpha = (base ? 1 : (layer.opacity ?? 1)) * (layer.fillOpacity ?? 1)
    g.globalCompositeOperation =
      clip || layer.adjustment ? 'source-atop' : base ? 'source-over' : blend(layer)
    if (preview?.layers.has(layer)) g.setTransform(preview.matrix)
    g.drawImage(image, x, y)
    if (preview?.layers.has(layer)) g.resetTransform()
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
  }
}

function shifted(value: number, delta: number, oldSize: number, size: number) {
  const precision = 2 ** 24
  if (Math.abs(value - Math.round(value)) <= oldSize / (2 * precision)) value = Math.round(value)
  const fixed = Math.round(((value + delta) * precision) / size)
  if (Math.abs(fixed) >= 2 ** 31) throw Error('パスを保持するにはキャンバスを広げてください。')
  return (fixed * size) / precision
}
function adjustPlaced(layer: Layer, matrix: DOMMatrix) {
  const placed = layer.placedLayer
  if (!placed) return
  for (const points of new Set([placed.transform, placed.nonAffineTransform])) {
    if (!points) continue
    for (let n = 0; n < points.length; n += 2) {
      const p = matrix.transformPoint({ x: points[n], y: points[n + 1] })
      points[n] = p.x
      points[n + 1] = p.y
    }
  }
}
export function move(layer: Layer, dx: number, dy: number, frame: Rect, old = frame): Layer {
  const { imageData, mask, children, ...meta } = layer
  const next: Layer = { ...structuredClone(meta), imageData }
  if (children) next.children = children.map((l) => move(l, dx, dy, frame, old))
  next.left = (layer.left ?? 0) + dx
  next.top = (layer.top ?? 0) + dy
  next.right = next.left + (imageData?.width ?? 0)
  next.bottom = next.top + (imageData?.height ?? 0)
  if (mask)
    next.mask = {
      ...mask,
      left: (mask.left ?? 0) + dx,
      top: (mask.top ?? 0) + dy,
      right: (mask.right ?? 0) + dx,
      bottom: (mask.bottom ?? 0) + dy,
    }
  const offset = (p?: { x: number; y: number }) => {
    if (p) {
      p.x += dx
      p.y += dy
    }
  }
  offset(next.referencePoint)
  adjustPlaced(next, new DOMMatrix().translate(dx, dy))
  if (next.text) {
    const transform = next.text.transform ?? [1, 0, 0, 1, 0, 0]
    transform[4] += dx
    transform[5] += dy
    next.text.transform = transform
  }
  for (const path of next.vectorMask?.paths ?? [])
    for (const knot of path.knots) {
      for (let i = 0; i < 6; i += 2) {
        knot.points[i] = shifted(knot.points[i], dx, old.w, frame.w)
        knot.points[i + 1] = shifted(knot.points[i + 1], dy, old.h, frame.h)
      }
    }
  for (const item of next.vectorOrigination?.keyDescriptorList ?? []) {
    const bounds = item.keyOriginShapeBoundingBox
    if (bounds) {
      bounds.top.value += dy
      bounds.bottom.value += dy
      bounds.left.value += dx
      bounds.right.value += dx
    }
    item.keyOriginBoxCorners?.forEach(offset)
    item.keyOriginPolyTrueRectCorners?.forEach(offset)
    item.keyOriginPolyPreviousTightBoxCorners?.forEach(offset)
    offset(item.keyOriginLineStart)
    offset(item.keyOriginLineEnd)
    if (item.transform) {
      item.transform[4] += dx
      item.transform[5] += dy
    }
  }
  return next
}
export function reframe(layers: Layer[], old: Rect, frame: Rect) {
  return layers.map((layer) => {
    if (!isBackground(layer)) return move(layer, -frame.x, -frame.y, frame, old)
    const bg = surface(frame.w, frame.h)
    const g = ctx(bg)
    g.fillStyle = 'white'
    g.fillRect(0, 0, frame.w, frame.h)
    g.drawImage(pixels(layer), -frame.x, -frame.y)
    return { ...layer, ...layerFrom(bg, layer.name ?? '背景'), opacity: layer.opacity }
  })
}

export function transform(layer: Layer, matrix: DOMMatrix, frame: Rect): Layer {
  const { imageData, mask, children, ...meta } = layer
  const next = structuredClone(meta) as Layer
  if (children) next.children = children.map((l) => transform(l, matrix, frame))
  function resample(source: Layer) {
    const img = pixels(source)
    const x = source.left ?? 0,
      y = source.top ?? 0
    const points = [
      [x, y],
      [x + img.width, y],
      [x, y + img.height],
      [x + img.width, y + img.height],
    ].map(([x, y]) => matrix.transformPoint({ x, y }))
    const left = Math.floor(Math.min(...points.map((p) => p.x)) + 1e-7)
    const top = Math.floor(Math.min(...points.map((p) => p.y)) + 1e-7)
    const w = Math.ceil(Math.max(...points.map((p) => p.x)) - 1e-7) - left
    const h = Math.ceil(Math.max(...points.map((p) => p.y)) - 1e-7) - top
    const c = surface(w, h)
    const g = ctx(c)
    g.translate(-left, -top)
    g.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f)
    g.imageSmoothingQuality = 'high'
    g.drawImage(img, x, y)
    return { imageData: data(c), left, top, right: left + w, bottom: top + h }
  }
  adjustPlaced(next, matrix)
  if (imageData) Object.assign(next, resample(layer))
  if (mask) next.mask = { ...mask, ...resample(mask) }
  if (next.text) {
    const t = matrix.multiply(new DOMMatrix(next.text.transform))
    next.text.transform = [t.a, t.b, t.c, t.d, t.e, t.f]
  }
  if (next.vectorMask) {
    delete next.vectorOrigination
    delete next.referencePoint
    for (const path of next.vectorMask.paths)
      for (const knot of path.knots) {
        for (let i = 0; i < 6; i += 2) {
          const p = matrix.transformPoint({ x: knot.points[i], y: knot.points[i + 1] })
          knot.points[i] = shifted(p.x, 0, frame.w, frame.w)
          knot.points[i + 1] = shifted(p.y, 0, frame.h, frame.h)
        }
      }
    if (next.vectorStroke?.lineWidth)
      next.vectorStroke.lineWidth.value *= Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c))
  }
  return next
}

export function encode(doc: DocumentData, layers: Layer[], canvas: Surface, ppi: number, cmyk = false) {
  const { iccProfile, resolutionInfo } = doc.psd.imageResources ?? {}
  function prepare(layer: Layer): Layer {
    const { imageData, mask, children, ...metadata } = layer
    return {
      ...structuredClone(metadata),
      children: children?.map(prepare),
      imageData,
      mask: mask ? { ...mask } : undefined,
    }
  }
  const children = layers.map(prepare)
  const linkedFiles = doc.psd.linkedFiles?.filter((file) =>
    Array.from(walk(layers)).some((layer) => layer.placedLayer?.id === file.id),
  )
  return writePsd(
    {
      width: canvas.width,
      height: canvas.height,
      children,
      canvas,
      linkedFiles,
      colorMode: cmyk ? ColorMode.CMYK : ColorMode.RGB,
      imageResources: {
        iccProfile: !cmyk && doc.psd.colorMode === ColorMode.RGB ? iccProfile : undefined,
        resolutionInfo: {
          widthUnit: 'Inches',
          heightUnit: 'Inches',
          ...resolutionInfo,
          horizontalResolution: ppi,
          verticalResolution: ppi,
          horizontalResolutionUnit: 'PPI',
          verticalResolutionUnit: 'PPI',
        },
      },
    },
    { noBackground: !isBackground(layers[0]), generateThumbnail: true },
  )
}

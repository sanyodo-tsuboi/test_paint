import type { LevelsAdjustment, LevelsAdjustmentChannel, HueSaturationAdjustment } from 'ag-psd'
import { settings } from './controls'
import { adjust, ctx, hueBands } from './pixels'
import { el, clamp, picture } from './view'

type Tone = LevelsAdjustment | HueSaturationAdjustment
function node<K extends keyof HTMLElementTagNameMap>(
  parent: HTMLElement,
  tag: K,
  className = '',
  text = '',
) {
  const child = document.createElement(tag)
  child.className = className
  child.textContent = text
  parent.append(child)
  return child
}
function choices(parent: HTMLElement, title: string, items: string[]) {
  const row = node(parent, 'label')
  node(row, 'span', '', title)
  const select = node(row, 'select')
  items.forEach((t) => select.add(new Option(t)))
  return select
}
function check(parent: HTMLElement, title: string, checked = false) {
  const row = node(parent, 'label', 'tick')
  const input = node(row, 'input')
  input.type = 'checkbox'
  input.checked = checked
  row.append(title)
  return input
}
function control(
  parent: HTMLElement,
  type: string,
  name: string,
  label: string,
  min: number,
  max: number,
  step = 1,
) {
  const field = node(parent, 'input')
  field.type = type
  field.name = name
  field.ariaLabel = label
  field.min = String(min)
  field.max = String(max)
  field.step = String(step)
  field.required = true
  return field
}

export function editTone(
  initial: Tone,
  existing: boolean,
  accept: (value: Tone) => void,
  preview: (value?: Tone) => void,
) {
  const form = settings.querySelector('form')!
  const body = el('controls')
  const error = el('error')
  const levels = initial.type === 'levels'
  settings.className = 'preview tone'
  el('title').textContent = levels ? 'レベル補正' : '色相・彩度'
  body.replaceChildren()
  error.textContent = ''
  const preset = choices(body, 'プリセット', [
    '初期設定',
    ...(levels ? ['コントラストを強く', '明るく', '暗く'] : ['鮮やかに', 'モノクロ', 'セピア']),
    'カスタム',
  ])
  preset.options[4].disabled = true
  preset.selectedIndex = existing ? 4 : 0
  const editor = node(body, 'div', 'tone-body')
  const bottom = node(body, 'div', 'tone-bottom')
  const reset = node(bottom, 'button', 'outline', 'リセット')
  reset.type = 'button'
  const live = check(bottom, 'プレビュー', true)
  let frame = 0
  let current: () => Tone
  function refresh() {
    error.textContent = ''
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      try {
        preview(live.checked ? current() : undefined)
      } catch (e) {
        error.textContent = (e as Error).message
      }
    })
  }
  function changed() {
    preset.selectedIndex = 4
    refresh()
  }
  const ui =
    initial.type === 'levels' ? levelsUI(editor, initial, changed) : hueUI(editor, initial, changed)
  current = ui.value
  preset.onchange = () => {
    ui.preset(preset.selectedIndex)
    refresh()
  }
  reset.onclick = () => {
    preset.selectedIndex = 0
    ui.preset(0)
    refresh()
  }
  live.onchange = refresh
  form.oninput = null
  form.onsubmit = (e) => {
    e.preventDefault()
    cancelAnimationFrame(frame)
    try {
      accept(current())
      settings.close()
    } catch (err) {
      error.textContent = (err as Error).message
    }
  }
  function cancel() {
    cancelAnimationFrame(frame)
    preview()
  }
  el('cancel').onclick = () => {
    cancel()
    settings.close()
  }
  settings.oncancel = cancel
  settings.showModal()
}

function histogram() {
  const bins = Array.from({ length: 4 }, () => new Uint32Array(256))
  const g = ctx(picture)
  for (let y = 0; y < picture.height; y += 128) {
    const pixels = g.getImageData(0, y, picture.width, Math.min(128, picture.height - y)).data
    for (let i = 0; i < pixels.length; i += 4) {
      if (!pixels[i + 3]) continue
      for (let c = 0; c < 3; c++) {
        const v = pixels[i + c]
        bins[0][v]++
        bins[c + 1][v]++
      }
    }
  }
  return bins
}
const defaults: LevelsAdjustmentChannel = {
  shadowInput: 0,
  highlightInput: 255,
  midtoneInput: 1,
  shadowOutput: 0,
  highlightOutput: 255,
}
function levelsUI(body: HTMLElement, source: LevelsAdjustment, changed: () => void) {
  const bins = histogram()
  const channel = choices(body, 'チャンネル', ['RGB', 'レッド', 'グリーン', 'ブルー'])
  node(body, 'div', 'tone-caption', '入力レベル')
  const chart = node(body, 'canvas')
  chart.width = 256
  chart.height = 100
  chart.ariaLabel = '入力レベルのヒストグラム'
  const input = node(body, 'div', 'level-range')
  const inputs = node(body, 'div', 'level-numbers')
  node(body, 'div', 'tone-caption', '出力レベル')
  node(body, 'div', 'ramp')
  const output = node(body, 'div', 'level-range')
  const outputs = node(body, 'div', 'level-numbers')
  const numbers = [
    control(inputs, 'number', 'black', '入力 黒', 0, 254),
    control(inputs, 'number', 'mid', '入力 中間調', 0.1, 9.99, 0.01),
    control(inputs, 'number', 'white', '入力 白', 1, 255),
    control(outputs, 'number', 'outBlack', '出力 黒', 0, 255),
    control(outputs, 'number', 'outWhite', '出力 白', 0, 255),
  ]
  const handles = numbers.map((f, i) =>
    control(i < 3 ? input : output, 'range', f.name + 'Slider', f.ariaLabel!, 0, 255, i === 1 ? 0.001 : 1),
  )
  let channels = structuredClone(source.channels ?? [])
  while (channels.length < 4) channels.push({ ...defaults })
  const active = () => channels[channel.selectedIndex]
  function display(keep?: HTMLInputElement) {
    const v = active(),
      b = v.shadowInput,
      w = v.highlightInput
    const middle = b + ((w - b) * (1 - Math.log10(v.midtoneInput))) / 2
    const values = [b, v.midtoneInput, w, v.shadowOutput, v.highlightOutput]
    values.forEach((value, i) => {
      if (numbers[i] !== keep) numbers[i].value = i === 1 ? value.toFixed(2) : String(value)
      handles[i].value = String(i === 1 ? middle : value)
    })
    numbers[0].max = String(w - 1)
    numbers[2].min = String(b + 1)
  }
  function plot() {
    const g = ctx(chart)
    const data = bins[channel.selectedIndex]
    const max = Math.max(1, ...data)
    g.clearRect(0, 0, 256, 100)
    g.fillStyle = ['#dadfe5', '#ff817a', '#82d795', '#77b8fe'][channel.selectedIndex]
    data.forEach((n, i) => {
      if (n) g.fillRect(i, 100, 1, -Math.max(1, 98 * Math.sqrt(n / max)))
    })
    display()
  }
  const keys = ['shadowInput', 'midtoneInput', 'highlightInput', 'shadowOutput', 'highlightOutput'] as const
  for (const [i, f] of numbers.entries()) {
    f.oninput = () => {
      if (!f.validity.valid) return
      active()[keys[i]] = f.valueAsNumber
      display(f)
      changed()
    }
    handles[i].oninput = () => {
      let v = handles[i].valueAsNumber
      const { shadowInput: b, highlightInput: w } = active()
      if (i === 1) v = Math.round(100 * 10 ** (1 - 2 * clamp((v - b) / (w - b), 0, 1))) / 100
      active()[keys[i]] = clamp(v, +f.min, +f.max)
      display()
      changed()
    }
  }
  channel.onchange = plot
  plot()
  return {
    value: (): LevelsAdjustment => ({ ...source, channels }),
    preset: (i: number) => {
      channels = Array.from({ length: 4 }, () => ({ ...defaults }))
      channel.selectedIndex = 0
      if (i === 1) Object.assign(active(), { shadowInput: 25, highlightInput: 230 })
      if (i === 2) active().midtoneInput = 1.35
      if (i === 3) active().midtoneInput = 0.75
      plot()
    },
  }
}

function hueUI(body: HTMLElement, source: HueSaturationAdjustment, changed: () => void) {
  const target = choices(body, '編集', [
    'マスター',
    'レッド系',
    'イエロー系',
    'グリーン系',
    'シアン系',
    'ブルー系',
    'マゼンタ系',
  ])
  const sliders = ['色相', '彩度', '明度'].map((label, i) => {
    const row = node(body, 'div', 'hue-row')
    node(row, 'span', '', label)
    const max = i === 0 ? 180 : 100
    const key = ['h', 's', 'l'][i]
    const number = control(row, 'number', key, label, -max, max)
    const range = control(row, 'range', key + 'Slider', label + ' スライダー', -max, max)
    return { range, number }
  })
  const compare = node(body, 'canvas', 'spectrum')
  compare.width = 360
  compare.height = 2
  compare.title = '上段は補正前、下段は補正後'
  const tint = check(body, '色彩の統一', !!source.colorize)
  const g = ctx(compare)
  for (let i = 0; i < 360; i++) {
    g.fillStyle = 'hsl(' + i + ' 100% 50%)'
    g.fillRect(i, 0, 1, 1)
  }
  const neutral = { hue: 0, saturation: 0, lightness: 0 }
  let model = structuredClone(source)
  function active() {
    if (tint.checked) return (model.colorization ??= { hue: 0, saturation: 25, lightness: 0 })
    if (!target.selectedIndex) return (model.master ??= { ...neutral })
    const index = target.selectedIndex - 1
    const key = hueBands[index]
    const v = (model[key] ??= { ...neutral, a: 0, b: 0, c: 0, d: 0 })
    if (v.a === v.b && v.b === v.c && v.c === v.d) {
      const center = index * 60
      Object.assign(v, {
        a: (center + 315) % 360,
        b: (center + 345) % 360,
        c: (center + 15) % 360,
        d: (center + 45) % 360,
      })
    }
    return v
  }
  const keys = ['hue', 'saturation', 'lightness'] as const
  function redraw() {
    g.putImageData(adjust(g.getImageData(0, 0, 360, 1), model), 0, 1)
    const hue = active().hue
    sliders[1].range.style.background = 'linear-gradient(90deg,#888,hsl(' + hue + ' 100% 50%))'
  }
  function sync() {
    target.disabled = tint.checked
    for (const [i, { range, number }] of sliders.entries()) {
      const max = i === 0 ? (tint.checked ? 360 : 180) : 100
      range.min = number.min = String(tint.checked && i !== 2 ? 0 : -max)
      range.max = number.max = String(max)
      range.value = number.value = String(active()[keys[i]])
    }
    redraw()
  }
  sliders.forEach(({ number, range }, i) => {
    for (const field of [number, range])
      field.oninput = () => {
        if (!field.validity.valid) return
        active()[keys[i]] = field.valueAsNumber
        if (field === range) number.value = field.value
        else range.value = field.value
        redraw()
        changed()
      }
  })
  target.onchange = sync
  tint.onchange = () => {
    model.colorize = tint.checked
    target.selectedIndex = 0
    sync()
    changed()
  }
  sync()
  return {
    value: () => model,
    preset: (i: number) => {
      model = {
        type: 'hue/saturation',
        master: { ...neutral, saturation: [0, 30, -100, 0][i] },
        colorize: i === 3,
      }
      if (i === 3) model.colorization = { hue: 35, saturation: 30, lightness: 0 }
      tint.checked = !!model.colorize
      target.selectedIndex = 0
      sync()
    },
  }
}

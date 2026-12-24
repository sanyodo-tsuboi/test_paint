import { createElement, Check } from 'lucide'
import { ctx, surface, type Surface } from './pixels'
import { el } from './view'

const presets = [
  { name: 'オリジナル 700', category: 'オリジナルサイズ', w: 700, h: 700, ppi: 72, art: 'mint' },
  { name: 'オリジナル 600', category: 'オリジナルサイズ', w: 600, h: 600, ppi: 72, art: 'iris' },
  { name: 'フル HD', category: '画面', w: 1920, h: 1080, ppi: 72, art: 'lagoon' },
  { name: 'A4', category: '印刷', w: 2480, h: 3508, ppi: 300, art: 'dusk' },
  { name: '正方形', category: 'SNS', w: 1080, h: 1080, ppi: 72, art: 'bloom' },
  { name: 'ストーリー', category: 'SNS', w: 1080, h: 1920, ppi: 72, art: 'wave' },
  { name: '名刺', category: '印刷', w: 1075, h: 650, ppi: 300, art: 'sunset' },
  { name: '4K UHD', category: '画面', w: 3840, h: 2160, ppi: 72, art: 'night' },
]

export const start = el('start')
const form = el<HTMLFormElement>('createDocument')
const name = el<HTMLInputElement>('newName')
const width = el<HTMLInputElement>('newWidth')
const height = el<HTMLInputElement>('newHeight')
const ppi = el<HTMLInputElement>('newPpi')
const error = el('newError')
const categories = el('categories').querySelectorAll('button')

function updatePreset() {
  error.textContent = ''
  buttons.forEach((button, i) => {
    const preset = presets[i]
    button.ariaPressed = String(
      preset.w === width.valueAsNumber &&
        preset.h === height.valueAsNumber &&
        preset.ppi === ppi.valueAsNumber,
    )
  })
}

const buttons = presets.map((preset) => {
  const button = document.createElement('button')
  button.type = 'button'
  const picture = document.createElement('span')
  picture.className = 'preset-image'
  const poster = document.createElement('i')
  poster.className = preset.art
  poster.style.setProperty('--ratio', String(preset.w / preset.h))
  picture.append(poster, createElement(Check))
  const size = document.createElement('small')
  size.textContent = preset.w + ' × ' + preset.h + ' px'
  button.append(picture, preset.name, size)
  button.onclick = () => {
    width.valueAsNumber = preset.w
    height.valueAsNumber = preset.h
    ppi.valueAsNumber = preset.ppi
    updatePreset()
  }
  button.ondblclick = () => form.requestSubmit()
  button.title = 'ダブルクリックでこのサイズを作成'
  el('presets').append(button)
  return button
})

categories.forEach((filter) => {
  filter.onclick = () => {
    categories.forEach((button) => (button.ariaPressed = String(filter === button)))
    buttons.forEach((button, index) => {
      button.hidden = filter !== categories[0] && filter.textContent !== presets[index].category
    })
  }
})

el('swapSize').onclick = () => {
  const previous = width.value
  width.value = height.value
  height.value = previous
  updatePreset()
}
form.oninput = updatePreset

export function showStart(hasDocument: boolean) {
  document.body.classList.add('starting')
  start.hidden = false
  el('backToEditor').hidden = !hasDocument
  form.reset()
  categories[0].click()
  buttons[0].click()
}

export function hideStart() {
  document.body.classList.remove('starting')
  start.hidden = true
}

export function onCreate(create: (canvas: Surface, title: string, ppi: number) => void) {
  form.onsubmit = (e) => {
    e.preventDefault()
    const base = name.value
      .trim()
      .replace(/\.psd$/i, '')
      .trim()
    if (!base || /[\\/:*?"<>|]/.test(base)) {
      error.textContent = 'ファイル名に使用できる名前を入力してください。'
      return
    }
    try {
      const canvas = surface(width.valueAsNumber, height.valueAsNumber)
      const background = new FormData(form).get('background')
      if (background !== 'transparent') {
        const g = ctx(canvas)
        g.fillStyle = String(background)
        g.fillRect(0, 0, canvas.width, canvas.height)
      }
      create(canvas, base + '.psd', ppi.valueAsNumber)
    } catch (reason) {
      error.textContent = (reason as Error).message
    }
  }
}

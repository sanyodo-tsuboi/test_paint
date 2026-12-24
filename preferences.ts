import { createElement, Star, ListFilter } from 'lucide'

// Session fallback also supports environments with local storage disabled.
const memory = new Map<string, string>()
export function preference(key: string) {
  try {
    return memory.get(key) ?? localStorage.getItem('framecut.' + key)
  } catch {
    return memory.get(key)
  }
}
export function rememberPreference(key: string, value: string) {
  memory.set(key, value)
  try {
    localStorage.setItem('framecut.' + key, value)
  } catch {
    /* session only */
  }
}

export function fontFavorites(select: HTMLSelectElement) {
  const options = Array.from(select.options)
  const stars = new Set((preference('fonts') ?? '').split('\n').filter(Boolean))
  const tools = document.createElement('div')
  tools.className = 'font-tools'
  const button = (title: string, icon: typeof Star) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.title = title
    b.setAttribute('aria-label', title)
    b.append(createElement(icon))
    return b
  }
  const favorite = button('お気に入りに追加・解除', Star)
  const filter = button('お気に入りのみ表示', ListFilter)
  select.parentElement!.after(tools)
  const caption = document.createElement('span')
  tools.append(caption, favorite, filter)
  let only = false
  function update() {
    const matches = options.filter((o) => stars.has(o.value))
    if (!matches.length) only = false
    if (only && !stars.has(select.value)) select.value = matches[0].value
    for (const o of options) {
      const marked = stars.has(o.value)
      o.textContent = (marked ? '★  ' : '') + o.value
      o.hidden = only && !marked
    }
    caption.textContent = only ? 'お気に入りのみ' : 'お気に入り（' + matches.length + '）'
    filter.disabled = !matches.length
    filter.ariaPressed = String(only)
    favorite.ariaPressed = String(stars.has(select.value))
  }
  favorite.onclick = () => {
    if (!stars.delete(select.value)) stars.add(select.value)
    rememberPreference('fonts', [...stars].join('\n'))
    update()
  }
  filter.onclick = () => {
    only = !only
    update()
  }
  select.onchange = update
  update()
}

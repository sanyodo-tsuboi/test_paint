import { dropPosition, isBackground, ordered, relocate, type LayerTree, type Placement } from './layer-tree'

function pathOf(row: HTMLElement) {
  return row.dataset.path!.split('/').map(Number)
}

// Use pointer capture instead of file drag events: dragging a layer must not
// trigger the desktop's file importer or start a drag on the canvas.
export function attachLayerDrag(
  list: HTMLElement,
  state: () => LayerTree,
  enabled: () => boolean,
  commit: (change: () => void) => void,
  message: (text: string) => void,
) {
  list.addEventListener('pointerdown', (start) => {
    const origin = start.target as HTMLElement
    const source = origin.closest<HTMLElement>('.layer')
    if (!source || origin.closest('button') || start.button !== 0 || !start.isPrimary || !enabled()) return
    const s = state()
    const rows = ordered(s, source.classList.contains('active') ? s.picked : [pathOf(source)])
    const sidebar = list.closest<HTMLElement>('.sidebar')!
    const controller = new AbortController()
    const opts = { capture: true, signal: controller.signal }
    let x = start.clientX,
      y = start.clientY,
      frame = 0
    let marker: HTMLElement | undefined
    let badge: HTMLElement | undefined
    let dest: { path: number[]; placement: Placement } | undefined
    function clear() {
      if (marker) delete marker.dataset.drop
      marker = dest = undefined
    }
    function stop() {
      controller.abort()
      cancelAnimationFrame(frame)
      if (list.hasPointerCapture(start.pointerId)) list.releasePointerCapture(start.pointerId)
      clear()
      badge?.remove()
      list.classList.remove('moving')
      list.querySelectorAll('.lifting').forEach((el) => el.classList.remove('lifting'))
    }
    function locate() {
      clear()
      // Include the narrow gap separating rows as a valid insertion target.
      const hit = (dy: number) => document.elementFromPoint(x, y + dy)?.closest<HTMLElement>('.layer')
      const row = hit(0) ?? hit(-2) ?? hit(2)
      let label = 'ここには移動できません'
      if (row && list.contains(row)) {
        const box = row.getBoundingClientRect()
        const part = (y - box.top) / box.height
        const group = row.classList.contains('group-row')
        const placement = group && part >= 0.25 && part <= 0.75 ? 'inside' : part < 0.5 ? 'above' : 'below'
        const path = pathOf(row)
        if (dropPosition(s, rows, path, placement)) {
          dest = { path, placement }
          marker = row
          if (group && placement === 'below') {
            // Below an expanded folder means below its entire subtree.
            while (
              marker.nextElementSibling instanceof HTMLElement &&
              marker.nextElementSibling.dataset.path?.startsWith(row.dataset.path + '/')
            ) {
              marker = marker.nextElementSibling
            }
          }
          marker.dataset.drop = placement
          marker.style.setProperty('--indent', 4 + (path.length - 1) * 13 + 'px')
          label =
            placement === 'inside' ? 'グループに入れる' : placement === 'above' ? '上に移動' : '下に移動'
        }
      }
      if (badge) {
        badge.textContent = (dest ? rows.length + ' 件 ・ ' : '') + label
        badge.classList.toggle('invalid', !dest)
        badge.style.left = Math.max(4, x - badge.offsetWidth - 12) + 'px'
        badge.style.top = Math.min(innerHeight - badge.offsetHeight - 4, y + 12) + 'px'
      }
    }
    function scroll() {
      const box = list.getBoundingClientRect(),
        clip = sidebar.getBoundingClientRect()
      const top = Math.max(box.top, clip.top),
        bottom = Math.min(box.bottom, clip.bottom)
      if (x >= box.left && x <= box.right && y >= top - 12 && y <= bottom + 12) {
        const speed = y < top + 16 ? -6 : y > bottom - 16 ? 6 : 0
        if (speed) {
          const before = list.scrollTop,
            sidebarBefore = sidebar.scrollTop
          list.scrollTop += speed
          if (before === list.scrollTop) {
            if (speed < 0 && box.top < clip.top) sidebar.scrollTop -= Math.min(-speed, clip.top - box.top)
            if (speed > 0 && box.bottom > clip.bottom)
              sidebar.scrollTop += Math.min(speed, box.bottom - clip.bottom)
          }
          if (before !== list.scrollTop || sidebarBefore !== sidebar.scrollTop) locate()
        }
      }
      frame = requestAnimationFrame(scroll)
    }
    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== start.pointerId) return
        x = e.clientX
        y = e.clientY
        if (!source.isConnected || s !== state() || !enabled()) return stop()
        if (!badge) {
          if (Math.hypot(x - start.clientX, y - start.clientY) < 5) return
          if (rows.some((r) => isBackground(r.layer))) {
            message('背景は固定されています。複製してから移動してください。')
            return stop()
          }
          list.setPointerCapture(start.pointerId)
          list.classList.add('moving')
          for (const r of rows)
            list.querySelector('[data-path="' + r.path.join('/') + '"]')?.classList.add('lifting')
          badge = document.createElement('div')
          badge.className = 'layer-drag-badge'
          document.body.append(badge)
          frame = requestAnimationFrame(scroll)
        }
        locate()
      },
      opts,
    )
    window.addEventListener(
      'pointerup',
      (e) => {
        if (e.pointerId !== start.pointerId) return
        if (!badge || !source.isConnected || s !== state() || !enabled()) return stop()
        x = e.clientX
        y = e.clientY
        locate()
        const drop = dest
        stop()
        if (drop) {
          try {
            commit(() => relocate(s, rows, drop.path, drop.placement))
          } catch (error) {
            message((error as Error).message)
          }
        }
      },
      opts,
    )
    window.addEventListener(
      'keydown',
      (e) => {
        if (!badge) return
        e.preventDefault()
        e.stopPropagation()
        if (e.key === 'Escape') stop()
      },
      opts,
    )
    window.addEventListener('blur', stop, { signal: controller.signal })
    window.addEventListener('pointercancel', stop, opts)
    list.addEventListener('lostpointercapture', stop, opts)
  })
}

// Far views use a short-link spanning forest. Suppression never changes the graph or selection.
import { $ } from './ui.js'
import { readPref, remember } from './preferences.js'

export function backbone(items, links) {
  const parent = new Map()
  function root(id) {
    while (parent.has(id)) {
      const next = parent.get(id)
      if (parent.has(next)) parent.set(id, parent.get(next))
      id = next
    }
    return id
  }
  const ranked = links.map(edge => {
    const a = items.get(edge.from)
    const b = items.get(edge.to)
    return { edge, distance:Math.hypot(a.x-b.x, a.y-b.y) }
  })
  const kept = new Set()
  for (const { edge } of ranked.sort((a,b) => a.distance-b.distance)) {
    const a = root(edge.from)
    const b = root(edge.to)
    if (a === b) continue
    parent.set(a, b)
    kept.add(edge.id)
  }
  return kept
}

const system = matchMedia('(prefers-reduced-motion: reduce)')
const control = $('reduceMotion')
const key = 'swt.reduceMotion'
let flight

export function initMotion() {
  control.checked = readPref(key) === 'true'
  control.onchange = () => {
    stopMotion()
    remember(key, String(control.checked))
  }
  function followSystem() {
    if (system.matches) stopMotion()
    control.disabled = system.matches
    control.parentElement.title = system.matches ? '已按系统偏好减弱动画' : '关闭定位与回到近景的镜头过渡'
    control.parentElement.classList.toggle('system', system.matches)
    if (system.matches) {
      control.dataset.previous = String(control.checked)
      control.checked = true
    } else if (control.dataset.previous) {
      control.checked = control.dataset.previous === 'true'
    }
  }
  followSystem()
  system.addEventListener('change', followSystem)
}

export function stopMotion() {
  flight?.cancel()
  flight = null
}

export function moveCamera(previous) {
  const plane = $('plane')
  if (control.checked || system.matches || previous === plane.style.transform) return
  flight = plane.animate([{ transform:previous }, { transform:plane.style.transform }],
    { duration:200, easing:'ease-out' })
}

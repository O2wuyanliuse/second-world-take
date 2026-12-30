// Index real placements and one-hop suggestions on known canvases, never recursively create canvases.
import { $, el, button, typeLabel } from './ui.js'
import { layoutFor } from './local.js'
import { searchableText, cardSummary } from './nodeTypes.js'

let sections = []
let locate
let current
const results = $('results')

function indexCanvases(w) {
  const { graph, view } = w
  const nodes = new Map(graph.nodes.map(n => [n.id, n]))
  const numbers = new Map()
  const counts = new Map()
  for (const n of nodes.values()) {
    counts.set(n.title, (counts.get(n.title) || 0) + 1)
    numbers.set(n.id, numbers.size + 1)
  }
  const title = n => n.title + (counts.get(n.title) > 1 ? ' #' + numbers.get(n.id) : '')
  const canvases = new Map()
  function ensure(id) {
    if (!canvases.has(id)) canvases.set(id, { id, placements:[], links:[] })
    return canvases.get(id)
  }
  ensure(view.canvasId)
  ensure('root')
  for (const p of graph.placements) ensure(p.canvasId).placements.push(p)
  for (const frame of view.trail) ensure(frame.canvasId)
  for (const l of graph.links) {
    canvases.get(l.from)?.links.push(l)
    canvases.get(l.to)?.links.push(l)
  }
  return Array.from(canvases.values(), part => {
    const id = part.id
    const label = id === 'root' ? '根画布' : title(nodes.get(id)) + ' · 局部'
    const layout = layoutFor(part, id, nodes)
    const groups = new Map()
    const entries = layout.map(node => {
      if (node.groupId && !groups.has(node.groupId)) groups.set(node.groupId, groups.size+1)
      const group = node.groupId ? '编组 ' + groups.get(node.groupId) + (node.collapsed ? ' · 折叠' : '') : ''
      const role = id === 'root' ? '原卡片' : localRole(node, id)
      const source = [label, group, role].filter(Boolean).join(' › ')
      const hint = cardSummary(node).trim().slice(0, 100)
      return { node, group, role, source, hint, number:numbers.get(node.id), canvasId:id }
    })
    return { id, label, entries }
  })
}

function localRole(node, id) {
  if (node.id === id) return '主体'
  if (node.pinned) return '固定版本'
  return node.suggested ? '直接相连的卡片' : '同步引用'
}

function row(entry, searching) {
  const { node, source, hint, role, canvasId, number } = entry
  const b = button('', () => locate(canvasId, node.id), 'directoryRow')
  b.dataset.id = node.id
  b.dataset.canvas = canvasId
  const line = el('div')
  line.append(el('span', typeLabel(node.kind)), el('b', node.title), el('small', '#' + number))
  b.append(line)
  if (searching) b.append(el('small', source, 'source'))
  else if (canvasId !== 'root') b.append(el('small', role, 'source'))
  if (searching && hint) b.append(el('small', hint, 'excerpt'))
  b.title = [node.title, source, hint, canvasId === current ? '在本图定位' : '切换画布并定位'].filter(Boolean).join('\n')
  return b
}

function branch(name, count, expanded) {
  const details = el('details')
  const head = el('summary')
  head.append(el('b', name), el('small', count))
  head.title = name
  details.append(head)
  details.open = expanded
  return details
}

function tree(section) {
  const { id, label, entries } = section
  const parent = branch((id === current ? '本图 · ' : '') + label, entries.length, id === current)
  const categories = new Map()
  for (const entry of entries) {
    const key = entry.group || typeLabel(entry.node.kind)
    if (!categories.has(key)) categories.set(key, [])
    categories.get(key).push(entry)
  }
  for (const [name, members] of categories) {
    const list = branch(name, members.length, entries.length <= 12 || !!members[0].group)
    list.append(...members.map(entry => row(entry, false)))
    parent.append(list)
  }
  if (!entries.length) parent.append(el('small', '双击画布空白处创建卡片'))
  return parent
}

function refresh() {
  const query = $('search').value.trim().toLowerCase()
  const visible = $('scope').value === 'here' ? sections.slice(0, 1) : sections
  results.scrollTop = 0
  if (!query) {
    results.replaceChildren(...visible.map(tree))
    $('matches').textContent = visible.length + ' 张画布'
    return
  }
  const matches = visible.flatMap(s => s.entries).filter(entry =>
    typeLabel(entry.node.kind).includes(query) || searchableText(entry.node).some(value => value.toLowerCase().includes(query)))
  $('matches').textContent = matches.length + ' 处匹配'
  results.replaceChildren(...matches.map(entry => row(entry, true)))
  if (!matches.length) {
    results.append(el('p', $('scope').value === 'here' ? '这张画布没有匹配的卡片。把范围改为「本世界」再找找。' :
      '没有匹配的卡片。要找作品、地图或资料，请打开右上角的「创作台」。'))
  } else if (matches.length > new Set(matches.map(r => r.node.id)).size) {
    results.prepend(el('small','相同编号是同一张卡在不同画布的位置。点一行前往，固定版本不会跟着改。'))
  }
}

export function showDirectory(w, open) {
  $('sidebar').hidden = !open
  $('drawer').setAttribute('aria-expanded', String(open))
  w.view.panel = open
  if (!open) {
    sections = []
    results.replaceChildren()
    return
  }
  current = w.view.canvasId
  sections = indexCanvases(w)
  refresh()
}

export function initDirectory(jump) {
  locate = jump
  $('scope').onchange = refresh
  $('search').oninput = refresh
  $('search').onkeydown = e => {
    if (e.isComposing || e.keyCode === 229 || !$('search').value.trim()) return
    const first = results.querySelector('button')
    if (e.key === 'Enter') first?.click()
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      first?.focus()
    }
  }
}

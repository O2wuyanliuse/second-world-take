// A local canvas is addressed by its subject. One-hop suggestions stay virtual until edited.
import { $, button, el, modal, dismiss, notice, dialogTask } from './ui.js'

function neighboring(graph, owner) {
  const directions = new Map()
  for (const l of graph.links) {
    const outward = l.from === owner
    if (!outward && l.to !== owner) continue
    const id = outward ? l.to : l.from
    const arrow = outward ? '→' : '←'
    directions.set(id, directions.has(id) && directions.get(id) !== arrow ? '↔' : arrow)
  }
  return directions
}

export function layoutFor(graph, canvasId, nodes = new Map(graph.nodes.map(n => [n.id, n]))) {
  const placed = new Map(graph.placements.filter(p => p.canvasId === canvasId).map(p => [p.nodeId, p]))
  const directions = canvasId === 'root' ? new Map() : neighboring(graph, canvasId)
  if (canvasId !== 'root') {
    const suggest = (nodeId, x, y) => {
      if (!placed.has(nodeId)) placed.set(nodeId, { nodeId, canvasId, x, y, suggested:true })
    }
    suggest(canvasId, 0, 0)
    const withPictures = [canvasId, ...directions.keys()].some(id => {
      const n = placed.get(id)?.pinned || nodes.get(id)
      return (n.kind === '图片' || n.kind === '人物') && n.images?.length
    })
    const dx = withPictures ? 416 : 320
    const dy = withPictures ? 378 : 158
    let i = 0
    for (const id of directions.keys()) {
      const row = Math.floor(i/2)
      const y = (row%2 ? -1 : 1)*Math.ceil(row/2)*dy
      suggest(id, i++%2 ? -dx : dx, y)
    }
  }
  return [...placed.values()].filter(p => !p.hidden).map(p => ({
    ...(p.pinned || nodes.get(p.nodeId)), ...p, direction:directions.get(p.nodeId) || ''
  }))
}

export function placeHere(graph, canvasId, ids) {
  const result = new Map()
  for (const p of graph.placements)
    if (p.canvasId === canvasId && ids.has(p.nodeId)) result.set(p.nodeId, p)
  if (result.size < ids.size) {
    for (const n of layoutFor(graph, canvasId)) {
      if (!ids.has(n.id) || result.has(n.id)) continue
      const entry = { canvasId, nodeId:n.id, x:n.x, y:n.y }
      graph.placements.push(entry)
      result.set(n.id, entry)
    }
  }
  return result
}

export function sharedNote(graph, id) {
  const names = new Map(graph.nodes.map(n => [n.id, n.title]))
  const locations = new Set(['根画布', names.get(id) + '（主体）', ...[...neighboring(graph,id).keys()].map(k => names.get(k))])
  for (const p of graph.placements) {
    if (p.nodeId !== id || p.canvasId === 'root') continue
    if (p.hidden || p.pinned) locations.delete(names.get(p.canvasId))
    else if (p.canvasId !== id) locations.add(names.get(p.canvasId))
  }
  return '同步位置 · ' + [...locations].join('、') + '。已固定的版本保持不变。'
}

export function normalizeView(w) {
  const v = w.view
  v.canvasId ||= 'root'
  v.trail ||= []
  const ids = new Set(w.graph.nodes.map(n => n.id))
  v.trail = v.trail.filter(f => f.canvasId === 'root' || ids.has(f.canvasId))
  if (v.canvasId !== 'root' && !ids.has(v.canvasId))
    Object.assign(v, v.trail.pop() || frame('root'))
}

function frame(canvasId) {
  return { canvasId, x:0, y:0, zoom:1, panel:false, selected:'', others:[] }
}

export function navigate(w, target) {
  const v = w.view
  if (!target) {
    Object.assign(v, v.trail.pop() || frame('root'))
    return
  }
  if (target === v.canvasId) return
  const { trail, draft, ...here } = v
  if (trail.length >= 64) return notice('已达到 64 层，请先返回。')
  trail.push(here)
  Object.assign(v, frame(target))
}

export function localHeader(w) {
  const owner = w.graph.nodes.find(n => n.id === w.view.canvasId)
  $('back').hidden = !w.view.trail.length
  const picker=$('levelPath')
  picker.hidden=w.view.trail.length<2
  picker.replaceChildren(new Option('层级 · '+(w.view.trail.length+1),''))
  const names=new Map(w.graph.nodes.map(n=>[n.id,n.title]))
  for(const [i,item] of w.view.trail.entries())
    picker.add(new Option((i+1)+' · '+(names.get(item.canvasId)||w.graph.name),String(i)))
  $('reference').hidden = !owner
  $('worldName').textContent = owner ? owner.title + ' · 局部' : w.graph.name
  $('worldName').title = '世界管理 · ' + w.graph.name
}

export function chooseReference(w, spot, commit, reveal) {
  const canvasId = w.view.canvasId
  const existing = new Set(layoutFor(w.graph, canvasId).filter(n => !n.suggested).map(n => n.id))
  const rows = w.graph.nodes.filter(n => n.id !== canvasId && !existing.has(n.id)).map(n =>
    button(n.title + ' · ' + n.kind, () =>
      dialogTask(() => commit(g => {
        g.placements = g.placements.filter(p => !(p.canvasId === canvasId && p.nodeId === n.id))
        g.placements.push({canvasId,nodeId:n.id,...spot(null,[],n)})
      }, 'change', { selected:n.id }),() => {
        dismiss()
        reveal(n.id,[canvasId])
        notice('已引用「'+n.title+'」。两处共用内容，移除此处引用不会删除原卡。',false,true)
      })))
  const intro = el('p','选一张已有卡片放进这里。改动内容会同步到原卡，移动位置只影响这里。')
  const query = el('input')
  query.type = 'search'
  query.placeholder = '按名称或类型查找卡片'
  query.setAttribute('aria-label',query.placeholder)
  const empty = el('small','没有匹配的卡片，试试其他名称。')
  empty.hidden = true
  query.oninput = () => {
    const term = query.value.trim().toLowerCase()
    for (const row of rows) row.hidden = !row.textContent.toLowerCase().includes(term)
    empty.hidden = rows.some(row => !row.hidden)
  }
  modal('引用已有卡片',rows.length ? [intro,query,empty,...rows] :
    [el('p','这个世界没有其他可引用的卡片。可回到画布新建一张。')],[button('返回画布',dismiss)])
}

// Formal links and shared derivations use the same label lanes but separate click behavior.
import { $ } from './ui.js'
import { showDerivations } from './evidence.js'
import { curve, svg } from './canvasGeometry.js'
import { arrangeLabels } from './labels.js'

export function markEdge(edge,edges,picked) {
  const selected = (edge.originals || [edge]).some(l => picked.has(l.id))
  const pair = edges.get(edge.id)
  pair.hit.classList.toggle('chosen', selected)
  pair.path.classList.toggle('chosen', selected)
  pair.tag.classList.toggle('chosen', selected)
}

// Space opposing and parallel labels without moving either endpoint.
export function parallelLanes(drawn) {
  const pairs = new Map()
  const lanes = new Map()
  for (const edge of drawn) {
    const key = [edge.from, edge.to].sort().join('|')
    if (!pairs.has(key)) pairs.set(key, [])
    pairs.get(key).push(edge)
  }
  for (const links of pairs.values()) {
    const width = Math.max(...links.map(l => Math.min(10, [...l.label].length)*14 + 34))
    links.forEach((edge, i) => lanes.set(edge.id, { index:i - (links.length - 1)/2, width }))
  }
  return lanes
}

export function drawEdge(edge,items,edges) {
  const a = items.get(edge.from), b = items.get(edge.to)
  const { path, tag, hit, lane } = edges.get(edge.id)
  let labelX = (a.x+b.x)/2, labelY = (a.y+b.y)/2
  if (Math.abs(b.x-a.x) < (a.w+b.w)/2+50 && Math.abs(b.y-a.y) > (a.h+b.h)/2) {
    const sign = Math.sign(b.y - a.y)
    const y1 = a.y + sign*a.h/2, y2 = b.y - sign*b.h/2
    const mid = (y1 + y2) / 2
    labelY = mid
    labelX += lane.index * lane.width
    const bend = lane.index * lane.width * 4/3
    path.setAttribute('d', 'M ' + a.x + ' ' + y1 + ' C ' + [a.x+bend, mid, b.x+bend, mid, b.x, y2].join(' '))
  } else {
    const sign = a.x <= b.x ? 1 : -1
    const x1 = a.x + sign*a.w/2, x2 = b.x - sign*b.w/2
    labelX = (x1+x2)/2
    labelY += lane.index * 36
    path.setAttribute('d', curve(x1, a.y, x2, b.y, lane.index * 48))
  }
  hit.setAttribute('d', path.getAttribute('d'))
  tag.setAttribute('transform', 'translate(' + labelX + ',' + labelY + ')')
  const pair = edges.get(edge.id)
  pair.mid = { x:labelX, y:labelY }
  pair.center = pair.mid
  pair.leader.removeAttribute('d')
}

function makeEdge(edge,lane,frame,actions) {
  const {items,edges,picked} = frame
  const path = svg('path', edge.derivations ? { class:'edge derived' } : { class:'edge', 'marker-end':'url(#arrowhead)' })
  const tag = svg('g', { class:edge.derivations ? 'tag derivedTag' : 'tag' })
  const leader = svg('path', { class:'captionLeader' })
  tag.append(leader)
  const text = svg('text', { y:0 })
  const label = [...edge.label]
  text.textContent = label.length > 10 ? label.slice(0,9).join('') + '…' : edge.label
  const w = Math.min(10, label.length) * 14 + 22
  tag.append(svg('rect', { x:-w/2, y:-13, width:w, height:26, rx:10 }), text)
  const hit = svg('path', { class:edge.derivations ? 'edgeHit derivedHit' : 'edgeHit' })
  const ids = (edge.originals || [edge]).map(l => l.id)
  const hint = svg('title', {})
  hint.textContent = edge.derivations ? '点击查看共同推导，不代表正式关系' : '点击线条选择，Shift 点击加选，点击名称编辑'
  hit.append(hint)
  tag.onclick = path.onclick = hit.onclick = e => {
    if (edge.derivations) return showDerivations(edge.derivations)
    if (e.shiftKey) return actions.toggle(ids)
    if (e.currentTarget !== tag) return actions.setSelection(ids)
    if (edge.originals) actions.summary(edge.originals)
    else actions.edge(edge)
  }
  tag.onpointerenter = () => path.classList.add('traced')
  tag.onpointerleave = () => path.classList.remove('traced')
  edges.set(edge.id, { path, tag, hit, lane, width:w, leader })
  markEdge(edge,edges,picked)
  drawEdge(edge,items,edges)
  $('edges').append(hit, path)
}

export function paintEdges(frame,drawn,actions) {
  $('edges').replaceChildren()
  const lanes = parallelLanes(drawn)
  for (const edge of drawn) makeEdge(edge,lanes.get(edge.id),frame,actions)
  for (const pair of frame.edges.values()) $('edges').append(pair.tag)
  arrangeLabels(frame.items,frame.edges)
}

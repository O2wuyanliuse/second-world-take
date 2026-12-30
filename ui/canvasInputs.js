// Input overlays and status badges are read-only projections of the current graph.
import { $, el } from './ui.js'
import { curve, svg } from './canvasGeometry.js'
import { lastVersion, rejectionView, softInput, missingInputs, inputKind } from './branches.js'

export function indexInputs(graph) {
  const byTarget = new Map()
  const branchIndex = new Map()
  for (const r of graph.records || []) {
    if (!byTarget.has(r.target)) byTarget.set(r.target,[])
    byTarget.get(r.target).push(r)
    if (r.branch) branchIndex.set(r.target,r)
  }
  return {
    branchIndex,rejectionIndex:rejectionView(graph),missing:missingInputs(graph),
    recordsFor:node => byTarget.get(node.id) || []
  }
}

export function markImpact(card,node,{branchIndex,rejectionIndex,missing}) {
  const states = new Set()
  for (const member of node.members || [node]) {
    if (member.pinned) continue
    const r = branchIndex.get(member.id)
    if (!r) continue
    const version = lastVersion(r)
    if (version.status === '已否决') states.add('已否决')
    else if (version.mode === '独立保留') states.add('独立保留')
    else {
      const impact = rejectionIndex.get(member.id)
      if (impact && !impact.soft) states.add(impact.state)
      else if (r.inputs.some(i => missing.has(i) && inputKind(r,i) === '依赖')) states.add('来源已移除')
    }
  }
  const labels = {已否决:'brDenied',失效:'brRejected',待核:'brReview',来源已移除:'brMissing',独立保留:'brIndependent'}
  const state = Object.keys(labels).find(k => states.has(k))
  if (!state) return
  card.classList.add(labels[state])
  card.dataset.impact = state
  const label = node.members ? '组内 · '+state : state
  card.append(el('span',label,'brBadge'))
}

// Collapse duplicate endpoints for folded groups. These strokes never become formal edges.
function branchPaths({items,edges,chosen,picked,visibleLinks,branchIndex,rejectionIndex}) {
  const layer = $('branchPaths')
  layer.replaceChildren()
  if (!branchIndex.size) return
  const shown = new Map()
  for (const n of items.values()) {
    for (const m of n.members || [n]) if (!m.pinned) shown.set(m.id,n)
  }
  const anchors = new Map()
  const parallels = new Set()
  for (const link of visibleLinks) {
    parallels.add(link.from+'/'+link.to)
    parallels.add(link.to+'/'+link.from)
    for (const l of link.originals || [link]) anchors.set(l.id,edges.get(link.id)?.center)
  }
  const lines = new Map()
  const focused = chosen.size === 1 && !picked.size && items.get([...chosen][0])
  for (const r of branchIndex.values()) {
    const target = shown.get(r.target)
    if (!target?.w) continue
    for (const input of r.inputs) {
      const origin = input.node ? shown.get(input.node.id) : anchors.get(input.edge.id)
      if (!origin || origin === target || (input.node && !origin.w)) continue
      const impact = rejectionIndex.get(r.target)
      const state = impact?.inputs.has(input) ? impact.state : ''
      if (!state && target === focused && !target.members && !origin.members && !input.pinned) continue
      const key = (origin.id || input.edge?.id)+'/'+target.id
      const soft = softInput(input)
      const rank = state === '失效' ? 3 : state ? 2 : soft ? 0 : 1
      if (!lines.has(key) || rank > lines.get(key).rank)
        lines.set(key,{origin,target,soft,state,rank})
    }
  }
  for (const {origin,target,soft,state} of lines.values()) {
    const dx = target.x-origin.x, dy = target.y-origin.y
    const across = Math.abs(dx) > Math.abs(dy)*1.5
    const x = across ? Math.sign(dx)/2 : 0
    const y = across ? 0 : Math.sign(dy)/2
    const a = origin.x+x*(origin.w || 0), b = origin.y+y*(origin.h || 0)
    const c = target.x-x*target.w, d = target.y-y*target.h
    const mid = (b+d)/2
    const parallel = lines.has(target.id+'/'+origin.id) || parallels.has(origin.id+'/'+target.id)
    const bend = state && parallel ? (across ? Math.sign(dx) : Math.sign(dy))*30 : 0
    const path = across ? curve(a,b,c,d,bend) :
      'M'+a+' '+b+'C'+(a+bend)+' '+mid+' '+(c+bend)+' '+mid+' '+c+' '+d
    const stroke = svg('path',{d:path,class:(soft ? 'brSoft ' : '')+(state ? 'brRejected ' : '')+
      (chosen.has(target.id) || chosen.has(origin.id) ? 'brLit' : '')})
    if (state) {
      stroke.dataset.impact = state
      stroke.dataset.from = origin.id || ''
      stroke.dataset.to = target.id
      const title = svg('title',{})
      title.textContent = '上游已否决 · '+state
      stroke.append(title)
    }
    layer.append(stroke)
  }
}

export function paintInputs(frame) {
  const {items,edges,chosen,picked,visibleLinks,recordsFor,rejectionIndex} = frame
  branchPaths(frame)
  const layer = $('inputPaths')
  layer.replaceChildren()
  if (chosen.size !== 1 || picked.size) return
  const target = items.get([...chosen][0])
  if (target.pinned || target.members) return
  const records = recordsFor(target)
  if (!records.length) return
  const seen = new Set(visibleLinks.filter(l => l.to === target.id).map(l => l.from))
  for (const record of records) {
    for (const input of record.inputs) {
      const id = input.node?.id || input.edge.id
      if (seen.has(id) || record.branch && (input.pinned || rejectionIndex.get(record.target)?.inputs.has(input))) continue
      const origin = input.node ? items.get(id) : edges.get(id)?.center
      if (!origin || !target.w || (input.node && !origin.w)) continue
      seen.add(id)
      const horizontal = Math.abs(target.x-origin.x) > target.w
      const dx = horizontal ? Math.sign(target.x-origin.x) / 2 : 0
      const dy = horizontal ? 0 : Math.sign(target.y-origin.y) / 2
      const soft = record.branch && softInput(input)
      layer.append(svg('path', { class:soft ? 'brSoft' : '', d:curve(origin.x + dx*(origin.w || 0), origin.y + dy*(origin.h || 0),
        target.x - dx*target.w, target.y - dy*target.h) }))
    }
  }
}

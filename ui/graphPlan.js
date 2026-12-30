// A preview contains temporary identities only. Commit inside worldSession so links,
// reviewable claims and both canvas placements share a single revision and undo.
import { uid, types } from './ui.js'
import { layoutFor } from './local.js'
import { projectGroups } from './groups.js'
import { standardSize } from './canvasGeometry.js'
import { claimNodes } from './claimNodes.js'
import { MAX_TITLE, MAX_TEXT, MAX_EXCERPT, MAX_BASIS } from './roundtrip.js'
import { clip } from './replyText.js'

import { anchorId } from './prose.js'
export { anchorId }
const edgeKey = (from,to,label) => JSON.stringify([from,to,label])
const batch = '离线交叉核对'
const relationBatch = batch + ' · 关系 '
const stepX = standardSize.w + 116
const stepY = standardSize.h + 82
const limit = 100000000

function required(value, max, field) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text || text.length > max || !text.isWellFormed()) throw Error(field + '需为 1 到 ' + max + ' 个有效字符。')
  return text
}

function evidenceOf(row, sources) {
  if (!row.evidence?.length) throw Error('每条设定和关联都要选取原文出处。')
  const found = new Map()
  for (const entry of row.evidence) {
    const a = entry?.anchor
    if (!a?.key || sources.get(a.source) !== a.key) throw Error('原文版本已变化，请重新核对。')
    if (![a.block,a.start].every(n => Number.isSafeInteger(n) && n >= 0)) throw Error('原文位置无效。')
    required(a.excerpt, MAX_EXCERPT, '原文摘录')
    if (a.excerpt.length > MAX_EXCERPT) throw Error('请缩短原文摘录。')
    found.set(anchorId(a),entry)
  }
  return [...found.values()]
}

function checkedNodes(rows, graph, layout, sources) {
  const names = new Set(graph.nodes.map(n => n.title.trim()))
  const visible = new Map(layout.map(n => [n.id,n]))
  const seen = new Set()
  const attached = new Set()
  return rows.map(row => {
    if (!row.id || seen.has(row.id)) throw Error('节点编号缺失或重复。')
    seen.add(row.id)
    const old = visible.get(row.attach)
    if (row.attach) {
      if (!old || old.pinned) throw Error('请仅追加到本图可见的非固定对象，或返回根画布整理。')
      if (attached.has(old.id)) throw Error('「' + old.title + '」已被多次指定，请合并线索或分批写入。')
      attached.add(old.id)
    }
    const title = old?.title ?? required(row.title,MAX_TITLE,'卡片名称')
    if (!old && names.has(title)) throw Error('「' + title + '」重名，请改名或明确选择已有对象。')
    names.add(title)
    const kind = old?.kind ?? row.kind
    if (!old && (!types.includes(kind) || kind === '图片')) throw Error('请选择文字对象类型。')
    return {...row,title,kind,text:required(row.text,MAX_TEXT,'说法'),evidence:evidenceOf(row,sources)}
  })
}

function checkedLinks(rows, graph, nodes, sources) {
  const live = new Map()
  for (const link of graph.links) {
    const key = edgeKey(link.from,link.to,link.label.trim())
    if (!link.period || !live.has(key)) live.set(key,link)
  }
  const byId = new Map(nodes.map(n => [n.id,n]))
  const seen = new Set()
  const ids = new Set()
  return rows.map(row => {
    const from = byId.get(row.from), to = byId.get(row.to)
    if (!from || !to || from === to) throw Error('关系需要两个不同的已选对象。')
    const label = required(row.label,MAX_TITLE,'关系名称')
    const key = edgeKey(row.from,row.to,label)
    if (!row.id || ids.has(row.id) || seen.has(key)) throw Error('关系编号缺失或关系重复。')
    ids.add(row.id)
    seen.add(key)
    const old = from.attach && to.attach && live.get(edgeKey(from.attach,to.attach,label))
    if (old?.period) throw Error('「' + label + '」已有时间范围，请取消这条关联，单独核对年代。')
    const evidence = evidenceOf(row,sources)
    if (!evidence.some(e => !e.type || e.type === 'direct')) throw Error('关联缺少直接出处，请核对原文。')
    return {...row,label,existing:!!old,edgeId:old?.id,evidence}
  })
}

// A cell is forbidden if a new text card there could touch an existing item.
// For asynchronous image decoding reserve the largest portrait/landscape envelope.
function occupancy(graph, canvas, layout, origin) {
  const taken = new Set()
  const key = (x,y) => x + ',' + y
  function reserve(point, size) {
    const dx = (size.w + standardSize.w) / 2 + 24
    const dy = (size.h + standardSize.h) / 2 + 24
    const x = point.x - origin.x, y = point.y - origin.y
    for (let i = Math.ceil((x-dx)/stepX); i <= (x+dx)/stepX; i++) {
      for (let j = Math.ceil((y-dy)/stepY); j <= (y+dy)/stepY; j++) taken.add(key(i,j))
    }
  }
  for (const n of layout) reserve(n,n.images?.length ? {w:440,h:466} : standardSize)
  for (const n of projectGroups(layout,[]).items.values()) if (n.members) reserve(n,standardSize)
  for (const s of graph.studio?.sheets || []) {
    if (s.canvas === canvas) reserve(s, s.kind === 'atlas' ? {w:416,h:266} : {w:346,h:246})
  }
  function free(x,y) {
    if (taken.has(key(x,y))) return
    const point = {x:origin.x+x*stepX, y:origin.y+y*stepY}
    if (Math.abs(point.x) <= limit && Math.abs(point.y) <= limit) return point
  }
  return {free,reserve}
}

function vacantCell(free, neighbors, origin) {
  const center = neighbors[0] || origin
  const cx = Math.round((center.x-origin.x)/stepX)
  const cy = Math.round((center.y-origin.y)/stepY)
  let best, score = Infinity
  for (let radius = 0; radius <= 128; radius++) {
    for (let i = -radius; i <= radius; i++) {
      for (let j = -radius; j <= radius; j++) {
        if (Math.max(Math.abs(i),Math.abs(j)) !== radius) continue
        const point = free(cx+i,cy+j)
        if (!point) continue
        const distance = other => Math.hypot((point.x-other.x)/stepX, (point.y-other.y)/stepY)
        const cost = neighbors.reduce((sum,n) => sum + distance(n),0) + distance(origin)*0.24 + Math.abs(j)*0.05
        if (cost < score) {
          best = point
          score = cost
        }
      }
    }
    if (best) return best
  }
  throw Error('附近没有足够的空位，请移动画布或分批整理。')
}

function arrange(graph, canvas, layout, nodes, links, origin) {
  const {free,reserve} = occupancy(graph,canvas,layout,origin)
  const positions = new Map()
  const placed = new Map(layout.map(n => [n.id,n]))
  const neighbors = new Map(nodes.map(n => [n.id,new Set()]))
  for (const {from,to} of links) {
    neighbors.get(from).add(to)
    neighbors.get(to).add(from)
  }
  for (const n of nodes) {
    if (!n.attach) continue
    const {x,y} = placed.get(n.attach)
    positions.set(n.id,{x,y})
  }
  // Expand from attached records and high-degree hubs before disconnected cards.
  const pending = nodes.filter(n => !n.attach).map(n => n.id)
  const weight = id => neighbors.get(id).size + nodes.length *
    [...neighbors.get(id)].filter(other => positions.has(other)).length
  while (pending.length) {
    const id = pending.reduce((best,current) => weight(current) > weight(best) ? current : best)
    const linked = [...neighbors.get(id)].map(n => positions.get(n)).filter(Boolean)
    const point = vacantCell(free,linked,origin)
    reserve(point,standardSize)
    positions.set(id,point)
    pending.splice(pending.indexOf(id),1)
  }
  return positions
}

function claimChanges(graph, nodes, links) {
  const used = new Map()
  const extend = new Map()
  const changes = []
  const target = (id,tag,text) => JSON.stringify([id,tag,text])
  for (const c of graph.claims) {
    const tag = c.layer?.batch || ''
    for (const id of claimNodes(c)) {
      const group = tag.startsWith(relationBatch) ? tag : batch
      // An untouched rescan reuses the source. A new author statement can cite it again.
      for (const key of [target(id,group),target(id,group,c.text)]) {
        if (!used.has(key)) used.set(key,new Set())
        for (const a of c.evidence) used.get(key).add(anchorId(a))
      }
    }
    if (c.layer?.review && !c.sharedWith?.length && !c.decisions?.length && c.layer.recorder === '人工校订')
      extend.set(target(c.node,tag,c.text),c.id)
  }
  function record(owner, edge, row, text, tag) {
    const key = target(owner.attach,tag,row.edited ? text : undefined)
    const anchors = row.evidence.map(e => e.anchor).filter(a => !used.get(key)?.has(anchorId(a)))
    if (!anchors.length) return
    const append = owner.attach && tag && extend.get(target(owner.attach,tag,text))
    const reason = row.reason || row.evidence[0].reason || ''
    const speech = !edge && row.evidence.every(e => e.type === 'speech' || e.reason?.includes('发言'))
    changes.push({owner:owner.id,edge,anchors,text,append,reason,speech})
  }
  for (const n of nodes) record(n,null,n,n.text,batch)
  const byId = new Map(nodes.map(n => [n.id,n]))
  for (const l of links) {
    const from = byId.get(l.from), to = byId.get(l.to)
    const text = [from.title,l.label,to.title].join(' → ')
    record(from,l.id,l,text,l.edgeId ? relationBatch + l.edgeId : null)
  }
  return changes
}

export function planGraph(world, nodes, links, origin) {
  if (!nodes.length || nodes.length > 100 || links.length > 200)
    throw Error('每次请选择 1 至 100 个对象，关系不超过 200 条。')
  if (![origin.x,origin.y].every(v => Number.isFinite(v) && Math.abs(v) <= limit))
    throw Error('画布坐标超出范围，请回到图内。')
  const graph = world.graph, canvasId = world.view.canvasId || 'root'
  if (canvasId !== 'root' && !graph.nodes.some(n => n.id === canvasId)) throw Error('局部画布已移除。')
  const sources = new Map(graph.sources.map(s => [s.id,s.key]))
  const layout = layoutFor(graph,canvasId)
  const checked = checkedNodes(nodes,graph,layout,sources)
  const edges = checkedLinks(links,graph,checked,sources)
  const positions = arrange(graph,canvasId,layout,checked,edges,origin)
  const root = canvasId === 'root' ? null :
    arrange(graph,'root',layoutFor(graph,'root'),checked,edges,{x:0,y:0})
  const target = checked.map(n => ({...n,...positions.get(n.id),root:root?.get(n.id)}))
  const changes = claimChanges(graph,target,edges)
  const newNodes = target.filter(n => !n.attach).length
  const newLinks = edges.filter(l => !l.existing).length
  const append = changes.filter(c => c.append)
  const stats = {
    newNodes,attached:target.length-newNodes,newLinks,existingLinks:edges.length-newLinks,
    newClaims:changes.length-append.length,skippedClaims:target.length+edges.length-changes.length,
    addedEvidence:append.reduce((sum,c) => sum+c.anchors.length,0)
  }
  const changed = !!(newNodes || newLinks || changes.length)
  return {nodes:target,links:edges,changes,canvasId,origin,stats,changed}
}

export function writePlan(graph, plan, addNode) {
  const {canvasId,origin} = plan
  const checked = planGraph({graph,view:{canvasId}},plan.nodes,plan.links,origin)
  const moved = checked.nodes.some((n,i) => {
    const old = plan.nodes[i]
    return n.x !== old.x || n.y !== old.y || n.title !== old.title || n.kind !== old.kind
  })
  if (moved || JSON.stringify(checked.stats) !== JSON.stringify(plan.stats)) {
    throw Error('资料或画布已变化，请重新核对。')
  }
  if (!checked.changed) return false
  const draft = {...graph, nodes:[...graph.nodes], links:[...graph.links],
    claims:[...graph.claims], placements:[...graph.placements]}
  const ids = new Map(), edges = new Map()
  for (const n of checked.nodes) {
    const id = n.attach || uid()
    ids.set(n.id,id)
    if (!n.attach) addNode(draft,{id,title:n.title,kind:n.kind,body:n.text},{x:n.x,y:n.y})
  }
  // addNode also creates root placements for a local batch. Only adjust the new copies.
  if (canvasId !== 'root') {
    const targets = new Map(checked.nodes.map(n => [ids.get(n.id), n.root]))
    for (const p of draft.placements.slice(graph.placements.length)) {
      if (p.canvasId === 'root') Object.assign(p,targets.get(p.nodeId))
    }
  }
  for (const link of checked.links) {
    const id = link.edgeId || uid()
    edges.set(link.id,id)
    if (!link.existing) draft.links.push({id,from:ids.get(link.from),to:ids.get(link.to),label:link.label})
  }
  for (const c of checked.changes) {
    const evidence = c.anchors.map(a => ({...a,direction:'相关'}))
    if (c.append) {
      const index = draft.claims.findIndex(item => item.id === c.append)
      const old = draft.claims[index]
      draft.claims[index] = {...old,evidence:[...old.evidence,...evidence]}
    } else draft.claims.push({
      id:uid(),node:ids.get(c.owner),text:c.text,evidence,
      layer:{kind:c.speech ? '角色发言':'未分类',recorder:'人工校订',truth:'未知',review:true,
        batch:c.edge ? relationBatch + edges.get(c.edge) : batch,reasoning:clip(batch+' · '+c.reason,MAX_BASIS)}
    })
  }
  Object.assign(graph,draft)
  return true
}

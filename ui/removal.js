// Node lifetime, active graph and recoverable contents are separate from revision history.
import { claimNodes, detachNodes } from './claimNodes.js'
import { ungroupSingles } from './groups.js'

function year(text) {
  const value = text.trim()
  if (!value) return null
  const n = Number(value)
  if (!/^-?\d+$/.test(value) || !Number.isInteger(n) || n < -2147483648 || n > 2147483647)
    throw Error('请填写整数年份，范围为 −2147483648 到 2147483647。')
  return n
}

export function lifetime(startText,endText) {
  const start = year(startText), end = year(endText)
  if (end === null) throw Error('请填写结束年。')
  if (start !== null && start >= end) throw Error('结束年须晚于起始年。')
  return {start,end}
}

export function lifeText(life) {
  if (!life) return ''
  const start = life.start == null ? '起年待定' : '世界历 ' + life.start + ' 年起'
  return start + (life.end == null ? '，持续中' : '，至 ' + life.end + ' 年前')
}

const affected = (link,ids) => ids.has(link.from) || ids.has(link.to)
const belongs = (p,ids) => ids.has(p.nodeId) || ids.has(p.canvasId)

function transfer(from,to,key,match) {
  from[key] = from[key].filter(item => {
    if (!match(item)) return true
    to[key].push(item)
    return false
  })
}

function saveGroups(g,ids) {
  const affectedGroups = new Set(g.placements.filter(p => belongs(p,ids)).map(p => p.groupId))
  const saved = new Map(g.bin.groups.map(row => [row.groupId,row]))
  for (const p of g.placements) {
    if (!p.groupId || !affectedGroups.has(p.groupId)) continue
    const {canvasId,groupId,collapsed} = p
    if (!saved.has(groupId)) saved.set(groupId,{canvasId,groupId,collapsed,members:[]})
    const group = saved.get(groupId)
    group.collapsed = collapsed
    if (!group.members.includes(p.nodeId)) group.members.push(p.nodeId)
    if (belongs(p,ids)) Object.assign(p,{groupId:null,collapsed:false})
  }
  g.bin.groups = [...saved.values()]
}

function resumeGroups(g,absent,returned) {
  const positions = new Map(g.placements.map(p => [p.canvasId+'/'+p.nodeId,p]))
  g.bin.groups = g.bin.groups.filter(group => {
    const {canvasId,groupId,members} = group
    if (absent.has(canvasId)) return true
    if (canvasId === returned || members.includes(returned)) {
      const rows = members.map(id => positions.get(canvasId+'/'+id))
        .filter(p => p && !p.hidden && (!p.groupId || p.groupId === groupId))
      const current = rows.find(p => p.groupId === groupId)
      // Preserve any regrouping since removal. Never reassign another group's members.
      if (rows.length > 1 && (current || rows.length === 2 || canvasId === returned)) {
        const collapsed = current?.collapsed ?? group.collapsed
        for (const p of rows) Object.assign(p,{groupId,collapsed})
      }
    }
    return members.some(id => absent.has(id))
  })
}

function putClaim(list,c,owners) {
  const [node,...sharedWith] = new Set(owners)
  const row = list.find(item => item.id === c.id)
  if (row) Object.assign(row,c,{node,sharedWith})
  else list.push({...c,node,sharedWith})
}

export function recycle(g,ids,edges) {
  const bin = g.bin
  saveGroups(g,ids)
  transfer(g,bin,'nodes',n => ids.has(n.id))
  transfer(g,bin,'placements',p => belongs(p,ids))
  transfer(g,bin,'records',r => ids.has(r.target))
  transfer(g,bin,'links',l => affected(l,ids))
  g.links = g.links.filter(l => {
    if (!edges.has(l.id)) return true
    bin.separate.push(l)
    return false
  })
  for (const c of g.claims) {
    const removed = claimNodes(c).filter(id => ids.has(id))
    if (!removed.length) continue
    const old = bin.claims.find(item => item.id === c.id)
    putClaim(bin.claims,c,[...(old ? claimNodes(old) : []),...removed])
  }
  g.claims = detachNodes(g.claims,ids)
  ungroupSingles(g)
}

export function restoreNode(g,id) {
  const bin = g.bin
  if (!bin.nodes.some(n => n.id === id)) throw Error('此节点已不在回收站。')
  transfer(bin,g,'nodes',n => n.id === id)
  const absent = new Set(bin.nodes.map(n => n.id))
  transfer(bin,g,'placements',p => !belongs(p,absent))
  transfer(bin,g,'records',r => r.target === id)
  transfer(bin,g,'links',l => !affected(l,absent))
  for (const c of bin.claims) {
    if (!claimNodes(c).includes(id)) continue
    // A surviving owner may have edited the shared claim after this node was removed.
    const live = g.claims.find(item => item.id === c.id)
    putClaim(g.claims,live || c,[...(live ? claimNodes(live) : []),id])
  }
  bin.claims = detachNodes(bin.claims,new Set([id]))
  resumeGroups(g,absent,id)
}

export function restoreEdge(g,id) {
  const edge = g.bin.separate.find(l => l.id === id)
  if (!edge || affected(edge,new Set(g.bin.nodes.map(n => n.id)))) throw Error('请先恢复关系两端的节点。')
  g.links.push(edge)
  g.bin.separate = g.bin.separate.filter(l => l.id !== id)
}

export function removalScope(g,ids,edges) {
  const links = g.links.filter(l => edges.has(l.id) || affected(l,ids))
  const gone = new Set(links.map(l => l.id))
  const inputs = g.records.filter(r => !ids.has(r.target) && r.inputs.some(i =>
    i.node ? ids.has(i.node.id) : gone.has(i.edge.id)))
  const owners = new Set(inputs.map(r => r.target))
  const claims = g.claims.filter(c => claimNodes(c).some(id => ids.has(id)))
  const shared = claims.filter(c => claimNodes(c).some(id => !ids.has(id)))
  const lost = new Set([...ids].map(id => 'n:'+id))
  for (const c of claims) if (claimNodes(c).every(id => ids.has(id))) lost.add('c:'+c.id)
  const candidates = g.candidates.filter(c => [...c.refs,...(c.lost || [])].some(k => lost.has(k)))
  const references = g.placements.filter(p => p.canvasId !== 'root' && !p.hidden && belongs(p,ids))
  return {links,shared,candidates,references,targets:g.nodes.filter(n => owners.has(n.id))}
}

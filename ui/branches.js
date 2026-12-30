// Offline generation rules. A batch, a lineage and a visual group have separate identities.
const uuid = () => crypto.randomUUID()
export const branchOf = (g,id) => g.records.find(r => r.target === id && r.branch)
export const lastVersion = r => r.branch.versions.at(-1)
export const shortBatch = r => r.branch.batch.slice(0,6).toUpperCase()

export function nodeData(n) {
  const { id,kind,title,body,traits = '',details = {},images = [] } = n
  return structuredClone({id,kind,title,body,traits,details,images})
}

export function startBranch(record,node,plan) {
  const { batch, family, previous, action, conditions, author } = plan
  record.branch = { batch, family, previous, action, conditions, author,
    versions:[{ content:nodeData(node), status:'临时', action, revision:plan.revision,
      mode:'依赖', basis:plan.basis || '', open:plan.open || '', note:plan.comment || '' }] }
}

export function initialPlan(revision) {
  return { batch:uuid(), family:uuid(), previous:'', action:'初次推演',
    conditions:'当前条件', author:'作者手写', revision }
}

export function nextPlan(world,source,mode) {
  const plan = initialPlan(world.revision)
  plan.previous = source.branch.batch
  plan.author = source.branch.author
  if (mode === '继续推演') {
    const n = world.graph.nodes.find(n => n.id === source.target)
    if (!n) throw Error('当前结果已不在画布。')
    return { ...plan, action:mode, conditions:'当前结果', note:'',
      inputs:[{node:nodeData(n),role:'主对象',pinned:false}] }
  }
  if (!['原条件','最新条件'].includes(mode)) throw Error('请选择推演条件。')
  const inputs = structuredClone(source.inputs)
  if (mode === '最新条件') {
    const nodes = new Map(world.graph.nodes.map(n => [n.id,n]))
    const edges = new Map(world.graph.links.map(l => [l.id,l]))
    for (const item of inputs) {
      if (item.node) {
        const n = nodes.get(item.node.id)
        if (!n) throw Error('「'+item.node.title+'」已移除。可切回原条件使用历史快照。')
        item.node = nodeData(n)
        item.pinned = false
      } else {
        const edge = edges.get(item.edge.id)
        if (!edge) throw Error('原关系已移除。可切回原条件使用历史快照。')
        item.edge = structuredClone(edge)
        item.fromTitle = nodes.get(edge.from).title
        item.toTitle = nodes.get(edge.to).title
      }
    }
  }
  return { ...plan, family:source.branch.family, action:'重新推演', conditions:mode, inputs,
    note:source.note, inputRevision:mode === '原条件' ? source.revision : world.revision }
}

export function insertBatch(graph,plan,rows,points,addNode) {
  if (!plan.inputs.length || !rows.length || points.length !== rows.length) throw Error('缺少输入或候选。')
  if (rows.some(row => !row.title.trim())) throw Error('请给每个方向填写标题，或移除空白项。')
  const group = rows.length > 1 ? uuid() : null
  for (const [i,row] of rows.entries()) {
    const node = {id:row.id, title:row.title.trim(), body:row.body, kind:row.kind, images:[], traits:'', details:{}}
    const record = {id:uuid(), target:node.id, revision:plan.inputRevision || plan.revision,
      label:plan.action, intent:'共同推演', inputs:structuredClone(plan.inputs), note:plan.note}
    startBranch(record,node,{...plan,...row})
    graph.records.push(record)
    addNode(graph,node,{...points[i],groupId:group,collapsed:false})
  }
}

export function impacts(g,id) {
  const impact = new Map()
  const names = new Map(g.nodes.map(n => [n.id,n.title]))
  for (const r of g.records) {
    const matches = r.inputs.filter(i => inputSources(i).includes(id))
    const item = matches.find(i => inputKind(r,i) === '依赖') || matches[0]
    if (!item) continue
    const kind = inputKind(r,item)
    const soft = kind !== '依赖'
    const old = impact.get(r.target)
    if (!old || old.soft && !soft || old.kind === '普通记录' && r.branch)
      impact.set(r.target,{id:r.target,title:names.get(r.target),soft,kind,
        role:item.role+(item.pinned ? ' · 固定' : soft ? ' · '+kind : '')})
  }
  return [...impact.values()]
}

export const softInput = input => input.pinned || ['灵感','反例'].includes(input.role)
const inputSources = input => input.node ? [input.node.id] : [input.edge.from,input.edge.to]

export function inputKind(record,input) {
  // Only the generation record owns a dependency. Other records can share the same target.
  if (!record.branch) return '普通记录'
  if (softInput(input)) return '参考'
  return lastVersion(record).mode === '独立保留' ? '独立保留' : '依赖'
}

// A missing live object does not invalidate the historical input or create a new author decision.
export function missingInputs(g) {
  const nodes = new Set(g.nodes.map(n => n.id))
  const links = new Set(g.links.map(l => l.id))
  const missing = new Set()
  for (const r of g.records || []) for (const i of r.inputs) {
    if (i.node ? !nodes.has(i.node.id) : !links.has(i.edge.id)) missing.add(i)
  }
  return missing
}

// Match the actual inputs, never the whole previous batch. Keep the exact snapshot for line styling.
function dependencies(records) {
  const outgoing = new Map()
  for (const r of records) {
    for (const input of r.inputs) {
      const kind = inputKind(r,input)
      if (kind === '普通记录') continue
      for (const from of inputSources(input)) {
        if (!outgoing.has(from)) outgoing.set(from,[])
        outgoing.get(from).push({id:r.target,input,soft:kind !== '依赖',independent:kind === '独立保留'})
      }
    }
  }
  return outgoing
}

// Iterative DFS. Only an edge back into the active path closes a cycle.
function trace(outgoing,roots,names) {
  const result = new Map(), visited = new Set(), active = new Set()
  const stack = []
  function enter(id) {
    visited.add(id)
    active.add(id)
    stack.push({id,edges:outgoing.get(id) || [],next:0})
  }
  for (const root of roots) {
    if (visited.has(root)) continue
    enter(root)
    while (stack.length) {
      const frame = stack.at(-1)
      if (frame.next === frame.edges.length) {
        active.delete(frame.id)
        stack.pop()
        continue
      }
      const {id,input,soft,independent} = frame.edges[frame.next++]
      if (!roots.has(id)) {
        const old = result.get(id)
        if (!old || (old.soft && (!soft || independent))) {
          const role = input.role+(input.pinned ? ' · 固定' : '')
          const state = independent ? '独立保留' : soft ? '参考' : '失效'
          result.set(id,{id,title:names.get(id),state,role,soft,independent,cycle:false,
            from:frame.id,inputs:new Set()})
        }
        const item = result.get(id)
        if (!soft) {
          if (roots.has(frame.id)) {
            item.from = frame.id
            item.role = input.role
          }
          item.inputs.add(input)
          if (active.has(id)) item.cycle = true
        }
      } else if (!soft && active.has(id) && result.has(frame.id)) result.get(frame.id).cycle = true
      if (!soft && !visited.has(id)) enter(id)
    }
  }
  return result
}

// A surviving input can support a whole chain. An isolated cycle cannot support itself.
function markReview(result,roots,outgoing,names) {
  const queue = []
  for (const id of names.keys()) {
    if (!roots.has(id) && (!result.has(id) || result.get(id).soft)) queue.push(id)
  }
  for (const from of queue) {
    for (const edge of outgoing.get(from) || []) {
      const item = result.get(edge.id)
      if (!edge.soft && item?.state === '失效') {
        item.state = '待核'
        queue.push(edge.id)
      }
    }
  }
}

function projectedImpacts(g,records,roots) {
  if (!roots.size) return new Map()
  const names = new Map(g.nodes.map(n => [n.id,n.title]))
  const outgoing = dependencies(records)
  const result = trace(outgoing,roots,names)
  markReview(result,roots,outgoing,names)
  for (const item of result.values()) {
    Object.defineProperty(item,'path',{get() {
      const path = [item.id]
      let from = item.from
      while (from) {
        path.push(from)
        from = result.get(from)?.from
      }
      return path.reverse()
    }})
  }
  return result
}

export function rejectionView(g) {
  const records = (g.records || []).filter(r => r.branch)
  const roots = records.filter(r => lastVersion(r).status === '已否决').map(r => r.target)
  return projectedImpacts(g,g.records || [],new Set(roots))
}

export function rejectionImpacts(g,id,preview = false) {
  const source = branchOf(g,id)
  if (!source || (!preview && lastVersion(source).status !== '已否决')) return []
  return [...projectedImpacts(g,g.records,new Set([id])).values()]
}

export function revise(r,node,revision,action,changes = {}) {
  const prev = lastVersion(r)
  r.branch.versions.push({ ...prev, note:'', ...changes, revision, action, content:nodeData(node) })
}

// Attachments and edits outside the review sheet must also be replayable.
export function trackChanges(g,revision) {
  if (!g.records.some(r => r.branch)) return
  const nodes = new Map(g.nodes.map(n => [n.id,n]))
  for (const r of g.records) {
    if (!r.branch) continue
    const node = nodes.get(r.target)
    if (node && JSON.stringify(nodeData(node)) !== JSON.stringify(nodeData(lastVersion(r).content)))
      revise(r,node,revision,'修改当前设定')
  }
}

// Keep each new batch in a free rectangle. Old layouts, including folded members, are left intact.
export function batchPoints(layout,count,anchor,rerun) {
  const cols = Math.min(3,count)
  const width = cols*290, height = Math.ceil(count/cols)*208
  const cx = anchor.x + (rerun ? width+80 : 0), cy = anchor.y + (rerun ? 0 : height/2+172)
  const occupied = layout.map(n => ({x:n.x,y:n.y,dx:width/2+(n.images?.length ? 194 : 126),
    dy:height/2+(n.images?.length ? 206 : 95)}))
  for (let ring=0;ring<64;ring++) {
    for (let i=-ring;i<=ring;i++) for (let j=0;j<=ring;j++) {
      if (Math.max(Math.abs(i),j) !== ring) continue
      const x=cx+i*300, y=cy+j*220
      if (occupied.some(p => Math.abs(p.x-x)<p.dx && Math.abs(p.y-y)<p.dy)) continue
      return Array.from({length:count},(_,k) => ({x:x+(k%cols-(cols-1)/2)*290,
        y:y+(Math.floor(k/cols)-(Math.ceil(count/cols)-1)/2)*208}))
    }
  }
  throw Error('附近没有足够空位，请移至开阔处重新推演。')
}

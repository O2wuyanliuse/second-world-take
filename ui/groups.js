// Folded cards and summary lines are disposable views of the underlying placements and links.
export function projectGroups(layout, links) {
  const items = new Map()
  const proxy = new Map()
  for (const node of layout) {
    if (!node.collapsed) {
      items.set(node.id, node)
      continue
    }
    const id = 'group:' + node.groupId
    proxy.set(node.id, id)
    if (!items.has(id)) items.set(id, { id, members:[], groupId:node.groupId })
    items.get(id).members.push(node)
  }
  for (const card of items.values()) {
    if (!card.members) continue
    const members = card.members
    card.title = members.map(n => n.title).join(' · ')
    card.kind = '编组 · ' + members.length + ' 项'
    card.x = members.reduce((sum, n) => sum+n.x, 0)/members.length
    card.y = members.reduce((sum, n) => sum+n.y, 0)/members.length
  }
  const summaries = new Map()
  const visible = []
  for (const link of links) {
    const from = proxy.get(link.from) || link.from
    const to = proxy.get(link.to) || link.to
    if (from === to || !items.has(from) || !items.has(to)) continue
    if (from === link.from && to === link.to) {
      visible.push(link)
      continue
    }
    const id = from + '/' + to
    if (!summaries.has(id)) summaries.set(id, { id, from, to, originals:[] })
    const line = summaries.get(id)
    line.originals.push(link)
    line.label = line.originals.length === 1 ? link.label : line.originals.length + ' 条关系'
  }
  return { items, links:visible.concat([...summaries.values()]) }
}

export function ungroupSingles(graph) {
  const sizes = new Map()
  for (const p of graph.placements) sizes.set(p.groupId, (sizes.get(p.groupId) || 0)+1)
  for (const p of graph.placements) {
    if (p.groupId && sizes.get(p.groupId) < 2) {
      p.groupId = null
      p.collapsed = false
    }
  }
}

export function movedItems(items, origins) {
  const result = new Map()
  for (const [id, origin] of origins) {
    const n = items.get(id)
    if (!n.members) result.set(id, { x:n.x, y:n.y })
    else for (const m of n.members)
      result.set(m.id, { x:m.x+n.x-origin.x, y:m.y+n.y-origin.y })
  }
  return result
}

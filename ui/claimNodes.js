// Shared claims keep one text, evidence list and author history. Canvas lines are projections only.
export const claimNodes = c => [c.node, ...(c.sharedWith || [])]
export const belongsTo = (c, id) => c.node === id || !!c.sharedWith?.includes(id)
export const isDerivation = c => c.sharedWith?.length || (c.layer?.kind === '推论' && c.layer?.recorder === '助手提取')

export function detachNodes(claims, removed) {
  return claims.filter(c => {
    const left = claimNodes(c).filter(id => !removed.has(id))
    if (!left.length) return false
    if (left.length !== 1 + (c.sharedWith?.length || 0)) {
      c.node = left[0]
      c.sharedWith = left.slice(1)
    }
    return true
  })
}

// Count a shared claim once even if several of its owners fold into the same card.
// Large selections use a star to keep the number of paths linear.
export function derivationView(items, claims, nodes = []) {
  // 讨论采纳只从提案连到引用对象。隐藏提案时，不在其余对象之间补画虚线。
  const hubs = new Map()
  for (const n of nodes) {
    const key = n.details?.['讨论推导']
    if (key) hubs.set(key, n.id)
  }
  const proxy = new Map(), counts = new Map(), lines = new Map(), records = new Map()
  for (const item of items.values()) {
    for (const n of item.members || [item]) if (!n.pinned) proxy.set(n.id, item.id)
  }
  for (const c of claims) {
    if (!isDerivation(c)) continue
    const visible = new Map()
    for (const node of claimNodes(c)) {
      const id = proxy.get(node)
      if (!id || visible.has(id)) continue
      visible.set(id, node)
      if (!records.has(id)) records.set(id, new Map())
      records.get(id).set(c.id,node)
      counts.set(id, records.get(id).size)
    }
    const ids = [...visible.keys()].sort()
    if (hubs.has(c.id)) {
      const hub = proxy.get(hubs.get(c.id))
      if (!visible.has(hub)) continue
      ids.unshift(...ids.splice(ids.indexOf(hub),1))
    }
    const origins = hubs.has(c.id) || ids.length > 6 ? 1 : ids.length
    for (let i = 0; i < origins; i++) for (let j = i+1; j < ids.length; j++) {
      const [from,to] = [ids[i],ids[j]].sort()
      const id = 'derivation:' + from + '/' + to
      if (!lines.has(id)) lines.set(id, { id, from, to, derivations:[] })
    }
  }
  // A line drawn for a small set also includes the same pair's work in larger sets.
  for (const line of lines.values()) {
    const a = records.get(line.from), b = records.get(line.to)
    const shorter = a.size <= b.size ? a : b
    for (const id of shorter.keys()) {
      if (hubs.has(id) && ![line.from,line.to].includes(proxy.get(hubs.get(id)))) continue
      if (a.has(id) && b.has(id)) line.derivations.push({ id, node:a.get(id) })
    }
    line.label = '推导次数：' + line.derivations.length
  }
  return { counts, lines:[...lines.values()] }
}

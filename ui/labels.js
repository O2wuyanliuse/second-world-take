// Place relationship captions in canvas coordinates. Keep click targets above crossing paths.
function occupancy() {
  const cells = new Map()
  function keys({ x, y, w, h }) {
    const ids = []
    for (let i=Math.floor((x-w/2-6)/160); i<=Math.floor((x+w/2+6)/160); i++) {
      for (let j=Math.floor((y-h/2-6)/80); j<=Math.floor((y+h/2+6)/80); j++) ids.push(i + '/' + j)
    }
    return ids
  }
  function add(box) {
    for (const key of keys(box)) {
      if (!cells.has(key)) cells.set(key, [])
      cells.get(key).push(box)
    }
  }
  function clear(box) {
    return !keys(box).some(key => cells.get(key)?.some(other =>
      Math.abs(other.x-box.x) < (other.w+box.w)/2+8 &&
      Math.abs(other.y-box.y) < (other.h+box.h)/2+6))
  }
  return { add, clear }
}

function available(pair, grid) {
  const box = { ...pair.mid, w:pair.width, h:26 }
  if (grid.clear(box)) return box
  const length = pair.path.getTotalLength()
  for (const shift of [0.14,0.24,0.34,0.42,0.08,0.19,0.29,0.38]) {
    for (const side of [-1,1]) {
      const point = pair.path.getPointAtLength(length*(0.5+side*shift))
      box.x = point.x
      box.y = point.y
      if (grid.clear(box)) return box
    }
  }
  // Short, crowded paths may have no room between the two cards.
  for (let row=1; row<=8; row++) {
    for (const side of [-1,1]) {
      for (const dx of [0, -1, 1]) {
        box.x = pair.mid.x + dx*(box.w+8)
        box.y = pair.mid.y + side*row*34
        if (grid.clear(box)) return { ...box, leader:true }
      }
    }
  }
  return pair.mid
}

export function arrangeLabels(items, edges) {
  const grid = occupancy()
  for (const item of items.values()) grid.add(item)
  for (const pair of edges.values()) {
    const box = available(pair, grid)
    pair.center = box
    grid.add({ x:box.x, y:box.y, w:pair.width, h:26 })
  }
  for (const { tag, center, mid, leader } of edges.values()) {
    tag.setAttribute('transform', 'translate(' + center.x + ',' + center.y + ')')
    if (center.leader) leader.setAttribute('d', 'M0 0L' + (mid.x-center.x) + ' ' + (mid.y-center.y))
    else leader.removeAttribute('d')
  }
}

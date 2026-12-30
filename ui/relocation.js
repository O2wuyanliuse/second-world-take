// Pure comparison over saved text blocks. Order common rows by a longest increasing
// subsequence of occurrence pairs. Alignment is a reading aid, never proof of a citation.
function orderedPairs(a,b) {
  const positions = new Map()
  b.forEach(({text},i) => {
    if (!positions.has(text)) positions.set(text,{indexes:[],next:0})
    positions.get(text).indexes.push(i)
  })
  const tails = []
  a.forEach(({text},i) => {
    const pool = positions.get(text)
    if (!pool || pool.next === pool.indexes.length) return
    const j = pool.indexes[pool.next++]
    let low = 0, high = tails.length
    while (low < high) {
      const mid = (low+high) >> 1
      if (tails[mid].j < j) low = mid+1
      else high = mid
    }
    tails[low] = {i,j,prev:tails[low-1]}
  })
  const pairs = []
  for (let p=tails.at(-1); p; p=p.prev) pairs.push(p)
  return pairs.reverse()
}

export function changes(a,b) {
  let prefix = 0, suffix = 0
  const max = Math.min(a.length,b.length)
  while (prefix < max && a[prefix].text === b[prefix].text) prefix++
  while (suffix < max-prefix && a.at(-1-suffix).text === b.at(-1-suffix).text) suffix++
  const pairs = orderedPairs(a.slice(prefix,a.length-suffix),b.slice(prefix,b.length-suffix))
  const hunks = []
  let old = prefix, next = prefix
  const aligned = pairs.map(p => ({i:p.i+prefix,j:p.j+prefix}))
  for (const {i,j} of [...aligned,{i:a.length-suffix,j:b.length-suffix}]) {
    if (old<i || next<j) hunks.push({old,next,removed:i-old,added:j-next})
    old = i+1
    next = j+1
  }
  const same = pairs.length+prefix+suffix
  return {same,removed:a.length-same,added:b.length-same,hunks}
}

export function headings(blocks) {
  let chapter = ''
  return blocks.map(b => {
    if (/^(章节|标题)/.test(b.kind)) chapter = b.text
    return chapter
  })
}

function reasons(old,next,a,index,start) {
  const i = a.block
  const match = []
  const src = old.blocks[i].text, dst = next.blocks[index].text
  if (src === dst) match.push('同段')
  const x = a.start+a.excerpt.length, y = start+a.excerpt.length
  const left = src.slice(Math.max(0,a.start-24),a.start), right = src.slice(x,x+24)
  if (left && left === dst.slice(Math.max(0,start-left.length),start)) match.push('左文')
  if (right && right === dst.slice(y,y+right.length)) match.push('右文')
  if (i>0 && old.blocks[i-1].text === next.blocks[index-1]?.text) match.push('前段')
  if (i+1<old.blocks.length && old.blocks[i+1].text === next.blocks[index+1]?.text) match.push('后段')
  if (old.titles[i] && old.titles[i] === next.titles[index]) match.push('同章节')
  return match
}

// Limit rendered matches for repeated short strings. Manual selection remains available.
export function locate(old,next,a) {
  const hits = []
  if (a.block < 0 || !a.excerpt) return {hits,truncated:false}
  for (let i=0; i<next.blocks.length; i++) {
    const b = next.blocks[i]
    if (b.kind === '待提取') continue
    let start = b.text.indexOf(a.excerpt)
    while (start !== -1) {
      if (hits.length === 100) return rank(hits,true)
      hits.push({block:i,start,excerpt:a.excerpt,reasons:reasons(old,next,a,i,start)})
      start = b.text.indexOf(a.excerpt,start+1)
    }
  }
  return rank(hits,false)
}

function rank(hits,truncated) {
  hits.sort((a,b) => b.reasons.length-a.reasons.length || a.block-b.block || a.start-b.start)
  return {hits,truncated}
}

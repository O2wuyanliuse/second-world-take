// Local block index. The bitmap can admit false positives, so always verify the actual text.
const lower = s => s.replace(/[A-Z]/g,c=>c.toLowerCase())
export const words = s => [...new Set(s.trim().split(/[\s,，、;；]+/u).filter(Boolean))]
const names = n => [n.title,...words(n.details?.aliases || '')]
const unique = values => [...new Set(values.filter(Boolean))]
const key = (source,block) => source+'#'+block

export function suggestions(graph,excerpt) {
  const text = excerpt.slice(0,512)
  const tokens = new Intl.Segmenter('zh',{granularity:'word'}).segment(text)
  const parts = Array.from(tokens).filter(t=>t.isWordLike).map(t=>t.segment)
  const known = graph.nodes.flatMap(n=>names(n).some(a=>text.includes(a)) ? names(n) : [])
  const pairs = parts.slice(1).map((w,i)=>parts[i]+w).filter(s=>s.length<=8 && text.includes(s))
  const triples=parts.slice(2).map((w,i)=>parts[i]+parts[i+1]+w).filter(s=>s.length===3 && text.includes(s))
  const primary = unique([text.length<=32 && text.trim(),...known,...parts.filter(s=>s.length>=2),...triples,...pairs])
  return unique([...primary,...parts]).slice(0,22)
}

function bit(text,i) {
  return (text.charCodeAt(i)*131 ^ text.charCodeAt(i+1)*17 ^ text.charCodeAt(i)>>>4) & 255
}

export function buildIndex(refs,assets) {
  const rows = [], skipped = new Set()
  for (const ref of refs) {
    const blocks = assets.get(ref.key)
    if (!blocks?.length) { skipped.add(ref.id); continue }
    blocks.forEach((b,i)=>{
      if (b.kind==='待提取') { skipped.add(ref.id); return }
      if (b.text.trim()) rows.push({ref,block:i,at:b.at,text:b.text,fold:lower(b.text)})
    })
  }
  const bits = new Uint32Array(rows.length*8)
  rows.forEach((row,j)=>{
    for (let i=0;i<row.fold.length-1;i++) {
      const k=bit(row.fold,i)
      bits[j*8+(k>>5)] |= 1 << (k & 31)
    }
  })
  return {rows,bits,skipped:skipped.size}
}

function clues(graph,claim,nodes,edges) {
  const n=nodes.get(claim.node), d=n.details || {}, l=claim.layer
  return {claim,n,edges:edges.get(n.id)||[],names:names(n),
    actors:unique([l.actor,l.listener,l.perspective,...words(d.participants||'')]),
    tags:words([d.keywords,d.imageTags,claim.text.startsWith('主题 · ') ? claim.text.slice(5) : ''].join(' '))}
}

function matching(a,b) { return a.filter(v=>b.includes(v)).slice(0,3).join('、') }

function compare(a,b) {
  const reasons=[]
  if (a.claim.id===b.claim.id) reasons.push('同一说法')
  else if (a.claim.text===b.claim.text) reasons.push('说法文字相同')
  if (a.n.id===b.n.id) reasons.push('同一节点 · '+a.n.title)
  const roles=matching(a.actors,b.actors), tags=matching(a.tags,b.tags)
  if (roles) reasons.push('共同参与者 · '+roles)
  if (tags) reasons.push('共同主题或关键词 · '+tags)
  const alias=matching(a.names,b.names)
  if (alias && a.n.id!==b.n.id) reasons.push('名称或别名重合 · '+alias)
  for (const e of a.edges) {
    if (e.other===b.n.id) reasons.push('相邻节点 · '+e.desc)
    for (const f of b.edges) {
      if (f.id===e.id) continue
      if (f.label===e.label) reasons.push((f.out===e.out ? '同向关系' : '反向关系')+' · '+f.label)
      if (f.other===e.other) reasons.push('共同连接 · '+e.title)
    }
  }
  return unique(reasons)
}

export function annotations(graph,anchor) {
  const nodes=new Map(graph.nodes.map(n=>[n.id,n])), edges=new Map(), byBlock=new Map()
  for (const e of graph.links) for (const out of [true,false]) {
    const [id,other]=out ? [e.from,e.to] : [e.to,e.from]
    if (!edges.has(id)) edges.set(id,[])
    const title=nodes.get(other).title
    edges.get(id).push({id:e.id,out,other,title,label:e.label,desc:out?e.label+' → '+title:title+' → '+e.label})
  }
  for (const c of graph.claims) for (const node of [c.node,...(c.sharedWith||[])]) {
    const info=clues(graph,{...c,node},nodes,edges)
    for (const a of c.evidence) {
      const k=key(a.source,a.block)
      if (!byBlock.has(k)) byBlock.set(k,[])
      byBlock.get(k).push({...info,a})
    }
  }
  const seed=(byBlock.get(key(anchor.source,anchor.block))||[]).filter(({a})=>
    a.start<anchor.start+anchor.excerpt.length && anchor.start<a.start+a.excerpt.length)
  for (const list of byBlock.values()) for (const b of list)
    b.why=unique(seed.flatMap(a=>compare(a,b)))
  return {seed,byBlock}
}

function hits(text,needles,bits,index) {
  return needles.filter(t=>{
    if (t.length>1) {
      const k=bit(t,0)
      if (!(bits[index*8+(k>>5)] & 1 << (k & 31))) return false
    }
    return text.includes(t)
  })
}

export function search(index,anchor,notes,opts) {
  const terms=unique(opts.terms.map(lower)), exclusions=words(opts.exclude).map(lower)
  const found=[]
  index.rows.forEach((row,i)=>{
    if (!Object.entries(opts.scope).every(([k,v])=>!v || row.ref[k]===v)) return
    if (exclusions.some(t=>row.fold.includes(t))) return
    const distance=row.ref.id===anchor.source ? Math.abs(anchor.block-row.block) : Infinity
    const nearby=opts.near && distance===1
    const same=distance===0
    const other=same ? row.fold.slice(0,anchor.start)+'\0'+row.fold.slice(anchor.start+anchor.excerpt.length) : row.fold
    const literal=hits(other,terms,index.bits,i)
    const links=notes.byBlock.get(key(row.ref.id,row.block)) || []
    const related=opts.relations && !same ? links.filter(b=>b.why.length) : []
    const why=unique(related.flatMap(b=>b.why))
    if (!literal.length && !nearby && !why.length) return
    const reasons=[...why]
    if (literal.length) reasons.push((same?'同段另处':'字面')+' · '+literal.join('、'))
    if (nearby) reasons.push(row.block<anchor.block?'上一段':'下一段')
    const marks=unique([...literal,...related.map(b=>b.a.excerpt)])
    const score=(why.length ? 100 : 0)+literal.length*5+Number(nearby)
    found.push({row,marks,reasons,links,score,same})
  })
  return found.sort((a,b)=>b.score-a.score)
}

export function matchRanges(text,terms,skip) {
  const fold=lower(text), spans=[]
  for (const value of terms) {
    const t=lower(value)
    if (!t) continue
    for (let i=fold.indexOf(t);i!==-1;i=fold.indexOf(t,i+1)) {
      if (!skip || i+t.length<=skip.start || i>=skip.start+skip.excerpt.length)
        spans.push([i,i+t.length])
    }
  }
  const merged=[]
  for (const [a,b] of spans.sort((x,y)=>x[0]-y[0])) {
    const last=merged.at(-1)
    if (last && a<last[1]) last[1]=Math.max(b,last[1])
    else merged.push([a,b])
  }
  return merged
}

// A year is a read-only lens over the graph. Event cards supply their own date.
// Free-form external dates stay undated unless the author assigns an integer year.
export const MIN=-2147483648, MAX=2147483647
export function parseYear(raw) {
  const s=String(raw??'').trim()
  if(!s) return null
  if(!/^-?\d+$/.test(s)||Number(s)<MIN||Number(s)>MAX) throw Error('请填写整数年份，可用负年和零年。')
  return Number(s)
}
export function eventYear(node) {
  if(node?.kind!=='事件') return null
  const m=/^(?:世界历\s*)?(-?\d+)\s*年?$/.exec(node.details?.when?.trim()||'')
  return m&&+m[1]>=MIN&&+m[1]<=MAX? +m[1]:null
}
export const during=(span,y)=>y==null||!span||((span.start==null||span.start<=y)&&(span.end==null||span.end>y))
export function stateAt(n,y) {
  if(!n||y==null) return ''
  if(n.life?.start!=null&&y<n.life.start) return '尚未出现'
  if(n.life?.end!=null&&y>=n.life.end) return '已结束'
  if(n.kind==='事件') {
    const t=eventYear(n)
    return t==null?'时间待定':y<t?'尚未发生':y>t?'已发生':'本年事件'
  }
  return n.life?.end!=null&&n.life.start==null?'起年待定':''
}
export function activeNode(n,y) {
  return !!n&&during(n.life,y)&&(y==null||n.kind!=='事件'||eventYear(n)===y)
}
export function indexTime(graph) {
  const nodes=new Map(graph.nodes.map(n=>[n.id,n]))
  const events=graph.nodes.filter(n=>n.kind==='事件').map(n=>({n,year:eventYear(n)}))
  events.sort((a,b)=>(a.year??Infinity)-(b.year??Infinity))
  const marks=new Map()
  const mark=(y,label)=>{
    if(y==null) return
    if(!marks.has(y)) marks.set(y,[])
    marks.get(y).push(label)
  }
  for(const e of events) mark(e.year,e.n.title)
  for(const n of graph.nodes) {
    mark(n.life?.start,n.title+'出现')
    mark(n.life?.end,n.title+'结束')
  }
  for(const era of graph.studio?.eras||[]){
    mark(era.start,era.name+'开始')
    if(era.end!=null)mark(era.end,era.name+(era.include?'末年':'结束'))
  }
  for(const edge of graph.links) {
    mark(edge.period?.start,edge.label+'开始')
    mark(edge.period?.end,edge.label+'结束')
  }
  for(const m of graph.maps||[]) for(const f of m.features) {
    mark(f.period?.start,f.name+'生效')
    mark(f.period?.end,f.name+'结束')
  }
  return {nodes,events,marks,years:[...marks.keys()].sort((a,b)=>a-b)}
}
export function slice(graph,index,y) {
  const ids=new Set(graph.nodes.filter(n=>activeNode(n,y)).map(n=>n.id))
  const links=graph.links.filter(l=>ids.has(l.from)&&ids.has(l.to)&&during(l.period,y))
  const features=(graph.maps||[]).flatMap(m=>m.features.filter(f=>during(f.period,y)&&(!f.node||ids.has(f.node))))
  return {ids,links,features,events:index.events.filter(e=>y==null||e.year===y)}
}

export function periodOf(start,end) {
  const a=parseYear(start), b=parseYear(end)
  if(a==null&&b==null) return null
  if(a==null) throw Error('请填写关系开始年，或清空起止年。')
  if(b!=null&&b<=a) throw Error('结束年须晚于开始年。')
  return {start:a,end:b}
}
export function neighbors(graph,edge) {
  if(!edge.period) return []
  return graph.links.filter(l=>l.id!==edge.id&&l.label===edge.label&&l.to===edge.to&&
    l.period?.end!=null&&l.period.end===edge.period.start)
}
export function updateLink(g,id,label,period,also) {
  const l=g.links.find(item=>item.id===id)
  if(!l) throw Error('关系已变化，请重新选择。')
  if(also) {
    const other=neighbors(g,l).find(item=>item.id===also)
    if(!other||!period||period.start<=other.period.start||label!==l.label) throw Error('请核对交接的两段关系。')
    other.period.end=period.start
  }
  Object.assign(l,{period,label})
}

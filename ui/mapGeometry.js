// Normalized planar geometry and untrusted agent result checks. Rendering never executes markup.
const eq=(a,b)=>a[0]===b[0]&&a[1]===b[1]
export const inside=p=>Array.isArray(p)&&p.length===2&&p.every(x=>Number.isFinite(x)&&x>=0&&x<=1)
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
function intersects(a,b,c,d) {
  for(const k of [0,1]) if(Math.max(a[k],b[k])<Math.min(c[k],d[k])||Math.max(c[k],d[k])<Math.min(a[k],b[k])) return false
  return cross(a,b,c)*cross(a,b,d)<=0 && cross(c,d,a)*cross(c,d,b)<=0
}

export function geometry({type,points:p}) {
  if(!Array.isArray(p)||p.length>512||!p.every(inside)) return '坐标越界或无效，应在 0 到 1 之间'
  if(type==='point') return p.length===1?'':'点位只能有一个坐标'
  if(!['line','area'].includes(type)) return '未知地物类型'
  if(p.length<2) return '缺少端点'
  if(p.some((x,i)=>i&&eq(x,p[i-1]))) return '相邻端点重复'
  if(type==='line') return ''
  if(p.length<4||!eq(p[0],p.at(-1))) return '区域未闭合，请把终点放回起点'
  let area=0
  for(let i=0;i<p.length-1;i++) {
    area+=cross(p[0],p[i],p[i+1])
    for(let j=i+2;j<p.length-1;j++) if((i||j!==p.length-2)&&intersects(p[i],p[i+1],p[j],p[j+1]))
      return '边界自交'
  }
  return Math.abs(area)<1e-12?'区域没有面积':''
}

const text=(v,max=100)=>typeof v==='string' && v.trim().length && v.length<=max
const integer=y=>y==null || (Number.isInteger(y)&&y>=-2147483648&&y<=2147483647)
export function validateDraft(d,map,revision) {
  const errors=[]
  if(d?.map!==map.id) errors.push('底图版本不匹配')
  if(d?.revision!==revision) errors.push('来源修订已变化，请重新核对')
  if(d?.unit!=='normalized') errors.push('单位必须是 normalized')
  if(!Array.isArray(d?.items)||!d.items.length||d.items.length>64) return [...errors,'需要 1 到 64 个候选地物']
  const ids=new Map()
  for(const [i,f] of d.items.entries()) {
    const tag='第 '+(i+1)+' 项 · '
    if(!f||!text(f.id)) {errors.push(tag+'缺少编号');continue}
    if(ids.has(f.id)) errors.push(tag+'编号重复')
    ids.set(f.id,f)
    if(!text(f.name)||!text(f.layer)) errors.push(tag+'名称和图层均须为 1 至 100 字')
    if(!text(f.why,1500)||!text(f.risk,1000)) errors.push(tag+'缺少依据或风险，或内容过长')
    const error=geometry(f)
    if(error) errors.push(tag+error)
    if(!integer(f.start)||!integer(f.end)||(f.start!=null&&f.end!=null&&f.end<=f.start)) errors.push(tag+'起止年份无效')
  }
  for(const f of ids.values()) {
    if(f.from!=null||f.to!=null) {
      const a=ids.get(f.from),b=ids.get(f.to)
      if(f.type!=='line'||!a||!b||a===b||a.type!=='point'||b.type!=='point') errors.push(f.id+' · 缺少有效端点')
      else if(!geometry(f)&&!geometry(a)&&!geometry(b)&&(!eq(a.points[0],f.points[0])||!eq(b.points[0],f.points.at(-1))))
        errors.push(f.id+' · 线路与端点位置不符')
    }
    let item=f
    const seen=new Set([f.id])
    while(item.parent!=null) {
      item=ids.get(item.parent)
      if(!item||item.type!=='point'||f.type!=='point'||seen.has(item.id)) {errors.push(f.id+' · 父地点缺失或循环');break}
      seen.add(item.id)
    }
  }
  return errors
}

export function transform(features,rect) {
  const [left,top,right,bottom]=rect
  if(!rect.every(Number.isFinite)||right<=left||bottom<=top) throw Error('请校准两个不同的角，右下角应在左上角之后。')
  const placed=[]
  for(const f of features) {
    const points=f.points.map(([x,y])=>[(x-left)/(right-left),(y-top)/(bottom-top)])
    if(points.every(inside)) placed.push({...f,id:crypto.randomUUID(),points})
  }
  return placed
}

export function applySelection(graph,base,items,selected) {
  const chosen=items.filter(f=>selected.has(f.id))
  if(!chosen.length) throw Error('请先勾选要采纳的地物。')
  const map=graph.maps.find(m=>m.id===base)
  if(!map) throw Error('找不到目标底图。')
  const refs=new Map(chosen.filter(f=>f.type==='point').map(f=>[f.id,crypto.randomUUID()]))
  const start=Math.max(0,...graph.placements.filter(p=>p.canvasId==='root').map(p=>p.x))+320
  for(const [i,f] of chosen.entries()) {
    for(const dep of [f.parent,f.from,f.to]) if(dep!=null&&!refs.has(dep)) throw Error('「'+f.name+'」需要先勾选父地点或线路端点。')
    if(!map.layers.includes(f.layer)) map.layers.push(f.layer)
    const node=refs.get(f.id)??null
    const note='依据 · '+f.why+'\n风险 · '+f.risk
    const period=f.start!=null||f.end!=null?{start:f.start??null,end:f.end??null}:null
    map.features.push({id:crypto.randomUUID(),name:f.name,layer:f.layer,type:f.type,points:f.points,node,note,period})
    if(node) {
      graph.nodes.push({id:node,title:f.name,kind:f.kind==='人物'?'人物':'地点',body:note})
      graph.placements.push({nodeId:node,canvasId:'root',x:start+Math.floor(i/5)*330,y:(i%5)*180})
      if(f.parent) {
        const parent=refs.get(f.parent)
        const k=graph.placements.filter(p=>p.canvasId===parent).length
        graph.placements.push({nodeId:node,canvasId:parent,x:330,y:k*190})
        graph.links.push({id:crypto.randomUUID(),from:parent,to:node,label:f.kind==='人物'?'常驻人物':'内有'})
      }
    }
    if(f.from) graph.links.push({id:crypto.randomUUID(),from:refs.get(f.from),to:refs.get(f.to),label:f.name})
  }
}

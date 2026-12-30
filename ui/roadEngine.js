// Routing is an explicit operation on selected locations, separate from natural seed layers.
import { W,H,fields,surface,random } from './terrain.js'
import { check } from './worldSeed.js'
import { route } from './settlement.js'

let columns=W/4,rows=H/4
const center=i=>[(i%columns*4+2)/W,(Math.floor(i/columns)*4+2)/H]
const heightAt=(h,[x,y])=>h[Math.min(H-1,Math.round(y*H))*W+Math.min(W-1,Math.round(x*W))]
const length=(a,b)=>Math.hypot((a[0]-b[0])*W,(a[1]-b[1])*H)

export function rebuild(recipe){
  check(recipe)
  let state={}
  for(const op of recipe.steps)state=fields(state,op)
  return surface(state)
}

export function safeSegment(h,a,b){
  const count=Math.max(1,Math.ceil(length(a,b)*2))
  for(let i=0;i<=count;i++){
    const t=i/count
    if(!(heightAt(h,[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])])>0))return false
  }
  return true
}

function mesh(h){
  const grid=new Float32Array(rows*columns)
  for(let y=1;y<rows-1;y++)for(let x=1;x<columns-1;x++){
    const i=(y*4+2)*W+x*4+2
    let land=true
    for(let v=-2;v<=2&&land;v++)for(let u=-2;u<=2;u++)if(!(h[i+v*W+u]>0)){land=false;break}
    if(land)grid[y*columns+x]=h[i]
  }
  return grid
}

function nearest(p,h,grid){
  const x=Math.floor(p[0]*columns),y=Math.floor(p[1]*rows)
  let best=Infinity,result=-1
  for(let r=y-4;r<=y+4;r++)for(let c=x-4;c<=x+4;c++){
    if(r<1||r>=rows-1||c<1||c>=columns-1)continue
    const i=r*columns+c,q=center(i),d=length(p,q)
    if(d<best&&grid[i]>0&&safeSegment(h,p,q)){result=i;best=d}
  }
  return result
}

export function profile(h,points){
  let distance=0
  const samples=[]
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],span=length(a,b),n=Math.ceil(span/2)
    for(let j=0;j<n;j++){
      const t=j/n
      samples.push([distance+span*t,heightAt(h,[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t])])
    }
    distance+=span
  }
  samples.push([distance,heightAt(h,points.at(-1))])
  return samples
}

function pathFor(a,b,h,grid,near){
  const start=near.get(a),end=near.get(b)
  if(start<0||end<0||length(a.points[0],b.points[0])<.02)return null
  const body=start===end?[center(start)]:route(start,end,grid,random('atlas:'+start+'-'+end))
  if(!body.length)return null
  const points=[a.points[0],...body,b.points[0]].filter((p,i,list)=>!i||length(p,list[i-1])>.00001)
  if(points.length>512||points.some((p,i)=>i&&!safeSegment(h,points[i-1],p)))return null
  return points
}

function candidates(stops,mode){
  const pairs=[]
  for(let i=0;i<stops.length;i++)for(let j=i+1;j<stops.length;j++){
    if(mode==='order'&&j!==i+1)continue
    const a=stops[i],b=stops[j]
    pairs.push({a,b,d:length(a.points[0],b.points[0])})
  }
  return mode==='order'?pairs:pairs.sort((u,v)=>u.d-v.d)
}

export function network(h,stops,mode='order'){
  columns=W/4;rows=H/4
  if(h.length!==W*H)throw Error('地形尺寸不匹配，请重新载入底图。')
  if(stops.length<2||stops.length>12)throw Error('请选择 2 到 12 处地点。')
  const grid=mesh(h),near=new Map(stops.map(s=>[s,nearest(s.points[0],h,grid)]))
  const groups=new Map(stops.map((s,i)=>[s,i]))
  const lines=[],failed=[]
  for(const {a,b} of candidates(stops,mode)){
    const from=groups.get(a),to=groups.get(b)
    if(mode==='tree'&&from===to)continue
    const points=pathFor(a,b,h,grid,near)
    if(!points){if(mode==='order')failed.push(a.name+' → '+b.name);continue}
    for(const item of stops)if(groups.get(item)===to)groups.set(item,from)
    const start=Math.max(a.period?.start??-Infinity,b.period?.start??-Infinity)
    const end=Math.min(a.period?.end??Infinity,b.period?.end??Infinity)
    if(start>=end)throw Error('所选地点的有效时间没有交集。请先切换到同一年度。')
    const period={start:Number.isFinite(start)?start:null,end:Number.isFinite(end)?end:null}
    lines.push({type:'line',layer:'道路',generated:'roads',name:(a.name+' → '+b.name).slice(0,99),
      points,period:period.start==null&&period.end==null?null:period,
      note:'地形试算 · '+a.name+' 至 '+b.name+'。未核对桥梁和通行权。'})
  }
  if(mode==='tree'&&new Set(groups.values()).size>1)failed.push('陆路分为 '+new Set(groups.values()).size+' 组，未跨海连接')
  return {lines,failed}
}

if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope){
  self.onmessage=e=>{
    try{
      const heights=rebuild(e.data)
      self.postMessage({heights},[heights.buffer])
    }catch(error){self.postMessage({error:error.message})}
  }
}

// A map's camera is independent of the topology camera. Only edit handles move geometry.
import { activeNode, during } from './timeModel.js'
import { el,notice } from './ui.js'
import { fileSnapshot } from './images.js'
import { inside } from './mapGeometry.js'
import { drawRegions } from './mapRegions.js'
import { symbols, compass } from './mapSymbols.js'

const colors=['#f3bd6e','#76cbff','#8bddbc','#ed9ba6','#bfa1f6','#e4d7ad']
const clamp=x=>Math.max(0,Math.min(1,x))
export function visible(s,f) {
  if(s.hidden.has(f.layer) || !during(f.period,s.year)) return false
  if (!f.node || !s.nodes) return true
  return activeNode(s.nodes.get(f.node),s.year)
}

function path(ctx,f,w,h,color,selected,draft=false,labels=[]) {
  const coords=f.points.map(([x,y])=>[x*w,y*h])
  if(!coords.length) return
  ctx.save()
  ctx.strokeStyle=selected?'#fff':color
  ctx.fillStyle=color
  ctx.lineWidth=selected?3:2
  ctx.lineJoin='round'
  if(draft) ctx.setLineDash([7,4])
  ctx.beginPath()
  for(const [x,y] of coords) ctx.lineTo(x,y)
  if(f.type==='area') {
    ctx.closePath()
    ctx.fillStyle=color+'42'
    ctx.fill()
  }
  if(draft&&f.generated==='roads'){
    ctx.setLineDash([])
    ctx.strokeStyle='#102229';ctx.lineWidth=6;ctx.stroke()
    ctx.strokeStyle='#ffcf69';ctx.lineWidth=3;ctx.stroke()
    ctx.restore()
    return
  }
  ctx.stroke()
  for(const [x,y] of coords) if(selected||draft||f.type==='point') {
    ctx.beginPath()
    ctx.arc(x,y,f.type==='point'?6:4,0,Math.PI*2)
    ctx.fillStyle=color
    ctx.fill()
    ctx.strokeStyle=selected?'#fff':'#17232c'
    ctx.stroke()
  }
  if(f.name) {
    const [x,y]=coords[0]
    ctx.font='bold 13px "Microsoft YaHei", sans-serif'
    ctx.lineWidth=4
    ctx.strokeStyle='#11212ce0'
    ctx.fillStyle='#fff4db'
    ctx.textAlign=x>w*.78?'right':'left'
    const tx=x+(x>w*.78?-10:10)
    const width=ctx.measureText(f.name).width
    const start=tx-(x>w*.78?width:0)
    let ty=Math.max(16,y-9)
    for(let i=0;i<16;i++) {
      if(!labels.some(l=>Math.abs(l.y-ty)<18 && l.left<start+width+6 && start<l.right+6)) break
      ty=y+(i%2?-1:1)*(20+Math.floor(i/2)*20)
      if(ty<15||ty>h-4) ty=y-(ty-y)
    }
    labels.push({left:start,right:start+width,y:ty})
    if(Math.abs(ty-y)>15) {
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(tx,ty-4)
      ctx.lineWidth=1;ctx.strokeStyle=color;ctx.stroke()
    }
    ctx.lineWidth=4;ctx.strokeStyle='#11212ce0'
    ctx.strokeText(f.name,tx,ty)
    ctx.fillText(f.name,tx,ty)
  }
  ctx.restore()
}

function paint(ctx,s,w,h,clean) {
  ctx.fillStyle='#132834'
  ctx.fillRect(0,0,w,h)
  if(s.image) ctx.drawImage(s.image,0,0,w,h)
  else {
    ctx.strokeStyle='#25404b'
    ctx.lineWidth=1
    for(let i=1;i<20;i++) {
      ctx.beginPath()
      ctx.moveTo(w*i/20,0);ctx.lineTo(w*i/20,h)
      ctx.moveTo(0,h*i/20);ctx.lineTo(w,h*i/20)
      ctx.stroke()
    }
  }
  ctx.save()
  ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip()
  const labels=[]
  const generated=s.map.features.filter(f=>f.generated&&visible(s,f))
  if(generated.length) symbols(ctx,generated,w,h,labels)
  if(s.map.recipe) compass(ctx,w,h)
  for(const f of s.map.features) if(visible(s,f)&&(!f.generated||(!clean&&s.focus===f.id)))
    path(ctx,f,w,h,colors[s.map.layers.indexOf(f.layer)%colors.length],!clean&&s.focus===f.id,false,labels)
  if(!clean) {
    drawRegions(ctx,s,w,h)
    for(const f of s.overlay||[]) path(ctx,f,w,h,'#ffd270',false,true,labels)
    path(ctx,{type:'line',points:s.points},w,h,'#fbda94',true,true)
    if(s.anchor) path(ctx,{type:'point',points:[s.anchor],name:'选址'},w,h,'#fff',true)
  }
  ctx.restore()
}

export async function exportPng(s) {
  const canvas=el('canvas')
  const scale=Math.min(1,2000/Math.max(s.map.width,s.map.height))
  canvas.width=Math.max(1,Math.round(s.map.width*scale))
  canvas.height=Math.max(1,Math.round(s.map.height*scale))
  paint(canvas.getContext('2d'),s,canvas.width,canvas.height,true)
  const blob=await new Promise(ok=>canvas.toBlob(ok))
  const {asset}=await fileSnapshot(await blob.arrayBuffer(),'image/png')
  return s.api.rpc('mapPng',{id:s.world.id,revision:s.world.revision,asset})
}

function hit(s,p,w,h) {
  let best=Infinity,found=null
  for(const f of s.map.features) {
    if(!visible(s,f)) continue
    let inArea=false
    for(const [i,[x,y]] of f.points.entries()) {
      const [u,v]=f.points[i-1]||[x,y]
      const dx=(x-u)*w,dy=(y-v)*h
      const a=(p[0]-u)*w,b=(p[1]-v)*h
      const t=clamp((a*dx+b*dy)/(dx*dx+dy*dy||1))
      const dist=Math.hypot(a-t*dx,b-t*dy)
      if(dist<12&&dist<best) {best=dist;found=f.id}
      if((y>p[1])!==(v>p[1])&&p[0]<(u-x)*(p[1]-y)/(v-y)+x) inArea=!inArea
    }
    if(f.type==='area'&&inArea&&!found) found=f.id
  }
  return found
}

export function board(s,select) {
  const canvas=el('canvas',undefined,'mapCanvas')
  canvas.setAttribute('aria-label','地图绘图区')
  const ctx=canvas.getContext('2d')
  let left,top,w,h,drag
  function draw() {
    const {clientWidth:cw,clientHeight:ch}=canvas
    if(!cw||!ch) return
    const ratio=Math.min(devicePixelRatio||1,2)
    canvas.width=cw*ratio;canvas.height=ch*ratio
    const z=Math.min(cw/s.map.width,ch/s.map.height)*s.zoom
    w=s.map.width*z;h=s.map.height*z
    left=(cw-w)/2+s.dx;top=(ch-h)/2+s.dy
    ctx.scale(ratio,ratio)
    ctx.translate(left,top)
    paint(ctx,s,w,h,false)
    ctx.strokeStyle='#678291';ctx.strokeRect(0,0,w,h)
  }
  s.draw=draw
  const locate=e=>[(e.offsetX-left)/w,(e.offsetY-top)/h]
  canvas.onwheel=e=>{
    e.preventDefault()
    const p=locate(e), zoom=Math.max(1,Math.min(12,s.zoom*Math.exp(-e.deltaY*.0015)))
    s.dx+=(p[0]-.5)*w*(1-zoom/s.zoom)
    s.dy+=(p[1]-.5)*h*(1-zoom/s.zoom)
    s.zoom=zoom;draw()
  }
  canvas.onpointerdown=e=>{
    const p=locate(e)
    if(!w||e.button===2) return
    canvas.setPointerCapture(e.pointerId)
    drag={x:e.clientX,y:e.clientY,dx:s.dx,dy:s.dy,pan:e.button===1}
    if(s.mode==='region'&&!drag.pan&&inside(p)){drag.start=p;return}
    if(s.edit&&!drag.pan) {
      const i=s.points.findIndex(([x,y])=>Math.hypot((p[0]-x)*w,(p[1]-y)*h)<13)
      if(i>=0) drag.index=i
    }
  }
  canvas.onpointermove=e=>{
    if(!drag) return
    if(drag.start){s.updateRegion(drag.start,locate(e).map(clamp));return}
    if(drag.index!=null) {
      const points=s.points,p=locate(e).map(clamp)
      points[drag.index]=p
      if(s.edit.type==='area'&&!drag.index) points[points.length-1]=p
      s.syncPoints();draw();return
    }
    const x=e.clientX-drag.x,y=e.clientY-drag.y
    if(Math.hypot(x,y)>4||drag.pan) {
      drag.pan=true;s.dx=drag.dx+x;s.dy=drag.dy+y;draw()
    }
  }
  canvas.onpointerup=e=>{
    const p=locate(e),d=drag
    drag=null
    if(d?.start){s.updateRegion(d.start,p.map(clamp));return}
    if(!d||d.pan||d.index!=null||!inside(p)) return
    if(s.mode==='select'){
      const child=s.children?.find(m=>p[0]>=m.region[0]&&p[1]>=m.region[1]&&
        (p[0]-m.region[0])*w<ctx.measureText('↳ '+m.name.slice(0,18)).width+14&&(p[1]-m.region[1])*h<24)
      if(child){if(s.fresh())s.goVersion(child).catch(e=>notice(e.message,true));return}
    }
    select(p,s.mode==='select'?hit(s,p,w,h):null)
  }
  canvas.onpointercancel=()=>{drag=null}
  requestAnimationFrame(draw)
  return canvas
}

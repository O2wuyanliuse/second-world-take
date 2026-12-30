// A local map has its own geometry, background and camera linked to one exact parent version.
import { $,el,button,uid,notice } from './ui.js'
import { readImage } from './images.js'
import { transform,inside } from './mapGeometry.js'

export function drawRegions(ctx,s,w,h){
  if(!s.children||!['select','region'].includes(s.mode))return
  ctx.save()
  ctx.lineWidth=2;ctx.font='bold 14px "Microsoft YaHei"'
  for(const child of s.children){
    const [x,y,u,v]=child.region
    ctx.strokeStyle='#94e3cd';ctx.setLineDash([7,5])
    ctx.strokeRect(x*w,y*h,(u-x)*w,(v-y)*h)
    const label='↳ '+child.name.slice(0,18)
    ctx.fillStyle='#102725ed'
    ctx.fillRect(x*w,y*h,ctx.measureText(label).width+14,24)
    ctx.fillStyle='#bcf6e6'
    ctx.fillText(label,x*w+6,y*h+17)
  }
  if(s.boxRegion){
    const [x,y,u,v]=s.boxRegion
    ctx.strokeStyle='#ffdc8b';ctx.setLineDash([])
    ctx.fillStyle='#ffcd7f26'
    ctx.fillRect(x*w,y*h,(u-x)*w,(v-y)*h)
    ctx.strokeRect(x*w,y*h,(u-x)*w,(v-y)*h)
  }
  ctx.restore()
}

function perimeter(s){
  const [x,y,u,v]=s.boxRegion
  const width=Math.round((u-x)*s.map.width),height=Math.round((v-y)*s.map.height)
  const ratio=Math.min(4,1440/Math.max(width,height))
  return {x,y,u,v,width:Math.round(width*ratio),height:Math.round(height*ratio)}
}

async function buildRegion(s,name,copy){
  if(!s.boxRegion||!name.trim())throw Error('先框选范围，再填写局部图名称。')
  const {x,y,u,v,width,height}=perimeter(s)
  if(width<32||height<32)throw Error('选区太小，请扩大范围。')
  const region=s.boxRegion.slice(),parent=s.map
  const features=copy?transform(parent.features,region):[]
  const map={id:uid(),name:name.trim(),width,height,parent:parent.id,region,
    hash:null,km:parent.km==null?null:parent.km*(u-x),layers:[...parent.layers],features}
  const uploads=[]
  if(s.image){
    const c=el('canvas')
    c.width=width;c.height=height
    const ctx=c.getContext('2d')
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(s.image,x*parent.width,y*parent.height,(u-x)*parent.width,(v-y)*parent.height,0,0,width,height)
    const blob=await new Promise(done=>c.toBlob(done,'image/png'))
    const upload=await readImage(new File([blob],'局部.png',{type:'image/png'}))
    uploads.push(upload);map.hash=upload.asset.hash
  }
  if(s.closed||s.map!==parent||s.world!==s.api.current()||s.mode!=='region')return
  const owned=await s.api.commit(null,'map',{}, {mapAction:'save',map,uploads})
  if(!owned)return
  await s.goChild(map.id)
  notice('已创建局部图。点上方路径可回到原图。')
}

export function frameRegion(s){
  if(s.changed()||s.edit||s.overlay.length)throw Error('请先保存上级地图，再建立局部图。')
  s.mode='region'
  s.focus=null
  s.boxRegion=null
  s.side()
  const caption=el('p','在底图按住左键拖框，可用滚轮放大后再框选。')
  const name=el('input')
  name.maxLength=100;name.setAttribute('aria-label','局部图名称')
  name.value=s.map.name.slice(0,78)+' · 局部 '+(s.children.length+1)
  const check=el('input'),copy=el('label','','optCheck')
  check.type='checkbox';check.checked=true
  copy.append(check,'带入完整落在框内的地物')
  const create=button('创建并进入',async()=>{
    if(create.disabled)return
    const panel=$('fields')
    create.disabled=panel.inert=true
    try{await buildRegion(s,name.value,check.checked)}
    catch(e){if(name.isConnected)$('formError').textContent=e.message}
    finally{create.disabled=panel.inert=false}
  },'primary')
  create.disabled=true
  s.updateRegion=(a,b)=>{
    if(!inside(a))return
    s.boxRegion=[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])]
    const {x,u,width,height}=perimeter(s)
    create.disabled=width<32||height<32
    const km=s.map.km?' · 图宽约 '+Number((s.map.km*(u-x)).toPrecision(5))+' 公里':''
    caption.textContent=create.disabled?'请扩大选区。':width+' × '+height+' 像素'+km
    s.draw()
  }
  s.dock.replaceChildren(el('b','框选局部地图'),caption,name,copy,
    el('small','另存一张局部底图，可继续标注和细分。保留对象关联，跨界线面留在上级。两图后续编辑独立。'),
    create,button('取消框选',s.reset))
  s.dock.scrollTop=0
}

export function mapPath(s){
  const bar=el('div','','mapPath')
  const maps=new Map(s.world.graph.maps.map(m=>[m.id,m]))
  const chain=[s.map]
  while(maps.has(chain[0].parent))chain.unshift(maps.get(chain[0].parent))
  if(chain.length===1&&!s.children.length){bar.hidden=true;return bar}
  const jump=m=>{if(s.fresh())s.goVersion(m).catch(e=>{$('formError').textContent=e.message})}
  for(const m of chain.slice(0,-1)){
    const link=button(m.name,()=>jump(m))
    link.title='返回上级 · '+m.name
    bar.append(link,el('span','›'))
  }
  bar.append(el('b',s.map.name))
  for(const child of s.children)bar.append(button('↳ '+child.name,()=>jump(child),'childJump'))
  return bar
}

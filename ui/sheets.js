// Live, movable views of world records. Only geometry and stable references enter the graph.
import { $,el,button,tool,uid,dismiss,notice,dialogSession,dialogError } from './ui.js'
import { previewImage } from './images.js'
import { queueThreads } from './timeThreads.js'
import { indexTime,activeNode,during } from './timeModel.js'
import { spanLabel,covers } from './eraRules.js'
import { openWorks } from './works.js'

const titles={time:'年表',atlas:'地图',register:'对象表',source:'原文',card:'档案',work:'作品'}
function nearby(w,wide){
  const v=w.view,x=-v.x/v.zoom,y=-v.y/v.zoom
  const obstacles=[...w.graph.placements.filter(p=>p.canvasId===v.canvasId),
    ...w.graph.studio.sheets.filter(s=>s.canvas===v.canvasId)]
  const offsets=[0,1,-1,2,-2,3,-3,4,-4]
  for(const row of offsets)for(const col of offsets){
    const p={x:x+col*(wide?468:408),y:y+row*286}
    if(!obstacles.some(n=>Math.abs(p.x-n.x)<(n.kind?448:350)&&Math.abs(p.y-n.y)<(n.kind?270:211)))return p
  }
  return {x,y}
}

function firstEventPair(world) {
  const {nodes,studio} = world.graph
  if (world.view.canvasId !== 'root' || studio.sheets.length || nodes.length !== 2 || studio.eras.length !== 1) return false
  const {fromId,toId} = studio.eras[0]
  return fromId !== toId && nodes.every(n => n.kind === '事件' && (n.id === fromId || n.id === toId))
}

function locateSheet(a,ref){
  const v=a.current().view
  a.remember()
  v.zoom=Math.max(.82,Math.min(1.1,v.zoom))
  v.x=-ref.x*v.zoom
  v.y=-ref.y*v.zoom-(a.time.year()==null?20:66)
  a.workspace.render(a.current())
  a.workspace.session.dirty()
}
function position(shell,ref){
  shell.style.left=ref.x+'px'
  shell.style.top=ref.y+'px'
  if(ref.kind==='time'||shell.classList.contains('timeSheet'))queueThreads()
}

function drag(a,w,s,head,shell){
  let moving
  head.onpointerdown=e=>{
    if(e.button!==0||e.target.closest('button')||a.workspace.session.writing)return
    e.preventDefault()
    moving={id:e.pointerId,x:e.clientX,y:e.clientY,scale:w.view.zoom}
    head.setPointerCapture(e.pointerId)
    shell.classList.add('moving')
  }
  head.onpointermove=e=>{
    if(moving?.id!==e.pointerId)return
    moving.dx=(e.clientX-moving.x)/moving.scale
    moving.dy=(e.clientY-moving.y)/moving.scale
    position(shell,{x:s.x+moving.dx,y:s.y+moving.dy})
  }
  const clear=()=>{moving=null;shell.classList.remove('moving');position(shell,s)}
  head.onpointercancel=head.onlostpointercapture=clear
  head.onpointerup=e=>{
    if(e.pointerId!==moving?.id)return
    const {dx=0,dy=0}=moving
    moving=null;shell.classList.remove('moving')
    if(a.current()!==w||Math.hypot(dx,dy)<2)return clear()
    a.commit(g=>{
      const record=g.studio.sheets.find(x=>x.id===s.id)
      record.x+=dx
      record.y+=dy
    }).catch(err=>{clear();a.workspace.warn(err)})
  }
}

function sheet(a,w,s){
  const shell=el('section','','worldSheet '+s.kind+'Sheet'),head=el('div','','sheetHead')
  const tag=el('small',titles[s.kind]),title=el('b'),body=el('div','','sheetBody')
  const close=tool('close','移除此面板，保留原内容',()=>{
    if(w!==a.current())return
    a.commit(g=>{g.studio.sheets=g.studio.sheets.filter(x=>x.id!==s.id)}).catch(a.workspace.warn)
  })
  const focus=button('居中',()=>locateSheet(a,s))
  head.append(tag,title,focus,close)
  shell.append(head,body)
  shell.dataset.sheet=s.id
  position(shell,s)
  for(const type of ['pointerdown','pointermove','pointerup','click','dblclick','contextmenu'])
    shell.addEventListener(type,e=>e.stopPropagation())
  head.addEventListener('dblclick',e=>{
    if(!e.target.closest('button'))shell.classList.toggle('foldSheet')
  })
  if(s.kind==='time'){
    body.onscroll=queueThreads
    head.addEventListener('dblclick',queueThreads)
  }
  head.title='拖动标题移动 · 双击收起或展开'
  body.onwheel=e=>{
    if(!e.ctrlKey&&body.scrollHeight>body.clientHeight)e.stopPropagation()
  }
  drag(a,w,s,head,shell)
  $('canvasSheets').append(shell)
  const missing=()=>{title.textContent='来源待核';body.textContent='来源已移除。可恢复原对象，或仅移除此面板。'}
  const source=w.graph.sources.find(r=>r.id===s.target)
  if(s.kind==='source'&&source)sourceBody(a,w,source,title,body)
  else if(s.kind==='work'){
    const work=w.graph.works.find(k=>k.id===s.target)
    if(!work)return missing()
    title.textContent=work.name
    body.append(button('查看作品设定',()=>openWorks(a.workspace,null,{work:work.id})))
    for(const entry of work.settings){
      const latest=entry.versions.at(-1)
      body.append(el('h4',latest.title),el('p',latest.text))
    }
  }else if(s.kind==='atlas'){
    const map=w.graph.maps.find(m=>m.id===s.target)
    if(!map)return missing()
    return atlas(a,w,map,title,body)
  }else if(s.kind==='card'){
    const n=w.graph.nodes.find(n=>n.id===s.target)
    if(!n)return missing()
    title.textContent=n.title
    const row=el('div','','optRow')
    row.append(button('展开档案',()=>a.card(n.id)),button('定位原卡',()=>a.locate(n.id)))
    body.append(row)
    if(n.images?.length)body.append(previewImage(n.images[0],n.title,true))
    body.append(el('p',n.body||n.traits||'暂无正文'))
    for(const [key,v] of Object.entries(n.details))if(key.startsWith('自定·')&&v)body.append(el('p',key.slice(3)+'　'+v))
  }else if(s.kind==='register'||s.kind==='time'){
    const index=indexTime(w.graph)
    return y=>sheetRows(a,w,s,index,title,body,y)
  }else if(!source)missing()
}

function sheetRows(a,w,s,index,title,body,y){
  const isTime=s.kind==='time'
  title.textContent=isTime?(y==null?'全部年份':y+' 年'):w.graph.name
  const open=button(isTime?'展开年表':'整理对象',()=>isTime?a.time.book():a.table())
  body.replaceChildren(open)
  if(isTime){
    for(const era of w.graph.studio.eras)if(y==null||covers(era,y))
      body.append(el('div',era.name+' · '+spanLabel(era),'sheetEra'))
    const list=index.events.slice().sort((p,q)=>y==null?0:Math.abs((p.year??Infinity)-y)-Math.abs((q.year??Infinity)-y))
    const chosen=list.find(e=>e.n.id===w.view.selected)
    if(chosen&&w.view.others.length===0)list.unshift(...list.splice(list.indexOf(chosen),1))
    const controls=el('div','','optRow')
    controls.append(open,button('＋ 事件',()=>a.time.add()),button('＋ 年代',()=>a.time.era([])))
    body.prepend(controls)
    for(const {n,year} of list.slice(0,60)){
      const item=button((year??'待定')+'　'+n.title,()=>{
        if(w!==a.current())return
        a.remember()
        a.time.open(year)
        a.followEvent(n.id,s)
      },'sheetLine')
      item.dataset.event=n.id
      item.title='在画布定位 · '+n.title
      item.onpointerenter=()=>queueThreads(n.id)
      item.onpointerleave=()=>queueThreads()
      item.classList.toggle('active',year!=null&&year===y)
      item.classList.toggle('indexed',n.id===w.view.selected)
      body.append(item)
    }
    if(list.length>60)body.append(button('查看全部 '+list.length+' 件',()=>a.time.book()))
    if(chosen&&w.view.others.length===0){
      body.scrollTop=0
      const active=body.querySelector('.indexed')
      if(active&&active.offsetTop>body.offsetHeight)body.scrollTop=active.offsetTop-body.offsetHeight/2
    }
    queueThreads()
  }else for(const n of w.graph.nodes.filter(n=>activeNode(n,y)).slice(0,80))
    body.append(button(n.kind+'　'+n.title,()=>a.card(n.id),'sheetLine'))
}

function atlas(a,w,map,title,body){
  title.textContent=map.name
  const stage=el('div','','atlasThumb'),canvas=el('canvas')
  canvas.width=800;canvas.height=352
  const ctx=canvas.getContext('2d')
  stage.append(canvas)
  const caption=el('small')
  body.append(stage,button('打开地图',()=>a.time.map(null,map.id)),caption)
  const children=w.graph.maps.filter(m=>m.parent===map.id)
  if(map.parent)body.append(button('上级图',()=>a.time.map(null,map.parent)))
  if(children.length){
    const select=el('select')
    select.setAttribute('aria-label','进入局部地图')
    select.add(new Option('局部图 · '+children.length,''))
    for(const child of children)select.add(new Option(child.name,child.id))
    select.onchange=()=>{if(select.value)a.time.map(null,select.value);select.value=''}
    body.append(select)
  }
  const lookup=new Map(w.graph.nodes.map(n=>[n.id,n]))
  let image,last
  const draw=y=>{
    last=y
    const scale=Math.min(800/map.width,352/map.height)
    const dx=(800-scale*map.width)/2,dy=(352-scale*map.height)/2
    ctx.fillStyle='#0f1d29';ctx.fillRect(0,0,800,352)
    if(image)ctx.drawImage(image,dx,dy,scale*map.width,scale*map.height)
    const rows=map.features.filter(f=>during(f.period,y)&&(!f.node||activeNode(lookup.get(f.node),y)))
    for(const f of rows){
      ctx.beginPath()
      for(const [x,z] of f.points)ctx.lineTo(dx+x*map.width*scale,dy+z*map.height*scale)
      ctx.lineWidth=f.generated==='rivers'?1.5:3.6
      ctx.strokeStyle=f.generated==='rivers'?'#95e5ff':'#ffc565'
      if(f.type==='point'){
        const [x,z]=f.points[0]
        ctx.arc(dx+x*map.width*scale,dy+z*map.height*scale,6,0,Math.PI*2)
        ctx.fillStyle='#fff6d1';ctx.fill();ctx.strokeStyle='#26333f'
      }
      ctx.stroke()
    }
    caption.textContent='　'+(y==null?'全部年份':y+' 年')+' · '+rows.length+' 处地物'
    canvas.onclick=e=>{
      const r=canvas.getBoundingClientRect()
      const x=(e.clientX-r.left)*800/r.width,z=(e.clientY-r.top)*352/r.height
      const found=rows.find(f=>f.type==='point'&&f.node&&Math.hypot(dx+f.points[0][0]*map.width*scale-x,
        dy+f.points[0][1]*map.height*scale-z)<18)
      if(found)a.card(found.node)
      else a.time.map(null,map.id)
    }
  }
  if(map.hash)a.rpc('thumb',{id:w.id,hash:map.hash}).then(async url=>{
    const pic=new Image()
    pic.src=url;await pic.decode()
    if(body.isConnected){image=pic;draw(last)}
  }).catch(()=>{if(body.isConnected)body.append(el('small','底图不可用，请检查原件。'))})
  return draw
}

async function sourceBody(a,w,source,title,body){
  title.textContent=source.path.split('/').at(-1)
  body.append(button('查阅原件与出处',()=>a.source(source.id)))
  try{
    const blocks=await a.rpc('sourceBlocks',{id:w.id,hash:source.key})
    if(!body.isConnected)return
    let offset=0
    const more=button('继续阅读',()=>load())
    function load(){
      more.remove()
      for(const line of blocks.slice(offset,offset+16)){
        body.append(el('small',line.at),el('p',line.text))
      }
      offset+=16
      if(offset<blocks.length)body.append(more)
    }
    load()
  }catch(e){if(body.isConnected)body.append(el('p',e.message))}
}

export function sheets(a){
  const scroll=new Map()
  let last,canvas,updates=[]
  function paint(w,y){
    if(last!==w||canvas!==w.view.canvasId){
      if(last)for(const item of $('canvasSheets').children)
        scroll.set(last.id+'/'+item.dataset.sheet,item.querySelector('.sheetBody').scrollTop)
      last=w;canvas=w.view.canvasId
      $('canvasSheets').replaceChildren()
      updates=(w.graph.studio?.sheets||[]).filter(x=>x.canvas===canvas).map(x=>sheet(a,w,x)).filter(Boolean)
    }
    for(const update of updates)update(y)
    for(const item of $('canvasSheets').children){
      if(item.dataset.tracked)continue
      const body=item.querySelector('.sheetBody')
      const k=w.id+'/'+item.dataset.sheet
      item.dataset.tracked='yes'
      if(scroll.has(k))requestAnimationFrame(()=>{if(body.isConnected)body.scrollTop=scroll.get(k)})
    }
  }
  async function pin(kind,target=null,point=null){
    const w=a.current(),owner=dialogSession()
    if(!w||a.workspace.session.writing)return
    const canvas=w.view.canvasId
    const found=w.graph.studio.sheets.find(x=>x.kind===kind&&x.canvas===canvas&&x.target===target)
    if(found){
      if(owner)dismiss()
      locateSheet(a,found)
      return
    }
    const ref={id:uid(),kind,target,canvas,...(point||nearby(w,kind==='atlas'))}
    try{
      if(await a.commit(g=>g.studio.sheets.push(ref))){
        if(owner)dismiss()
        if (!point && kind === 'time' && firstEventPair(w)) {
          a.remember()
          a.fit()
        } else if (!point) locateSheet(a,ref)
        notice('已放置'+titles[kind]+' · 拖动面板标题可调整位置')
      }
    }catch(e){dialogError(owner,e)}
  }
  return {pin,paint}
}

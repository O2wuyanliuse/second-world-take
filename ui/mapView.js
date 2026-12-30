// A map editor works on a copy. Saving uses the same single world writer as the canvas.
import { $,el,button,modal,dismiss,notice,uid,dialogTask,guardExit } from './ui.js'
import { clip } from './replyText.js'
import { readImage } from './images.js'
import { parseYear, indexTime, MAX, MIN, eventYear } from './timeModel.js'
import { board,exportPng,visible } from './mapBoard.js'
import { geometry,transform } from './mapGeometry.js'
import { assistant,reviewDraft } from './mapAgent.js'
import { frameRegion,mapPath } from './mapRegions.js'
import { routePanel,showProfile } from './roadView.js'
import { openGenerator } from './seedView.js'

const blank=(name='新地图')=>({id:uid(),name,width:1200,height:800,hash:null,km:null,layers:['基础'],features:[]})
const selected=s=>s.map.features.find(f=>f.id===s.focus)
const error=e=>{$('formError').textContent=e.message}
const num=n=>+n.toFixed(5)
const year=n=>n===''?null:Number(n)
const modes={point:'点位',line:'折线',area:'区域'}
export function field(title,value,update,options=null,multi=false) {
  const label=el('label',title),input=el(options?'select':multi?'textarea':'input')
  input.setAttribute('aria-label',title)
  if(options) for(const [id,name] of options) input.add(new Option(name,id))
  input.value=value??''
  input.oninput=()=>update(input.value)
  label.append(input)
  return label
}

export function action(label,work,css='') {
  const b=button(label,async()=>{
    b.disabled=true
    $('formError').textContent=''
    b.setAttribute('aria-busy','true')
    try {
      await dialogTask(work)
    } finally {
      b.disabled=false
      b.removeAttribute('aria-busy')
    }
  },css)
  return b
}
export const row=(...parts)=>{const r=el('div','','mapRow');r.append(...parts);return r}
function reset(s) {
  s.routeWorker?.terminate();s.routePick=null;s.boxRegion=null;s.updateRegion=null
  Object.assign(s,{mode:'select',points:[],edit:null,overlay:[],anchor:null,pendingMove:null})
  $('formError').textContent=''
}
function sketchKey(s) {
  const {name,layer,node,note,period} = s.edit
  return JSON.stringify([name,layer,node,note,String(period?.start ?? ''),String(period?.end ?? ''),s.points])
}

function beginSketch(s, draft) {
  s.edit = draft
  s.points = structuredClone(draft.points || [])
  s.initialSketch = sketchKey(s)
}

function pendingSketch(s) {
  // The simulated geography task also sets an anchor, which is not a user edit.
  return s.edit ? sketchKey(s) !== s.initialSketch : !!(s.pendingMove?.() || s.boxRegion)
}

function canLeaveSketch(s) {
  return !pendingSketch(s) || window.confirm('放弃当前未完成的绘制或选区？')
}

function changeMode(s,mode) {
  if (s.mode === mode && s.edit) return
  if (!canLeaveSketch(s)) return
  reset(s)
  s.mode = mode
  if (modes[mode]) beginSketch(s,{id:uid(),type:mode,name:'',node:null,note:'',layer:s.layer})
  s.side()
}

// The native cancel event and header close button share the footer's draft guard.
function selectPoint(s,p,hit) {
  if(s.mode==='roads'){s.routePick?.(p);return}
  if(s.mode==='select') {s.focus=hit;s.side();return}
  if(s.mode==='place') {
    const n=s.nodes.get(s.placing)
    if (!n) return
    const f={id:uid(),node:n.id,layer:s.layer,name:n.title,type:'point',points:[p.map(num)]}
    s.map.features.push(f)
    s.focus=f.id
    s.hidden.delete(f.layer)
    reset(s);s.side()
    return
  }
  if(s.mode==='event') return mapEvent(s,null,p.map(num))
  if(s.mode==='anchor') {s.anchor=p.map(num);s.draw();s.position.textContent='选址 '+s.anchor.join('，');return}
  if(s.mode==='edit'||s.mode==='preview') return
  if(s.mode==='point'||s.points.length>=512) s.points=[]
  s.points.push(p.map(num))
  s.syncPoints?.()
  s.draw()
}

function editPanel(s) {
  const draft=s.edit
  const label=field('地物名称',draft.name,v=>draft.name=v)
  const layer=field('所属图层',draft.layer,v=>draft.layer=v,s.map.layers.map(x=>[x,x]))
  const nodes=[['','不关联'],...s.world.graph.nodes.map(n=>[n.id,n.title+' · '+n.kind])]
  const linked=field('关联节点',draft.node,v=>draft.node=v||null,nodes)
  const coords=field('坐标 · 每行一组 x,y','',v=>{
    s.points=v.trim()?v.trim().split(/\n/).map(line=>line.trim().split(/[，,\s]+/).map(Number)):[]
    if(!geometry({...draft,points:s.points})) s.draw()
  },null,true)
  s.syncPoints=()=>{coords.lastChild.value=s.points.map(a=>a.join(', ')).join('\n')}
  s.syncPoints()
  const start=field('起年',draft.period?.start,v=>draft.period={...draft.period,start:v})
  const end=field('止年（不含）',draft.period?.end,v=>draft.period={...draft.period,end:v})
  const finish=action('完成地物',()=>{
    const f={...draft,points:structuredClone(s.points),generated:null}
    const issue=geometry(f)
    if(issue) throw Error(issue)
    const a=year(start.lastChild.value),b=year(end.lastChild.value)
    if([a,b].some(x=>x!=null&&!Number.isInteger(x))||a!=null&&b!=null&&a>=b) throw Error('请核对起止年。')
    f.period=a==null&&b==null?null:{start:a,end:b}
    f.name=f.name.trim()||s.world.graph.nodes.find(n=>n.id===f.node)?.title||modes[f.type]+' '+(s.map.features.length+1)
    const list=s.map.features
    const i=list.findIndex(x=>x.id===f.id)
    if(i<0) list.push(f)
    else list[i]=f
    s.focus=f.id;s.hidden.delete(f.layer);reset(s);s.side()
  },'primary')
  const ops=[button('退一点',()=>{s.points.pop();s.syncPoints();s.draw()})]
  if(draft.type==='area') ops.push(action('闭合区域',()=>{
    if(s.points.length<3) throw Error('至少点三个不同位置。')
    if(s.points[0].join()!==s.points.at(-1).join()) s.points.push([...s.points[0]])
    s.syncPoints();s.draw()
  }))
  const advanced=el('details')
  advanced.append(el('summary','高级设置 · 坐标、年份与说明'),coords,row(start,end),field('地物说明',draft.note,v=>draft.note=v,null,true))
  s.dock.append(el('b',s.mode==='edit'?'拖动顶点或修改坐标':'请直接在图上点击绘制'+modes[draft.type]),
    el('small',draft.type==='point'?'点击一次放置点位。线和区域可以连续点击，顶点可拖动。':'点击图面增加顶点，完成后可以直接拖动白色顶点。'),
    label,row(layer,linked),row(...ops),advanced,
    row(button('取消编辑',()=>changeMode(s,'select')),finish))
}

function relocate(s,f) {
  changeMode(s,'anchor')
  const start=field('迁址年份','',()=>{})
  s.pendingMove = () => !!(s.anchor || start.lastChild.value)
  s.anchor=null
  s.dock.append(el('b','点选新址，旧址会保留至迁址前'),s.position,start,action('确认迁址',()=>{
    const y=year(start.lastChild.value)
    if(!s.anchor||!Number.isInteger(y)||(f.period?.start!=null&&y<=f.period.start)||(f.period?.end!=null&&y>=f.period.end))
      throw Error('请选新位置并填写原时段内的迁址年份。')
    f.generated=null
    const next={...f,id:uid(),points:[s.anchor],period:{start:y,end:f.period?.end??null}}
    f.period={start:f.period?.start??null,end:y}
    s.map.features.push(next);s.focus=next.id;setYear(s,y);reset(s);s.side()
  }),button('返回',()=>changeMode(s,'select')))
}
async function measure(s,f) {
  const first=f?.type==='line'||f?.type==='area'?f:s.map.features.find(x=>x.type!=='point'&&visible(s,x))
  if(!first) throw Error('请先画一条折线或区域。')
  const result=await s.rpc('measure',{map:{...s.map,features:[first]}})
  const length=result.ok?num(result.km)+' 公里':'图宽的 '+num(result.relative*100)+'%'
  const area=result.portion==null?'':result.ok?' · 面积 '+num(result.area)+' 平方公里':' · 占图 '+num(result.portion*100)+'%'
  s.result.textContent=first.name+' · '+length+area+'。'+(result.ok?result.assumption:'未设标尺，仅显示相对值。')
}
function inspect(s,f) {
  const n=s.world.graph.nodes.find(n=>n.id===f.node)
  const edit=button('编辑形状',()=>{
    s.mode = 'edit'
    beginSketch(s,structuredClone(f))
    s.side()
  })
  const remove=button('移除地物',()=>{
    s.map.features=s.map.features.filter(x=>x!==f);s.focus=null;s.side()
  })
  const actions=[edit,remove]
  if(f.type==='line')actions.push(button('路线剖面',()=>{s.dock.querySelector('.roadChart')?.remove();showProfile(s,f)}))
  if(n) {
    actions.push(action('在画布查看',()=>{
      if(s.changed()) throw Error('请先保存地图。')
      dismiss()
      if(s.world.view.canvasId!=='root') s.api.enter('root')
      s.api.centerOn(n.id)
    }))
    if(n.kind!=='事件') actions.push(action('添加事件',()=>mapEvent(s,n,f.points[0])))
    else actions.push(action('编辑事件',()=>{
      if(s.changed()) throw Error('请先保存地图。')
      s.dispose()
      s.api.time.edit(n)
    }))
  }
  if(f.type==='point') actions.push(button('迁址',()=>relocate(s,f)))
  if(n) actions.push(action('进入局部画布',()=>{
    if(s.changed()) throw Error('请先保存地图再进入局部。')
    dismiss();s.api.enter(n.id)
  }))
  s.dock.append(el('b',f.name),el('small',f.layer+' · '+(n?.title||'未关联节点')+' · '+
    (f.period?.start??'不限')+' 至 '+(f.period?.end??'不限')),el('small',f.note||''),row(...actions))
}
function layers(s,dock) {
  const list=el('div','','mapLayers')
  for(const name of s.map.layers) {
    const check=el('input')
    check.type='checkbox';check.checked=!s.hidden.has(name)
    check.setAttribute('aria-label','显示'+name)
    check.onchange=()=>{check.checked?s.hidden.delete(name):s.hidden.add(name);s.side()}
    const pick=button(name,()=>{s.layer=name;s.side()},s.layer===name?'chosen':'')
    pick.setAttribute('aria-pressed', s.layer === name)
    list.append(row(check,pick))
  }
  const add=field('新图层','',()=>{})
  dock.append(el('b','图层 · 点击名称选为绘制层'),list,row(add,action('添加图层',()=>{
    const name=add.lastChild.value.trim()
    if(!name||s.map.layers.includes(name)) throw Error('请使用未重复的图层名称。')
    s.map.layers.push(name);s.layer=name;s.side()
  })))
}
function mapEvent(s,n,xy) {
  if(s.changed()) {error(Error('请先保存地图，再标记事件。'));return}
  s.dispose()
  s.api.time.add(n?.id??'',{map:s.map.id,xy,name:n?.title||''})
}

function place(s,id) {
  const n=s.nodes.get(id)
  if (!n) throw Error('请选择一个对象。')
  const previous=s.map.features.filter(f=>f.node===id&&f.type==='point')
  if(previous.length) {
    const focus=previous.find(f=>visible(s,f))||previous[0]
    s.focus=focus.id
    s.hidden.delete(focus.layer)
    if(!visible(s,focus)) setYear(s,null)
    s.side()
    return
  }
  changeMode(s,'place')
  s.placing=id
  if(n.kind==='事件') setYear(s,eventYear(n))
  else if(n.life && s.year!=null && (s.year<n.life.start||n.life.end!=null&&s.year>=n.life.end)) setYear(s,null)
  s.dock.append(el('b','在地图上点击，放置「'+n.title+'」'),
    el('small','点位将关联到这个对象。确认位置后保存地图。'),button('取消放置',()=>changeMode(s,'select')))
}

function quickTools(s) {
  const options=[['','选择已有对象'],...Array.from(s.nodes.values(),n=>[n.id,n.title+' · '+n.kind])]
  const pick=field('画布对象',s.target||'',v=>s.target=v,options)
  const add=action('定位对象',()=>place(s,pick.lastChild.value),'primary')
  const event=action('在图上添加事件',()=>{
    if(s.changed()) throw Error('请先保存地图，再添加事件。')
    changeMode(s,'event')
    s.dock.append(el('b','点击事件发生的位置'),button('取消',()=>changeMode(s,'select')))
  })
  if(s.nodes.size) s.dock.append(row(pick,add))
  if(s.world.graph.maps.some(m=>m.id===s.map.id)) s.dock.append(event)
}

function setYear(s,y) {
  if(s.mode==='roads')reset(s)
  s.year=y
  if (y!=null) { if(s.api.time.year()==null) s.api.time.open(y); else s.api.time.go(y) }
  else if(s.api.time.year()!=null) s.api.time.go(null)
  if(s.ruler) {
    if(y!=null) {
      s.ruler.min=Math.min(Number(s.ruler.min),y)
      s.ruler.max=Math.max(Number(s.ruler.max),y)
      s.ruler.value=y
    }
    s.caption.textContent=y==null?'全部年份':y+' 年'
  }
  if(s.filter) s.filter.value=y??''
  s.draw()
}

function mapRuler(s) {
  const range=el('input')
  const years=indexTime(s.world.graph).years
  const y=s.year??years[0]??0
  range.type='range'
  range.min=Math.max(MIN,Math.min(y,years[0]??y)-50)
  range.max=Math.min(MAX,Math.max(y,years.at(-1)??y)+50)
  range.value=y
  range.setAttribute('aria-label','地图年份')
  range.oninput=()=>{s.focus=null;setYear(s,+range.value)}
  range.onchange=()=>s.side()
  s.caption=el('b',s.year==null?'全部年份':s.year+' 年')
  s.ruler=range
  const box=row(s.caption,range,button('全部',()=>{setYear(s,null);s.side()}))
  box.classList.add('mapTime')
  return box
}

function sidebar(s) {
  s.syncMode()
  s.dock.replaceChildren()
  s.draw()
  if(s.edit) return editPanel(s)
  if(s.mode!=='select') return
  const f=selected(s)
  const feature=field('当前地物',s.focus||'',id=>{s.focus=id;s.side()},
    [['','请选择'],...s.map.features.filter(x=>visible(s,x)).map(x=>[x.id,x.name+' · '+x.layer])])
  const filter=field('查看年份（空为全部）',s.year,()=>{})
  filter.lastChild.onchange=()=>{
    try { s.focus=null;setYear(s,parseYear(filter.lastChild.value));$('formError').textContent='';s.side() }
    catch(e) {error(e)}
  }
  s.filter=filter.lastChild
  s.result=el('small','','mapResult')
  if(f) inspect(s,f)
  quickTools(s)
  s.dock.append(action('规划路网',()=>routePanel(s)))
  const advanced=el('details','','mapSettings')
  advanced.open=!!s.settings
  advanced.ontoggle=()=>{if(advanced.isConnected)s.settings=advanced.open}
  advanced.append(el('summary','图层、比例尺与地图设置'),field('地图名称',s.map.name,v=>s.map.name=v),row(
    field('图宽（公里，可空）',s.map.km,v=>s.map.km=year(v)),filter),
    el('small','比例尺按整张图的横向宽度计算。'),feature,
    action('测量折线或区域',()=>measure(s,f)),s.result)
  layers(s,advanced)
  s.dock.append(advanced)
  s.dock.append(action('生成离线地理草案',()=>manualNote(s)))
  if(!s.map.hash&&!s.world.graph.maps.some(m=>m.id===s.map.id)) {
    for(const [key,title] of [['width','底图宽度'],['height','底图高度']])
      advanced.append(field(title,s.map[key],v=>{s.map[key]=Number(v);if(s.map[key]>0) s.draw()}))
  }
}

function manualNote(s) {
  if(s.changed()) throw Error('请先保存地图。')
  const refs=[...new Set(s.map.features.map(f=>f.node).filter(id=>s.world.graph.nodes.some(n=>n.id===id)))].slice(0,12)
  const groups=new Map()
  for (const f of s.map.features) {
    if (!groups.has(f.layer)) groups.set(f.layer,[])
    groups.get(f.layer).push(f.name)
  }
  const heading='「'+s.map.name+'」的地理草案 · '+s.map.features.length+' 项'
  const parts=[...groups].map(([layer,names])=>layer+'（'+names.length+'）　'+names.join('、'))
  const draft=[heading,...parts].join('\n')
  const text=draft.length>1000 ? clip(draft,984)+'…（完整地物请查看地图）' : draft
  const fields=[el('b',heading),el('small','把地物清单存为草稿，再选择要补充到的卡片。只在本机整理，不调用助手。')]
  for (const [layer,names] of groups) {
    const details=el('details')
    details.append(el('summary',layer+' · '+names.length+' 项，展开查看'),el('p',names.join('、')))
    fields.push(details)
  }
  if (!groups.size) fields.push(el('p','地图上还没有地物。可先返回地图，添加点位、折线或区域。'))
  if (draft!==text) fields.push(el('small','清单较长，候选只保留前面一部分，地图不变。'))
  modal('地理草案',fields,[
    button('返回地图',s.render),action('保存为待审候选',async()=>{
      const owned=await s.api.commit(null,'map',{}, {mapAction:'candidate',mapCandidate:{title:'地理草案',text,refs}})
      if(owned) s.api.reviewCandidate(s.world.id,s.api.current().graph.candidates[0].id,true)
    },'primary')])
}

async function imageOf(url) {
  const img=new Image()
  img.src=url
  await img.decode()
  return img
}
async function importBase(s,file) {
  if(!file) return
  if(!s.fresh()) return
  const upload=await readImage(file)
  const img=await imageOf('data:'+(file.type||'image/png')+';base64,'+upload.asset.content)
  if(img.naturalWidth>32768||img.naturalHeight>32768) throw Error('底图单边超过 32768 像素。')
  const map={...blank(file.name.slice(0,80)),hash:upload.asset.hash,width:img.naturalWidth,height:img.naturalHeight}
  await switchMap(s,map,img,upload)
}
async function switchMap(s,map,image=null,upload=null) {
  const ticket=++s.sequence
  if(s.map)s.cameras.set(s.map.id,{zoom:s.zoom,dx:s.dx,dy:s.dy})
  if(!image&&map.hash) image=await imageOf(await s.api.rpc('original',{id:s.world.id,hash:map.hash}))
  if(s.world!==s.api.current()||s.closed||ticket!==s.sequence) return
  reset(s)
  s.initialMap = JSON.stringify(map)
  Object.assign(s,{map:structuredClone(map),image,upload,layer:map.layers[0],hidden:new Set(),year:s.api.time.year(),
    zoom:1,dx:0,dy:0,focus:null,children:s.world.graph.maps.filter(m=>m.parent===map.id)},s.cameras.get(map.id))
  s.focus=map.features.find(f=>f.node&&f.node===s.target&&visible(s,f))?.id||null
  s.render()
  if(s.direct && !s.focus) place(s,s.target)
  s.direct=false
}
function calibration(s,crop) {
  const earlier=s.world.graph.maps.filter(m=>m.id!==s.map.id)
  if(crop&&(!s.image||s.changed())) throw Error('请先保存一张图片底图。')
  if(!crop&&!earlier.length) throw Error('请先导入新版本，再从旧版校准。')
  if (!canLeaveSketch(s)) return
  reset(s);s.mode='preview';s.side()
  let from=earlier.at(-1)
  const rect=field('旧图范围 · 左、上、右、下',crop?'0.1,0.1,0.9,0.9':'0,0,1,1',()=>{s.overlay=[];s.draw()})
  const read=()=>{
    const arr=rect.lastChild.value.split(/[,， ]+/).map(Number)
    if(arr.length!==4||!arr.every(Number.isFinite)||arr[0]>=arr[2]||arr[1]>=arr[3]) throw Error('请填写正确的四个坐标。')
    return arr
  }
  if(crop) {
    s.dock.append(el('b','裁剪后创建空白标注的新版本'),rect,action('裁剪为新版',async()=>{
      const [x,y,r,b]=read()
      if(x<0||y<0||r>1||b>1) throw Error('裁剪框超出底图。')
      const c=el('canvas'),m=s.map
      c.width=Math.round((r-x)*m.width);c.height=Math.round((b-y)*m.height)
      if(!c.width||!c.height||c.width*c.height>24000000) throw Error('裁剪尺寸无效或超过 2400 万像素。')
      c.getContext('2d').drawImage(s.image,x*m.width,y*m.height,c.width,c.height,0,0,c.width,c.height)
      const blob=await new Promise(ok=>c.toBlob(ok))
      await importBase(s,new File([blob],m.name.slice(0,72)+' · 裁剪.png',{type:'image/png'}))
    }))
  } else {
    const stat=el('small')
    const accept=action('确认迁移',()=>{
      if(!s.overlay.length) throw Error('请先预览可迁移的地物。')
      for(const f of s.overlay) if(!s.map.layers.includes(f.layer)) s.map.layers.push(f.layer)
      s.map.features.push(...s.overlay);changeMode(s,'select')
    })
    s.dock.append(field('来源底图',from.id,v=>{from=earlier.find(m=>m.id===v);s.overlay=[];s.draw()},earlier.map(m=>[m.id,m.name])),
      el('small','填写新版左上和右下角在旧版中的位置。只支持平移和轴向缩放，需自行核准。'),rect,
      action('预览迁移',()=>{
        s.overlay=transform(from.features,read());s.draw()
        stat.textContent='可迁移 '+s.overlay.length+' 项，超出边界 '+(from.features.length-s.overlay.length)+' 项，旧版保留。'
      }),stat,accept)
  }
  s.dock.append(button('返回',()=>changeMode(s,'select')))
}
function mapTools(s, hideRegion) {
  const region = action('框选局部图', () => { if (s.mode !== 'region') frameRegion(s) }, 'regionStart')
  region.hidden = hideRegion
  const buttons = new Map([['region', region]])
  for (const [mode, name] of Object.entries({select:'浏览', ...modes})) {
    buttons.set(mode, button(name, () => changeMode(s, mode)))
  }
  s.syncMode = () => {
    for (const [mode, item] of buttons) item.setAttribute('aria-pressed', mode === s.mode)
  }
  const resetView = button('复位', () => {
    s.zoom = 1
    s.dx = s.dy = 0
    s.draw()
  })
  const size = s.map.width + ' × ' + s.map.height
  const tools = row(...buttons.values(), resetView, el('small', size + ' · 滚轮缩放，拖动平移'))
  tools.classList.add('mapModes')
  tools.setAttribute('role', 'group')
  tools.setAttribute('aria-label', '地图工具')
  return tools
}

function render(s) {
  const versions=s.world.graph.maps.map((m,i)=>[m.id,(i+1)+' · '+m.name])
  if(!versions.some(([id])=>id===s.map.id)) versions.push([s.map.id,'未保存 · '+s.map.name])
  const pick=field('底图版本',s.map.id,id=>{
    if(!s.fresh()) {pick.lastChild.value=s.map.id;return}
    switchMap(s,s.world.graph.maps.find(m=>m.id===id)).catch(error)
  },versions)
  const file=el('input')
  file.type='file';file.hidden=true;file.accept='image/png,image/jpeg,image/webp';file.id='mapFile'
  file.onchange=()=>importBase(s,file.files[0]).catch(error)
  const generate=action(s.map.recipe?'重掷地图':'种子生成地图',()=>{
    if(s.edit||s.overlay.length) throw Error('请先完成当前编辑。')
    if(s.pending()) throw Error('请先保存地图。')
    openGenerator(s)
  })
  const versionsBox=el('details','','mapVersions')
  versionsBox.addEventListener('click',e=>{if(e.target.closest('button')) versionsBox.open=false})
  versionsBox.append(el('summary','版本与校准'),row(pick,action('裁剪底图',()=>calibration(s,true)),action('校准迁移',()=>calibration(s,false))))
  const put=action('放在画布',()=>{
    if(s.changed()||s.edit||s.overlay.length)throw Error('请先保存当前地图，再放到画布。')
    return s.api.pin('atlas',s.map.id)
  })
  put.hidden=!s.world.graph.maps.some(m=>m.id===s.map.id)
  const head=row(generate,put,file,button('导入底图',()=>file.click()),button('新建空图',()=>s.fresh()&&switchMap(s,blank())),versionsBox,
    action('导出 PNG',async()=>{if(await exportPng(s)) notice('已导出当前可见图层。')}))
  const tools = mapTools(s, put.hidden)
  s.dock=el('aside','','mapDock')
  s.position=el('small','在图上点选位置')
  const body=el('div','','mapBody')
  const viewport=el('div','','mapViewport')
  viewport.append(board(s,(p,hit)=>selectPoint(s,p,hit)),mapRuler(s))
  body.append(viewport,s.dock)
  const box=el('section','','mapPanel')
  box.append(head,mapPath(s),tools,body)
  const save=action('保存地图',async()=>{
    if(s.edit||s.overlay.length||s.mode==='roads'||s.mode==='region') throw Error('请先完成或退出当前编辑。')
    const owned=await s.api.commit(null,'map',{}, {mapAction:'save',map:s.map,uploads:s.upload?[s.upload]:[]})
    if(owned) {dismiss();notice('地图已保存。')}
  },'primary')
  modal('地图与图层',[box],[button('关闭',()=>{if(s.fresh()) dismiss()}),
    action('地理助手',()=>assistant(s)),action('查看待审地图',()=>reviewDraft(s)),save],null,guardExit(s.fresh))
  s.side()
}

export async function openMap(api,version=null,target=null,stops=null,cameras=new Map()) {
  const world=api.current()
  if(!world||api.session.writing) return
  const saved=world.graph.maps
  const nodes=new Map(world.graph.nodes.map(n=>[n.id,n]))
  const id=target||world.view.selected
  const initial=saved.find(m=>m.id===version)||saved.findLast(m=>id&&m.features.some(f=>f.node===id))||saved.at(-1)||blank()
  const s={api,world,nodes,cameras,sequence:0,target:nodes.has(id)?id:null,direct:!!target,closed:false,dispose}
  s.goVersion=m=>switchMap(s,m)
  s.goChild=id=>{
    cameras.set(s.map.id,{zoom:s.zoom,dx:s.dx,dy:s.dy})
    dispose()
    return openMap(api,id,null,null,cameras)
  }
  s.reopen=s.goChild
  s.render=()=>render(s)
  s.side=()=>sidebar(s)
  s.changed=()=>JSON.stringify(s.map)!==JSON.stringify(saved.find(m=>m.id===s.map.id))
  // An untouched blank map isn't stored yet, but has no user edits to discard.
  s.pending = () => !!s.upload || pendingSketch(s) || JSON.stringify(s.map) !== s.initialMap
  s.fresh = () => !s.pending() || window.confirm('放弃未保存的地图修改？')
  s.rpc=(mapAction,data={})=>api.rpc('map',{id:world.id,revision:world.revision,mapAction,...data})
  s.importBase=file=>importBase(s,file)
  s.anchorMode=()=>{s.mode='anchor';s.side()}
  s.reset=()=>{reset(s);s.render()}
  const close=()=>{if(!$('dialog').open) dispose()}
  function dispose() {
    s.closed=true
    $('dialog').removeEventListener('close',close)
    window.removeEventListener('resize',resize)
    s.routeWorker?.terminate()
    s.closeGenerator?.()
    s.release?.()
  }
  const resize=()=>s.draw?.()
  window.addEventListener('resize',resize)
  $('dialog').addEventListener('close',close)
  try {
    await switchMap(s,initial)
    if(stops&&s.world===api.current()&&!s.closed)routePanel(s,stops)
  }catch(e){dispose();notice(e.message,true)}
}

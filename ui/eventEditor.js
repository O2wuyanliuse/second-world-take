// A dated event is an ordinary event card. The subject link and optional map pin
// are committed with the card so one undo restores all three views.
import { $, el, button, modal, dismiss, uid, notice, guardDraft } from './ui.js'
import { board } from './mapBoard.js'
import { parseYear, eventYear, during } from './timeModel.js'

function field(box,title,value='',options=null,area=false) {
  const label=el('label',title)
  const control=el(options?'select':area?'textarea':'input')
  control.setAttribute('aria-label',title)
  if (options) for (const [id,text] of options) control.add(new Option(text,id))
  else control.maxLength=area?12000:100
  control.value=value??''
  label.append(control)
  box.append(label)
  return control
}

function fields(s) {
  const {root,node,g,subject}=s
  const head=el('div','','eventPair')
  root.append(head)
  s.title=field(head,'事件名称',node?.title)
  s.title.required=true
  s.title.placeholder='发生了什么？'
  s.year=field(head,'发生年份',node?eventYear(node):s.time.year())
  s.year.placeholder='时间待定'
  if (node?.details?.when && eventYear(node)==null)
    root.append(el('small','原时间「'+node.details.when+'」尚未校准，留空保留原文。'))
  const pair=el('div','','eventPair')
  root.append(pair)
  const choices=g.nodes.filter(n=>n.id!==node?.id).map(n=>[n.id,n.title+' · '+n.kind])
  s.subject=field(pair,'关联对象',subject||'',[['','独立事件'],...choices])
  s.place=field(pair,'地点（选填）',node?.details?.where||s.location?.name)
  s.notes=field(root,'事件内容（选填）',node?.body,null,true)
  s.notes.placeholder='补充经过或影响…'
  if (g.maps.length) locationPicker(s)
  const advanced=el('details','','eventExtra')
  advanced.append(el('summary','同时改变对象状态'))
  s.effect=field(advanced,'存在期变化','',[['','只记录事件'],['start','对象从这年起出现'],['end','对象从这年起结束存在']])
  advanced.append(el('small','存在期是独立事实。以后单独修改或移除事件时，已确认的存在期保留。'))
  root.append(advanced)
  s.preview=el('div','','eventPreview')
  s.preview.setAttribute('aria-live','polite')
  root.append(s.preview)
  root.oninput=()=>preview(s)
}

function locationPicker(s) {
  const box=el('details','','eventExtra')
  box.append(el('summary','地图位置（选填）'))
  const pick=field(box,'事件地图',s.location?.map||'',[['','不新增标记'],...s.g.maps.map(m=>[m.id,m.name])])
  const host=el('div','','eventBoard')
  function render() {
    host.replaceChildren()
    const map=s.g.maps.find(m=>m.id===pick.value)
    if(!map) return
    const panel={map,overlay:[],points:[],hidden:new Set(),zoom:1,dx:0,dy:0,mode:'anchor',
      anchor:s.location?.xy,year:null}
    const canvas=board(panel,p=>{
      panel.anchor=p
      s.location={map:map.id,xy:p}
      panel.draw()
      preview(s)
    })
    host.append(el('small','点图选址，可重新点击调整。'),canvas)
    if (map.hash) {
      const img=new Image()
      img.onload=()=>{if (canvas.isConnected) {panel.image=img;panel.draw()} }
      s.api.rpc('original',{id:s.w.id,hash:map.hash}).then(url=>{img.src=url})
        .catch(()=>{ if(canvas.isConnected) host.prepend(el('small','底图暂时无法读取。')) })
    }
    s.redraw=panel.draw
  }
  pick.onchange=()=>{ s.location=pick.value?{map:pick.value}:null;render();preview(s) }
  box.ontoggle=()=>{ if(box.open) s.redraw?.() }
  box.append(host)
  s.root.append(box)
  render()
}

function plan(s) {
  const year=parseYear(s.year.value)
  const target=s.g.nodes.find(n=>n.id===s.subject.value)
  const map=s.g.maps.find(m=>m.id===s.location?.map)
  const effect=s.effect.value
  const title=s.title.value.trim()
  if(map&&!s.location.xy) throw Error('请在事件地图上点选位置。')
  if(effect && (!target||year==null)) throw Error('改变存在期需要关联对象和年份。')
  const life=effect?{...target.life,[effect]:year}:target?.life
  if(life?.start!=null&&life.end!=null&&life.end<=life.start) throw Error('对象的止年须晚于起年。')
  const when=year==null ? (eventYear(s.node)==null?s.node?.details?.when||'':'') : '世界历 '+year+' 年'
  const lines=[(s.node?'修改':'新增')+'事件 · '+(when||'时间待定')+' · '+(title||'未命名')]
  if(target) lines.push('关联「'+target.title+'」'+(!during(life,year)?'（这一年不在存在期内）':''))
  else if(s.prior) lines.push('取消之前的「涉及」关系')
  if(effect) lines.push('同时将「'+target.title+'」的'+(effect==='start'?'起年':'止年')+'改为 '+year+' 年')
  if(map) lines.push('在「'+map.name+'」'+(s.pin?'更新':'新增')+'事件标记')
  else if(s.pin) lines.push('移除原事件标记')
  else lines.push('地图保持原样')
  return {title,target,map,life,year,when,lines,effect}
}

function preview(s) {
  try {
    const p=plan(s)
    s.preview.textContent=p.lines.join('\n')
    $('formError').textContent=''
    s.save.disabled=false
  } catch(error) {
    s.preview.textContent=error.message
    s.save.disabled=true
  }
}

function apply(s,p,g) {
  const {title,when,target,life,effect,map}=p
  const id=s.id
  const event={title,body:s.notes.value,details:{...s.node?.details,when,where:s.place.value.trim()}}
  if(s.node) Object.assign(g.nodes.find(n=>n.id===id),event)
  else s.api.addNode(g,{...event,id,kind:'事件'},s.point)
  if(target?.id!==s.prior?.to) {
    if(s.prior) g.links=g.links.filter(l=>l.id!==s.prior.id)
    if(target) g.links.push({id:uid(),from:id,to:target.id,label:'涉及'})
  }
  if(effect) g.nodes.find(n=>n.id===target.id).life=life
  if(s.pin) {
    const old=g.maps.find(m=>m.id===s.pin.map)
    old.features=old.features.filter(f=>f.id!==s.pin.id)
  }
  if(map) {
    const m=g.maps.find(m=>m.id===map.id)
    if(!m.layers.includes('事件')) m.layers.push('事件')
    m.features.push({id:s.pin?.id||uid(),layer:'事件',type:'point',node:id,name:title,points:[s.location.xy]})
  }
}

export function eventEditor(api,time,{node,subject,location}={}) {
  const w=api.current(),g=w.graph
  const prior=node&&g.links.find(l=>l.from===node.id&&l.label==='涉及'&&!l.period)
  const initial=node&&g.maps.find(m=>m.features.some(f=>f.node===node.id&&f.layer==='事件'&&f.type==='point'&&!f.period))
  const pin=initial?.features.find(f=>f.node===node.id&&f.layer==='事件'&&f.type==='point'&&!f.period)
  const s={w,g,api,time,node,subject:prior?.to||subject,location,prior,root:el('section','','eventForm')}
  if(pin) {
    s.pin={map:initial.id,id:pin.id}
    s.location={map:initial.id,xy:pin.points[0]}
  }
  s.save=el('button',node?'保存事件':'创建事件','primary')
  s.save.type='submit'
  fields(s)
  const actions=[button('取消',dismiss),s.save]
  if(node&&w.view.canvasId==='root') actions.unshift(button('移入回收站',()=>api.remove(node.id),'danger'))
  modal(node?'编辑事件':'添加事件',[s.root],actions,async()=>{
    if(w!==api.current()) throw Error('世界已变化，请重新打开事件。')
    const p=plan(s)
    if(!p.title) throw Error('请填写事件名称。')
    s.point=api.freeSpot()
    const id=node?.id||uid()
    s.id=id
    const owned=await api.commit(graph=>apply(s,p,graph),'change',{selected:id})
    if(!owned) return false
    time.open(p.year)
    const sheet=api.current().graph.studio?.sheets.find(v=>v.kind==='time'&&v.canvas===w.view.canvasId)
    if(sheet)api.followEvent(id,sheet,true)
    else api.centerOn(id)
    notice('已保存事件「'+p.title+'」',false,true)
  },guardDraft(s.root,'事件修改',actions,()=>s.location?.xy))
  preview(s)
}

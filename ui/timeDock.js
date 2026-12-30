// One local year per open world. Scrubbing paints the existing view, never writes the graph.
import { $, el, button, tool, modal, dismiss, notice } from './ui.js'
import { MIN, MAX, indexTime, slice, parseYear, stateAt } from './timeModel.js'
import { eventEditor } from './eventEditor.js'
import { almanac,eraEditor } from './almanac.js'
import { covers } from './eraRules.js'
import { scenarios,clockSettings,calendarName } from './chronology.js'
import { refreshPreviewYear } from './inspector.js'

function windowFor(s,span) {
  const years=s.index.years
  const y=s.year??years[0]??0
  const width=Math.min(MAX-MIN,Math.max(10,Math.round(span||Math.max(100,((years.at(-1)??y)-(years[0]??y))*1.2))))
  const center=span||!years.length?y:Math.round((years.at(-1)+years[0])/2)
  s.low=Math.max(MIN,Math.min(MAX-width,center-Math.floor(width/2)))
  s.high=s.low+width
  if(y<s.low||y>s.high) windowFor(s,width)
}

function ruler(s,host) {
  const track=el('div','','yearTrack'),marks=el('div','','yearMarks')
  const input=el('input')
  input.type='range'
  input.min=s.low
  input.max=s.high
  input.step=1
  input.value=s.year??s.low
  input.setAttribute('aria-label','拖动查看年份')
  input.oninput=()=>s.go(+input.value)
  track.append(input,marks)
  const ticks=el('div','','yearTicks')
  for(let i=0;i<=4;i++) ticks.append(el('span',String(Math.round(s.low+(s.high-s.low)*i/4))))
  const groups=[]
  for(const y of s.index.years.filter(y=>s.low<=y&&y<=s.high)) {
    const last=groups.at(-1)
    if(last && (y-last[0])*40<s.high-s.low) last.push(y)
    else groups.push([y])
  }
  for (const years of groups) {
    const y=years[0],labels=s.index.marks.get(y)
    const b=button('',()=>years.length>1?s.list(years):s.go(y),'yearMark')
    const range=y+'–'+years.at(-1)+' 年'
    b.title=years.length>1?range+' · '+years.length+' 个变化年份':y+' 年 · '+labels.join('、')
    b.setAttribute('aria-label',b.title)
    b.style.left=100*(y-s.low)/(s.high-s.low)+'%'
    const event=s.index.events.find(e=>e.year===y)
    if((event || years.length>1) && groups.length<=9) {
      const label=el('span',years.length>1?range:y+' · '+event.n.title)
      label.className='markText'
      b.append(label)
    }
    b.dataset.year=y
    b.years=years
    marks.append(b)
  }
  host.append(track,ticks)
  s.range=input
  placeLabels(marks)
}

function placeLabels(marks) {
  if (!marks?.offsetWidth) return
  const pins=[...marks.children].map(pin=>pin.offsetLeft+pin.offsetWidth/2)
  let end=0
  for (const [i,pin] of [...marks.children].entries()) {
    const label=pin.firstElementChild
    if (!label) continue
    label.hidden=false
    const w=label.offsetWidth
    const right=(pins[i+1]??marks.offsetWidth)-pins[i]-16
    const left=pins[i]-Math.max(end,pins[i-1]??0)-16
    const flip=right<w && left>=w
    label.hidden=right<w && !flip
    label.classList.toggle('rightAligned',flip)
    if (!label.hidden) end=flip ? pins[i] : pins[i]+w+10
  }
}

function control(s,dock) {
  const top=el('div','','timeHead')
  const chosen=el('input')
  chosen.setAttribute('aria-label','查看年份')
  chosen.placeholder='全部'
  const enter=()=>{
    try { s.go(parseYear(chosen.value)) }
    catch(e) { notice(e.message); chosen.value=s.year??'' }
  }
  chosen.onchange=enter
  chosen.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing) chosen.blur()}
  s.chosen=chosen
  s.what=el('small','','timeReadout')
  s.what.setAttribute('role','status')
  const zoom=ratio=>{windowFor(s,(s.high-s.low)*ratio);s.draw()}
  const step=d=>s.go(Math.min(MAX,Math.max(MIN,(s.year??0)+d)))
  const clock=button(calendarName(s.w.graph),()=>clockSettings(s.api),'clockName')
  clock.title='设置主纪年与更正关系交接'
  clock.setAttribute('aria-label','纪年与交接')
  top.append(clock,button('‹',()=>step(-1)),chosen,el('span','年'),button('›',()=>step(1)),
    s.what,tool('minus','扩大年份范围',()=>zoom(2)),tool('plus','缩小年份范围',()=>zoom(.5)),
    button('年表',()=>s.time.book(),'bookTime'),button('事件列表',()=>s.list()),button('世界推演',()=>scenarios(s.api,s.year)),
    button('＋ 添加事件',()=>s.time.add(),'primary'),tool('close','收起时间轴',s.close))
  top.children[1].setAttribute('aria-label','上一年')
  top.children[4].setAttribute('aria-label','下一年')
  s.items=el('div','','yearItems')
  dock.replaceChildren(top)
  ruler(s,dock)
  dock.append(s.items)
}

function eventList(s,years) {
  const box=el('section','','eventList')
  const search=el('input')
  search.type='search'
  search.placeholder='按名称、地点或年份查找'
  search.setAttribute('aria-label','查找事件')
  const list=el('div')
  const go=y=>{dismiss();s.go(y)}
  const redraw=()=>{
    list.replaceChildren()
    const q=search.value.trim().toLowerCase()
    for(const e of s.index.events) {
      if(years&&!years.includes(e.year)) continue
      const {n,year}=e
      const title=(year==null?'待定':year+' 年')+' · '+n.title
      if(!(title+' '+(n.details?.where||'')).toLowerCase().includes(q)) continue
      const line=el('div','','eventRow')
      line.append(button(title,()=>{go(year);s.api.centerOn(n.id)}),
        button('编辑',()=>s.time.edit(n)))
      list.append(line)
    }
    if(!list.childElementCount) list.append(el('small','暂无匹配事件'))
    const group=el('details')
    group.open=!!years
    group.append(el('summary','对象、关系和地图的变化年份'))
    for(const year of years||s.index.years) {
      const label=year+' 年 · '+s.index.marks.get(year).join('、')
      if(label.toLowerCase().includes(q)) group.append(button(label,()=>go(year)))
    }
    list.append(group)
  }
  search.oninput=redraw
  box.append(search,list)
  redraw()
  modal('事件列表',[box],[button('纪年与交接',()=>clockSettings(s.api)),button('返回画布',dismiss),button('添加事件',()=>s.time.add(),'primary')])
}

function paint(s) {
  const {graph,view}=s.w, y=s.year
  const result=slice(graph,s.index,y)
  s.range.value=y??s.low
  s.range.setAttribute('aria-valuetext',y==null?'全部年份':y+' 年')
  s.chosen.value=y??''
  const selected=s.index.nodes.get(view.selected)
  const status=stateAt(selected,y)
  s.what.textContent=(status?selected.title+' · '+status+'　':'')+
    result.ids.size+' 对象　'+result.links.length+' 关系　'+result.features.length+' 地物'
  s.what.title=s.what.textContent
  s.paint(result,y)
  for(const b of $('timeDock').querySelectorAll('.yearMark')) b.classList.toggle('here',b.years.includes(y))
  const items=s.items
  items.replaceChildren()
  for(const e of (graph.studio?.eras||[]).filter(e=>covers(e,y))){
    const badge=button(e.name,()=>eraEditor(s.api,s.time,[],e),'eraBadge')
    badge.title=e.track+' · '+e.name
    items.append(badge)
  }
  s.api.paintSheets?.(s.w,y)
  for(const {n} of result.events) {
    items.append(button(n.title,()=>s.time.edit(n),'eventChip'))
  }
  if(!result.events.length) {
    const nearest=s.index.events.filter(e=>e.year!=null)
    const before=nearest.findLast(e=>e.year<y),after=nearest.find(e=>e.year>y)
    items.append(el('small',s.index.marks.get(y)?.join('、')||'本年暂无事件'))
    for(const e of [before,after]) if(e) items.append(button(e.year+' 年 · '+e.n.title,()=>s.go(e.year)))
  }
  if(y!=null) items.append(button('显示全部年份',()=>s.go(null),'allYears'))
  refreshPreviewYear()
}

export function initTimeDock(api) {
  const states=new Map(),dock=$('timeDock')
  new ResizeObserver(()=>placeLabels(dock.querySelector('.yearMarks'))).observe(dock)
  let s
  const refresh=(w,paintFrame)=>{
    if(s && s.w!==w) {
      states.set(s.w.id,{open:s.open,year:s.year,low:s.low,high:s.high})
    }
    if(!states.has(w.id)) states.set(w.id,{open:false,year:null})
    s=states.get(w.id)
    Object.assign(s,{api,w,time,paint:paintFrame,go,draw,list:years=>eventList(s,years),close})
    if(s.graph!==w.graph) {
      s.graph=w.graph
      s.index=indexTime(w.graph)
    }
    draw()
  }
  function draw() {
    dock.hidden=!s.open
    $('timeline').setAttribute('aria-expanded',String(s.open))
    if(s.open) {control(s,dock);paint(s)}
    else {dock.replaceChildren();s.paint(null,null);s.api.paintSheets?.(s.w,null);refreshPreviewYear()}
  }
  function go(y) {
    if(api.current()!==s.w) return
    s.year=y
    if(y!=null&&(y<s.low||y>s.high)) {
      windowFor(s,s.high-s.low)
      draw()
    } else if(s.open) paint(s)
  }
  function open(y) {
    s.open=true
    s.year=y===undefined?(s.year??s.index.years[0]??0):y
    if(s.low==null || s.year!=null&&(s.year<s.low||s.year>s.high)) windowFor(s)
    draw()
  }
  function close() { s.open=false;draw() }
  $('timeline').onclick=()=>s.open?close():open()
  $('eraSelected').onclick=()=>time.era([s.w.view.selected,...s.w.view.others])
  const time={refresh,open,book:()=>almanac(api,time),era:ids=>eraEditor(api,time,ids),year:()=>s?.open?s.year:null,go,
    update:()=>{ if(s?.open&&api.current()===s.w) paint(s) },
    events:(id)=>s.index.events.filter(e=>e.n.id===id||s.graph.links.some(l=>l.from===e.n.id&&l.to===id)),
    add:(id,location)=>{
      const selected=id??s.w.view.selected
      const n=s.index.nodes.get(selected)
      eventEditor(api,time,{subject:n?.kind==='事件'?null:n?.id,location})
    },
    edit:node=>eventEditor(api,time,{node}),
    map:(id,version)=>api.map(id,version)}
  return time
}

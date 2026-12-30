// Expanded yearbook. Cursor, grouping and filters are local. Only confirmed edits enter history.
import { $,button,el,modal,dismiss,dialogTask,notice,uid,guardDraft } from './ui.js'
import { eventYear,indexTime,parseYear,MIN,MAX } from './timeModel.js'
import { checkedEra,through,spanLabel,clusters } from './eraRules.js'

function field(label,control){
  const box=el('label',label)
  control.setAttribute('aria-label',label)
  box.append(control)
  return box
}
function input(value,max=100){
  const i=el('input')
  i.value=value??''
  i.maxLength=max
  return i
}
function toggle(label,checked=false){
  const i=el('input'),box=el('label','','optCheck')
  i.type='checkbox';i.checked=checked
  box.append(i,label)
  return {box,i}
}

function boundary(g,era,start){
  const prop=start?'fromId':'toId',key=start?'start':'end'
  const col=el('div','','eraBound'),select=el('select'),date=input(era[key],12)
  const fresh=input('')
  fresh.placeholder=start?'可选，如建城':'可选，如迁都'
  select.add(new Option('不关联已有事件',''))
  for(const {n,year} of indexTime(g).events)
    select.add(new Option((year??'待定')+' · '+n.title+'　'+(n.details?.where||n.id.slice(0,5)),n.id))
  if(era[prop]&&![...select.options].some(o=>o.value===era[prop]))
    select.add(new Option('原事件已移除 · 保留年份',era[prop]))
  select.value=era[prop]||''
  date.placeholder=start?'起年必填':'留空表示持续'
  const sync=()=>{
    if(select.value)fresh.value=''
    fresh.disabled=!!select.value
    date.readOnly=!!select.value&&era.follow&&eventYear(g.nodes.find(n=>n.id===select.value))!=null
  }
  select.onchange=()=>{
    if(select.value)date.value=eventYear(g.nodes.find(n=>n.id===select.value))??''
    sync()
  }
  date.oninput=()=>{if(!date.readOnly){select.value='';sync()}}
  col.append(field(start?'年代起年':'年代止年',date))
  if(select.options.length>1)col.append(field(start?'关联开始事件':'关联结束事件',select))
  col.append(field(start?'新建开始事件':'新建结束事件',fresh))
  sync()
  return {col,select,date,fresh,id:uid()}
}

export function eraEditor(api,time,selected=[],old=null,back=dismiss){
  const w=api.current(),g=w.graph,box=el('div','','eraForm')
  const sorted=selected.map(id=>g.nodes.find(n=>n.id===id)).filter(n=>n?.kind==='事件')
    .sort((a,b)=>(eventYear(a)??Infinity)-(eventYear(b)??Infinity))
  const era=old||{id:uid(),name:'',track:'世界史',start:sorted.length?eventYear(sorted[0]):time.year(),
    end:eventYear(sorted[1]),fromId:sorted[0]?.id,toId:sorted[1]?.id,follow:true,include:false}
  if(!old&&!sorted.length&&!g.nodes.length)era.start=null
  const name=input(era.name),track=input(era.track),upper=el('div','','optPair')
  name.placeholder='例如，北隘通商期'
  upper.append(field('年代名称',name),field('轨道名称',track))
  const row=el('div','','optPair'),a=boundary(g,era,true),b=boundary(g,era,false)
  row.append(a.col,b.col)
  const inc=toggle('含结束事件当年',era.include),follow=toggle('跟随事件改年',era.follow)
  const preview=el('div','','optReceipt')
  preview.setAttribute('aria-live','polite')
  const ref=bound=>bound.fresh.value.trim()?bound.id:bound.select.value||null
  const read=()=>checkedEra({id:era.id,name:name.value,track:track.value,start:a.date.value,end:b.date.value,
    fromId:ref(a),toId:ref(b),include:inc.i.checked,follow:follow.i.checked})
  const save=button(old?'保存年代':'创建年代',null,'primary')
  save.type='submit'
  function update(){
    try{
      const val=read()
      preview.textContent=spanLabel(val)+'　·　'+(val.follow&&(val.fromId||val.toId)?'跟随关联事件':'固定年份')
      preview.classList.remove('invalid');save.disabled=false
    }catch(e){preview.textContent=e.message;preview.classList.add('invalid');save.disabled=true}
  }
  box.append(upper,row,inc.box,follow.box,el('small','轨道用来分行显示年代，可保留「世界史」。默认不含止年。填写新事件名称会同时创建卡片。'),preview)
  box.oninput=box.onchange=update
  const actions=[button('返回',back),save]
  if(old)actions.unshift(button('删除年代',()=>dialogTask(async()=>{
    if(w!==api.current()||!confirm('仅删除年代「'+era.name+'」，保留所有事件？'))return false
    return api.commit(graph=>{graph.studio.eras=graph.studio.eras.filter(e=>e.id!==era.id)})
  },()=>almanac(api,time)),'danger'))
  modal(old?'编辑年代':'建立年代',[box],actions,async()=>{
    if(w!==api.current())throw Error('世界已变化，请重新选择。')
    const val=read()
    const done=await api.commit(graph=>{
      for(const edge of [a,b])if(edge.fresh.value.trim()){
        const point=api.freeSpot()
        while(graph.placements.some(p=>p.canvasId===w.view.canvasId&&Math.abs(p.x-point.x)<245&&Math.abs(p.y-point.y)<132))point.x+=280
        api.addNode(graph,{kind:'事件',title:edge.fresh.value.trim(),id:edge.id,body:'',
          details:{when:'世界历 '+parseYear(edge.date.value)+' 年'}},point)
      }
      const list=graph.studio.eras
      if(old)list[list.findIndex(e=>e.id===val.id)]=val
      else list.push(val)
    })
    if(done){time.open(val.start);almanac(api,time,{at:val.start});notice('已保存「'+val.name+'」 · '+spanLabel(val))}
    return false
  },guardDraft(box,'年代修改',actions))
  update()
}

function ranges(s,box){
  const g=s.w.graph,names=new Map(g.nodes.map(n=>[n.id,n]))
  const lanes=new Map()
  for(const e of g.studio.eras){
    if(!lanes.has(e.track))lanes.set(e.track,[])
    lanes.get(e.track).push(e)
  }
  for(const [label,list] of lanes){
    const row=el('div','','eraLane')
    row.append(el('b',label))
    for(const e of list.sort((a,b)=>a.start-b.start)){
      const lost=[e.fromId,e.toId].some(id=>id&&eventYear(names.get(id))==null)
      const jump=button(e.name+' · '+spanLabel(e)+(lost?' · 来源待核':''),()=>{
        s.low=e.start;s.high=Math.min(MAX,Math.max(e.start+1,through(e)??(e.start+100)))
        if(s.high<=s.low)s.low=s.high-1
        s.focus=null;s.draw()
      },'eraJump')
      const edit=button('编辑',()=>eraEditor(s.api,s.time,[],e,s.redraw))
      edit.setAttribute('aria-label','编辑年代 '+e.name)
      const part=el('div','','optRow')
      part.append(jump,edit)
      row.append(part)
    }
    box.append(row)
  }
}

function ruler(s,host,events){
  const width=Math.max(240,host.clientWidth-112)
  const x=y=>100*(y-s.low)/(s.high-s.low)
  host.replaceChildren()
  const line=el('div','','eraScale')
  const marks=el('div','','eraAxis')
  for(const group of clusters(events,width,s.low,s.high)){
    const first=group[0],last=group.at(-1)
    const label=first.year+(first.year===last.year?'':'–'+last.year)+' · '+(group.length===1?first.n.title:group.length+' 件')
    const b=button(label,()=>{s.focus=new Set(group.map(e=>e.n.id));s.draw()},'eraCluster')
    b.title=label
    b.style.left=x(first.year)+'%'
    b.classList.toggle('current',!!s.focus?.has(first.n.id))
    marks.append(b)
  }
  line.append(marks)
  const ticks=el('div','','eraTicks')
  for(let i=0;i<=4;i++)ticks.append(el('small',String(Math.round(s.low+(s.high-s.low)*i/4))))
  line.append(ticks)
  const rows=[]
  for(const era of [...s.w.graph.studio.eras].sort((a,b)=>a.start-b.start)){
    if(era.start>s.high||(through(era)??MAX)<s.low)continue
    const a=Math.max(0,x(era.start)),b=Math.min(100,x(through(era)??MAX))
    const top=rows.findIndex(v=>v+2<a),i=top<0?rows.length:top
    rows[i]=b
    const bar=button(era.name,()=>eraEditor(s.api,s.time,[],era,s.redraw),'eraBlock')
    bar.title=era.track+' · '+era.name+' · '+spanLabel(era)
    bar.setAttribute('aria-label',bar.title)
    bar.style.cssText='left:'+a+'%;width:'+Math.max(.6,b-a)+'%;top:'+(76+i*29)+'px'
    line.append(bar)
  }
  line.style.height=(79+rows.length*29)+'px'
  host.append(line)
}

function eventRow(s,e){
  const {n,year}=e,active=s.ids.has(n.id),major=s.w.graph.studio.major.includes(n.id)
  const r=el('div','','chronRow')
  const pick=toggle('',active)
  pick.i.setAttribute('aria-label','选择事件 '+n.title)
  pick.i.onchange=()=>{
    if(active)s.ids.delete(n.id)
    else if(s.ids.size===2){pick.i.checked=false;return notice('已选两件，请先取消其中一件。')}
    else s.ids.add(n.id)
    s.draw()
  }
  const jump=button(n.title,()=>{dismiss();s.time.open(year);s.api.locate(n.id)},'eventLocate')
  const star=button(major?'★':'☆',()=>dialogTask(async()=>{
    if(s.api.current()!==s.w)return false
    return s.api.commit(g=>{g.studio.major=major?g.studio.major.filter(id=>id!==n.id):[...g.studio.major,n.id]})
  },()=>almanac(s.api,s.time,{...s,w:s.api.current()})))
  star.setAttribute('aria-label',(major?'移出大事表 ':'加入大事表 ')+n.title)
  star.title=star.getAttribute('aria-label')
  r.append(pick.box,el('small',year==null?'待定':year+' 年'),jump,star,button('编辑',()=>s.time.edit(n)))
  if(s.unlock.checked&&year!=null){
    const next=input(year,12)
    next.setAttribute('aria-label','调整年份 '+n.title)
    const move=button('改年',()=>dialogTask(async()=>{
      const y=parseYear(next.value)
      if(y==null||s.w!==s.api.current())throw Error('请填写年份并核对当前世界。')
      if(y===year||!confirm(n.title+'　'+year+' → '+y+' 年。原有关系时段和手绘地物不自动挪动。'))return false
      return s.api.commit(g=>{g.nodes.find(v=>v.id===n.id).details.when='世界历 '+y+' 年'})
    },()=>{s.time.open(parseYear(next.value));almanac(s.api,s.time)}))
    r.append(next,move)
  }
  return r
}

function refresh(s){
  const {g,query,major,subset}=s
  const filtered=s.index.events.filter(e=>(!major.checked||g.studio.major.includes(e.n.id))&&
    (!subset.checked||s.related.has(e.n.id))&&
    (e.n.title+' '+(e.year??'待定')+' '+(e.n.details?.where||'')).includes(query.value.trim()))
  ruler(s,s.scale,filtered)
  const rows=filtered.filter(e=>s.focus?s.focus.has(e.n.id):e.year==null||e.year>=s.low&&e.year<=s.high)
  const count=rows.length
  s.page=Math.min(s.page,Math.max(0,Math.ceil(count/40)-1))
  const list=rows.slice(s.page*40,s.page*40+40)
  s.list.replaceChildren(...list.map(e=>eventRow(s,e)))
  const state=el('small',count+' 件事件 · 选中 '+s.ids.size+' / 2')
  s.info.replaceChildren(state)
  if(count>40){
    const prev=button('上一页',()=>{s.page--;s.draw()}),next=button('下一页',()=>{s.page++;s.draw()})
    prev.disabled=s.page===0;next.disabled=(s.page+1)*40>=count
    s.info.append(prev,el('small','第 '+(s.page+1)+' 页'),next)
  }
  if(s.focus)s.info.append(button('取消聚焦',()=>{s.focus=null;s.draw()}))
  if(!count)s.list.append(el('p',s.index.events.length?'当前范围没有事件。':'通过时间轴添加事件，或先用年份建立年代。'))
  s.build.textContent=s.ids.size===2?'用这两件事建年代':s.ids.size?'从所选事件建年代':'新建年代'
}

function emptyHistory(s,box){
  const prompt=el('section','','historyStart')
  const first=button('＋ 写下第一件事',()=>s.time.add())
  prompt.append(el('small','世界时间轴'),el('h2','这个世界从哪一年开始？'),
    el('p','直接建立一段年代，或先写下一个事件。无需预先在画布创建卡片。'),
    first,button('填写年份，建立年代',()=>eraEditor(s.api,s.time,[],null,s.redraw)))
  box.replaceChildren(prompt)
  modal('历史年表',[box],[button('返回画布',dismiss),button('放置年表到画布',()=>s.api.pin('time'))])
  $('heading').focus()
}

export function almanac(api,time,options={}){
  const w=api.current(),g=w.graph,index=indexTime(g)
  const box=el('section','','chronBook'),filters=el('div','','optRow')
  const ids=new Set(options.ids||[w.view.selected,...w.view.others].filter(id=>index.nodes.get(id)?.kind==='事件').slice(0,2))
  const selected=w.view.selected,related=new Set([selected])
  for(const l of g.links){
    if(l.from===selected)related.add(l.to)
    if(l.to===selected)related.add(l.from)
  }
  const years=[...index.years,...g.studio.eras.flatMap(e=>[e.start,e.end??e.start])]
  const home=()=>[Math.max(MIN,Math.min(...years,options.at??years[0]??0)-4),Math.min(MAX,Math.max(...years,options.at??years[0]??0)+4)]
  const [low,high]=home()
  const query=input(options.query?.value||''),major=toggle('只看大事',!!options.major?.checked)
  const subset=toggle('所选相关',!!options.subset?.checked),unlock=toggle('调整年份')
  subset.i.disabled=!index.nodes.has(selected)
  query.placeholder='查事件、地点或年份'
  query.setAttribute('aria-label','筛选年表')
  const s={api,time,w,g,index,ids,related,low,high,page:0,query,major:major.i,subset:subset.i,unlock:unlock.i,
    scale:el('div','','chronScale'),info:el('div','','optRow'),list:el('section','','chronList')}
  s.build=button('新建年代',()=>eraEditor(api,time,[...s.ids],null,s.redraw),'primary')
  s.draw=()=>refresh(s)
  s.redraw=()=>almanac(api,time,s)
  function range(mult){
    const pivot=s.focus?index.events.find(e=>s.focus.has(e.n.id)).year:Math.round((s.high+s.low)/2)
    const delta=Math.max(2,Math.round((s.high-s.low)*mult/2))
    s.low=Math.max(MIN,pivot-delta);s.high=Math.min(MAX,pivot+delta);s.focus=null;s.draw()
  }
  for(const c of [query,major.i,subset.i,unlock.i])c.oninput=()=>{s.page=0;s.focus=null;s.draw()}
  filters.append(query,major.box,subset.box,unlock.box)
  const toolbar=el('div','','optRow')
  toolbar.append(button('全史',()=>{[s.low,s.high]=home();s.focus=null;s.draw()}),button('缩小',()=>range(2)),button('放大',()=>range(.5)),s.info)
  box.append(filters,toolbar,s.scale)
  ranges(s,box)
  box.append(s.list)
  if(!index.events.length&&!g.studio.eras.length)return emptyHistory(s,box)
  modal('历史年表',[box],[button('放在画布',()=>api.pin('time')),button('返回画布',dismiss),button('添加事件',()=>time.add()),s.build])
  s.draw()
  const observer=new ResizeObserver(()=>{if(box.isConnected)s.draw();else observer.disconnect()})
  observer.observe(s.scale)
}

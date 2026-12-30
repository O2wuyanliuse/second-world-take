// Local alternatives stay separate from dated events. The batch is bound to the world revision.
import { $, el, button, modal, dismiss, notice, dialogSession, dialogTask } from './ui.js'
import { parseYear,slice,indexTime } from './timeModel.js'

function field(host,title,value,options) {
  const box=el('label',title),control=el(options?'select':'input')
  control.setAttribute('aria-label',title)
  if(options) for(const [id,label] of options) control.add(new Option(label,id))
  control.value=value
  box.append(control)
  host.append(box)
  return control
}

export function scenarios(api,year) {
  const w=api.current(),box=el('section','','timePanel'),row=el('div','','timeRow')
  box.append(el('small','离线模板 · 只预览相对天数，存入候选后仍需审核。'),row)
  const mode=field(row,'推演类型','trade',[['terrain','地形通行'],['climate','气候与风险'],['trade','贸易与补给'],['封港','封港']])
  const days=field(row,'相对天数','30')
  const question=field(box,'推演要求','')
  question.maxLength=1200
  question.placeholder='例如，封港期间怎么保障补给？'
  const plans=el('div','','timePlans')
  let batch,seq=0,busy=false
  const previous=remaining.get(w.id)
  if(previous?.revision===w.revision) {
    const list=el('details')
    list.append(el('summary','上次未选方案 · 仅供对照'))
    for(const plan of previous.plans) list.append(el('p',plan.label+' · '+plan.stages.map(s=>s.summary).join(' / ')))
    box.append(list)
  }
  const reset=()=>{seq++;batch=null;plans.replaceChildren();save.disabled=true}
  for(const control of [mode,days,question]) control.oninput=reset
  const save=button('存入待审候选',async()=>{
    const owner=dialogSession()
    if(busy) return
    busy=save.disabled=box.inert=true
    try {
      const selected=[...plans.querySelectorAll('input:checked')].map(x=>x.value)
      if(!batch||!selected.length||api.current()!==w) throw Error('请先勾选当前方案。')
      const owned=await api.commit(null,'chronology',{}, {chronology:{action:'adopt',batch,selected}})
      if(owned) {
        const plans=batch.plans.filter(p=>!selected.includes(p.id))
        if(plans.length) remaining.set(w.id,{revision:w.revision+1,plans})
        else remaining.delete(w.id)
        dismiss()
        notice('已存入「AI 助手 → 手动往返与待审候选」。'+(plans.length?'本次打开期间，改稿前可回看其余方案。':''))
      }
    } catch(e) { if(owner===dialogSession()) $('formError').textContent=e.message }
    finally { busy=save.disabled=box.inert=false }
  },'primary')
  const run=button('预览方案',async()=>{
    reset()
    const token=seq, owner=dialogSession()
    try {
      const duration=parseYear(days.value)
      if(!duration||duration<1||duration>3650) throw Error('请填写 1 到 3650 天。')
      const input={action:'scenario',mode:mode.value,days:duration,question:question.value,
        assumptions:[year==null?'全部年份':'参考'+calendarName(w.graph)+' '+year+' 年',question.value]}
      const result=await api.rpc('chronology',{id:w.id,revision:w.revision,chronology:input})
      if(token!==seq||api.current()!==w||owner!==dialogSession()) return
      batch=result
      plans.append(scenarioContext(w.graph,year))
      plans.append(el('small','来源修订 '+batch.sourceRevision+' · '+batch.assumptions.join(' · ')))
      for(const p of batch.plans) {
        const label=el('label','','timePlan'),check=el('input')
        check.type='checkbox';check.value=p.id
        label.append(check,el('b',p.label),el('small',p.stages.map(x=>x.summary).join('\n')))
        plans.append(label)
      }
      save.disabled=false
      $('formError').textContent=''
    } catch(e) { if(owner===dialogSession()&&token===seq) $('formError').textContent=e.message }
  })
  box.append(run,plans)
  reset()
  modal('世界推演',[box],[button('返回时间轴',dismiss),save])
}

const remaining=new Map()
export function calendarName(graph) {
  const raw=[...graph.nodes,...(graph.bin?.nodes||[])].find(n=>n.details?.['__swt:chronology'])
  return raw?JSON.parse(raw.details['__swt:chronology']).calendar:'世界历'
}

function scenarioContext(g,y) {
  const index=indexTime(g), lens=slice(g,index,y)
  const section=el('div','','traceView')
  const names=id=>index.nodes.get(id)?.title
  const show=(title,lines,empty)=>{
    const column=el('div')
    column.append(el('b',title))
    for(const line of lines.length?lines.slice(0,3):[empty]) column.append(el('small',line))
    section.append(column)
  }
  show('画布 · '+lens.links.length+' 条关系',lens.links.map(l=>names(l.from)+' → '+l.label+' → '+names(l.to)),'暂无有效连线')
  show('地图 · '+lens.features.length+' 处',lens.features.map(f=>f.name+' · '+f.layer),'尚未定位')
  show('时间 · '+(y==null?'全部':y+' 年'),lens.events.map(e=>e.n.title),'本年暂无事件')
  return section
}

export function clockSettings(api) {
  const w=api.current(),g=w.graph,box=el('section','','timePanel clockPanel')
  const name=field(box,'主纪年名称',calendarName(g))
  name.maxLength=80
  const tab=button('保存纪年名称',()=>dialogTask(async()=>{
    if(api.current()!==w || !name.value.trim()) throw Error('请填写主纪年名称。')
    return api.commit(null,'chronology',{}, {chronology:{action:'calendar',question:name.value.trim()}})
  },dismiss))
  tab.disabled=!g.nodes.length
  box.append(el('small',g.nodes.length?'名称是世界历的别名，不换算年份。保存名称与更正交接分别提交。':'添加第一个对象后即可命名世界历。'),tab)
  const edges=g.links.filter(l=>l.period)
  if(edges.length) boundary(api,w,box,edges)
  else box.append(el('small','先在关系的「有效时间」中设置起止年，再回到这里更正交接。'))
  modal('纪年与交接',[box],[button('返回时间轴',dismiss)])
}

function boundary(api,w,box,edges) {
  const titles=new Map(w.graph.nodes.map(n=>[n.id,n.title]))
  const describe=l=>titles.get(l.from)+' → '+l.label+' → '+titles.get(l.to)
  const labels=new Map(edges.map(l=>[l.id,describe(l)]))
  const options=[]
  for(const l of edges) for(const [title,y] of [['起年',l.period.start],['止年',l.period.end]]) {
    if(y!=null) options.push([l.id+'|'+y,describe(l)+' · '+title+' '+y])
  }
  box.append(el('h3','更正关系交接'))
  const which=field(box,'要更正的边界',options[0][0],options)
  const year=field(box,'更正为（年）','')
  const details=el('p')
  let token=0,plan
  const reset=()=>{token++;plan=null;details.textContent='';save.disabled=true;$('formError').textContent=''}
  const preview=button('预览影响',()=>{
    reset()
    const request=token
    dialogTask(async()=>{
      const [targetId,old]=which.value.split('|')
      const newYear=parseYear(year.value),oldYear=Number(old)
      if(newYear==null||newYear===oldYear) throw Error('请填写不同的新年份。')
      const input={targetId,oldYear,newYear}
      const result=await api.rpc('chronology',{id:w.id,revision:w.revision,chronology:{...input,action:'previewCorrection'}})
      return {input,result}
    },({input,result})=>{
      if(request!==token) return
      const a=input.oldYear,b=input.newYear
      const lines=result.differences.map(s=>s.replace(/^[^ ]+/,id=>labels.get(id)||'相关记录'))
      details.textContent=[Math.min(a,b)+'–'+(Math.max(a,b)-1)+' 年，共 '+Math.abs(a-b)+' 年。地图边界保持原样。',...lines].join('\n')
      plan=input
      save.disabled=false
    })
  })
  const save=button('确认更正',()=>dialogTask(async()=>{
    if(!plan||api.current()!==w) throw Error('请重新预览。')
    return api.commit(null,'chronology',{}, {chronology:{...plan,action:'commitCorrection',confirmed:true}})
  },dismiss),'primary')
  save.disabled=true
  which.onchange=year.oninput=reset
  box.append(preview,details,save)
}

// Keep condition checking inside work settings. Unknown inputs never block saving.
import {el,button} from './ui.js'
import {parseYear} from './timeModel.js'
import {reviewScopes,compareScopes} from './scopeRules.js'

const captions={conflict:'条件冲突',unknown:'待核对',separate:'各自成立'}
const group=(css,...items)=>{
  const box=el('div','',css)
  box.append(...items)
  return box
}

function choices(graph) {
  const totals=new Map(),names=new Map()
  for (const n of graph.nodes) totals.set(n.title,(totals.get(n.title)||0)+1)
  for (const [i,n] of graph.nodes.entries()) {
    const origin=graph.origins?.find(o=>o.items.some(item=>item.local===n.id))
    const info=[n.kind,origin?.name,n.body?.slice(0,22)].filter(Boolean)
    const title=totals.get(n.title)>1?n.title+' · '+info.join(' · ')+' · 第 '+(i+1)+' 项':n.title
    names.set(n.id,title)
  }
  return names
}

function describe(a,names) {
  const range=a.allTime?'不限年份':(a.calendar||'历法待定')+' '+(a.start??'?')+' 年起'+(a.end==null?'':'，至 '+a.end+' 年（不含）')
  const subject=a.subject?names.get(a.subject)||'对象已移除':'对象待定'
  const required=a.requires?'需引用 '+(names.get(a.requires)||'已移除的对象'):''
  return [subject,(a.attribute||'属性待定')+' · '+(a.value||'值待定'),a.place||'地点待定',
    a.branch||'分支待定',range,a.exclusive?'互斥':'可并存',required].filter(Boolean).join('　')
}

export function scopeEditor(s,box,initial,setting) {
  const panel=el('details','','scopeEditor')
  const names=choices(s.world.graph), controls={}
  function field(key,text,hint='',type='text') {
    const input=el(type==='select'?'select':'input')
    const row=el('label',text)
    if (type==='select') {
      input.add(new Option(hint,''))
      for (const [id,name] of names) input.add(new Option(name,id))
      if (initial?.[key] && !names.has(initial[key])) input.add(new Option('已移除 · 重新选择',initial[key]))
    } else {
      input.type=type
      input.placeholder=hint
      input.maxLength=100
    }
    if (type==='checkbox') {
      input.checked=!!initial?.[key]
      row.prepend(input)
    } else {
      input.value=initial?.[key]??''
      row.append(input)
    }
    input.setAttribute('aria-label',text)
    controls[key]=input
    return row
  }
  const status=el('small','','scopeHint')
  status.setAttribute('role','status')
  const grid=group('scopeGrid',field('subject','适用对象','从画布选择','select'),
    field('requires','必要引用','无额外引用','select'),field('attribute','属性','例如，职务'),
    field('value','属性值','例如，港务官'),field('place','适用地点','例如，北港'),
    field('branch','适用分支','例如，主线'),field('exclusive','同一时段只能有一个值','','checkbox'),
    field('allTime','不限年份','','checkbox'))
  const years=group('scopeYears',field('calendar','历法','例如，世界历'),field('start','起年','含起年'),field('end','止年','不含止年'))
  panel.append(el('summary','适用条件与冲突核对（选填）'),grid,years,status)
  box.append(panel)
  const read=()=>{
    const scope={}
    for (const [key,control] of Object.entries(controls))
      scope[key]=control.type==='checkbox'?control.checked:control.value.trim()
    if (!Object.values(scope).some(Boolean)) return null
    if (scope.allTime) {scope.calendar='';scope.start=scope.end=null}
    else {
      scope.start=parseYear(scope.start)
      scope.end=parseYear(scope.end)
      if (scope.start!=null && scope.end!=null && scope.end<=scope.start) throw Error('止年须晚于起年。')
    }
    return scope
  }
  function preview() {
    years.hidden=controls.allTime.checked
    try {
      const data=read()
      const nodes=new Map(s.world.graph.nodes.map(n=>[n.id,n]))
      const matches=(s.rows||[]).filter(r=>r.active && r.setting!==setting && r.content.scope &&
        r.content.scope.subject===data?.subject && r.content.scope.attribute===data?.attribute)
      const results=matches.map(r=>({...compareScopes(data,r.content.scope,nodes),name:r.content.title}))
      const hit=results.find(v=>v.kind==='conflict') || results.find(v=>v.kind==='unknown') || results[0]
      status.dataset.kind=hit?.kind||''
      status.textContent=hit?captions[hit.kind]+' · 与「'+hit.name+'」比较，'+hit.reason+'。仍可保存。':
        '只核对本作生效的设定。未知项可留空，系统不会推断历法。'
    } catch(e) {status.dataset.kind='invalid';status.textContent=e.message}
  }
  panel.oninput=preview
  preview()
  return read
}

export function scopeSummary(content,graph) {
  return content.scope?describe(content.scope,choices(graph)):''
}

export function reviewButton(s,open) {
  const report=reviewScopes(s.rows,new Map(s.world.graph.nodes.map(n=>[n.id,n])))
  const count=report.issues.filter(i=>i.kind!=='separate').length
  const trigger=button('核对条件'+(count?' · '+count:''),()=>open(report),'scopeCheck')
  trigger.dataset.alert=String(count>0)
  return trigger
}

export function scopeReport(s,report,edit) {
  const names=choices(s.world.graph)
  const box=group('scopeReport',el('h3','《'+s.work.name+'》的条件核对'),
    el('small','仅比较本作生效的同名设定或同名对象的相同属性。核对不会合并对象，也不会阻止保存。'))
  if (report.unscoped) box.append(el('small',report.unscoped+' 条未填适用条件。可在编辑设定时补充。'))
  if (report.clipped) box.append(el('small','仅列出部分结果，未显示的组合仍需核对。'))
  if (!report.issues.length) box.append(el('p','目前没有可提示的组合。请在「适用条件」中选择对象并填写属性。'))
  for (const issue of report.issues) {
    const item=group('scopeIssue',el('strong',captions[issue.kind]),el('span',issue.reason))
    item.dataset.kind=issue.kind
    const pair=group('scopePair')
    for (const row of [issue.a,issue.b].filter(Boolean)) {
      const c=row.content
      const card=group('scopeFact',el('small',row.source+' · 第 '+row.version+' 版'),el('b',c.title),
        el('p',c.text),el('small',c.scope?describe(c.scope,names):'未填适用条件'))
      if (!s.work.locked && (row.own || row.localId)) card.append(button('修改条件',()=>edit(row)))
      pair.append(card)
    }
    item.append(pair)
    box.append(item)
  }
  return box
}

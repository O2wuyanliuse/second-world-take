import { $, el, guardMountedDraft } from './ui.js'
import { neighbors, periodOf } from './timeModel.js'

function years(box,period) {
  const row=el('div','','periodFields')
  for(const [name,title] of [['start','开始年'],['end','结束年（不含）']]) {
    const field=el('label',title)
    const input=el('input')
    input.name='edge'+name
    input.value=period?.[name]??''
    input.placeholder=name==='start'?'留空为通用':'留空为持续'
    field.append(input)
    row.append(field)
  }
  box.append(row)
}

function pairChoice(box,graph,edge) {
  const prior=neighbors(graph,edge)
  if(!prior.length) return
  const label=el('label','同步调整上一段关系')
  const pick=el('select')
  pick.name='prior'
  pick.add(new Option('仅修改当前关系',''))
  for(const l of prior) {
    const n=graph.nodes.find(n=>n.id===l.from)
    pick.add(new Option(n.title+' · '+l.label+' · '+l.period.start+' 至 '+l.period.end+' 年前',l.id))
  }
  label.append(pick)
  box.append(label)
}

export function relationEditor(graph,from,to,edge=null) {
  const input=$('relationName'), fields=$('fields')
  const main=input.closest('.relationField')
  main.classList.add('simpleLink')
  const preview=el('div','','linkPreview')
  const verb=el('b')
  preview.append(el('span',from.title),el('i','→'),verb,el('i','→'),el('span',to.title))
  fields.prepend(preview)
  const advanced=fields.querySelector('.inputPanel')||el('details','','inputPanel')
  if(!advanced.isConnected) { advanced.append(el('summary')); fields.append(advanced) }
  advanced.querySelector('summary').textContent=edge?'常用关系与有效时间':'常用关系、有效时间与更多设置'
  const presets=el('div','','linkPresets')
  presets.append(main.querySelector('select'),main.querySelector('.favorite'),main.querySelector('small'))
  advanced.querySelector('summary').after(presets)
  const extra=el('div','','linkYears')
  presets.after(extra)
  years(extra,edge?.period)
  if(edge) pairChoice(extra,graph,edge)
  const note=el('small','','linkNote')
  main.append(note)
  const label=main.querySelector('label')
  label.textContent='关系名称'
  input.placeholder='例如，位于、管辖、合作'
  if(!edge) input.required=false
  const submit=$('buttons').querySelector('.primary')
  function update() {
    const form=$('form').elements
    const live=!form.intent||form.intent.value==='建立关系'
    const value=input.value.trim()||'关联'
    verb.textContent=value
    submit.textContent=!live?'保存为记录':edge?'保存修改':'建立关系'
    extra.hidden=!live
    note.textContent=live?'':'仅记录这次想法，不会创建关系。'
    if(!live) return
    try {
      const period=periodOf(form.edgestart.value,form.edgeend.value)
      const next=period?.start,old=edge?.period?.start
      if (period) note.textContent=next+' 年起'+(period.end==null?'，持续有效':'，至 '+period.end+' 年前')
      else if(value==='关联') note.textContent='暂用「关联」，点连线上的名称可以修改。'
      if(next!=null && old!=null && next!==old) {
        const diff=Math.min(next,old)+'–'+(Math.max(next,old)-1)+' 年，共 '+Math.abs(next-old)+' 年'
        note.textContent+='。变化范围 '+diff+'。'+(form.prior?.value?'上一段止年同步改到 '+next+' 年。':'其他关系保持原样。')+'地图边界保留。'
      }
    } catch(e) { note.textContent=e.message }
  }
  for (const container of [main,advanced]) {
    container.addEventListener('input',update)
    container.addEventListener('change',update)
  }
  if(edge?.period) advanced.open=true
  update()
  guardMountedDraft('关系修改')
  input.select()
}

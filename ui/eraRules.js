// The stored boundary is the actual event year. Inclusion changes only the displayed span.
import { eventYear,parseYear } from './timeModel.js'

export const through=e=>e.end==null?null:e.end-(e.include?0:1)
export const spanLabel=e=>e.end==null?e.start+' 年起 · 持续':e.start+'–'+through(e)+' 年 · '+(through(e)-e.start+1)+' 年'
export const covers=(e,y)=>y!=null&&y>=e.start&&(e.end==null||y<=through(e))

export function checkedEra(raw){
  const era={...raw,name:raw.name.trim(),track:raw.track.trim(),start:parseYear(raw.start),end:parseYear(raw.end)}
  if(!era.name) throw Error('请填写年代名称，例如「空邮时代」。')
  if(!era.track) throw Error('请填写轨道名称，例如「世界史」。')
  if(era.start==null) throw Error('请直接填写起年，如 205。')
  if(era.end==null&&era.toId) throw Error('请填写结束事件的年份，或清空事件名表示持续。')
  if(era.fromId&&era.fromId===era.toId) throw Error('请选择两件不同的事件。')
  if(era.end==null) era.include=false
  if(era.end!=null&&through(era)<era.start)
    throw Error(era.start===era.end?'同一年内的两件事，请勾选「含结束事件当年」。':'止年不能早于起年。请检查年份或关联的事件。')
  return era
}

export function changesForEras(previous,next){
  const notes=[]
  if(!previous.studio?.eras.length)return notes
  const before=new Map(previous.nodes.map(n=>[n.id,n]))
  const after=new Map(next.nodes.map(n=>[n.id,n]))
  for(const era of next.studio.eras){
    const past=spanLabel(era), changes=[]
    for(const [ref,k] of [['fromId','start'],['toId','end']]){
      const id=era[ref]
      if(!id)continue
      const original=before.get(id),updated=after.get(id)
      const old=eventYear(original),year=eventYear(updated)
      if(old===year)continue
      const title=updated?.title||original?.title||'已移除事件'
      if(year==null)changes.push(title+' 缺少年份或已移除，保留原边界待核')
      else if(era.follow){era[k]=year;changes.push(title+' → '+year+' 年')}
      else changes.push(title+' 改年，年代保持固定')
    }
    if(!changes.length)continue
    try{checkedEra(era)}
    catch{throw Error('「'+era.name+'」将倒置或变为空区间。请先调整年代边界或改为固定年份。')}
    notes.push(era.name+'　'+past+(past===spanLabel(era)?'':' → '+spanLabel(era))+'（'+changes.join('、')+'）')
  }
  return notes
}

export function clusters(events,pixels,low,high){
  const result=[]
  for(const e of events.filter(x=>x.year!=null&&x.year>=low&&x.year<=high)){
    const last=result.at(-1)
    if(last&&(e.year-last[0].year)*pixels/(high-low)<122) last.push(e)
    else result.push([e])
  }
  return result
}

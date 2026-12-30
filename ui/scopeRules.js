// Only explicit author inputs are comparable. Free text and display names never establish identity.
const clean=value=>(value||'').trim()
const result=(kind,reason)=>({kind,reason})
const separate=reason=>result('separate',reason)
const unknown=reason=>result('unknown',reason)

export function compareScopes(a,b,nodes) {
  if (!a || !b) return unknown('没有足够的适用条件')
  if (!a.subject || !b.subject) return unknown('尚未指定对象，名称不能确定身份')
  if (!nodes.has(a.subject) || !nodes.has(b.subject)) return unknown('对象已移除，请重新核对')
  if (a.subject!==b.subject) return separate(nodes.get(a.subject).title===nodes.get(b.subject).title?
    '同名不同对象，分别保留':'适用对象不同')
  if (!clean(a.attribute) || !clean(b.attribute)) return unknown('未指定要比较的属性')
  if (clean(a.attribute)!==clean(b.attribute)) return separate('属性不同')
  for (const [key,name] of [['branch','分支'],['place','地点']]) {
    if (clean(a[key]) && clean(b[key]) && clean(a[key])!==clean(b[key])) return separate(name+'不同')
  }
  if ([a,b].some(s=>s.requires && !nodes.has(s.requires))) return unknown('必要引用缺失')
  if (!a.exclusive || !b.exclusive) return separate('未同时声明互斥，允许并存')
  if (!clean(a.value) || !clean(b.value)) return unknown('属性值未填写')
  if (clean(a.value)===clean(b.value)) return separate('属性值一致')
  if (!clean(a.branch) || !clean(b.branch)) return unknown('分支未确定')
  if (!clean(a.place) || !clean(b.place)) return unknown('地点未确定')
  if ([a,b].some(s=>!s.allTime && s.start==null)) return unknown('时段未确定')
  if (!a.allTime && !b.allTime) {
    if (!clean(a.calendar) || !clean(b.calendar)) return unknown('历法未确定')
    if (clean(a.calendar)!==clean(b.calendar)) return unknown('历法不同，尚无换算依据')
    if ((a.end!=null && a.end<=b.start) || (b.end!=null && b.end<=a.start)) return separate('时段不重叠')
  }
  return result('conflict','同一对象、分支和地点，时段重叠，互斥属性的值不同')
}

export function reviewScopes(rows,nodes) {
  const groups=new Map(),issues=[],seen=new Set()
  let unscoped=0, comparisons=0, clipped=false
  const add=(a,b,verdict)=>{
    if (issues.length>=20000) {clipped=true;return}
    issues.push({a,b,...verdict})
  }
  for (const row of rows) {
    if (!row.active || row.mode==='inspiration') continue
    const a=row.content.scope
    if (!a) unscoped++
    else if (a.requires && !nodes.has(a.requires)) add(row,null,unknown('必要引用缺失，可能已移入回收站'))
    else if (!a.subject || !nodes.has(a.subject)) add(row,null,unknown('适用对象未指定或已移除'))
    else if (!clean(a.attribute) || !clean(a.value)) add(row,null,unknown('属性或属性值未填写'))
    const keys=['title:'+row.content.title]
    if (a?.subject && clean(a.attribute)) {
      const subject=nodes.get(a.subject)
      keys.push('subject:'+JSON.stringify([subject?.title||a.subject,clean(a.attribute)]))
    }
    for (const key of keys) {
      if (!groups.has(key)) groups.set(key,[])
      const group=groups.get(key)
      for (const other of group) {
        if (++comparisons>20000) {clipped=true;break}
        const pair=JSON.stringify([other.setting,row.setting])
        if (seen.has(pair)) continue
        seen.add(pair)
        add(other,row,compareScopes(other.content.scope,a,nodes))
      }
      group.push(row)
    }
  }
  const rank={conflict:0,unknown:1,separate:2}
  issues.sort((a,b)=>rank[a.kind]-rank[b.kind])
  return {issues:issues.slice(0,200),unscoped,clipped:clipped || issues.length>200}
}

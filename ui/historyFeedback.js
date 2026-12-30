// Compare the two acknowledged snapshots in forward order, including after reopening a world.
function difference(a,b,key = item => item.id) {
  const old = new Map(a.map(n=>[key(n),n]))
  const added = [], changed = []
  for (const item of b) {
    const prev = old.get(key(item))
    if (!prev) added.push(item)
    else if (!same(prev,item)) changed.push({prev,item})
    old.delete(key(item))
  }
  return {added,changed,removed:[...old.values()]}
}

function same(a,b) {
  if (a===b) return true
  if (!a || !b || typeof a!=='object' || typeof b!=='object') return false
  const keys = Object.keys(a)
  return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k) && same(a[k],b[k]))
}

const short = value => [...value].length > 24 ? [...value].slice(0,23).join('')+'…' : value
const name = n => '「'+short(n.title)+'」'
const result = (label,ids=[],links=[]) => ({label,ids,links})
const describe = nodes => nodes.length===1 ? name(nodes[0]) : nodes.length+' 个对象'

function objects(a,b,d) {
  if (d.added.length) {
    if (d.added.length===1 && d.added[0].kind==='事件' && !a.bin?.nodes?.some(n=>n.id===d.added[0].id))
      return result('添加事件'+name(d.added[0]),[d.added[0].id])
    const restored = a.bin?.nodes?.some(n=>n.id===d.added[0].id)
    return result((restored?'从回收站恢复':'创建卡片')+describe(d.added),d.added.map(n=>n.id))
  }
  if (d.removed.length) return result('移除对象'+describe(d.removed),d.removed.map(n=>n.id))
  const changed = d.changed.map(row=>row.item)
  if (changed.length!==1) return result('修改'+describe(changed),changed.map(n=>n.id))
  const {item,prev} = d.changed[0]
  if (item.title!==prev.title) return result('重命名 '+name(prev)+' → '+name(item),[item.id])
  const action = !same(item.images,prev.images) ? '调整图片' : !same(item.life,prev.life) ? '调整存在期' : '编辑卡片'
  return result(action+name(item),[item.id])
}

function relations(a,b,d) {
  const adding = d.added.length > 0
  const items = adding ? d.added : d.removed.length ? d.removed : d.changed.map(row=>row.item)
  const source = d.removed.length && !adding ? a : b
  const title = id => short(source.nodes.find(n=>n.id===id)?.title || '对象')
  const first = items[0]
  const restored = a.bin?.separate?.some(l=>l.id===first.id)
  const verb = adding ? restored ? '恢复关系' : '建立关系' : d.removed.length ? '移除关系' : '修改关系'
  const subject = items.length===1 ? [title(first.from), short(first.label), title(first.to)].join(' → ') :
    items.length+' 条关系'
  return result(verb+' · '+subject,items.flatMap(l=>[l.from,l.to]),items.map(l=>l.id))
}

function layout(a,b) {
  const d = difference(a.placements,b.placements,p=>p.canvasId+'/'+p.nodeId)
  const list = [...d.added,...d.removed,...d.changed.map(row=>row.item)]
  if (!list.length) return
  const ids = [...new Set(list.map(p=>p.nodeId))]
  const {prev,item} = d.changed[0] || {}
  let verb = '移动对象'
  if (d.added.length) verb = '添加引用'
  else if (d.removed.length || item.hidden!==prev.hidden) verb = item?.hidden || d.removed.length ? '移除引用' : '恢复引用'
  else if (prev.groupId!==item.groupId) verb = item.groupId ? '编组' : '移出编组'
  else if (prev.collapsed!==item.collapsed) verb = item.collapsed ? '折叠编组' : '展开编组'
  else if (!same(prev.pinned,item.pinned)) verb = item.pinned ? '固定版本' : '恢复同步'
  const nodes = b.nodes.filter(n=>ids.includes(n.id))
  return result(verb+' · '+describe(nodes),ids)
}

// Work edits are independent of the shared canvas and its selection.
function workAction(a,b) {
  const diff=difference(a.works||[],b.works||[])
  if (diff.added.length) return result('新建作品「'+short(diff.added[0].name)+'」')
  if (!diff.changed.length) return
  const {prev,item}=diff.changed.find(d=>!same(d.prev.settings,d.item.settings)) || diff.changed[0]
  const suffix=' · '+short(item.name)
  if (prev.locked!==item.locked) return result('作品定稿'+suffix)
  if (!same(prev.canvas,item.canvas)) {
    const removed=(item.canvas||[]).length<(prev.canvas||[]).length
    const links=removed?prev.canvas:item.canvas
    const other=removed?item.canvas:prev.canvas
    const node=links.find(l=>!other.some(o=>o.setting===l.setting))?.node
    const verb=removed?'解除设定关联':b.nodes.length>a.nodes.length?'设定添加到画布':'关联作品设定'
    return result(verb+suffix,node?[node]:[])
  }
  if (!same(prev.uses,item.uses)) {
    const uses=difference(prev.uses||[],item.uses||[])
    const row=uses.added[0] || uses.removed[0] || uses.changed[0].item
    const mode={inspiration:'灵感',derivation:'演绎',copy:'独立副本'}[row.mode]
    return result((uses.added.length?'添加':uses.removed.length?'移除':'编辑')+mode+suffix)
  }
  if (!same(prev.pins,item.pins)) {
    if (item.pins.length>prev.pins.length && item.pins.at(-1).follow) return result('跟随引用'+suffix)
    if (item.pins.some((p,i)=>prev.pins[i]?.follow && p.setting===prev.pins[i].setting && !p.follow))
      return result('停止跟随'+suffix)
    const verb=prev.pins.length>item.pins.length?'移除作品设定':prev.pins.length===item.pins.length?'更新采用版本':'采用作品设定'
    return result(verb+suffix)
  }
  const rules=difference(prev.settings,item.settings)
  if (rules.added.length) return result('添加设定「'+short(rules.added[0].versions[0].title)+'」'+suffix)
  const edit=rules.changed[0]
  return result((edit && !same(edit.prev.readers,edit.item.readers)?'调整查阅范围':'修订作品设定')+suffix)
}

export function historyAction(a,b) {
  const work=workAction(a,b)
  if (work) return work
  const nodes = difference(a.nodes,b.nodes)
  if (nodes.added.length || nodes.removed.length || nodes.changed.length) return objects(a,b,nodes)
  const links = difference(a.links,b.links)
  if (links.added.length || links.removed.length || links.changed.length) return relations(a,b,links)
  const placed = layout(a,b)
  if (placed) return placed
  if (a.name!==b.name) return result('重命名世界「'+short(b.name)+'」')
  for (const [field,action] of Object.entries({maps:'地图修改',claims:'说法与出处修改',
    candidates:'候选修改',sources:'资料库修改',records:'输入记录修改'})) {
    if (!same(a[field],b[field])) return result(action)
  }
  if(a.studio&&b.studio){
    if(!same(a.studio.eras,b.studio.eras))return result('年代调整')
    if(!same(a.studio.sheets,b.studio.sheets))return result('画布面板调整')
    if(a.studio.theme!==b.studio.theme)return result('世界配色调整')
    if(a.studio.cover!==b.studio.cover)return result('世界封面')
    if(!same(a.studio,b.studio))return result('工作台修改')
  }
  return result('画布修改')
}

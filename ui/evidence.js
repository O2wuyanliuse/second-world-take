// Claims are edited in a modal over the existing world. No navigation or camera writes.
import { belongsTo } from './claimNodes.js'
import { $, button, el, modal, dismiss, uid } from './ui.js'
import { readSource, intersects, locationText, versionLabels, versionRecord, versionDetails, returnTo } from './evidenceReader.js'
import { similar } from './similarView.js'
import { editLayer, decide, summary, chapterPreview, kinds } from './claimLayers.js'

let api
export function initEvidence(context) { api = context }

function select(name,pairs,value) {
  const field = el('select')
  field.setAttribute('aria-label',name)
  for (const [id,title] of pairs) field.append(new Option(title,id))
  if (value && pairs.some(p => p[0] === value)) field.value = value
  return field
}

async function change(edit,done) {
  const lock = e => e.preventDefault()
  $('dialog').addEventListener('cancel',lock)
  $('form').inert = true
  try {
    if (await api.commit(edit)) done()
  } catch (e) {
    $('formError').textContent = e.message
  } finally {
    $('dialog').removeEventListener('cancel',lock)
    $('form').inert = false
  }
}

function confirmRemove(c,index,node = c.node) {
  const deleting = index === undefined
  const remove = () => change(g => {
    if (deleting) g.claims = g.claims.filter(t => t.id !== c.id)
    else g.claims.find(t => t.id === c.id).evidence.splice(index,1)
  },() => claims(node))
  modal(deleting ? '删除说法' : '解除引用',[el('p',c.text),el('small',deleting ?
    (c.sharedWith?.length ? '所有共享节点都会移除这条推导。' : '')+'同时删除这条说法的引用和作者决定。保留资料原件，可撤销。' : '只解除这一处引用，保留说法和已有决定。可撤销。')],
  [button('取消',() => claims(node,c.id)),button(deleting ? '确认删除说法' : '确认解除',remove,'danger')])
}

function claimCard(g,c,node,label) {
  const card = el('section','','evCard')
  const title = el('div','','evBar')
  const back = () => claims(node,c.id)
  const submit = edit => change(edit,back)
  const {tag,detail} = summary(c,a=>reader(node,g.sources.find(s=>s.id===a.source),a,c.id))
  title.append(el('strong',c.text),button('编辑层次',()=>editLayer(c,node,submit,back)))
  if (c.sharedWith?.length) {
    const owners = g.nodes.filter(n => belongsTo(c,n.id)).map(n => n.title)
    card.append(el('small','共同推导 · '+owners.join('、')+' · 编辑同步','sharedOwners'))
  }
  card.append(tag,title,detail)
  c.evidence.forEach((a,i) => {
    const ref = g.sources.find(s => s.id === a.source)
    const row = el('div','','evBar')
    const open = button('',() => reader(node,ref,a,c.id),'evJump')
    open.append(el('small',a.direction+' · '+label(ref)),
      el('span',a.block < 0 ? locationText(a) : a.excerpt))
    row.append(open,button('解除',() => confirmRemove(c,i,node)))
    card.append(row)
  })
  const actions = el('div','','layerActions')
  const more = button('＋ 补充出处',() => picker(node,c.id))
  more.disabled = !g.sources.length
  actions.append(more,button('作者决定',()=>decide(c,submit,back)),button('删除说法',()=>confirmRemove(c,undefined,node)))
  card.append(actions)
  return card
}

export function showDerivations(records) {
  const g = api.current().graph
  const lookup = new Map(g.claims.map(c => [c.id,c]))
  const list = el('div','','evClaims')
  for (const record of records.slice().reverse()) {
    const c = lookup.get(record.id)
    if (!c) continue
    const entry = button('', () => claims(record.node,c.id), 'evJump')
    entry.append(el('small',g.nodes.filter(n=>belongsTo(c,n.id)).map(n=>n.title).join('、')), el('span',c.text))
    list.append(entry)
  }
  modal('共同推导 · '+records.length+' 次',[el('p','虚线只表示共同推导。点击一条查看说法与出处。'),list],[button('回到画布',dismiss)])
}

export function showWrittenClaim(node,id) {
  claims(node,id,true)
}

function claims(node,id,justWritten=false) {
  const g = api.current().graph
  const list = g.claims.filter(c => belongsTo(c,node))
  const label = versionLabels(g.sources)
  const box = el('div','','evClaims')
  let selected
  for (const c of list) {
    const card = claimCard(g,c,node,label)
    if (id === c.id) {
      card.classList.add('evActive')
      if (justWritten) {
        const flag=el('b','刚写入的推论 · 节点正文保持不变','evWritten')
        flag.setAttribute('role','status')
        card.prepend(flag)
        card.tabIndex=-1
      }
      selected = card
    }
    box.append(card)
  }
  if (!list.length) box.append(el('p','可以先写一条说法，或从已入库资料选取文字、图片作为出处。'))
  const add = button('引用资料',() => picker(node),'primary')
  if (!g.sources.length) {
    box.append(el('small','需要引用时，先从画布顶部的资料库导入文件。'))
    add.disabled = true
  }
  const back = () => claims(node,id)
  const create = button('新建说法',()=>editLayer(null,node,(edit,key)=>change(edit,()=>claims(node,key)),back))
  modal(g.nodes.find(n => n.id === node).title+' · 说法与出处',[box],
    [button('回到画布',dismiss),button('按章预览',()=>chapterPreview(list,back)),create,add])
  if (justWritten) selected?.focus({preventScroll:true})
  selected?.scrollIntoView({block:justWritten?'start':'nearest'})
}

function picker(node,id) {
  const box = el('div','','evClaims')
  const filter = el('input')
  const sources = api.current().graph.sources
  const label = versionLabels(sources)
  filter.type = 'search'
  filter.placeholder = '按文件名、版本或指纹查找'
  filter.setAttribute('aria-label',filter.placeholder)
  const list = el('div','','evPicker')
  filter.oninput = () => {
    const term = filter.value.trim().toLowerCase()
    const refs = sources.filter(r => (label(r)+' '+r.key).toLowerCase().includes(term))
    list.replaceChildren(...refs.map(ref => button(label(ref),() =>
      reader(node,ref,null,id,returnTo(show,box),'返回出处列表'))))
    if (!refs.length) list.append(el('small','没有找到这份资料，请换个名称或版本。'))
  }
  box.append(filter,list)
  filter.oninput()
  function show() {
    modal('选择出处版本',[box],[button('返回说法',() => claims(node,id))])
  }
  show()
}

export function citationButton(node) {
  if (!api || node.pinned || !api.current()) return null
  const list = api.current().graph.claims.filter(c => belongsTo(c,node.id))
  const n = list.reduce((sum,c) => sum+c.evidence.length,0)
  const open = button('说法与出处 · '+list.length+' 条 / '+n+' 处',() => claims(node.id),'evEntry')
  if (!list.length && !api.current().graph.sources.length) {
    open.classList.add('compact')
    open.textContent = '说法'
    open.title = '说法与出处 · 可先记录无出处的说法'
  }
  if (list.length) open.append(el('span',list[0].layer.kind+' · '+list[0].text))
  return open
}

function related(r) {
  const links = r.active ? r.links.filter(({a}) => intersects(a,r.active)) : r.links
  const box = el('div','','evBacklinks')
  box.append(el('strong',(r.active ? '此处引用' : '本版本引用')+' · '+links.length))
  for (const {c,a} of links) {
    const title = r.graph.nodes.filter(n => belongsTo(c,n.id)).map(n=>n.title).join('、')
    const row = el('div','','evBar')
    const open = button('',() => claims(c.node,c.id),'evJump')
    open.append(el('small',title+' · '+c.layer.kind+' · '+a.direction),el('span',c.text))
    row.append(open,button('定位',() => reader(c.node,r.ref,a,c.id,returnTo(r.show,r.body,r.side),'返回引用列表')))
    box.append(row)
  }
  return box
}

function bindControls(r,box) {
  const nodes = r.graph.nodes.map((n,i) => [n.id,n.title+' · '+n.kind+' #'+(i+1)])
  if (!nodes.length) return box.append(el('small','回到画布新建一个对象，就能为它添加出处。'))
  const node = select('引用到节点',nodes,r.node || api.current().view.selected)
  const claim = select('选择说法',[])
  const kind = select('说法身份',kinds.map(k=>[k,k]))
  const text = el('textarea')
  text.placeholder = '用一句话写下要核对的说法'
  text.maxLength = 1000
  text.value = r.draft || ''
  text.oninput = () => { r.draft = text.value }
  const direction = select('证据方向',['支持','反驳','相关'].map(v => [v,v]),r.direction)
  function refresh() {
    const a = r.active
    const fields = a.block < 0 ? ['x','y','w','h'] : ['start','excerpt']
    const duplicate = r.links.some(link => link.c.id === claim.value && link.a.block === a.block &&
      link.a.direction === direction.value && fields.every(k => link.a[k] === a[k]))
    save.disabled = duplicate
    save.textContent = duplicate ? '已引用此处' : '保存引用'
  }
  direction.onchange = () => { r.direction = direction.value; refresh() }
  claim.onchange = () => {
    text.hidden = !!claim.value
    kind.hidden = !!claim.value
    r.claim = claim.value
    refresh()
  }
  node.onchange = () => {
    r.node = node.value
    claim.replaceChildren(new Option('＋ 新建说法',''))
    for (const c of r.graph.claims.filter(c => belongsTo(c,r.node))) claim.append(new Option(c.layer.kind+' · '+c.text,c.id))
    if (r.claim && [...claim.options].some(o => o.value === r.claim)) claim.value = r.claim
    claim.onchange()
  }
  const save = button('保存引用',() => {
    if (!claim.value && !text.value.trim()) {
      $('formError').textContent = '请填写说法或选择已有说法。'
      return text.focus()
    }
    const id = claim.value || uid()
    change(g => {
      if (!claim.value) g.claims.push({id,node:node.value,text:text.value.trim(),evidence:[],
        layer:{kind:kind.value,recorder:'作者填写'}})
      g.claims.find(c => c.id === id).evidence.push({...r.active,direction:direction.value})
    },() => claims(node.value,id))
  },'primary')
  node.onchange()
  box.append(node,claim,kind,text,direction,save)
}

function sidebar(r) {
  const box = r.side
  const a = r.active
  const info = el('div','','evSelection')
  info.setAttribute('role','status')
  if (a) {
    info.append('已选 · ',el('b',locationText(a,r.asset)))
    if (a.excerpt) info.append(el('div',a.excerpt))
    if (r.graph.nodes.length) info.append(el('small','选择对象，写一句说法或补充已有出处。'))
  } else info.textContent = r.image ? '在图上拖出选区，或点已有选区。' : '单击选整段，拖选可精确到同一段内的文字。'
  box.replaceChildren(info,related(r))
  if (a && !r.image) info.append(button('查找相似段落',() =>
    findSimilar(r.ref,r.asset,a,returnTo(r.show,r.body,r.side)),'simFind'))
  if (a) bindControls(r,box)
  box.scrollTop = 0
}

export function findSimilar(ref,asset,a,back) {
  similar(api,ref,asset,a,back,(target,span,returnTo)=>reader('',target,span,'',returnTo,'返回对照'))
}

export function reader(node,ref,active=null,claim='',back=null,backLabel='返回资料库') {
  const world = api.current()
  const graph = world.graph
  const links = graph.claims.flatMap(c => c.evidence.filter(a => a.source === ref.id).map(a => ({c,a})))
  const box = el('div','','evReader')
  const body = el('div','','evPages')
  const side = el('div','','evSide')
  const r = {node,ref,active,claim,graph,body,side,links,direction:active?.direction}
  r.choose = a => {
    $('formError').textContent = ''
    r.active = {...a,source:ref.id,key:ref.key}
    sidebar(r)
  }
  const version = el('div','','evVersion')
  const name = versionLabels(graph.sources)(ref)
  version.append(el('strong',name),versionDetails(versionRecord(ref,name)))
  box.append(version,body,side)
  const previous = back ? button(backLabel,back) : button('返回说法',() => claims(node,claim))
  r.show = () => modal('出处核对',[box],[previous,button('回到画布',dismiss)])
  r.show()
  body.textContent = '正在读取版本…'
  api.rpc('source',{id:world.id,hash:ref.key}).then(asset => {
    if (!box.isConnected || !$('dialog').open) return
    body.replaceChildren()
    r.asset = asset
    r.image = ['JPEG','PNG','WEBP'].includes(asset.format)
    readSource(r)
    sidebar(r)
  }).catch(e => { if (box.isConnected) $('formError').textContent = e.message })
}

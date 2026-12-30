// A new world starts from explicit selections. No old world or open tab is replaced.
import { $,el,button,modal,dismiss,dialogSession,notice,typeLabel } from './ui.js'
import { guardClose } from './replySession.js'

function box(css,...children) {
  const e=el('div','',css)
  e.append(...children)
  return e
}

function sourceSide(s,number) {
  const pick=el('select')
  pick.setAttribute('aria-label','来源世界 '+number)
  pick.append(new Option('选择来源世界 '+number,''))
  for (const w of s.sources) pick.append(new Option(w.name+' · '+w.nodes+' 张卡片 · 版本 '+w.revision,w.id))
  const list=box('fusionItems',el('small','选择世界后，勾选想复制的卡片。'))
  const side={pick,nodes:new Map(),choices:new Map(),panel:box('fusionSide',pick,list)}
  let ticket=0
  pick.onchange=async()=>{
    const current=++ticket
    if (side.origin) side.choices.set(side.origin.id,new Set(side.nodes.keys()))
    side.nodes.clear()
    side.origin=null
    s.update()
    const row=s.sources.find(w=>w.id===pick.value)
    if (!row) return list.replaceChildren(el('small','请选择来源。'))
    list.replaceChildren(el('small','正在读取卡片…'))
    try {
      const data=await s.ws.rpc('fusionPreview',{id:row.id,revision:row.revision})
      if (!s.live() || ticket!==current) return
      side.origin={id:row.id,revision:row.revision}
      list.replaceChildren()
      for (const n of data.nodes) {
        const check=el('input')
        check.type='checkbox'
        check.setAttribute('aria-label',n.title)
        if (side.choices.get(row.id)?.has(n.id)) {
          check.checked=true
          side.nodes.set(n.id,n)
        }
        check.onchange=()=>{
          if (check.checked) side.nodes.set(n.id,n)
          else side.nodes.delete(n.id)
          s.update()
        }
        const line=el('label','','fusionChoice')
        const meta=typeLabel(n.kind)+(n.images?' · '+n.images+' 张图片':'')
        line.append(check,box('fusionText',el('strong',n.title),el('small',meta),el('span',n.preview)))
        list.append(line)
      }
      if (data.skipped) list.append(el('small','已排除 '+data.skipped+' 个未采纳方向。'))
      if (!data.nodes.length) list.append(el('small','没有可复制的卡片，请换一个世界。'))
      s.update()
    } catch(e) {
      if (s.live() && ticket===current) list.replaceChildren(el('small',e.message))
    }
  }
  return side
}

function update(s) {
  const [a,b]=s.sides
  for (const side of s.sides) {
    const other=side===a?b:a
    for (const opt of side.pick.options) opt.disabled=!!opt.value && opt.value===other.pick.value
  }
  const items=s.sides.flatMap(side=>[...side.nodes.values()])
  const duplicate=new Set(items.map(n=>n.title)).size<items.length
  const missing=!a.nodes.size || !b.nodes.size
  const next=missing?'两个世界各选至少一张卡片':!s.name.value.trim()?'请在上方给新世界起名':'将另建「'+s.name.value.trim()+'」'
  s.status.textContent='已选 '+a.nodes.size+' ＋ '+b.nodes.size+' 张卡片 · '+next+
    (duplicate?' · 同名对象会分开保留':'')
  s.save.disabled=s.busy || !s.name.value.trim() || !a.nodes.size || !b.nodes.size || a.pick.value===b.pick.value
}

async function submit(s) {
  if (s.busy || !s.live() || s.save.disabled) return
  const plan={confirmed:true,name:s.name.value.trim(),
    sources:s.sides.map(side=>({...side.origin,nodes:[...side.nodes.keys()]}))}
  s.busy=s.box.inert=s.save.disabled=true
  $('formError').textContent=''
  try {
    const w=await s.ws.session.exclusive(async()=>{
      await s.ws.session.flushViews()
      return s.ws.rpc('fuse',{fusion:plan})
    },true)
    if (!s.live()) return
    dismiss()
    s.ws.openWorld(w)
    s.ws.fit()
    notice('已创建「'+w.graph.name+'」。点世界名查看来源，两个原世界保持不变。')
  } catch(e) {
    if (s.live()) $('formError').textContent=e.message
  } finally {
    s.busy=s.box.inert=false
    if (s.live()) s.update()
  }
}

export function fusion(ws) {
  if (ws.active || ws.session.writing) return
  const s={ws,sources:ws.catalog.filter(w=>!w.archived && w.nodes),busy:false}
  s.sides=[sourceSide(s,1),sourceSide(s,2)]
  s.name=el('input')
  s.name.placeholder='给新世界起名'
  s.name.setAttribute('aria-label','衍生世界名称')
  s.name.maxLength=100
  s.name.oninput=s.update=()=>update(s)
  s.save=button('创建衍生世界',()=>submit(s),'primary')
  s.status=el('small')
  s.status.setAttribute('role','status')
  s.box=box('fusionPanel',s.name,box('fusionSides',...s.sides.map(a=>a.panel)),
    el('small','复制所选卡片的名称、类型、正文和图片，另建一个世界。两个原世界不变，关系、历法、作品和历史不会带入。'))
  const cancel=()=>{
    if (s.busy) return
    const changed=s.name.value.trim() || s.sides.some(x=>x.nodes.size || [...x.choices.values()].some(ids=>ids.size))
    if (!changed || confirm('放弃本次融合的名称和选择？两个原世界保持不变。')) dismiss()
  }
  modal('融合两个世界',[s.box],[s.status,button('取消',cancel),s.save])
  const owner=dialogSession()
  s.live=()=>owner===dialogSession() && s.box.isConnected
  guardClose(s,cancel)
  update(s)
}

function branchRow(ws,w) {
  const sources=box('originColumn')
  for (const o of w.origins) {
    const source=ws.catalog.find(parent=>parent.id===o.world)
    const status=!source?' · 本机未找到':source.archived?' · 已归档':source.revision!==o.revision?' · 当前修订 '+source.revision:''
    sources.append(box('originRef',el('b',o.name),el('small','修订 '+o.revision+' · '+o.count+' 个对象'+status)))
  }
  const target=box('originTarget',el('b',w.name),el('small',w.archived?'已归档':'独立世界 · 修订 '+w.revision))
  if (!w.archived) target.append(button('打开世界',async()=>{
    const owner=dialogSession()
    try {
      const world=ws.tabs.get(w.id) || await ws.rpc('open',{id:w.id})
      if (owner!==dialogSession()) return
      dismiss()
      ws.openWorld(world)
    } catch(e) { if (owner===dialogSession()) $('formError').textContent=e.message }
  }))
  return box('originRow',sources,el('span','→'),target)
}

export function lineage(ws,world=null) {
  const panel=box('fusionPanel',el('small','箭头左边是原世界，右边是新世界。后续修改互不影响。'))
  if (world) {
    panel.firstChild.textContent='每列对应一个原世界。箭头左边是复制时的卡名，右边是本世界现在的卡名。改动不会写回原世界。'
    const nodes=new Map(world.graph.nodes.map(n=>[n.id,n.title]))
    const columns=world.graph.origins.map(o=>{
      const list=box('fusionItems',el('b',o.name+' · 修订 '+o.revision))
      for (const item of o.items) list.append(el('p',item.title+' → '+(nodes.get(item.local)||'已移除')))
      return list
    })
    panel.append(box('fusionSides',...columns))
  } else {
    for (const w of ws.catalog.filter(item=>item.origins?.length)) panel.append(branchRow(ws,w))
  }
  modal(world?'来源与本作对象':'世界关系',[panel],[button('关闭',dismiss)])
}

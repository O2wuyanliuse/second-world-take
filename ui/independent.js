// Preview the entire archive, not just the visible canvas. Only an explicit confirmation creates a world.
import { $, el, button, modal, dialogSession, dismiss, notice } from './ui.js'
import { guardClose } from './replySession.js'
import { key } from './worldSession.js'

function block(css,...items) {
  const box=el('div','',css)
  box.append(...items)
  return box
}

function summary(s,r) {
  const stats=block('portableStats')
  const info=[
    ['画布',r.canvases,r.objects+' 个对象 · '+r.maps+' 张地图'],
    ['作品',r.works.length,r.versions+' 个设定版本'],
    ['原件',r.images+r.documents,r.images+' 张图 · '+r.documents+' 份资料'],
    ['历史',r.history,r.points+' 个恢复点']
  ]
  for (const [caption,n,detail] of info) {
    stats.append(block('portableStat',el('small',caption),el('strong',String(n)),el('small',detail)))
  }
  const separate=r.follow || r.fixedCount || r.derivations
  const notes=block('portableChange',
    el('b','停止跟随 '+r.follow+' 条　·　固定引用 '+r.fixedCount+' 条　·　演绎 '+r.derivations+' 条'),
    el('p',separate?'副本里的作品引用改为本地版本。演绎保留原文和本作修改。副本恢复历史也不会重新跟随。':
      '没有需要断开的作品引用。两份世界可以分别修改。'))
  if (r.works.length) notes.append(el('small','作品　'+r.works.join('、')))
  if (r.origins.length) notes.append(el('small','创建来源　'+r.origins.map(o=>o.name+' · 修订 '+o.revision).join('、')))
  s.report.replaceChildren(stats,notes)
  const problems=[...r.missing,...r.unresolved]
  if (r.repaired) s.report.append(el('small','从所选备份匹配到 '+r.repaired+' 项，只补入新副本。'))
  if (problems.length) {
    const list=block('portableMissing',el('b','还需补齐 '+problems.length+' 项'))
    for (const item of problems) list.append(el('div',item))
    if (r.unresolved.length) list.append(el('p','请从回收站恢复必要对象，或在「作品设定 → 核对条件」中修订引用。'))
    if (r.missing.length) list.append(el('p','选择包含这些原件的完整 .swt 备份。只读取版本匹配的图片和资料。'))
    s.report.append(list)
  }
  s.supply.hidden=!r.missing.length && !s.file
  s.ready=!problems.length
  s.status.textContent=s.ready?'已通过完整性检查':'缺项期间保留原世界'
  if (!s.ready) s.report.lastChild.scrollIntoView({block:'nearest'})
}

async function run(s,confirmed=false) {
  if (!s.live() || s.busy || (confirmed && !s.ready)) return
  s.busy=s.box.inert=s.save.disabled=s.supply.disabled=true
  s.status.textContent=confirmed?'正在创建并读回核对…':'正在检查所有历史和原件…'
  $('formError').textContent=''
  try {
    const result=await s.ws.session.exclusive(async()=>{
      await s.ws.session.flushViews()
      if (s.ws.active!==s.world) throw Error('世界已变化，请重新打开。')
      const independent={confirmed,name:s.name.value.trim()}
      return s.ws.rpc(s.file?'independentFile':'independent',{...key(s.world),independent},s.file)
    },true)
    if (!s.live()) return
    if (!confirmed) return summary(s,result)
    dismiss()
    s.ws.openWorld(result)
    notice('已打开独立副本。原世界保持不变。要另存文件，点「更多 → 备份整个世界」。')
  } catch(e) {
    if (!s.live()) return
    if (!confirmed) s.ready=false
    s.status.textContent='未创建副本'
    $('formError').textContent=e.message
  } finally {
    s.box.inert=s.busy=s.supply.disabled=false
    s.refresh()
  }
}

export function independence(ws) {
  if (!ws.active || ws.session.writing) return
  const s={ws,world:ws.active,ready:false,name:el('input'),status:el('small'),report:block('portableReport')}
  const world=ws.active.graph.name
  const title=el('label','独立副本名称')
  s.name.maxLength=100
  s.name.value=Array.from(world).slice(0,46).join('')+' · 独立'
  title.append(s.name)
  const picker=el('input')
  picker.type='file'
  picker.accept='.swt'
  picker.hidden=true
  picker.onchange=()=>{
    const file=picker.files[0]
    if (!file || s.busy) return
    s.file=file
    picker.value=''
    run(s)
  }
  s.supply=button('从备份补齐原件',()=>picker.click())
  s.supply.hidden=true
  s.box=block('portablePanel',el('p','从「'+world+'」另建副本。原世界和它的跟随关系不变。'),title,s.report,
    block('portableTools',picker,button('重新检查',()=>run(s))),
    el('small','保留草稿、画布和出处。本机讨论、助手授权及未入库任务不会复制。'))
  s.save=button('创建独立副本',()=>run(s,true),'primary')
  const hint=el('small')
  hint.setAttribute('role','status')
  title.append(hint)
  s.refresh=s.name.oninput=()=>{
    const name=s.name.value.trim()
    hint.textContent=!name?'请填写副本名称。':name===world?'请换一个和原世界不同的名称。':''
    hint.hidden=!hint.textContent
    s.save.disabled=s.busy || !s.ready || !name || name===world
  }
  s.status.setAttribute('role','status')
  const cancel=()=>{if (!s.busy) dismiss()}
  modal('转为独立世界',[s.box],[s.status,s.supply,button('取消',cancel),s.save])
  const owner=dialogSession()
  s.live=()=>owner===dialogSession() && s.box.isConnected
  guardClose(s,cancel)
  run(s)
}

import { $,el,button,modal,dialogSession,notice,dismiss } from './ui.js'
import { guardClose } from './replySession.js'
import { key } from './worldSession.js'

function inventory(box,p) {
  box.replaceChildren(el('h3',p.name),el('small','来源世界 '+p.source+' · 修订 '+p.revision))
  const list=el('div','','exchangeCounts')
  for (const [label,value] of [['对象',p.nodes],['关系',p.links],['作品',p.works],['地图',p.maps],
      ['图片',p.images],['资料',p.documents],['说法',p.claims],['回收对象',p.recycled]]) {
    const line=el('div')
    line.append(el('small',label),el('strong',String(value)))
    list.append(line)
  }
  box.append(list)
}

function dialog(title,verb,cancel) {
  const box=el('section','','exchangeBox')
  const apply=button(verb,null,'primary')
  const state={busy:false}
  const close=()=>{if (!state.busy) cancel()}
  apply.disabled=true
  // Returning to Markdown replaces this page without closing the native dialog.
  let release
  modal(title,[box],[button('取消',close),apply],null,() => release?.())
  const owner=dialogSession()
  release = guardClose(state,close)
  const live=()=>owner===dialogSession() && box.isConnected
  const run=async(action,done)=>{
    if (state.busy || !live()) return
    state.busy=apply.disabled=true
    $('formError').textContent=''
    try {
      const result=await action()
      if (live()) done(result)
    } catch(e) {
      if (live()) $('formError').textContent=e.message
    } finally {
      state.busy=false
      if (live()) apply.disabled=!apply.onclick || !!box.querySelector('input:not(:checked)')
    }
  }
  return {box,apply,run}
}

export function exportExchange(world,rpc,back) {
  const {box,apply,run}=dialog('导出世界 JSON','保存 JSON',back)
  box.textContent='正在核对当前版本与原件…'
  run(()=>rpc('exchangePreview',key(world)),p=>{
    inventory(box,p)
    box.append(el('p','导出整个世界当前状态，包括所有作品版本、资料原文、原图、推演记录和回收站。不会带入本机讨论、助手授权、待审候选、快速草稿或撤销历史。'))
    const check=el('input')
    check.type='checkbox'
    const line=el('label')
    line.append(check,'我已核对内容，允许保存未加密的个人迁移文件')
    check.onchange=()=>{apply.disabled=!check.checked}
    box.append(line,el('small','若只需分享，请取消后点「分享选中内容」。保留历史请使用完整备份。'))
    apply.onclick=()=>run(()=>rpc('exchangeSave',{...key(world),hash:p.digest}),saved=>{
      if (saved) { dismiss(); notice('世界 JSON 已保存并读回校验。') }
    })
  })
}

export function chooseExchange(ws) {
  if (ws.session.writing || ws.active) return
  const picker=el('input')
  picker.type='file'
  picker.accept='.json'
  picker.onchange=()=>{
    const file=picker.files[0]
    if (!file || ws.session.writing || ws.active || $('dialog').open) return
    preview(ws,file)
  }
  picker.click()
}

function preview(ws,file) {
  const {box,apply,run}=dialog('导入世界 JSON','确认导入',dismiss)
  box.textContent='正在核对版本、对象、关系和原件…'
  run(()=>ws.rpc('exchangeRead',{},file),p=>{
    inventory(box,p)
    box.append(el('p',p.existing?'本机已有这份来源修订。将打开已有世界，保留本地修改。':
      '校验完成。将新建一份本地世界，保留对象身份、关系与出处。不会合并或覆盖已有世界。'))
    if (p.existing) apply.textContent='打开已有世界'
    apply.onclick=()=>run(()=>ws.session.exclusive(async()=>{
      await ws.session.flushViews()
      return ws.rpc('exchangeImport',{hash:p.digest},file)
    },true),result=>{
      dismiss()
      ws.archived=false
      ws.openWorld(ws.tabs.get(result.world.id)||result.world)
      if (!result.duplicate && result.world.graph.nodes.length) ws.fit()
      notice(result.duplicate?'已打开已有世界，未重复导入。':'世界已导入 · 来源修订 '+p.revision)
    })
  })
}

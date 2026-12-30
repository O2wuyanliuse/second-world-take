// The desktop host owns routes and consent checks. The renderer receives only display fields and opaque keys.
import { $, button, el, dialogError, dialogSession } from './ui.js'

export function selectedModel(s) {
  const catalog=s.host?.models
  const key=s.override || catalog?.selected
  return catalog?.items.find(item=>item.key===key)
}

export function routeText(item) {
  if (!item) return '位置待确认 · 暂停发送'
  if (item.place==='test') return '模拟助手 · 不联网'
  if (item.place==='loopback') return '本机接口 · '+item.endpoint
  return '云端 · 可能消耗额度'
}

export function resources(memory) {
  const box=el('div','','modelResources')
  const usage=memory ? '当前可用内存 '+memory.free+' / '+memory.total+' GB。' : ''
  const more=el('details','','resourceTips')
  more.append(el('summary','分批处理与模型选择建议'))
  box.append(el('b','先给画布和模型留出空间'),
    el('p','模型和画布会共用内存与显存。大图、多节点和长对话同时运行时，电脑可能卡顿或内存不足。'),
    el('small',usage+'按 Ctrl+Shift+Esc，打开「性能」查看内存和 GPU 的显存余量。'))
  more.append(
    el('small','整理文字可先试低负载的 3B 或 7B 量化模型。若社区有适合语义理解的模型或匹配底模的 LoRA 微调版，可先用短文试效果。'),
    el('small','不同模型理解能力有差异。复杂设定或大规模推演，若允许外发，建议在 DSH 选择推理能力强的云端模型。也可分批处理。'))
  box.append(more)
  return box
}

function modelHelp() {
  const details=el('details','','modelHelp')
  details.append(el('summary','怎样换模型？'),
    el('p','在 DSH 里选好新会话的默认模型，回到这里点「刷新模型」。只在某段聊天里临时更换，SWT 可能看不到。'),
    el('p','已部署本机模型？请先在 DSH 的「设置 → 模型」添加本机服务并试用。SWT 不会安装模型。'))
  return details
}

export function modelPicker(s,prepare,refreshApp) {
  const box=el('div','','modelPicker')
  const row=el('div','','modelRow')
  const pick=el('select')
  pick.setAttribute('aria-label','本次使用的模型')
  const only=el('input')
  only.type='checkbox'
  const field=el('label','','dshCheck')
  field.append(only,el('span','仅允许本机接口'))
  const note=el('div','','modelStatus')
  note.setAttribute('role','status')
  const options=el('div','','modelRow')
  const help=modelHelp()
  const detail=el('div','','modelDetails')
  const update=()=>{
    const m=selectedModel(s), local=m?.place==='loopback'
    const blocked=!m || (only.checked&&!local)
    note.classList.toggle('blocked',blocked)
    note.textContent=blocked ? (!m ? s.host.models.problem || '模型已不可用。请重新选择。' :
      '仅允许本机接口，已阻止此模型。请在 DSH 选择本机模型后刷新。') : routeText(m)
    prepare.disabled=blocked
    detail.replaceChildren()
    if (local) {
      detail.append(el('small','本机接口可能转发到外部。启用前请核实去向，并确认内存和显存足够。'))
      const more=el('details')
      more.append(el('summary','查看配置要求和选型建议'),resources(s.host.models.memory))
      detail.append(more)
    }
  }
  function draw() {
    const catalog=s.host.models
    const preferred=catalog.items.find(m=>m.key===catalog.selected)
    pick.replaceChildren(new Option('跟随 DSH · '+(preferred?.label || '未识别默认模型'),''))
    for (const m of catalog.items) {
      const option=new Option('本次用 '+m.label+' · '+routeText(m),m.key)
      option.disabled=catalog.onlyLocal && m.place!=='loopback'
      pick.add(option)
    }
    if (s.override && !catalog.items.some(m=>m.key===s.override))
      pick.add(new Option('本次选择已失效，请重选',s.override))
    pick.value=s.override || ''
    only.checked=catalog.onlyLocal
    update()
  }
  async function refresh(action) {
    const owner=dialogSession()
    const before=selectedModel(s)?.key
    only.disabled=pick.disabled=reload.disabled=prepare.disabled=true
    try {
      const catalog=await s.api.rpc(action,action==='dshLocalOnly'?{dsh:{confirmed:true,onlyLocal:only.checked}}:{})
      if (owner!==dialogSession() || !box.isConnected) return
      $('formError').textContent=''
      s.host.models=catalog
      if (before!==selectedModel(s)?.key && s.prior) { s.prior=null; refreshApp(); return }
      draw()
    } catch(e) {
      only.checked=s.host.models.onlyLocal
      dialogError(owner,e)
    } finally {only.disabled=pick.disabled=reload.disabled=false}
  }
  const reload=button('刷新模型',()=>refresh('dshModels'))
  pick.onchange=()=>{
    const old=selectedModel(s)?.key
    s.override=pick.value
    if (s.prior && old!==selectedModel(s)?.key) {s.prior=null; refreshApp();return}
    update()
  }
  only.onchange=()=>refresh('dshLocalOnly')
  row.append(pick,reload)
  options.append(field,help)
  box.append(row,note,options,detail)
  draw()
  return box
}

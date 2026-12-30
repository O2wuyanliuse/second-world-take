// Local disclosure and routing. The DSH panel asks for separate per-turn confirmation.
import { $, button, dismiss, el, modal, notice, dialogSession } from './ui.js'
import { discover,installedApi,detected } from './localAgents.js'
import { offlineTrial } from './assistantMenu.js'
import { openLab } from './assistantView.js'
import { openDsh } from './dshView.js'
import { openTools } from './toolView.js'
import { clients, modes, sessions, options, environment, instructions, versionLabel,
  noticeVersion, readSettings, writeSettings, settingsKey, routeNote } from './setup.js'

const topics = [
  ['资料范围','你选择交给助手的文字、图片和设定可能离开本机。发送前请核对范围和服务方规则。已有会话可能保留旧内容，SWT 无法替你清除。'],
  ['额度与费用','外部服务可能消耗消息次数、订阅额度或 API 余额。长文、多图和多轮通常用量更高。实际计费由服务方决定。'],
  ['能力差异','不同客户端和模型的中文、长文、识图和推理能力各有差异，可能遗漏或编造内容。请核对原文。'],
  ['作者决定','助手回复先作为候选，由你核对、修改或否决。你可以随时停止协作，已有内容仍可离线使用。']
]

function statusLine(text) {
  const line = el('div',text,'setupStatus')
  line.setAttribute('role','status')
  return line
}

export function assistantNotice(next) {
  const record=readSettings()
  if (record.acknowledged) return next()
  disclosure({record,next})
}

function disclosure(s,review = false) {
  const box = el('section','','setup noticeSheet')
  const route = offlineTrial()
    ? '默认使用本机模拟。实机协作可能联网和消耗额度。检测只核对程序入口，发送任务或开放同步目录前请先核对材料。'
    : 'DSH 工具协作会用新会话按授权读节点和关系、提交候选。一次任务可能多次调用模型并消耗额度。请先核对范围。'
  const intro = (s.record.changed ? '告知内容已更新。' : '') + route
  box.append(el('div',intro,'setupLead'))
  for (const [i,[name,text]] of topics.entries()) {
    const row = el('div','','noticeTopic')
    row.append(el('span','0'+(i+1)),el('b',name),el('p',text))
    box.append(row)
  }
  box.append(el('small','告知第 '+noticeVersion+' 版 · 确认只记录已读，不授予读写或发送权限。'))
  if (review) return modal('关于 SWT 与你的 AI 助手',[box],[button('返回接入设置',() => configure(s),'primary')])
  const label = el('label','','setupCheck')
  const check = el('input')
  check.type = 'checkbox'
  label.append(check,el('span','我已了解接入方式、资料范围、使用消耗和能力边界'))
  box.append(label)
  if (s.record.warning) box.append(statusLine(s.record.warning))
  const next = button('继续接入',() => {
    if (!check.checked) return
    try { writeSettings(null) }
    catch { s.warning = '无法记住已读状态，本次仍可预览说明。' }
    if (s.next) return s.next()
    if (s.tools) openTools(s.api,true)
    else if (s.direct) openDsh(s.api,s.node)
    else if (s.lab) openLab(s.api,s.node)
    else configure(s)
  },'primary')
  next.disabled = true
  check.onchange = () => { next.disabled = !check.checked }
  modal('关于 SWT 与你的 AI 助手',[box],[button('暂时自主创作',dismiss),next])
}

function choice(title,list,key,s,onChange) {
  const field = el('label',title)
  const select = el('select')
  select.setAttribute('aria-label',title)
  for (const [value,name] of Object.entries(list)) select.add(new Option(name,value))
  select.value = s.choice[key]
  select.onchange = () => {
    s.choice[key] = select.value
    if (key === 'client') s.version = null
    onChange()
  }
  field.append(select)
  return field
}

function hostStatus(s) {
  const row = el('div','','setupHost')
  const summary = el('div')
  summary.append(el('b','本机检查'),el('small','启动时只检查 SWT。点「检测本机助手」再检查程序入口。'))
  const details = statusLine('')
  const probe = button('重新检查',async () => {
    const owner = dialogSession()
    probe.disabled = true
    details.textContent = '正在检查本机程序…'
    try {
      const info = await s.api.rpc('setupInfo')
      if (!row.isConnected || owner !== dialogSession()) return
      s.info = info
      render()
    } catch {
      if (!row.isConnected || owner !== dialogSession()) return
      s.info = null
      render()
    } finally { probe.disabled = false }
  })
  function render() {
    details.textContent = s.info ? environment(s.info) + '\n' +
      (s.info.manual ? '已找到手动往返和讨论模块。' : '手动模块未找到，请检查解压目录。') :
      '未能核对本机版本。可重试或先预览通用说明。'
  }
  row.append(summary,probe,details)
  return {row,check:() => s.info ? render() : probe.click()}
}

function clientProbe(s) {
  const area = el('div','','setupVersion')
  const message = statusLine('')
  const select = button('选取客户端程序',async () => {
    const client = s.choice.client, owner = dialogSession()
    select.disabled = true
    try {
      const result = await s.api.rpc('clientVersion')
      if (client !== s.choice.client || owner !== dialogSession() || !result) return
      s.version = versionLabel(result.version)
      render()
    } catch {
      if (client === s.choice.client && owner === dialogSession())
        message.textContent = '版本读取失败，可重新选择或跳过。'
    } finally { select.disabled = false }
  })
  function render() {
    message.textContent = '文件版本 '+versionLabel(s.version)+' · 不运行，不保存路径'
  }
  area.append(select,message)
  return {area,render}
}

function forget(s) {
  const clear = button('清除并返回',() => {
    try { localStorage.removeItem(settingsKey) }
    catch { $('formError').textContent = '无法清除本机设置，请检查本机存储权限。'; return }
    dismiss()
    notice('已清除接入偏好和已读记录。下次将重新显示告知。')
  },'primary')
  modal('还原接入设置',[el('p','清除这台设备上的接入偏好和已读记录。各世界的模拟授权请在「本地演练」中单独撤销。不会改动世界、草稿或外部客户端。'),
    el('p','如果你已在其他工作台修改配置，请在那里停用新增连接、撤销权限，并按备份还原改动项。')],
    [button('取消',() => configure(s)),clear])
}

function offlineRoute(s,route,action) {
  const manual = s.choice.mode === 'manual'
  const title = manual ? '手动往返 · 自选 AI' : '离线模拟可选 · 真实任务需另行确认'
  const text = manual ? '先核对材料，再自行粘贴到其他工具。是否发送由你决定，外部费用另计。'
    : '工具协作可让助手生成卡片和事件。要沿用正在讨论的窗口，请从 AI 助手点「连接当前对话」。'
  route.replaceChildren(el('b',title),el('p',text))
  if (!s.api.current()) {
    action.textContent = '返回首页'
    action.onclick = dismiss
  } else if (manual) {
    action.textContent = '打开手动往返'
    action.onclick = () => {
      dismiss()
      $('roundtrip').click()
    }
  } else {
    const dsh=s.choice.client==='harness'&&s.choice.mode==='direct'&&detected('harness')?.executable
    action.textContent = dsh?'向 DeepSeek Harness 提问':'进入工具协作'
    action.onclick = () => dsh?openDsh(installedApi(s.api)):openTools(s.api,false,s.choice.client)
  }
}

function configure(s) {
  const box = el('section','','setup setupConfig')
  const host = hostStatus(s), probe = clientProbe(s)
  const grid = el('div','','setupGrid')
  const route = el('div','','setupRoute')
  const receipt = statusLine(s.warning || '')
  const update = () => {
    probe.render()
    receipt.textContent = s.warning || ''
    const manual = s.choice.mode === 'manual'
    const direct = s.choice.mode === 'direct'
    const harness = direct && s.choice.client==='harness'
    session.disabled = s.choice.client==='harness' && !manual
    session.value = session.disabled ? 'fresh' : s.choice.session
    if (offlineTrial()) return offlineRoute(s,route,previewButton)
    if (s.choice.mode==='tools' && s.choice.client==='harness') {
      route.replaceChildren(el('b','DSH 工具协作 · 新建专用会话'),
        el('p','选择节点后，DSH 可以查看获准的文字和关系，并交回一条候选。不会读取已有对话或直接改写设定。'))
      previewButton.textContent=s.api.current() ? '开始工具协作' : '返回首页'
      previewButton.onclick=()=>s.api.current() ? openTools(s.api,true) : dismiss()
      return
    }
    if (harness) {
      route.replaceChildren(el('b','已支持 · 跟随 DSH 选择'),
        el('p','在 DSH 选好模型，再点「问本地 Agent」。本机推理与画布会共用内存和显存，请先检查余量。大型推演可在允许外发时选用能力更强的云端模型。'))
      previewButton.textContent=s.api.current() ? '问本地 Agent' : '返回首页'
      previewButton.onclick=()=>s.api.current() ? openDsh(s.api) : dismiss()
      return
    }
    previewButton.onclick=()=>preview(s)
    route.replaceChildren(el('b',manual ? '已支持 · 手动往返' : direct ? '此工作台尚未直连' : '此工作台尚未接入工具协作'),
      el('p',routeNote(s.choice.mode)),el('small','外部工作台未连接。实际额度与费用由服务方决定。'))
    previewButton.textContent = direct ? '查看待联调说明' : manual ? '让我的 AI 帮我接入' : '查看工具接入条件'
    if (s.choice.session === 'existing') route.append(el('small','已有会话可能保留历史。SWT 不会读取它。'))
  }
  grid.append(choice('目标工作台',clients,'client',s,update),choice('希望使用的会话',sessions,'session',s,update))
  const client=grid.firstElementChild.querySelector('select')
  const scan=discover(s.api,client,()=>{s.choice.client=client.value;s.version=null;update()})
  const session = grid.lastElementChild.querySelector('select')
  const modeLabels = offlineTrial() ? {
    manual:modes.manual,
    tools:'工具协作 · 创作任务和工具调用',
    direct:'直接协作 · 需可用客户端'
  } : modes
  const mode = choice('希望使用的方式',modeLabels,'mode',s,update)
  const tools = el('div','','setupTools')
  tools.append(button('重看告知',() => disclosure(s,true)),button('还原设置',() => forget(s)),
    button('保存本机偏好',() => {
      try {
        writeSettings({...s.choice,session:session.value})
        s.warning = ''
        receipt.textContent = '已保存工作台、方式和会话类型。未授予权限。'
      } catch { receipt.textContent = '本机存储不可用，设置未保存。仍可预览说明。' }
    }))
  const previewButton = button('',() => preview(s),'primary')
  box.append(host.row,grid,scan,probe.area,mode,route,tools,receipt)
  if (offlineTrial()) probe.area.hidden = true
  if (s.api.current()) box.append(button('本地演练 · 配置授权与预算',() => openLab(s.api),'labLink'))
  else box.append(el('small','打开一个世界后，可在「AI 助手 → 离线演练」试用授权、预算和模拟回传。'))
  update()
  modal('助手接入',[box],[button('继续自主创作',dismiss),previewButton])
  $('fields').scrollTop=0
  host.check()
}

function preview(s) {
  const box = el('section','','setup setupPreview')
  const raw = el('textarea')
  raw.readOnly = true
  raw.setAttribute('aria-label','接入说明原文')
  raw.value = instructions(s.choice,s.info,s.version)
  raw.setSelectionRange(0,0)
  const state = statusLine('仅在你点击后复制。请自行核对并粘贴到选定工作台。')
  const copy = button('复制接入说明',async () => {
    const owner = dialogSession()
    copy.disabled = true
    try {
      await navigator.clipboard.writeText(raw.value)
      if (owner === dialogSession()) state.textContent = '已复制，尚未发送。请在自己的工作台粘贴，核对后再发送。'
    } catch {
      if (owner !== dialogSession() || !raw.isConnected) return
      raw.focus()
      raw.select()
      state.textContent = '未能自动复制。已选中说明，请按 Ctrl+C。'
    } finally { copy.disabled = false }
  },'primary')
  box.append(el('div','01 核对说明　 →　 02 手动粘贴　 →　 03 按项确认','setupLead'),
    el('small','不含世界内容、账号、凭据、绝对路径或会话标识。'),raw,state)
  const actions = [button('返回设置',() => configure(s))]
  if (s.api.current()) actions.push(button('改用手动往返',() => {
    dismiss()
    $('roundtrip').click()
  }))
  else actions.push(button('暂不接入',dismiss))
  modal('预览接入说明',[box],[...actions,copy])
  raw.scrollTop = 0
}

export function initAssistantSetup(api) {
  function enter(lab,node,direct=false,tools=false) {
    if (api.session.writing) return notice('请等待上一次保存。')
    const record = readSettings()
    const state = {api,record,lab,node,direct,tools,choice:options(record.preferred)}
    if (!record.acknowledged) return disclosure(state)
    if (tools) openTools(api,true)
    else if (direct) openDsh(api,node)
    else if (lab) openLab(api,node)
    else configure(state)
  }
  $('assistantSetup').onclick = () => enter(false)
  $('assistantLab').onclick = () => enter(true)
  $('toolLab').onclick = () => openTools(api)
  $('askDsh').onclick = () => {
    const pref=readSettings().preferred
    if(!offlineTrial()||!pref||pref.mode==='manual')return enter(false,null,true)
    if(pref.client==='harness'&&detected('harness')?.executable)return openDsh(installedApi(api))
    openTools(api,false,pref.client)
  }
  return (node,direct=false) => enter(!direct,node,direct)
}

// Direct DSH turns. Nothing is sent until the user confirms a host-built, single-use preview.
import { $, el, button, modal, dismiss, notice, dialogError, dialogSession } from './ui.js'
import { modelPicker, selectedModel, resources, routeText } from './agentModels.js'
import { readSettings } from './setup.js'

const watchers = new Map()
const current = s => s.api.current() === s.w
const target = s => s.w.graph.nodes.find(n => n.id===s.node)
const quit = () => button('返回画布',dismiss)
const oldReply=(s,r)=>!!r.review || r.revision!==s.w.revision
const preference=()=>readSettings().preferred?.client
const nav = (text,fn) => button(text,fn,'dshNav')

function rpc(s,action,data = {}) {
  return s.api.rpc('dsh',{id:s.w.id,revision:s.w.revision,dsh:{action,node:s.node,...data}})
}

function act(s,label,work,done,css) {
  const b = button(label,async () => {
    const owner = dialogSession()
    if (!current(s)) return dialogError(owner,Error('画布已变化，请重新打开核对。'))
    b.disabled = true
    $('formError').textContent = ''
    try {
      const result = await work()
      if (owner===dialogSession() && b.isConnected) done(result)
    } catch (e) { dialogError(owner,e) }
    finally { if (b.isConnected) b.disabled=false }
  },css)
  return b
}

function panel(s,title,parts,actions) {
  const box = el('section','','dshPanel')
  const strip = el('div','','dshStrip')
  strip.append(el('b',s.host?.simulated ? '离线测试' : 'DeepSeek Harness'),
    el('span',s.w.graph.name+' / '+target(s).title))
  box.append(strip,...parts)
  modal(title,[box],actions)
  return box
}

function choice(label,checked=false) {
  const field=el('label','','dshCheck')
  const input=el('input')
  input.type='checkbox'
  input.checked=checked
  field.append(input,el('span',label))
  return {field,input}
}

function inputBox(label,hint,value='',max=12000) {
  const input=el('textarea')
  input.placeholder=hint
  input.setAttribute('aria-label',label)
  input.maxLength=max
  input.value=value
  return input
}

function setup(s) {
  const choose=act(s,'选择 DSH 程序',()=>s.api.rpc('dshChoose'),info=>{
    s.host=info
    if (info.found) compose(s)
  },'primary')
  const fields=[el('b','没有找到 DeepSeek Harness'),
    el('p','请先打开 DSH，选择模型。已经装好？点下方按钮，选择安装目录里的 DeepSeek Harness.exe。'),
    el('small','只记住这台电脑上的程序位置。不要选择安装包，不需要填写密钥。')]
  const actions=[taskButton(s),quit(),choose]
  if (s.rows.length) actions.unshift(nav('查看本机记录',()=>history(s)))
  panel(s,'连接 DSH',fields,actions)
}

export function receiptText(r) {
  if (r.confirmed) return '助手已确认取消'
  if (r.state==='cancelled' && !r.submitted) return '发送前已停止'
  if (r.requested) return r.cancelSent ? '已申请取消，尚未收到确认' : '已在本机申请取消，未确认送达'
  if (r.state==='done') return '助手已完成'
  if (r.state==='failed') return '连接失败，问题未发出'
  if (r.state==='unknown') return '结果待核，未自动重试'
  if (r.submitted) return '已发出，未记录最终结果'
  if (r.state==='dispatching') return '发送结果未确认'
  return '上次正在准备，未记录发送'
}

function taskButton(s) {
  return act(s,'任务记录与草稿',()=>rpc(s,'tasks'),data=>taskPanel(s,data))
}

function taskPanel(s,data,tip='') {
  const fields=[el('small','只在本机保存问题文字，不附正文或历史。联网后也不会自动发送。')]
  const draft=inputBox('本机问题草稿','写下稍后再问的问题',s.question || data.draft || '')
  const save=act(s,'仅存问题',()=>{
    if (data.draft && data.draft!==draft.value && !window.confirm('用新问题替换这个节点原有的问题草稿？')) return null
    return rpc(s,'saveQuestion',{confirmed:true,question:draft.value})
  },next=>{if (next) taskPanel(s,next,'已保存在本机，尚未发送。')})
  fields.push(draft,save,el('small',tip,'taskTip'))
  if (data.draft) {
    fields.push(el('p','已存问题：'+data.draft.slice(0,120)))
    if (s.host?.found) fields.push(button('取回到提问框',()=>{
      if (s.question && s.question!==data.draft && !window.confirm('用已存问题替换提问框里的文字？')) return
      compose({...s,question:data.draft,body:false,prior:null,checked:null})
    }))
    fields.push(act(s,'删除已存问题',()=>window.confirm('删除这个节点已存的问题？') ?
      rpc(s,'deleteQuestion',{confirmed:true}) : null,next=>{if (next) taskPanel(s,next,'已删除已存问题。')}))
  }
  fields.push(el('b','最近任务 · '+data.jobs.length),el('small','仅显示本机最后收到的状态。取消不保证退费，断线后请先核对用量。'))
  for (const job of data.jobs) {
    const r=job.status
    const kind=job.kind==='tools' ? '工具协作' : '直接提问'
    const row=el('details','','taskRecord')
    row.append(el('summary',kind+' · '+receiptText(r)+' · '+new Date(job.updated).toLocaleString()),
      el('small','修订 '+job.revision+' · 状态 '+r.state+' · 结束原因 '+(r.stop || '未收到')+
        ' · 错误 '+(r.failure || '无')+' · 取消请求'+(r.cancelSent?'已发出':'未记录发出')))
    fields.push(row)
  }
  panel(s,'任务记录与草稿',fields,[quit(),button('返回问题',()=>compose(s))])
}

function compose(s) {
  if (!s.host?.found) return setup(s)
  const select=el('select')
  select.setAttribute('aria-label','提问节点')
  const names=new Set(), duplicates=new Set()
  for (const n of s.w.graph.nodes) {
    if (names.has(n.title)) duplicates.add(n.title)
    names.add(n.title)
  }
  for (const n of s.w.graph.nodes) {
    const suffix=duplicates.has(n.title) ? ' · '+n.id.slice(0,6) : ''
    select.add(new Option(n.title+' · '+n.kind+suffix,n.id))
  }
  select.value=s.node
  const nodeLabel=el('label','提问节点（当前版本）')
  nodeLabel.append(select)
  const q=inputBox('你的问题','例如，冬季航线停航后，还有什么办法给岚港送补给？',s.question)
  q.oninput=()=>{s.question=q.value}
  select.onchange=()=>{
    if (q.value.trim() && !window.confirm('切换节点会清空这次未发送的问题，继续吗？')) {
      select.value=s.node
      return
    }
    load({...s,node:select.value,prior:null,question:'',body:false})
  }
  const include=choice('附上这个节点的正文（'+target(s).body.length+' 字符）',!!s.body)
  include.input.disabled=!target(s).body
  include.input.onchange=()=>{s.body=include.input.checked}
  const info=el('div','','dshScope')
  info.append(el('b','本次只发节点标题和你的问题'),include.field)
  const update=()=>{info.firstChild.textContent='本次发送'+(s.body?'节点标题、正文和问题':'节点标题和问题')+(s.prior?'，另附所选问答':'')}
  include.input.addEventListener('change',update)
  if (s.prior) {
    const row=el('div','','dshPrior')
    row.append(el('span','附上这条问答和裁定 · '+s.prior.decision+'\n'+s.prior.question.slice(0,80)),
      button('移除',()=>{s.prior=null;compose(s)}))
    info.append(row)
  }
  update()
  const link=act(s,'更换程序',()=>s.api.rpc('dshChoose'),host=>{s.host=host;s.override='';s.prior=null;compose(s)})
  const status=el('div','','dshDevice')
  status.append(el('small',s.host.simulated?'测试环境，不联网':'已找到 DSH '+s.host.version+' · 默认跟随新会话选择'),link)
  const actions=[nav('本机记录（'+s.rows.length+'）',()=>history(s)),taskButton(s),quit()]
  const prepare=act(s,'预览发送内容',()=>rpc(s,'preview',{
    question:q.value,body:include.input.checked,prior:s.prior?.id,rechecked:!!s.prior && s.checked===s.prior.id,
    modelKey:selectedModel(s)?.key,follow:!s.override
  }),data=>preview(s,data),'primary')
  actions.push(prepare)
  const fields=[status,modelPicker(s,prepare,()=>compose(s)),nodeLabel,q,info,
    el('small','确认后才会发送。默认不带图片、附件或其他聊天。若模型不可用，会停止并保留问题。')]
  const other=s.w.graph.nodes.find(n=>n.id===s.other)
  if (other) fields.unshift(button('查看「'+other.title+'」的提问进度',()=>load({...s,node:other.id,prior:null,question:'',body:false})))
  panel(s,s.prior?'继续追问':'问本地 Agent',fields,actions)
  q.focus({preventScroll:true})
}

function preview(s,data) {
  const raw=el('pre',data.text,'dshText')
  raw.tabIndex=0
  const summary=el('b',data.chars+' 字符 · 1 次提问 · 不含图片')
  const warn=choice('已核对这次较长的内容和可能的用量')
  const local=data.route.place==='loopback'
  const machine=choice('我已核对服务去向，确认内存和显存足够同时运行模型与画布')
  const items=[el('b',data.route.label+' · '+routeText(data.route),'modelPreview'),summary,raw]
  if (local) {
    items.push(resources(data.memory),el('small','请确认此本机服务确实在本机推理，不会转发到外部。'),machine.field)
  } else items.push(el('small',data.simulated?'使用测试替身，不会联网。':'本次会将预览内容交给云端模型，可能使用账号额度。DSH 会加入系统说明，实际用量由服务方计算。'))
  const send=act(s,'确认发送给本地 Agent',async ()=>{
    const owner=dialogSession()
    const task=await rpc(s,'start',{ticket:data.ticket,confirmed:true,large:warn.input.checked,resources:machine.input.checked})
    watch(s,task.ticket,owner)
  },()=>{},'primary')
  const actions=[button('返回修改',()=>compose(s))]
  if (data.blocked) items.push(el('p','超过 '+data.limit+' 字符上限，请缩短提问或移除附带内容。','dshWarn'))
  else {
    if (data.large) items.push(warn.field)
    const check=()=>{send.disabled=(local&&!machine.input.checked)||(data.large&&!warn.input.checked)}
    warn.input.onchange=machine.input.onchange=check
    check()
    actions.push(send)
  }
  panel(s,'确认发给本地 Agent 的内容',items,actions)
}

const statuses={starting:'正在打开 DSH…',initializing:'正在连接…',creating:'正在新建会话…',
  configuring:'正在核对所选模型…',ready:'正在核对发送内容…',running:'已发送，正在等待回复…',cancelling:'正在申请取消…'}

function watch(s,ticket,owner=dialogSession()) {
  const marker=Symbol()
  const initial=preference()
  const message=el('div','正在连接…','dshAnswer')
  message.setAttribute('role','status')
  const cancel=act(s,'取消任务',()=>rpc(s,'cancel',{ticket}),item=>{
    if (!statuses[item.state]) finish(item)
    else message.textContent='已申请取消，等待助手确认…'
  },'danger')
  let box
  if (current(s) && owner && dialogSession()===owner && target(s)) {
    const actions=[cancel,quit()]
    const refuse=act(s,'拒收本轮回复',async()=>{
      if (!window.confirm('拒收后不保存本次回答。已产生的用量可能仍会计费。确认拒收吗？')) return false
      return rpc(s,'decline',{ticket,confirmed:true})
    },ok=>{if (ok) {watchers.delete(s.w.id);dismiss();notice('已拒收本轮回复。')}})
    actions.unshift(refuse)
    if (s.rows.length) actions.unshift(nav('本机记录',()=>history(s)))
    box=panel(s,'等待本地 Agent 回复',[message,el('small','可以回到画布。取消不保证退费，关闭 SWT 后可在原节点查看最后记录的状态。')],actions)
  }
  const key=s.w.id
  watchers.set(key,marker)
  function finish(item) {
    if (watchers.get(key)!==marker) return
    watchers.delete(key)
    if (!box?.isConnected || !current(s) || !dialogSession()) {
      if (s.api.current()?.id===key) notice(item.state==='done'?'本地 Agent 已回复，点原节点的「问本地 Agent」查看本机记录。':'本地 Agent 任务结束，请查看本机记录。')
      return
    }
    if (item.state==='done' && item.deferred) {
      panel(s,'旧回复已留在原节点',[el('p','提问期间上下文有变化，请先核对本机记录。未自动存入候选。')],
        [quit(),button('查看本机记录',()=>load({...s,prior:null,question:'',body:false},ticket))])
    }
    else if (item.state==='done') load({...s,question:'',prior:null,body:false},ticket)
    else stopped(s,item)
  }
  async function poll() {
    if (watchers.get(key)!==marker) return
    try {
      const item=await rpc(s,'status',{ticket,background:s.api.current()?.id!==key || initial!==preference()})
      if (watchers.get(key)!==marker || item.ticket!==ticket || item.node!==s.node) return
      if (!statuses[item.state]) return finish(item)
      if (item.receipt?.requested) cancel.disabled=true
      message.textContent=item.receipt?.requested ? receiptText(item.receipt) : item.answer || statuses[item.state]
      setTimeout(poll,240)
    } catch (e) {
      if (watchers.get(key)!==marker) return
      watchers.delete(key)
      if (box?.isConnected) {
        message.textContent=e.message
        $('buttons').replaceChildren(quit())
      }
    }
  }
  poll()
}

function pendingNote(failure) {
  if (failure==='scope') return '原节点已移除或助手的访问范围已变化。只留状态，未保存回复。'
  if (failure==='unmatched') return '回复不完整，或混入了其他轮次。只保留待核状态，未生成候选。'
  if (failure==='timeout') return '等待超时，暂时无法确认助手是否完成。'
  return '未能确认这次提问的结果。请先在 DSH 核对任务和用量。'
}

function stopped(s,item) {
  const tips={login:'请在 DSH 中检查此模型的登录或服务设置。',model:'DSH 没有确认所选模型，未切换到其他模型。请在 DSH 选好后刷新。',
    timeout:'等待时间过长。请先检查网络和账号状态。',
    network:'请检查网络，再到 DSH 确认账号可用。',connection:'请确认 DSH 安装完整、账号已登录。'}
  const state=item.receipt?.requested || item.state==='cancelled' ? receiptText(item.receipt) :
    item.state==='failed'?'未能连接，没有发出问题':'无法确认任务结果'
  const note=item.state==='unknown' ? '待核 · '+pendingNote(item.failure) :
    tips[item.failure] || (item.state==='cancelled'?'已停止本次请求。':'请先在 DSH 核对使用情况。')
  panel(s,state,[el('p',note),
    el('small','取消不保证退费。SWT 不自动重发或更换模型。')],[taskButton(s),quit(),button('返回问题',()=>compose(s),'primary')])
}

function history(s) {
  const list=el('div','','dshList')
  for (const r of s.rows) {
    const b=button('',()=>answer(s,r))
    const label=r.decision==='待审核' && oldReply(s,r) ? '旧回复 · 需核对' : r.decision
    b.append(el('span',r.question),el('small',label+' · 修订 '+r.revision))
    list.append(b)
  }
  if (!s.rows.length) list.append(el('p','这个节点还没有问答。'))
  const actions=[button('返回问题',()=>compose(s),'primary')]
  if (s.rows.length) actions.unshift(button('清空记录',()=>{
    const erase=act(s,'确认清空',()=>rpc(s,'clear',{confirmed:true}),()=>{
      s.rows=[]; s.prior=null; compose(s)
    },'danger')
    panel(s,'清空本节点的全部问答',[el('p','将删除本节点的问答、否决和任务记录。已存问题草稿和已转入「AI 往返」的候选保留。此操作无法撤销。')],
      [button('取消',()=>history(s)),erase])
  },'danger'))
  panel(s,'本机记录',[el('small','显示最近 30 条。问答只保存在本机，不进入世界备份。'),list],actions)
}

function answer(s,r) {
  if (r.decision==='已否决' && !r.answer) {
    panel(s,'已拒收本轮回复',[el('p',r.reason)],[nav('本机记录',()=>history(s)),quit()])
    return
  }
  if (r.decision==='待核') {
    panel(s,'提问结果待核',[el('p',pendingNote(r.failure)),el('small','未保存回复正文，SWT 不会自动重发。')],
      [nav('本机记录',()=>history(s)),quit()])
    return
  }
  const text=el('div','','dshAnswer')
  // Render light emphasis as text nodes only. The raw reply stays intact for follow-ups.
  for (const [index,part] of r.answer.split(/\*\*([^*\n]{1,140})\*\*/g).entries())
    text.append(index%2 ? el('strong',part) : document.createTextNode(part))
  text.tabIndex=0
  const fields=[el('small','你的问题'),el('b',r.question),el('small',(r.model || '本地 Agent 候选')+' · '+r.decision),text]
  if (oldReply(s,r)) fields.push(el('small',(r.review || '提问后画布已修改。')+'请核对后使用。','dshWarn'))
  if (r.reason) fields.push(el('p','否决理由：'+r.reason))
  const actions=[nav('本机记录',()=>history(s))]
  if (r.decision==='待审核') {
    actions.push(button('否决',()=>reject(s,r),'danger'),button('存入待审候选',()=>keep(s,r)))
  } else if (r.decision==='已转入候选' && s.w.graph.candidates.some(c=>c.id===r.id)) {
    actions.push(button('查看待审候选',()=>s.api.reviewCandidate(s.w.id,r.id,false)))
  } else actions.push(button('新问题',()=>{s.prior=null;compose(s)}))
  const follow=button('继续追问',()=>{
    s.checked=r.id
    s.prior=r
    s.body=false
    compose(s)
  },'primary')
  if (r.modelKey && r.modelKey===selectedModel(s)?.key) {
    if (oldReply(s,r)) {
      const check=choice('我已核对旧回复，允许带入追问')
      fields.push(check.field)
      follow.disabled=true
      check.input.onchange=()=>{follow.disabled=!check.input.checked}
    }
    actions.push(follow)
    fields.push(el('small','追问会带上这一问一答和你的裁定，可在发送前移除。原节点不会自动改变。'))
  } else fields.push(el('small','无法确认当前模型和原模型一致。旧问答只供本机查看和审核。'))
  panel(s,'本地 Agent 的建议',fields,actions)
}

function reject(s,r) {
  const note=inputBox('否决理由','选填，例如：港口已经封冻，请换个方向。','',1000)
  const save=act(s,'确认否决',()=>rpc(s,'reject',{ticket:r.id,confirmed:true,reason:note.value}),
    updated=>{Object.assign(r,updated);answer(s,r)},'danger')
  panel(s,'否决这条建议',[el('p','只在本机标为已否决。你之后选择追问并确认发送，本地 Agent 才会看到这一决定。'),note],
    [button('返回',()=>answer(s,r)),save])
}

function keep(s,r) {
  const old=oldReply(s,r)
  const review=choice('我已按当前画布核对这条旧建议')
  const fields=[el('p','存入后会直接打开这条候选，方便你修改文字、选择写入节点。候选随世界备份保存。')]
  const raw=inputBox('候选原文','',r.answer,20000)
  raw.readOnly=true
  raw.setSelectionRange(0,0)
  fields.push(raw)
  if (r.answer.length>1000) fields.push(el('small','回复较长，请在原文中选取最多 1000 个字符。'))
  if (old) fields.push(review.field)
  const save=act(s,'确认存入',()=>s.api.session.commit(null,'keepDsh',{},{
    dsh:{node:s.node,ticket:r.id,confirmed:true,rechecked:review.input.checked,
      excerpt:r.answer.length>1000 ? raw.value.slice(raw.selectionStart,raw.selectionEnd) : ''}
  }),owned=>{
    if (owned) s.api.reviewCandidate(s.w.id,r.id,true)
  },'primary')
  if (old) {save.disabled=true;review.input.onchange=()=>{save.disabled=!review.input.checked}}
  panel(s,'存入待审候选',fields,[button('返回',()=>answer(s,r)),save])
}

async function load(s,replyId) {
  const owner=dialogSession()
  try {
    const data=await rpc(s,'history')
    if (owner!==dialogSession() || !current(s)) return
    s.rows=data.rows
    s.other=data.other
    if (data.active) {
      if (data.active.node!==s.node) throw Error('提问节点已变化，请重新核对。')
      return watch(s,data.active.id)
    }
    const row=s.rows.find(r=>r.id===replyId)
    if (row) answer(s,row)
    else compose(s)
  } catch(e) { dialogError(owner,e) }
}

export async function openDsh(api,node) {
  const w=api.current()
  if (!w?.graph.nodes.length) return notice('请先打开一个世界，创建或选择一个节点。')
  const selected=w.graph.nodes.find(n=>n.id===(node || w.view.selected)) || w.graph.nodes[0]
  const s={api,w,node:selected.id,question:'',body:false,prior:null}
  const wait=el('p','正在本机查找 DeepSeek Harness…')
  modal('问本地 Agent',[wait],[button('取消',dismiss)])
  const owner=dialogSession()
  try {
    s.host=await api.rpc('dshDetect')
    if (owner===dialogSession() && current(s)) await load(s)
  } catch(e) {dialogError(owner,e)}
}

// The UI selects IDs and renders the host's exact preview. Only the host constructs an ACP prompt.
import { $, button, el, modal, dismiss, dialogSession, dialogError, notice } from './ui.js'

const clients = {'lab-a':'模拟助手 A','lab-b':'模拟助手 B'}
const active = s => s.api.current() === s.w
const phases = {starting:'准备独立工作区',initializing:'核对协议',creating:'新建专用会话',
  ready:'复核授权',running:'正在接收回复',cancelling:'已申请取消，等待确认',cancelled:'已取消',
  unknown:'结果未知，未自动重发',failed:'连接失败，未发送提问',done:'回复已到达'}
const final = state => ['done','failed','cancelled','unknown'].includes(state)
const watching = new Map()

function request(s,action,extra = {}) {
  const {id,revision} = s.w
  return s.api.rpc('assistant',{id,revision,assist:{action,kind:'nodeText',client:s.p?.client,
    stamp:s.p?.stamp,ticket:s.ticket,...extra}})
}

function action(s,label,work,done,css) {
  const b = button(label,async () => {
    const owner = dialogSession()
    if (!active(s)) return dialogError(owner,Error('当前世界已变化，请重新打开。'))
    b.disabled = true
    try {
      const result = await work()
      if (owner === dialogSession()) done(result)
    } catch (e) { dialogError(owner,e) }
    finally { if (b.isConnected) b.disabled = false }
  },css)
  return b
}

function control(label,value,items) {
  const field = el('label',label)
  const input = el(items ? 'select' : 'input')
  input.setAttribute('aria-label',label)
  if (items) for (const [k,v] of Object.entries(items)) input.add(new Option(v,k))
  input.value = value
  field.append(input)
  return {field,input}
}

function check(label,checked) {
  const field = el('label','','setupCheck')
  const input = el('input')
  input.type = 'checkbox'
  input.checked = checked
  field.append(input,el('span',label))
  return {field,input}
}

function sheet(s,heading,fields,actions) {
  const box = el('section','','setup lab')
  const banner = el('div','','labBanner')
  banner.append(el('b','仅本地模拟'),el('span',s.w.graph.name+' · 修订 '+s.w.revision),el('small','不联网 · 不扣费'))
  box.append(banner,...fields)
  modal(heading,[box],actions)
  return box
}

function revoke(s,back) {
  const remove = action(s,'确认撤销',() => request(s,'revoke'),() => {
    watching.delete(s.w.id)
    dismiss()
    notice('已撤销此世界的模拟授权，未保存的模拟回复已清除。')
  },'primary')
  sheet(s,'撤销授权',[el('p','停止此世界的本地演练，删除授权和未保存的回复。已保存的候选和其他世界保持不变。')],
    [button('取消',back),remove])
}

function scopePicker(s,p) {
  const nodes = s.w.graph.nodes
  const scope = control('允许检索',p?.scope || 'selected',{selected:'仅指定节点',world:'当前世界（含以后新增的节点）'})
  const list = el('div','','labNodes')
  const info = el('small')
  const selected = new Set([s.node,s.w.view.selected,...s.w.view.others])
  const include = new Set(p?.allowed || nodes.filter(n=>selected.has(n.id)).map(n=>n.id))
  const exclude = new Set(p?.excluded || [])
  const render = () => {
    const all = scope.input.value === 'world'
    info.textContent = all ? '勾选要排除的节点。排除优先，未勾选的节点允许本地检索。' : '勾选允许读取的节点。未勾选的节点不会交给模拟助手。'
    list.replaceChildren(...nodes.map(n => {
      const set = all ? exclude : include
      const row = check(n.title,set.has(n.id))
      row.input.onchange = () => row.input.checked ? set.add(n.id) : set.delete(n.id)
      row.field.title = n.kind+' · '+n.id.slice(0,8)
      row.field.append(el('small',row.field.title))
      return row.field
    }))
  }
  scope.input.onchange = render
  render()
  return {fields:[scope.field,info,list],read:() => ({scope:scope.input.value,
    allowed:scope.input.value==='world' ? [] : nodes.filter(n=>include.has(n.id)).map(n=>n.id),
    excluded:scope.input.value==='world' ? nodes.filter(n=>exclude.has(n.id)).map(n=>n.id) : []})}
}

function policy(s) {
  const p=s.p
  const client = control('练习工作台',s.draft?.client || p?.client || 'lab-a',clients)
  const form = el('div','','labGrant')
  const save = button('核对授权',() => reviewGrant(s,read()),'primary')
  const back = p ? button('返回',() => compose(s)) : button('取消',dismiss)
  const actions = [back,save]
  if (p) actions.unshift(button('撤销授权',() => revoke(s,() => policy(s)),'danger'))
  let read
  const render = () => {
    const same = client.input.value === s.draft?.client ? s.draft : client.input.value === p?.client ? p : null
    const name = control('方案名称',same?.name || '节点练习')
    name.input.maxLength = 60
    const scope = scopePicker(s,same)
    const body = check('允许同时读取正文（默认仅标题）',!!same?.body)
    const hint = check('显示模型建议',same?.suggest ?? true)
    const warn = control('提醒值（字符）',same?.warn || 4000)
    const limit = control('单次预算（字符）',same?.limit || 16000)
    for (const f of [warn,limit]) Object.assign(f.input,{type:'number',min:1,max:48000,step:1})
    const budgets = el('div','','setupGrid')
    budgets.append(warn.field,limit.field)
    form.replaceChildren(name.field,...scope.fields,body.field,budgets,hint.field,
      el('small','仅限当前世界，每次任务另选材料。禁止读取私聊、附件、其他世界或回收站。切换工作台需重新确认。'))
    read = () => ({name:name.input.value.trim(),client:client.input.value,...scope.read(),body:body.input.checked,
      suggest:hint.input.checked,warn:Number(warn.input.value),limit:Number(limit.input.value)})
  }
  client.input.onchange = render
  render()
  sheet(s,'授权与预算',[client.field,form],actions)
}

function reviewGrant(s,p) {
  const {warn,limit} = p
  if (!p.name || !Number.isInteger(warn) || !Number.isInteger(limit) || warn<1 || warn>limit || limit>48000) {
    $('formError').textContent='请填写名称及整数预算，提醒值不能高于预算，最多 48000 字符。'
    return
  }
  const ids = new Set(p.scope==='world' ? p.excluded : p.allowed)
  const world = p.scope==='world'
  if (world ? ids.size===s.w.graph.nodes.length : !ids.size) {
    $('formError').textContent='至少需要一个允许读取的节点。'
    return
  }
  const names=s.w.graph.nodes.filter(n=>ids.has(n.id)).map(n=>n.title+'（'+n.id.slice(0,8)+'）')
  const summary = el('div','','labSummary')
  summary.append(el('b',clients[p.client]+' · '+p.name),el('p',world ? '本世界全部节点及新增节点，排除以下条目' : '仅允许以下节点'),
    el('div',names.join('、') || '未设置排除项','labNames'),
    el('p',(p.body ? '标题及正文' : '仅标题')+' · '+warn+' 字符提醒 · '+limit+' 字符上限'))
  const save=action(s,'确认并保存',()=>request(s,'grant',{client:p.client,policy:p,confirmed:true}),saved=>{
    s.p=saved
    s.draft=null
    s.ids=null
    s.question=''
    compose(s)
  },'primary')
  sheet(s,'核对授权',[summary,el('small','本机每个世界保留一个生效方案，保存会替换原授权。不会给真实工作台授权，也不会发起任务。')],
    [button('返回修改',() => policy({...s,p:s.p,draft:p})),save])
}

function compose(s) {
  const p=s.p
  const permitted = s.w.graph.nodes.filter(n=>(p.scope==='world'||p.allowed.includes(n.id))&&!p.excluded.includes(n.id))
  const anchor = s.ids?.[0] || s.node || s.w.view.selected
  const selected = permitted.find(n=>n.id===anchor)
  const origin = control('发起节点',selected?.id || '',{'':'请选择发起节点',...Object.fromEntries(
    permitted.map(n=>[n.id,n.title+' · '+n.id.slice(0,8)]))})
  const purpose = control('任务类型',s.purpose || 'organize',{organize:'整理材料',reason:'推演与核对'})
  const row=el('div','','setupGrid')
  row.append(origin.field,purpose.field)
  const text=el('textarea')
  text.placeholder='想核对什么？例如，冬季航线停航会影响谁？'
  text.setAttribute('aria-label','演练问题')
  text.maxLength=12000
  text.value=s.question || ''
  const ids=new Set((s.ids || []).slice(1))
  const extra=materials(s,origin.input,ids)
  const info=el('small',clients[p.client]+' · '+p.name+' · '+(p.body?'标题与正文':'仅标题')+' · 使用节点的当前同步版本')
  const prepare=action(s,'预览发送内容',async () => {
    if (!origin.input.value) throw Error('请先选择已授权的发起节点。')
    s.ids=[origin.input.value,...[...ids].filter(k=>k!==origin.input.value)]
    s.question=text.value
    s.purpose=purpose.input.value
    return request(s,'preview',{node:s.ids[0],ids:s.ids,question:s.question,purpose:s.purpose})
  },data=>review(s,data),'primary')
  sheet(s,'本地协作演练',[info,row,extra,text,el('small','只演示传输与回传，回复由固定规则生成。退出软件前请处理要保留的回复。')],
    [button('授权与预算',()=>policy(s),'labLeft'),button('取消',dismiss),prepare])
}

function materials(s,origin,ids) {
  const details=el('details','','labExtras')
  const summary=el('summary')
  const search=control('在授权范围内检索','')
  const list=el('div','','labNodes')
  const count=()=>{ summary.textContent='追加材料 · 已选 '+ids.size+' 个（最多 11 个）' }
  let seq=0
  const load=async () => {
    const current=++seq
    try {
      const rows=await request(s,'search',{query:search.input.value})
      if (current!==seq || !details.isConnected) return
      list.replaceChildren()
      for (const n of rows.filter(n=>n.id!==origin.value)) {
        const row=check(n.title+' · '+n.id.slice(0,8),ids.has(n.id))
        row.input.onchange=()=>{
          if (row.input.checked && ids.size>=11) {row.input.checked=false; return notice('最多追加 11 个节点。')}
          if (row.input.checked) ids.add(n.id)
          else ids.delete(n.id)
          count()
        }
        list.append(row.field)
      }
      if (!list.childElementCount) list.append(el('small','没有其他匹配的授权节点。'))
    } catch(e) { if (details.isConnected) list.textContent=e.message }
  }
  origin.onchange=()=>{ids.delete(origin.value); count(); if (details.open) load()}
  search.input.oninput=load
  details.ontoggle=()=>{if (details.open) load()}
  details.append(summary,search.field,list)
  count()
  return details
}

// Render the exact host response as text. No lookup in the world can add unapproved details.
function materialPreview(data,text) {
  const {question,materials,task,instruction} = JSON.parse(data.text)
  const included = materials.filter(m => m.body !== null).length
  const scope = included ? included+' 张卡片包含正文' : '仅卡片名称，不含正文'
  const summary = el('div','','labNames')
  summary.tabIndex = 0
  summary.append(el('b',task+' · '+scope),el('div','提问　'+question))
  for (const item of materials) {
    summary.append(el('div','卡片　'+item.title))
    if (item.body !== null) summary.append(el('div','正文　'+(item.body || '（空）')))
  }
  const details = el('details','','labExtras')
  details.append(el('summary','查看完整请求原文'),text)
  return [summary,el('small','附带说明　'+instruction),details]
}

function review(s,data) {
  s.ticket=data.ticket
  const text=el('textarea')
  text.readOnly=true
  text.setAttribute('aria-label','模拟发送原文')
  text.value=data.text
  text.setSelectionRange(0,0)
  const size=el('b',clients[data.client]+' · '+data.ids.length+' 张卡片 · '+data.chars+' 字符 · '+data.pictures+' 张图片 · '+data.requests+' 次请求')
  const fields=[size,...materialPreview(data,text)]
  if (data.suggestion) fields.push(el('small',data.suggestion+' 模型由你决定，不自动切换。','labSuggestion'))
  const accept=check('我已核对本次较大的用量，仍要演练',false)
  const send=action(s,'确认并演练',()=>request(s,'start',{confirmed:true,acceptLarge:accept.input.checked}),
    result=>monitor(s,result),'primary')
  if (data.blocked) fields.push(el('div','超过单次预算 '+data.limit+' 字符，已拦截。请精简或分批。','labWarn'))
  else if (data.large) {
    fields.push(el('div','本次达到 '+data.warn+' 字符提醒值，请核对后继续。','labWarn'),accept.field)
    send.disabled=true
    accept.input.onchange=()=>{ send.disabled=!accept.input.checked }
  }
  const actions=[button('取消',dismiss),button('返回精简',()=>compose(s))]
  if (!data.blocked) actions.push(send)
  sheet(s,'核对发送范围',fields,actions)
}

function monitor(s,first) {
  const title=el('b','')
  const answer=el('div','','labAnswer')
  const info=el('small','回复只在本次运行中保留。修改世界或撤销授权后，旧任务不能写回。')
  const cancel=action(s,'取消任务',()=>request(s,'cancel'),paint,'danger')
  const later=button('回到画布',dismiss)
  const remove=button('撤销授权',()=>revoke(s,()=>monitor(s)),'labLeft')
  const box=sheet(s,'模拟任务',[title,answer,info],[remove,cancel,later])
  const discard=action(s,'放弃回复',()=>request(s,'discard'),dismiss)
  const keep=action(s,'存入待审候选',()=>s.api.session.commit(null,'keepCandidate',{},{
    assist:{action:'keep',kind:'nodeText',client:s.p.client,stamp:s.p.stamp,ticket:s.ticket,confirmed:true}
  }),owned=>{
    if (!owned) return
    dismiss()
    notice('已存入「AI 助手 → 手动往返与待审候选」，原卡片保持不变。')
  },'primary')
  const again=action(s,'返回演练',()=>request(s,'discard'),()=>{s.ticket=null; compose(s)},'primary')
  function paint(item) {
    if (!box.isConnected || item.ticket!==s.ticket || item.revision!==s.w.revision || item.client!==s.p.client) return
    title.textContent='「'+item.title+'」 · '+phases[item.state]
    answer.textContent=item.answer || (final(item.state)?phases[item.state]:'等待本地模拟助手…')
    if (item.state==='done') $('buttons').replaceChildren(remove,discard,later,keep)
    else if (final(item.state)) $('buttons').replaceChildren(remove,later,again)
    else cancel.disabled=item.state==='cancelling'
  }
  const key=s.w.id
  const marker=Symbol()
  watching.set(key,marker)
  async function poll(item) {
    if (watching.get(key)!==marker) return
    if (item) paint(item)
    if (item && final(item.state)) {
      watching.delete(key)
      if (!box.isConnected && active(s)) notice('模拟任务 · '+phases[item.state]+'。点「本地演练」查看。')
      return
    }
    try {
      const next=await request(s,'status')
      setTimeout(()=>poll(next),160)
    } catch (e) {
      if (box.isConnected) {
        answer.textContent=e.message
        $('buttons').replaceChildren(later)
      }
      watching.delete(key)
    }
  }
  poll(first)
}

export async function openLab(api,node) {
  const w=api.current()
  if (!w) return notice('请先打开一个世界。')
  const s={api,w,node}
  const owner=dialogSession()
  try {
    const state=await request(s,'settings')
    if (!active(s) || owner!==dialogSession()) return
    s.p=state.policy
    if (!s.p && !w.graph.nodes.length) return notice('请先在世界中创建一个节点。')
    s.ticket=state.ticket
    if (state.ticket) return monitor(s)
    if (s.p) compose(s)
    else policy(s)
  } catch (e) { dialogError(owner,e) }
}

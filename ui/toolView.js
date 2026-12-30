// Both the offline exercise and the temporary DSH session require an explicit scope.
import { $, button, el, modal, dismiss, dialogError, dialogSession, notice } from './ui.js'
import { periodText } from './contextPack.js'
import { modelPicker, selectedModel, routeText, resources } from './agentModels.js'
import {clients,readSettings,writeSettings} from './setup.js'
import {detected,discover,installedApi} from './localAgents.js'
import {collaborate} from './collaboration.js'
import {assistantNotice} from './setupView.js'
import { receiptText } from './dshView.js'

const active=s=>s.api.current()===s.w && s.box.isConnected && $('dialog').open
const payload=(s,data)=>({client:s.real?'dsh-tools':'lab-a',stamp:s.stamp,...data})
const call=(s,op,data={})=>s.api.rpc(op,{id:s.w.id,revision:s.w.revision,tool:payload(s,data)})

function end(s) {
  if (!s.stamp) return
  call(s,'toolEnd').catch(()=>notice('授权结束未收到回执，五分钟后自动失效。'))
  s.stamp=null
}

function panel(s,title,parts,actions) {
  s.box=el('section','','setup toolPanel')
  s.box.append(el('div',(s.real?'DSH 工具协作 · 新会话 · ':s.client==='lab'?'本地模拟 · 不联网 · ':'本轮未发送 · ')+s.w.graph.name,'toolBanner'),...parts)
  modal(title,[s.box],actions)
}

function action(s,title,work,done) {
  const b=button(title,async()=>{
    const owner=dialogSession()
    if (!active(s)) return dialogError(owner,Error('世界已变化，请重新打开。'))
    b.disabled=true
    $('formError').textContent=''
    try {
      const result=await work()
      if (owner===dialogSession() && b.isConnected) done(result)
      else end(s)
    } catch(e) { dialogError(owner,e) }
    finally { if (b.isConnected) b.disabled=false }
  },'primary')
  return b
}

function choices(s,body,next,buttons) {
  const picker=el('select')
  picker.setAttribute('aria-label','本次助手')
  picker.add(new Option('离线演练 · 不调用模型','lab'))
  for(const [id,name] of Object.entries(clients))picker.add(new Option(name,id))
  picker.value=s.client
  const label=el('label','本次助手')
  label.append(picker)
  const real=button('使用 DSH 工具调用',()=>assistantNotice(()=>openTools(installedApi(s.api),true)))
  const remember=button('记住选择',()=>{
    const record=readSettings()
    const apply=()=>{
      try{
        writeSettings(s.client==='lab'?null:{client:s.client,mode:'tools',session:'fresh'})
        notice('已记住本机选择，不包含本轮授权。')
      }catch{notice('本机无法保存偏好。')}
      scope(s)
    }
    if(record.acknowledged)apply()
    else assistantNotice(apply)
  })
  const update=()=>{
    if(s.client!==picker.value)s.body=body.checked=false
    s.client=picker.value
    real.hidden=s.client!=='harness'||!detected('harness')?.executable||!s.w.graph.nodes.length
    next.textContent=s.client==='lab'?'继续':'下一步 · 写任务'
    const banner=s.box?.querySelector('.toolBanner')
    if(banner)banner.textContent=(s.client==='lab'?'本地模拟 · 不联网 · ':'本轮未发送 · ')+s.w.graph.name
  }
  const area=discover(s.api,picker,update)
  picker.addEventListener('change',update)
  area.querySelector('.agentActions').append(remember)
  const row=el('div','','agentPicker')
  row.append(label,area)
  buttons.unshift(real)
  update()
  return row
}

function scope(s) {
  end(s)
  const nodes=el('div','','toolNodes')
  s.w.graph.nodes.forEach((n,i)=>{
    const label=el('label'), input=el('input')
    input.type='checkbox'
    input.checked=s.selected.has(n.id)
    input.onchange=()=>input.checked?s.selected.add(n.id):s.selected.delete(n.id)
    label.append(input,el('span',n.title+' · '+n.kind+' #'+(i+1)))
    nodes.append(label)
  })
  const body=el('input'), include=el('label','','dshCheck')
  body.type='checkbox'
  body.checked=s.body
  body.onchange=()=>{s.body=body.checked}
  include.append(body,el('span','允许读取所选节点的正文'))
  const next=action(s,'继续',async()=>{
    if(!s.real&&s.client!=='lab'){
      if(s.selected.size>12)throw Error('一次最多选择 12 张卡片。')
      assistantNotice(()=>collaborate(s.api,s.w,s.client,s.selected,s.body,()=>scope(s),s.draft)
        .catch(e=>dialogError(dialogSession(),e)))
      return null
    }
    const data=await call(s,'toolPreview',{ids:[...s.selected],body:s.body})
    s.stamp=data.stamp
    return data
  },data=>{if(data)preview(s,data)})
  const buttons=[button('取消',dismiss),next]
  const pick=s.real?[]:[choices(s,body,next,buttons)]
  const hint=el('p',s.w.graph.nodes.length?'最多选 12 张卡片。只带出卡名、类型和彼此之间的关系。':'还没有卡片。选择助手即可从零开始创作。')
  nodes.hidden=include.hidden=!s.w.graph.nodes.length
  panel(s,'授权工具范围',[...pick,hint,nodes,include,el('small','只限本轮。更换助手会取消正文授权。离线演练与 DSH 工具调用需要至少一张卡。')],buttons)
  $('fields').scrollTop=0
}

function projection(data) {
  const list=el('div','','toolPreview')
  const names=new Map(data.nodes.map(n=>[n.id,n.title]))
  for (const [i,n] of data.nodes.entries()) {
    list.append(el('b',(data.real?'N'+(i+1)+' · ':'')+n.title+' · '+n.kind))
    if (n.body) list.append(el('p',n.body))
  }
  list.append(el('small','范围内的关系 · '+data.links.length+' 条'))
  for (const l of data.links)
    list.append(el('span',names.get(l.from)+' → '+l.label+' → '+names.get(l.to)+periodText(l)))
  return list
}

// The deterministic example uses only the returned projections, never the full world.
function propose(target,rows,links,question) {
  const names=new Map(rows.map(n=>[n.id,n.title]))
  const nearby=links.filter(l=>l.from===target.id || l.to===target.id)
  const facts=nearby.slice(0,2).map(l=>names.get(l.from)+'「'+l.label+'」'+names.get(l.to))
  const basis=facts.length ? '已知关系：'+facts.join('、')+'。' : '授权范围内没有与它相连的关系。'
  const quote=target.body ? '节点摘录：「'+[...target.body].slice(0,78).join('')+'」。' : ''
  return '针对「'+question+'」，建议核对「'+target.title+'」的现有依据。'+quote+basis+
    (facts.length?'请核实这些关系在本次设定中是否仍然成立。':'可先补充相关设定，再判断是否需要建立联系。')
}

function preview(s,data) {
  data.real=s.real
  const select=el('select')
  select.setAttribute('aria-label','候选来源节点')
  for (const n of data.nodes) select.add(new Option(n.title+' · '+n.kind+' #'+(s.w.graph.nodes.findIndex(x=>x.id===n.id)+1),n.id))
  if (data.nodes.some(n=>n.id===s.target)) select.value=s.target
  const field=el('label','候选来源节点')
  field.append(select)
  const q=el('textarea')
  q.setAttribute('aria-label','工具任务')
  q.placeholder='例如，核对岚港的补给关系。'
  q.maxLength=180
  q.value=s.question
  q.oninput=()=>{s.question=q.value}
  if (s.real) return setupLive(s,data,field,select,q)
  const run=action(s,'授权并模拟调用',async()=>{
    const question=q.value.trim()
    if (!question) throw Error('请先填写要核对的任务。')
    const owner=dialogSession()
    s.target=select.value
    q.readOnly=select.disabled=true
    await call(s,'toolAllow',{confirmed:true})
    const read=async(action,fields={})=>{
      if (!active(s) || !s.stamp || dialogSession()!==owner) throw Error('本次工具演练已结束。')
      return call(s,'tool',{action,...fields})
    }
    const rows=await read('readNodes')
    const links=await read('readRelations')
    const target=await read('readNode',{node:s.target})
    return read('submitCandidate',{node:target.id,title:'工具整理建议',text:propose(target,rows,links,question)})
  },c=>review(s,c))
  panel(s,'工具协作 · 授权预览',[el('b','本次工具能看到的内容'),projection(data),field,q,
    el('small','使用固定规则演示工具读取和提交，不会调用模型、读取私聊或附件，也不会修改原节点。')],
    [button('返回修改范围',()=>scope(s)),run])
  q.focus({preventScroll:true})
}

function setupLive(s,data,field,select,q) {
  const prepare=action(s,'核对发送内容',()=>{
    s.target=select.value
    return call(s,'toolPlan',{query:q.value,node:s.target,modelKey:selectedModel(s)?.key,follow:!s.override})
  },plan=>confirmLive(s,data,plan))
  const picker=modelPicker(s,prepare,()=>preview(s,data))
  panel(s,'工具协作 · 授权预览',[picker,el('b','本轮可读取的内容'),projection(data),field,q,
    el('small','不开放未选节点、附件、历史和正式写入。你可以在下一步确认是否启动 DSH。')],
    [button('返回修改范围',()=>scope(s)),prepare])
  q.focus({preventScroll:true})
}

function confirmLive(s,data,plan) {
  const fields=[el('b',plan.route.label+' · '+routeText(plan.route)),
    el('small','提问与可读材料约 '+plan.chars+' 字符。工具调用可能带来多次模型请求，实际用量未知。'),
    projection(data),el('p',plan.Prompt,'toolPreview')]
  const checks=[]
  function requireCheck(label) {
    const line=el('label','','dshCheck'), input=el('input')
    input.type='checkbox'
    line.append(input,el('span',label))
    checks.push(input)
    fields.push(line)
  }
  if (plan.route.place==='loopback') {
    fields.push(resources(plan.memory))
    requireCheck('已核实本机服务去向，内存和显存足够')
  }
  if (plan.large) requireCheck('已核对本轮较大的材料范围及可能用量')
  const start=action(s,'授权并启动 DSH',()=>call(s,'toolStart',{
    ticket:plan.Ticket,confirmed:true,resources:plan.route.place==='loopback',large:plan.large
  }),()=>monitor(s,plan))
  const sync=()=>{ start.disabled=checks.some(n=>!n.checked) }
  for (const input of checks) input.onchange=sync
  sync()
  panel(s,'确认工具协作',[...fields,el('small','只接收一条候选。关闭窗口会撤销工具访问权，SWT 不会自动重发。')],
    [button('返回修改',()=>preview(s,data)),start])
}

function receipt(item) {
  return '节点列表 '+item.listed+' 次 · 来源读取 '+item.read+' 次 · 关系查询 '+item.edges+
    ' 次 · 拦截 '+item.denied+' 次 · 候选 '+item.submitted+' 条'
}

function monitor(s,plan) {
  const state=el('b','正在连接 DSH…')
  const stats=el('p')
  stats.setAttribute('role','status')
  const stop=button('取消任务',()=>{s.cancel=true;stop.disabled=true;state.textContent='正在取消…'},'danger')
  panel(s,'工具协作进度',[state,stats,el('small','关闭窗口将撤销本轮授权。取消不保证退费，任务状态可在来源节点的「问本地 Agent」查看。')],[stop])
  const owner=dialogSession()
  async function poll() {
    if (!active(s) || owner!==dialogSession()) return end(s)
    try {
      const item=await call(s,s.cancel?'toolCancel':'toolStatus',{ticket:plan.Ticket})
      if (owner!==dialogSession() || !active(s)) return end(s)
      stats.textContent=receipt(item)
      if (item.result) return review(s,item.result,item)
      if (['failed','unknown','cancelled','done'].includes(item.state)) {
        end(s)
        state.textContent=item.receipt?.requested || item.state==='cancelled' ? receiptText(item.receipt) :
          ({done:'DSH 已结束，未收到有效工具候选。',failed:'连接失败，请核对 DSH 和模型。',
          unknown:'结果待核，未存入候选。请先核对用量，SWT 不会自动重发。'})[item.state]
        $('buttons').replaceChildren(button('关闭',dismiss))
        return
      }
      if (s.cancel && item.receipt?.requested) state.textContent=receiptText(item.receipt)
      else if (!s.cancel && item.state==='running') state.textContent='正在等待 DSH 调用授权工具…'
      setTimeout(poll,160)
    } catch (error) {
      end(s)
      if (owner===dialogSession()) {
        state.textContent=error.message
        $('buttons').replaceChildren(button('关闭',dismiss))
      }
    }
  }
  poll()
}

function review(s,c,item) {
  const target=s.w.graph.nodes.find(n=>n.id===c.node)
  const save=action(s,'存入待审候选',()=>s.api.session.commit(null,'keepTool',{},{
    tool:payload(s,{ticket:c.ticket,confirmed:true})
  }),owned=>{
    s.stamp=null
    if (owned) s.api.reviewCandidate(s.w.id,c.ticket,true)
  })
  panel(s,'工具候选 · 待审核',[el('b','来自「'+target.title+'」 · '+c.title),el('p',c.text,'labAnswer'),
    ...(item?[el('small',receipt(item),'toolReceipt')]:[]),
    el('small','工具只提交了候选。存入后可编辑并选择写入节点，原节点和关系保持不变。')],
    [button('放弃并结束',dismiss),save])
}

export async function openTools(api,real=false,client=null) {
  const w=api.current()
  if (!w || (real&&!w.graph.nodes.length)) return notice('请先打开世界并选择卡片。')
  if (api.session.writing) return notice('请等待上一次保存。')
  const picked=new Set([w.view.selected,...w.view.others])
  const selected=new Set(w.graph.nodes.filter(n=>picked.has(n.id)).map(n=>n.id))
  const preferred=readSettings().preferred
  const draft=el('textarea')
  draft.placeholder='例如，整理这段故事，建两张人物卡，按年份排出时间轴。'
  draft.maxLength=16000
  draft.setAttribute('aria-label','创作任务')
  const initial=client || (preferred&&preferred.mode!=='manual'?preferred.client:'lab')
  const s={api,w,real,selected,body:false,question:'',target:w.view.selected,client:initial,draft}
  if (real) {
    const owner=dialogSession()
    try {
      s.host=await api.rpc('dshDetect')
      if (owner!==dialogSession() || api.current()!==w) return
      if (!s.host.found || s.host.simulated) {
        return modal('连接 DSH',[el('p','请先在「问本地 Agent」选择已安装的 DeepSeek Harness，并在 DSH 中选好模型。')],
          [button('关闭',dismiss)])
      }
    } catch(e) { return dialogError(owner,e) }
  }
  scope(s)
  const release=event=>{
    if (event.type==='close' && $('dialog').open) return
    $('dialog').removeEventListener('beforetoggle',release)
    $('dialog').removeEventListener('close',release)
    end(s)
  }
  $('dialog').addEventListener('beforetoggle',release)
  $('dialog').addEventListener('close',release)
}

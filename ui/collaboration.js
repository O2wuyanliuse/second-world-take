// A single local draft belongs to one world and revision. Never send on discovery or selection.
import {$,el,button,modal,dismiss,notice,dialogSession,dialogError} from './ui.js'
import {clients} from './setup.js'
import {detected,installedApi} from './localAgents.js'
import {modelPicker,resources,selectedModel,routeText} from './agentModels.js'
import {reviewPlan} from './collabReview.js'

const tasks=[
  ['整理资料','把我附上的原文整理成人物、地点和设定卡，补上有明确依据的关系。不要猜测。'],
  ['生成卡片','按下面的创意建立几张互相关联的卡片。'],
  ['补充正文','只给指定卡片追加正文，不重复已有内容。'],
  ['排时间轴','将有明确年份的内容整理为事件卡，填入整数年份，连接相关人物。'],
  ['导入图片','把本次生成的图片文件与对应卡片逐一配对，不覆盖原图。']
]
const routes={folder:'任务文件夹 · 自动接收清单和图片',copy:'复制任务 · 粘贴回复',
  codex:'直连 Codex CLI · 云端',harness:'直连 DeepSeek Harness · 跟随所选模型'}

function transfer(s,action,fields={}) {
  return s.api.rpc('collab',{id:s.w.id,revision:s.w.revision,collab:{
    action,client:s.client,mode:s.mode,ticket:s.plan?.ticket,...fields}})
}
function end(s) {
  clearTimeout(s.timer)
  if(!s.plan)return
  transfer(s,'end').catch(()=>notice('未收到结束回执，请检查任务状态。'))
  s.plan=null
}
function show(s,title,items,actions) {
  s.moving=true
  s.box=el('section','','setup collab')
  s.box.append(el('b',clients[s.client]+' · '+s.w.graph.name,'setupLead'),...items)
  modal(title,[s.box],actions,null,()=>{if(!s.moving)end(s)})
  s.moving=false
  s.owner=dialogSession()
}
function action(s,title,work,css='primary') {
  const b=button(title,async()=>{
    const owner=dialogSession()
    if(!s.live())return dialogError(owner,Error('世界已变化，请重新开始。'))
    b.disabled=true
    $('formError').textContent=''
    try {await work(owner)}
    catch(e) {if(owner===dialogSession())dialogError(owner,e)}
    finally {if(b.isConnected)b.disabled=false}
  },css)
  return b
}
function materialPicker(s) {
  const details=el('details','','labExtras')
  const pick=el('select')
  pick.setAttribute('aria-label','选择资料原文')
  const menu=el('select')
  menu.setAttribute('aria-label','选择原文段落')
  const preview=el('p','','toolPreview')
  const add=button('把这段加入任务',()=>{
    if(!preview.textContent)return
    const value=s.question.value+'\n\n参考原文：\n'+preview.textContent
    if(value.length>16000)return $('formError').textContent='内容过长，请分批添加。'
    s.question.value=value
    s.question.scrollTop=s.question.scrollHeight
    details.open=false
  })
  add.disabled=true
  let blocks=[],seq=0
  pick.add(new Option('选一份已导入的资料',''))
  for(const ref of s.w.graph.sources)pick.add(new Option(ref.path,ref.id))
  menu.onchange=()=>{
    preview.textContent=blocks[menu.value]?.text||''
    add.disabled=!preview.textContent
  }
  pick.onchange=async()=>{
    const ticket=++seq
    menu.replaceChildren()
    preview.textContent=''
    add.disabled=true
    const ref=s.w.graph.sources.find(r=>r.id===pick.value)
    if(!ref)return
    try{
      const list=await s.api.rpc('sourceBlocks',{id:s.w.id,hash:ref.key})
      if(!s.live()||ticket!==seq)return
      blocks=list.filter(b=>b.text?.trim() && b.kind!=='待提取')
      for(const [i,b] of blocks.entries())menu.add(new Option((i+1)+' · '+b.text.slice(0,40),i))
      menu.onchange()
      if(!blocks.length)preview.textContent='暂无可选文字，请换一份资料。'
    }catch(e){if(s.live()&&ticket===seq)preview.textContent='未能读到文字。'}
  }
  details.append(el('summary','从资料库选一段原文'),pick,menu,preview,add)
  return details
}
function options(s,prepare) {
  const area=el('div','','collabRoute')
  if(s.mode==='codex'){
    const name=el('input')
    name.setAttribute('aria-label','本次 Codex 模型')
    name.placeholder='填写当前账号可用的模型名，例如 gpt-5.4-mini'
    name.value=s.model||''
    name.oninput=()=>{
      s.model=name.value.trim()
      $('formError').textContent=''
    }
    const option=(field,title)=>{
      const check=el('input'),row=el('label','','setupCheck')
      check.type='checkbox'
      check.checked=!!s[field]
      check.onchange=()=>{
        s[field]=check.checked
        name.disabled=!!s.accountDefault
        $('formError').textContent=''
      }
      row.append(check,el('span',title))
      return row
    }
    name.disabled=!!s.accountDefault
    area.append(el('label','Codex 模型名称'),name,
      option('accountDefault','本次使用 Codex CLI 登录账号的默认模型'),
      option('localProxy','本次沿用 Windows 本机代理（直连超时时可选）'),
      el('small','使用独立只读任务，不继承桌面聊天或临时选模。默认模型由 CLI 决定，可能消耗云端额度。代理只在本轮生效。'))
  } else if(s.mode==='harness'){
    area.append(modelPicker(s,prepare,()=>compose(s)))
  } else {
    const folder=s.mode==='folder'
    if(folder&&s.client==='qwenGo')area.append(el('small','在千问中打开 Go，选择本次任务文件夹。只授权这一个目录。'))
    area.append(el('small',folder?'适合可读写文件的助手。确认后创建独立任务文件夹，把位置交给助手。只接收 reply.json 和列明的图片。任务文件保留在本机临时目录，用完请自行清理。':
      '适合千问 Go、豆包或其他聊天窗口。核对后自己复制任务、粘贴回复。图片可从本机补选。'))
  }
  return area
}
function compose(s) {
  end(s)
  const route=el('select')
  route.setAttribute('aria-label','协作方式')
  for(const id of s.routes)route.add(new Option(routes[id],id))
  route.value=s.mode
  route.onchange=()=>{s.mode=route.value;compose(s)}
  const bar=el('div','','agentActions')
  for(const [name,prompt] of tasks)bar.append(button(name,()=>{
    s.question.value+=[s.question.value?'\n':'',prompt].join('')
    s.question.focus()
  }))
  const next=action(s,'预览本次任务',async owner=>{
    const model=s.mode==='harness'?selectedModel(s)?.key:s.model
    const plan=await transfer(s,'plan',{ids:s.allowed.map(n=>n.id),body:s.body,question:s.question.value,
      model:s.mode==='codex'&&s.accountDefault?null:model,follow:!s.override,
      accountDefault:s.mode==='codex'&&!!s.accountDefault,localProxy:s.mode==='codex'&&!!s.localProxy})
    if(owner!==dialogSession()||!s.live()){
      transfer(s,'end',{ticket:plan.ticket}).catch(()=>notice('旧预览未能确认结束，将自动过期。'))
      return
    }
    s.plan=plan
    confirmPlan(s)
  })
  const list=s.allowed.map((n,i)=>'N'+(i+1)+' '+n.title).join('、')
  const items=[route,options(s,next),el('small',list?'材料 · '+list+(s.body?'（含正文）':'（不含正文）'):'未带出卡片，可以从零开始。'),
    bar,s.question]
  if(s.w.graph.sources.length)items.push(materialPicker(s))
  items.push(el('small','可组合多项要求。只接收修改建议，逐项选取后才写入。'))
  show(s,'让助手协作创作',items,[button('返回选择',s.back),next])
}
function confirmPlan(s){
  const raw=el('details','','labExtras')
  const wire=el('textarea')
  wire.readOnly=true
  wire.value=s.plan.prompt
  wire.setAttribute('aria-label','本轮完整任务')
  raw.append(el('summary','展开核对完整内容和输出格式'),wire)
  const direct=['codex','harness'].includes(s.mode)
  const label=s.plan.route ? s.plan.route.label+' · '+routeText(s.plan.route) :
    s.mode==='codex'?'Codex CLI · '+s.plan.codexLabel+' · 云端'+
      (s.plan.proxy?' · 经本机代理 '+s.plan.proxy:''):routes[s.mode]
  const items=[el('b',label),el('p',s.question.value,'toolPreview'),
    el('small',s.allowed.length+' 张卡片 · '+(s.body?'含正文':'无正文')+' · 共 '+s.plan.chars+' 字符'),
    raw,el('small',direct?'点击后将启动所选客户端，可能联网并消耗额度，不会自动改稿。':
      'SWT 不会主动发给其他应用。交给助手后，所选内容可能离开本机，请核对隐私和费用。')]
  const checks=[]
  const local=s.plan.route?.place==='loopback'
  if(local)items.push(resources(s.host?.models?.memory))
  if(local||s.plan.large||direct||s.mode==='folder'){
    const box=el('label','','setupCheck'),check=el('input')
    check.type='checkbox'
    checks.push(check)
    box.append(check,el('span','我已核对本次范围'+(s.plan.large?'、较大的用量':'')+
      (local?'、本机服务实际去向和资源余量':'')+'，同意本次协作'))
    items.push(box)
  }
  const send=action(s,direct?'确认并发送':s.mode==='folder'?'创建任务文件夹':'进入手动往返',async owner=>{
    const result=await transfer(s,'start',{confirmed:true,large:s.plan.large,resources:local})
    if(owner===dialogSession()&&s.live())receive(s,result.folder)
  })
  send.disabled=!!checks.length
  for(const c of checks)c.onchange=()=>{send.disabled=checks.some(i=>!i.checked)}
  show(s,'核对任务范围',items,[button('返回调整',()=>compose(s)),send])
}
function receive(s,folder) {
  const copy=s.mode==='copy'
  const status=el('small',copy?'将任务交给选定的助手，再把返回的完整内容粘贴到这里。':'正在等待回复…','agentStatus')
  status.setAttribute('role','status')
  const items=[status]
  if(folder||copy){
    const raw=el('textarea')
    raw.readOnly=true
    raw.setAttribute('aria-label','交给助手的内容')
    raw.value=folder?'请仅在下面指定的任务目录中读取 request.txt，按其中要求工作，最后写入 reply.json。不要访问其他目录。\n'+folder:s.plan.prompt
    const copyButton=button('复制给助手',async()=>{
      try {await navigator.clipboard.writeText(raw.value);status.textContent='已复制。请自行交给助手。'}
      catch {raw.focus();raw.select();status.textContent='已选中，请手动复制。'}
    })
    items.push(raw,copyButton)
    if(folder&&s.client==='chat'){
      items.push(el('small','预填只向豆包工作传入任务目录和固定指令，仍须你核对并发送。'),
        action(s,'打开豆包工作并预填',async()=>{
          await transfer(s,'prefill',{confirmed:true})
          status.textContent='已请求打开新对话，请核对并发送。如未预填，可复制指令。'
        },''))
    }
  }
  const reply=el('textarea')
  reply.setAttribute('aria-label','助手返回的清单')
  reply.placeholder='粘贴回复 JSON；也可在这里修正返回格式。'
  const preview=action(s,'检查修改清单',()=>reviewPlan(s,reply.value))
  if(!copy)reply.hidden=preview.hidden=true
  items.push(reply)
  if(folder)items.push(el('small','请保持窗口打开。五分钟内自动接收，文件夹路径只交给你信任的助手。'))
  const cancel=button('结束本轮',dismiss)
  const back=button('返回调整',()=>compose(s))
  show(s,'接收助手回复',items,[cancel,back,preview])
  const owner=s.owner
  s.restore=()=>show(s,'接收助手回复',items,[cancel,back,preview])
  if(copy)return
  async function poll(){
    try{
      const result=await transfer(s,'status')
      if(owner!==dialogSession()||!s.live())return
      if(result.state!=='done'){s.timer=setTimeout(poll,folder?1200:350);return}
      reply.hidden=preview.hidden=false
      reply.value=result.text
      status.textContent='已收到回复，尚未写入。'
      reviewPlan(s,result.text)
    }catch(e){
      if(owner===dialogSession()){
        status.textContent=e.message
        if(folder){reply.hidden=preview.hidden=false}
      }
    }
  }
  poll()
}
export async function collaborate(api,w,client,selected,body,back,draft) {
  const allowed=w.graph.nodes.filter(n=>selected.has(n.id))
  const routes=['folder','copy']
  if(['doubao','office','other'].includes(client))routes.reverse()
  const agent=detected(client)
  const s={api,w,client,allowed,body,back,routes,question:draft}
  s.live=()=>s.w===api.current() && s.box?.isConnected && s.owner===dialogSession()
  s.transfer=(op,data)=>transfer(s,op,data)
  s.show=(...args)=>show(s,...args)
  if(agent?.executable&&client==='codex')routes.unshift('codex')
  if(agent?.executable&&client==='harness'){
    const owner=dialogSession()
    s.api=installedApi(api)
    s.host=await s.api.rpc('dshDetect')
    if(owner!==dialogSession()||api.current()!==w)return
    if(s.host.found&&!s.host.simulated)routes.unshift('harness')
  }
  s.mode=routes[0]
  compose(s)
}

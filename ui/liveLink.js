// Sync exposes only explicitly selected cards and the new cards accepted during this connection.
// It never polls a transcript. The editor is the sole writer, even for external MCP requests.
import {$,modal,el,button,dismiss,notice,dialogError,dialogSession} from './ui.js'
import {changesForEras} from './eraRules.js'
import {collectAttachments,reviewPlan} from './collabReview.js'
import {suggestions,writeSuggestions} from './agentPlan.js'

function transfer(s,action,fields={},w=s.w){
  return s.api.rpc('syncLink',{id:w?.id??null,revision:w?.revision??0,
    collab:{action,ticket:s.ticket,...fields}})
}
function label(s){
  if(s?.closed)return
  let title='连接当前对话'
  if(s)title=s.autoApply?'自动同步中 · 管理或关闭':'等待对话请求 · 查看或断开'
  if(s?.pending)title='有修改待核对'
  $('syncLabel').textContent=title
  $('syncLabel').classList.toggle('linked',!!s)
  $('syncBadge').hidden=!s?.autoApply
  $('syncBadge').textContent=s?.pending?'待核对':'自动同步'
  if(!s?.panel?.isConnected)return
  s.activity.textContent=activity(s)
  if(!s.changing)s.control.checked=s.autoApply
  if(s.w)s.tip.textContent=autoHelp
  s.control.disabled=!!(s.busy||s.changing||(s.pending&&!s.autoApply))
  s.disconnect.disabled=!!(s.busy||s.changing)
  s.inspect.hidden=!s.pending
  s.info.textContent=s.w?'已绑定「'+s.w.graph.name+'」 · 仅共享选定范围':'等待对话端提议新建一个世界'
}
async function finish(s,message){
  if(s.closed)return
  clearTimeout(s.timer)
  s.closed=true
  if(s.panel?.isConnected&&$('dialog').open)dismiss()
  $('syncLink').disabled=true
  $('syncLabel').textContent='正在断开同步…'
  $('syncBadge').textContent='正在断开'
  try{
    await transfer(s,'disconnect',{ticket:s.initialTicket})
  }catch{
    message='已停止接收。未确认共享状态已清除，请关闭助手并检查协作目录。'
  }finally{
    s.detach()
    label(null)
    $('syncLink').disabled=false
  }
  if(message)notice(message,true)
}
function activity(s){
  if(s.pending)return s.reason||'已收到新提案，请查看本轮修改。'
  if(s.changing)return '正在切换同步方式…'
  if(s.busy)return '正在保存本轮修改…'
  if(s.last)return s.last
  if(s.seen)return '本次连接已有工具读取过状态。'+(s.autoApply?'合规修改将直接保存。':'写入前仍需你确认。')
  return '等待助手读取。请让它调用 swt_state，文件方式提交后会在此提示。'
}
const autoHelp='开启后，能写入本项目的助手都能直接建卡、改名、改年、追加正文、连线和配图。每轮可撤销，断开后失效。'
function option(w){
  const box=el('div','','syncOption')
  const row=el('label','','syncChoice')
  const check=el('input')
  check.id='autoApply'
  check.type='checkbox'
  check.setAttribute('role','switch')
  check.setAttribute('aria-describedby','autoScope')
  row.append(el('b','自动应用本次对话的修改'),check)
  const tip=el('small',(w?'':'可新建一个世界，撤销内容会保留空世界。')+autoHelp)
  tip.id='autoScope'
  box.append(row,tip)
  return {box,check,tip}
}
async function changeMode(s){
  const value=s.control.checked
  const owner=dialogSession()
  if(s.closed||s.busy||s.changing||(s.pending&&value)||s.api.current()!==s.w)return label(s)
  s.changing=true
  label(s)
  try{
    const result=await transfer(s,'policy',{confirmed:true,autoApply:value})
    if(s.closed)return
    Object.assign(s,result)
    s.last=result.status+'。旧编号已失效，助手请重新读取。'
    notice(result.status)
  }catch(e){
    dialogError(owner,e)
  }finally{
    s.changing=false
    if(!s.closed)label(s)
  }
}
function connection(s){
  const data=el('textarea')
  data.readOnly=true
  data.setAttribute('aria-label','协作项目目录')
  data.value=s.folder
  const info=el('div','','setupLead')
  const policy=option(s.w)
  s.info=info
  s.control=policy.check
  s.tip=policy.tip
  s.control.onchange=()=>changeMode(s)
  const box=el('div','','setup collab')
  const copy=button('复制目录',async()=>{
    try{await navigator.clipboard.writeText(s.folder);copy.textContent='已复制'}
    catch{data.select()}
  })
  const guide=el('select'),help=el('p')
  guide.setAttribute('aria-label','查看助手接入方法')
  const paths=[
    ['Codex','在 Codex 打开此项目，核对 .codex 下的工具配置。回合结束钩子可选。旧聊天无法加载工具时，允许它读写此目录或在项目里新开对话。'],
    ['DeepSeek Harness','在支持 MCP 的会话中按 mcp.json 配置工具。也可用「工具协作」从 SWT 发起单次任务。'],
    ['WorkBuddy','在 WorkBuddy 打开此文件夹，核对项目配置 .workbuddy/mcp.json，确认工具列表里出现 swt_state。'],
    ['ZCode','先核对 .zcode/config.json 中的程序和参数。用 ZCode 打开本项目，查看工作区 MCP 服务 swt。部分版本打开时会自动连接。'],
    ['千问 Go','先在千问开启 Go，选择下方项目目录。复制指令到新对话，仅允许读取任务和在这里写入提案。'],
    ['豆包工作','预填只带入目录和固定指令，会打开新对话。请核对后自行发送，再告诉它本轮创作要求。若无预填，复制指令即可。'],
    ['其他工作台','仅开放这个文件夹的读写权限。若会话不能读写文件或调用工具，请用「工具协作」手动往返。']
  ]
  paths.forEach(([name],i)=>guide.add(new Option(name,i)))
  guide.value=s.guide||'0'
  const open=button('打开豆包工作并预填',async()=>{
    if(s.closed||open.disabled||open.hidden)return
    open.disabled=true
    try{
      await transfer(s,'prefill',{client:'chat',confirmed:true})
      help.textContent='已请求打开新对话，请核对并发送。如未预填，可复制指令。'
    }catch{help.textContent='无法预填。请复制指令，在豆包工作中打开此目录。'}
    finally{open.disabled=false}
  })
  guide.onchange=()=>{
    s.guide=guide.value
    help.textContent=paths[guide.value][1]
    open.hidden=paths[guide.value][0]!=='豆包工作'
  }
  guide.onchange()
  const prompt=button('复制给助手的指令',async()=>{
    const text='请只在这个协作目录内操作：'+s.folder+'。读 AGENTS.md。先用 swt_state，若没有此工具就读 swt-state.json。'+
      '普通讨论不要提交。每当我说同步到画布时，请重读最新状态，按当前票据提交一次。不要重复提交，稍后查回执。'
    try{await navigator.clipboard.writeText(text);prompt.textContent='指令已复制'}
    catch{data.value=text;data.select();data.onblur=()=>{data.value=s.folder}}
  })
  const buttons=el('div','','agentActions')
  buttons.append(copy,prompt,open)
  s.activity=el('small',activity(s),'agentSummary')
  s.activity.setAttribute('role','status')
  box.append(info,policy.box,guide,help,data,buttons,s.activity,
    el('small','关闭本页后仍在接收。切换同步方式或编辑画布会作废旧编号。换世界或满一小时会断开。'))
  s.disconnect=button('断开同步',()=>finish(s),'danger')
  s.inspect=button('查看本轮修改',()=>review(s),'primary')
  modal('对话同步',[box],[s.disconnect,button('返回',dismiss),s.inspect])
  s.panel=box
  label(s)
}
async function receipt(s,accepted,added=[],applied=[],proposed=0){
  const result=await transfer(s,'receipt',{confirmed:accepted,ids:added,applied,proposed})
  s.ticket=result.ticket
  s.pending=null
  s.reason=''
  s.last=result.status+(accepted?' · '+applied.length+' 项':'')
  s.status=result.status
  label(s)
}
function planData(s,raw){
  const data=JSON.parse(raw)
  if(!s.w){
    if(typeof data?.world!=='string'||!data.world.trim()||data.world.length>100)throw Error('请给新世界起名。')
    s.name=data.world.trim()
    delete data.world
  }
  return data
}
async function createWorld(s){
  s.creating=true
  try{
    await s.api.workspace.createWorld({name:s.name,nodes:[],links:[],placements:[]},'canvas')
    s.w=s.api.current()
  }finally{s.creating=false}
}
async function apply(s,chosen,uploads,assets,proposed,automatic=false){
  const ticket=s.ticket
  const valid=()=>automatic?canAuto(s,ticket):s.live()
  if(!valid())throw Error('世界已变化，不能使用旧请求。')
  s.busy=true
  label(s)
  try{
    await transfer(s,'check',{autoApply:automatic})
    if(!valid())throw Error('世界已变化，请重新核对。')
    if(!s.w){
      const test={nodes:[],links:[]}
      const probe={...s.api,freeSpot:()=>({x:0,y:0}),addNode:(g,n)=>g.nodes.push(n)}
      writeSuggestions(probe,test,[],chosen,uploads)
      if(!test.nodes.length)throw Error('新世界至少要选一张新卡片。')
      await createWorld(s)
    }
    const before=s.w.graph.nodes.length
    const success=await s.api.session.commit(g=>{
      writeSuggestions(s.api,g,s.allowed,chosen,uploads)
      if(automatic&&changesForEras(s.w.graph,g).length)
        throw Error('改年影响关联年代，需核对。')
    },'change',{},{uploads:assets})
    if(!success)return
    s.w=s.api.current()
    s.boundId=s.w.id
    const added=s.w.graph.nodes.slice(before,before+12-s.allowed.length)
    s.allowed=s.allowed.map(old=>s.w.graph.nodes.find(n=>n.id===old.id)).concat(added)
    if(!automatic)dismiss()
    const created=s.w.graph.nodes.length-before
    const outside=created-added.length
    if(created)s.api.fit()
    try {await receipt(s,true,added.map(n=>n.id),chosen.map(r=>r.ref),proposed)}
    catch {return finish(s,'修改已保存，回执未能更新，已断开。')}
    if(outside>0){
      s.last+='。另有 '+outside+' 张新卡已保存，超出 12 张共享上限。选中它们后重新连接即可继续修改。'
      label(s)
      return notice(s.last+' 本轮可撤销。',true,true)
    }
    notice((automatic?'已自动应用 ':'已应用 ')+chosen.length+' 项 · 点「撤销」可整批撤回。',false,true)
  } finally{
    s.busy=false
    if(!s.closed)label(s)
  }
}
function canAuto(s,ticket){
  return !s.closed&&s.autoApply&&!s.changing&&s.ticket===ticket&&s.api.current()===s.w&&
    !s.api.session.writing&&(!dialogSession()||s.panel?.isConnected)
}
async function autoSave(s,raw,ticket){
  if(!canAuto(s,ticket))return
  try{
    const data=planData(s,raw)
    const rows=suggestions(JSON.stringify(data),ticket,s.allowed,true)
    const {uploads,assets}=await collectAttachments(rows,(action,fields)=>transfer(s,action,fields),
      ()=>canAuto(s,ticket))
    if(canAuto(s,ticket))await apply(s,rows,uploads,assets,rows.length,true)
  }catch(e){
    if(!canAuto(s,ticket))return
    s.pending=raw
    s.reason='本轮没有写入。请查看修改，处理问题或拒绝本轮。'
    if(s.w&&s.w.id!==s.boundId)return finish(s,'已建立空世界，但未能保存首批内容。请重新连接。')
    await transfer(s,'hold')
    if(s.closed)return
    label(s)
    notice('本轮需要核对 · 请点「AI 助手 → 有修改待核对」。',true)
  }
}
function review(s){
  if(s.closed||s.busy||s.api.current()!==s.w)return
  try{
    const data=planData(s,s.pending)
    s.plan={ticket:s.ticket}
    const original=s.ticket
    s.live=()=>!s.closed&&s.ticket===original&&s.api.current()===s.w&&s.box?.isConnected&&dialogSession()===s.owner
    s.transfer=(op,fields)=>transfer(s,op,fields)
    s.apply=(...args)=>apply(s,...args)
    s.restore=()=>{
      if(s.busy||s.closed||s.ticket!==original)return
      s.busy=true
      dismiss()
      receipt(s,false).catch(()=>finish(s,'已断开同步。')).finally(()=>{s.busy=false})
    }
    s.show=(heading,items,actions)=>{
      s.box=el('section','','setup collab')
      s.box.append(el('b',s.w?'修改「'+s.w.graph.name+'」':'新建世界「'+s.name+'」','setupLead'),...items)
      modal(heading,[s.box],actions)
      s.owner=dialogSession()
    }
    if(!s.w&&data.ticket===s.ticket&&Object.keys(data).every(k=>k==='ticket'||
      (['cards','revise','links','append','images'].includes(k)&&Array.isArray(data[k])&&!data[k].length))){
      const create=button('创建空白世界',async()=>{
        if(!s.live()||s.busy)return
        s.busy=create.disabled=true
        try{
          await transfer(s,'check')
          if(!s.live())throw Error('请重新连接后核对。')
          await createWorld(s)
          s.boundId=s.w.id
          dismiss()
          await receipt(s,true)
        } catch(e) {dialogError(s.owner,e)}
        finally{s.busy=create.disabled=false}
      },'primary')
      return s.show('核对新世界',[el('p','确认后创建空白世界。原有世界保持不变。')],[button('拒绝此轮',s.restore),create])
    }
    reviewPlan(s,JSON.stringify(data))
  }catch(e){
    modal('同步请求需要调整',[el('p',e.message.slice(0,240))],[
      button('拒绝并等待下一轮',()=>{dismiss();receipt(s,false).catch(()=>finish(s))}),button('返回',()=>connection(s))])
  }
}
async function listen(s){
  if(s.closed)return
  if(!s.busy&&!s.changing){
    const current=s.api.current()
    if(current?.id!==s.w?.id)return finish(s,'世界已切换，对话同步已断开。')
    try {
      if(current!==s.w){
        const result=await transfer(s,'refresh',{},current)
        if(s.closed)return
        s.w=current
        s.ticket=result.ticket
        s.allowed=s.allowed.map(old=>current.graph.nodes.find(n=>n.id===old.id)).filter(Boolean)
        if(s.pending)notice('画布已变化，旧提案已失效，请让助手重新读取。',true)
        s.pending=null
        s.last='画布已更新，助手请重新读取。'
        s.reason=''
        label(s)
      }
      const ticket=s.ticket
      const next=await transfer(s,'poll',{mode:'sync'})
      if(s.closed)return
      // A stale reply must not cancel the next refresh when the author edits during a poll.
      const fresh=ticket===s.ticket&&!s.busy&&!s.changing&&s.api.current()===s.w
      if(next.seen)s.seen=true
      if(fresh&&!s.pending&&next.proposal&&s.autoApply){
        await autoSave(s,next.proposal,ticket)
      }else if(fresh&&!s.pending&&next.proposal){
        s.pending=next.proposal
        label(s)
        if(!$('dialog').open&&!s.api.session.writing&&document.activeElement?.tagName!=='TEXTAREA')review(s)
        else notice('对话中有修改待核对，请点「AI 助手 → 对话同步」。',true)
      }
      if(s.activity?.isConnected)s.activity.textContent=activity(s)
    }catch{return finish(s,'连接已过期或不可用，请重新连接。')}
  }
  if(!s.closed)s.timer=setTimeout(()=>listen(s),1250)
}

export function initLiveLink(api){
  let current=null
  api.workspace.onSyncWorldChanged=id=>{
    if(current&&!current.creating&&current.w?.id!==(id??undefined))finish(current,'世界已切换，对话同步已断开。')
  }
  $('syncLink').onclick=()=>{
    if(current?.closed)return
    if(current)return connection(current)
    const w=api.current()
    const ids=w?new Set([w.view.selected,...w.view.others]):new Set()
    const allowed=w?w.graph.nodes.filter(n=>ids.has(n.id)):[]
    const box=el('section','','setup collab')
    const labelText=w?'同步到「'+w.graph.name+'」':'从当前对话新建世界'
    const check=el('input'),include=el('label','','setupCheck')
    const policy=option(w)
    check.type='checkbox'
    include.append(check,'允许对话读取这些卡片和后续新增卡片的正文')
    box.append(el('b',labelText,'setupLead'),
      el('p',allowed.length?'当前选中 · '+allowed.map(n=>n.title).join('、'):'未选择已有卡片，可以只接收新增内容。'),
      el('small','将所选卡名、类型、彼此的关系和此后通过同步新建的卡片写入独立协作目录，最多共享 12 张。超出上限的新卡仍会保存，但不会自动共享。未选卡片、图片和旧聊天不会带出。'),include,policy.box,
      el('small','关闭开关时逐轮核对。只向可信助手开放本次目录。打开项目可能启动本机工具，不更改全局设置。断开后请妥善保管已交换的文件。'))
    const connect=button('创建协作项目',async()=>{
      if(api.current()!==w||api.session.writing)return
      const owner=dialogSession()
      connect.disabled=true
      const s={w,api,allowed,boundId:w?.id,mode:'sync',detach:()=>{if(current===s)current=null}}
      try{
        const result=await transfer(s,'connect',{ids:allowed.map(n=>n.id),body:check.checked,autoApply:policy.check.checked,confirmed:true})
        Object.assign(s,result)
        s.initialTicket=s.ticket
        if(owner!==dialogSession()||api.current()!==w)return finish(s)
        current=s
        label(s)
        connection(s)
        listen(s)
      }catch(e){dialogError(owner,e)}
      finally{connect.disabled=false}
    },'primary')
    modal('连接当前对话',[box],[button('取消',dismiss),connect])
  }
}

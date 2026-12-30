// Offline peer talks to the actual stdio relay. Fake content, generated exchange folder only.
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs'
import {resolve,join,basename} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {suggestions} from '../ui/agentPlan.js'

const click=(p,name)=>p.getByRole('button',{name,exact:true}).click()
const shot=(p,name)=>p.screenshot({path:'build/sync-'+name+'.png'})
const closed=p=>p.waitForSelector('#dialog',{state:'hidden'})
const link=async p=>{await p.click('#assistHub');await p.click('#syncLink')}

export async function peer(folder){
  const cfg=JSON.parse(readFileSync(join(folder,'mcp.json'),'utf8')).mcpServers.swt
  assert.equal(resolve(cfg.command),resolve('build/Loopback.exe'))
  assert.equal(cfg.args[0],'--swt-sync')
  const child=spawn(cfg.command,cfg.args,{windowsHide:true})
  const it=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  let id=0
  async function request(method,params){
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++id,method,params})+'\n')
    return JSON.parse((await it.next()).value).result
  }
  const init=await request('initialize',{protocolVersion:'2025-06-18'})
  assert.equal(init.serverInfo.name,'swt')
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
  const names=(await request('tools/list',{})).tools.map(t=>t.name)
  assert.deepEqual(names,['swt_state','swt_create_world','swt_submit'])
  const call=(name,data)=>request('tools/call',{name,arguments:data?{plan:JSON.stringify(data)}:{}})
  const read=async()=>JSON.parse((await call('swt_state')).content[0].text)
  async function stop(message){
    const hook=spawn(cfg.command,['--swt-stop',cfg.args[1]],{windowsHide:true})
    hook.stdin.end(JSON.stringify({hook_event_name:'Stop',last_assistant_message:message}))
    const out=await createInterface({input:hook.stdout})[Symbol.asyncIterator]().next()
    assert.equal(out.value,'{}')
  }
  return {call,read,stop,close:()=>child.stdin.end()}
}

async function first(p,client){
  const state=await client.read()
  assert.ok(state.create)
  const plan={ticket:state.ticket,world:'会飞的邮局',
    cards:[{id:'C1',kind:'人物',title:'云笺',body:'在风里收信的邮差。'},{id:'C2',kind:'地点',title:'青崖哨所'},
      {id:'C3',kind:'事件',title:'第一趟飞邮',year:27}],
    links:[{from:'C3',to:'C1',label:'涉及'},{from:'C1',to:'C2',label:'送信到'}]}
  assert.ok((await client.call('swt_submit',plan)).isError)
  assert.equal((await client.call('swt_create_world',plan)).isError,false)
  assert.ok((await client.call('swt_create_world',plan)).isError)
  await click(p,'全部勾选')
  await shot(p,'create')
  await click(p,'应用所选修改')
  await closed(p)
  await p.waitForSelector('.node b:text-is("云笺")')
  await p.waitForTimeout(300)
  await shot(p,'world')
  const ack=await client.read()
  assert.equal(ack.status,'已应用')
  assert.equal(ack.previous,state.ticket)
  assert.match(ack.schema,/青崖哨所/)
  assert.doesNotMatch(ack.schema,/在风里收信/)
  assert.ok((await client.call('swt_submit',{...plan,world:undefined})).isError)
  return ack.ticket
}

async function files(p,client,folder,replies){
  const state=()=>JSON.parse(readFileSync(join(folder,'swt-state.json'),'utf8'))
  const a=state()
  assert.equal(a.replyFile,a.ticket+'.json')
  assert.deepEqual(a.applied,['cards[0]','append[0]','links[0]','images[0]'])
  const plan={ticket:a.ticket,revise:[{target:'N4',year:33,title:'风站迁址'},{target:'N1',title:'未采纳的名字'}]}
  writeFileSync(join(folder,a.replyFile),JSON.stringify(plan),{flag:'wx'})
  await p.locator('.collabList input[type=checkbox]').first().check()
  await shot(p,'partial')
  await click(p,'应用所选修改')
  await closed(p)
  await p.waitForTimeout(350)
  const b=await client.read()
  assert.equal(b.status,'部分应用')
  assert.equal(b.previous,a.ticket)
  assert.deepEqual(b.applied,['revise[0]'])
  assert.match(b.schema,/风站迁址/)
  assert.doesNotMatch(b.schema,/未采纳的名字|清晨投递/)
  assert.equal(replies.get('change').graph.nodes[3].details.when,'世界历 33 年')
  assert.ok((await client.call('swt_submit',plan)).isError)
  writeFileSync(join(folder,b.replyFile),JSON.stringify({ticket:b.ticket,append:[{target:'N1',text:'第二轮文件'}]}),{flag:'wx'})
  await p.locator('.collabList input[type=checkbox]').first().check()
  await click(p,'拒绝此轮')
  await closed(p)
  await p.waitForTimeout(400)
  assert.equal(state().status,'未应用')
  assert.deepEqual(state().applied,[])
  await p.click('#undo')
  await p.waitForSelector('.node b:text-is("邮局迁址")')
  await p.waitForTimeout(1800)
  assert.match((await client.read()).schema,/邮局迁址/)
  assert.equal(replies.get('undo').graph.nodes[3].details.when,'世界历 31 年')
  console.log('PASS two file rounds, partial receipt, scheduled event edit, explicit rejection and undo refresh')
}

async function second(p,client,ticket,folder,replies){
  await client.stop('不需要同步的一句普通回复。')
  assert.ok(!existsSync(join(folder,ticket+'.json')))
  const plan={ticket,append:[{target:'N1',text:'只在清晨投递蓝色信封。'}],
    cards:[{id:'C1',kind:'事件',title:'邮局迁址',year:31}],
    links:[{from:'C1',to:'N2',label:'迁至'}],images:[{target:'N1',file:'stamp.png'}]}
  copyFileSync('ui/swt-brand.png',join(folder,'stamp.png'))
  const fence=String.fromCharCode(96).repeat(3)
  await client.stop('已经整理。\n'+fence+'swt\n'+JSON.stringify(plan)+'\n'+fence)
  await p.waitForSelector('.collabList img:not([hidden])')
  await click(p,'全部勾选')
  await p.locator('.collabList img').scrollIntoViewIfNeeded()
  await shot(p,'image')
  await click(p,'应用所选修改')
  await closed(p)
  await p.waitForTimeout(350)
  const g=replies.get('change').graph
  assert.equal(g.nodes.length,4)
  assert.equal(g.nodes[0].images.length,1)
  assert.equal(g.nodes[0].body,'在风里收信的邮差。\n只在清晨投递蓝色信封。')
  assert.equal(g.links.length,3)
  await p.click('#timeline')
  await p.waitForSelector('.yearMark[data-year="31"]')
  await shot(p,'time')
  await p.click('#timeline')
  const ack=await client.read()
  assert.equal(ack.previous,ticket)
  await files(p,client,folder,replies)
  const live=await client.read()
  assert.equal((await client.call('swt_submit',{ticket:live.ticket,append:[{target:'N1',text:'不接受的提案'}]})).isError,false)
  await click(p,'拒绝此轮')
  await closed(p)
  await p.waitForTimeout(300)
  assert.equal((await client.read()).status,'未应用')
  // Keep one poll in flight while a local edit finishes. Its stale result must not stop the next poll.
  await p.evaluate(()=>{
    const old=window.request
    window.request=async payload=>{
      const result=await old(payload)
      if(payload.op==='syncLink'&&payload.collab.action==='poll'){
        window.request=old
        await new Promise(ok=>{window.resumePoll=ok})
      }
      return result
    }
  })
  await p.waitForFunction(()=>!!window.resumePoll)
  await p.fill('#draft','临时未授权内容')
  await p.click('#submit')
  await p.waitForSelector('.node b:text-is("临时未授权内容")')
  await p.evaluate(()=>window.resumePoll())
  await p.waitForTimeout(1800)
  const refreshed=await client.read()
  assert.doesNotMatch(refreshed.schema,/临时未授权内容/)
  assert.match(refreshed.status,/画布已更新/)
  await link(p)
  await click(p,'断开同步')
  await closed(p)
  await p.waitForTimeout(350)
  assert.ok((await client.call('swt_state')).isError)
  await p.click('#undo')
  await p.waitForSelector('#redo:enabled')
  assert.equal(replies.get('undo').graph.nodes.length,4)
  await p.click('#undo')
  await p.waitForSelector('.node b:text-is("邮局迁址")',{state:'detached'})
  assert.equal(replies.get('undo').graph.nodes.length,3)
  assert.equal(replies.get('undo').graph.nodes[0].images.length,0)
  assert.equal(replies.get('undo').graph.nodes[0].body,'在风里收信的邮差。')
}

async function manual(p,replies){
  await p.click('#assistHub')
  await p.click('#toolLab')
  await click(p,'检测本机助手')
  await p.waitForSelector('.agentSummary:text("未找到")')
  await p.getByLabel('本次助手',{exact:true}).selectOption('qwenGo')
  await p.locator('.toolNodes input').first().check()
  await click(p,'下一步 · 写任务')
  await p.check('.setupCheck input')
  await click(p,'继续接入')
  assert.equal(await p.getByLabel('协作方式').inputValue(),'folder')
  await p.getByLabel('协作方式').selectOption('folder')
  await p.getByLabel('创作任务').fill('整理这张卡片。')
  await click(p,'预览本次任务')
  await p.waitForSelector('#heading:text("核对任务范围")')
  const plan=replies.get('collab')
  assert.doesNotMatch(plan.prompt,/在风里收信|青崖哨所/)
  await p.check('.setupCheck input')
  await click(p,'创建任务文件夹')
  await p.waitForSelector('#heading:text("接收助手回复")')
  const folder=(await p.getByLabel('交给助手的内容').inputValue()).split('\n').at(-1)
  assert.equal(resolve(folder,'..').toLowerCase(),resolve(tmpdir()).toLowerCase())
  assert.ok(basename(folder).startsWith('SWT-exchange-'))
  assert.equal(readFileSync(join(folder,'request.txt'),'utf8'),plan.prompt)
  writeFileSync(join(folder,'reply.json'),JSON.stringify({ticket:plan.ticket,append:[{target:'N1',text:'补入清单。'}]}))
  await click(p,'全部勾选')
  await click(p,'应用所选修改')
  await closed(p)
  assert.match(replies.get('change').graph.nodes[0].body,/补入清单/)
}

async function codexChoice(p){
  // Simulate detection and a rejected preview only. No process launch is possible here.
  await p.evaluate(()=>{
    const old=window.request
    window.request=async q=>{
      if(q.op==='agentList')return {token:q.token,result:[{id:'codex',executable:true,source:'program'}]}
      if(q.op==='collab')return {token:q.token,error:'请选择本轮模型'}
      return old(q)
    }
  })
  await p.click('#assistHub')
  await p.click('#toolLab')
  await click(p,'检测本机助手')
  await p.waitForSelector('.agentSummary:text("已找到")')
  await p.getByLabel('本次助手',{exact:true}).selectOption('codex')
  await click(p,'下一步 · 写任务')
  const model=p.getByLabel('本次 Codex 模型')
  await model.waitFor()
  await p.getByLabel('创作任务').fill('虚构选择检查')
  await click(p,'预览本次任务')
  await p.waitForSelector('#formError:text("请选择本轮模型")')
  await p.getByLabel('本次使用 Codex CLI 登录账号的默认模型').check()
  assert.ok(await model.isDisabled())
  assert.equal(await p.innerText('#formError'),'')
  await p.getByLabel('本次使用 Codex CLI 登录账号的默认模型').uncheck()
  assert.ok(await model.isEnabled())
  await click(p,'预览本次任务')
  await p.waitForSelector('#formError:text("请选择本轮模型")')
  await model.fill('fixture-name')
  assert.equal(await p.innerText('#formError'),'')
  console.log('PASS offline Codex choice clears stale validation and restores model input')
}

export async function checkSync(p,calls,replies){
  p.setDefaultTimeout(8500)
  assert.throws(()=>suggestions('{"ticket":"a","delete":[]}',"a",[]))
  assert.throws(()=>suggestions('{"ticket":"a","images":[{"target":"N1","file":"../x.png"}]}','a',[{}]))
  assert.throws(()=>suggestions('{"ticket":"a","append":[{"target":"N2","text":"X"}]}','a',[{}]))
  assert.ok(!calls.includes('agentList'))
  await p.setViewportSize({width:1000,height:690})
  await p.click('#assistHub')
  await shot(p,'home')
  await p.click('#syncLink')
  await shot(p,'consent')
  await click(p,'创建协作项目')
  const folder=await p.getByLabel('协作项目目录').inputValue()
  assert.equal(resolve(folder,'..').toLowerCase(),resolve(tmpdir()).toLowerCase())
  assert.equal(readFileSync(join(folder,'.workbuddy','mcp.json'),'utf8'),readFileSync(join(folder,'mcp.json'),'utf8'))
  const z=JSON.parse(readFileSync(join(folder,'.zcode','config.json'),'utf8')).mcp.servers.swt
  assert.deepEqual(z,{type:'stdio',...JSON.parse(readFileSync(join(folder,'mcp.json'),'utf8')).mcpServers.swt})
  const guide=p.getByLabel('查看助手接入方法')
  for(const key of ['0','1','2','3','6','4'])await guide.selectOption(key)
  const open=p.getByRole('button',{name:'打开豆包工作并预填',exact:true})
  assert.equal(await open.count(),0)
  await guide.selectOption('5')
  assert.equal(await open.count(),1)
  await open.click()
  await p.waitForSelector('p:has-text("无法预填")')
  await guide.selectOption('4')
  assert.equal(await open.count(),0)
  await shot(p,'folder')
  for(const args of [[{kind:'人物'}],[{kind:'事件'}]]){
    const adjust=(r,sync=true)=>suggestions(JSON.stringify({ticket:'a',revise:[r]}),'a',args,sync)
    assert.throws(()=>adjust({target:'N2',year:31}))
    assert.throws(()=>adjust({target:'N1',body:'覆盖'}))
    assert.throws(()=>adjust({target:'N1',title:'新名'},false))
    if(args[0].kind==='人物')assert.throws(()=>adjust({target:'N1',year:31}))
  }
  const client=await peer(folder)
  try{
    await client.read()
    await p.waitForSelector('.agentSummary:text("已有工具读取过状态")')
    await click(p,'返回')
    const ticket=await first(p,client)
    await second(p,client,ticket,folder,replies)
    console.log('PASS stdio handshake, new world, scoped state, replay denial, Stop hook, image, year, reject, disconnect and undo')
    await manual(p,replies)
    await codexChoice(p)
    console.log('PASS client chooser and scoped file handoff with no automatic request or unselected body')
  } catch(e) {await shot(p,'failure');throw e}
  finally {client.close()}
}

// Synthetic proposals only. No external assistant, user profile or UI approval automation.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {copyFileSync,writeFileSync,readFileSync,existsSync} from 'node:fs'
import {peer} from './sync.mjs'

const click=(p,name)=>p.getByRole('button',{name,exact:true}).click()
const link=async p=>{await p.click('#assistHub');await p.click('#syncLink')}
const shot=(p,name)=>p.screenshot({path:'build/auto-'+name+'.png'})
const control=p=>p.getByRole('switch',{name:'自动应用本次对话的修改'})
const state=folder=>JSON.parse(readFileSync(join(folder,'swt-state.json'),'utf8'))
const write=(dir,s,data)=>writeFileSync(join(dir,s.replyFile),JSON.stringify({ticket:s.ticket,...data}),{flag:'wx'})
async function waitFor(dir,fn){
  for(let i=0;i<110;i++){
    try{
      const s=state(dir)
      if(fn(s))return s
    }catch(e){
      if(e.code!=='ENOENT'||i>=2)throw e
    }
    await new Promise(ok=>setTimeout(ok,100))
  }
  throw Error('No matching receipt: '+state(dir).status)
}
async function start(p){
  await link(p)
  assert.equal(await control(p).isChecked(),false)
  await control(p).check()
  assert.equal(await p.locator('.setupCheck input').isChecked(),false)
  await shot(p,'consent')
  await click(p,'创建协作项目')
  const dir=await p.getByLabel('协作项目目录').inputValue()
  const s=state(dir)
  assert.equal(s.autoApply,true)
  assert.ok(s.until>Date.now()+3500000&&s.until<=Date.now()+3601000)
  return dir
}
async function world(p,dir,client,replies){
  const a=await client.read()
  assert.ok(a.create)
  const plan={ticket:a.ticket,world:'风信灯塔',cards:[
    {id:'C1',kind:'地点',title:'蚝灯港',body:'仅供本机作者阅读的航线。'},
    {id:'C2',kind:'事件',title:'试灯夜',year:21}],links:[{from:'C2',to:'C1',label:'发生于'}]}
  assert.equal((await client.call('swt_create_world',plan)).isError,false)
  const b=await waitFor(dir,s=>s.previous===a.ticket&&s.status==='已应用')
  assert.deepEqual(b.applied,['cards[0]','cards[1]','links[0]'])
  assert.doesNotMatch(b.schema,/仅供本机/)
  assert.ok((await client.call('swt_create_world',plan)).isError)
  assert.equal(await p.innerText('#heading'),'对话同步')
  await shot(p,'active')
  await click(p,'返回')
  await p.waitForSelector('#syncBadge:visible')
  await p.fill('#draft','我还没写完的草稿')
  copyFileSync('ui/swt-brand.png',join(dir,'seal.png'))
  write(dir,b,{cards:[{id:'C1',title:'阿烛',kind:'人物',body:'守灯人。'}],
    links:[{from:'C1',to:'N1',label:'值守'}],images:[{target:'C1',file:'seal.png'}]})
  const c=await waitFor(dir,s=>s.previous===b.ticket&&s.status==='已应用')
  assert.equal(await p.inputValue('#draft'),'我还没写完的草稿')
  assert.equal(replies.get('change').graph.nodes[2].images.length,1)
  assert.equal(await p.locator('#dialog').isVisible(),false)
  await shot(p,'saved')
  return c
}
async function editUndo(p,dir,c,client,replies){
  const plan={ticket:c.ticket,revise:[{target:'N3',title:'子夜'},{target:'N2',year:27}],
    append:[{target:'N3',text:'夜里先点海边第一盏灯。'}]}
  assert.equal((await client.call('swt_submit',plan)).isError,false)
  const d=await waitFor(dir,s=>s.previous===c.ticket&&s.status==='已应用')
  assert.deepEqual(d.applied,['revise[0]','revise[1]','append[0]'])
  assert.match(d.schema,/子夜/)
  const g=replies.get('change').graph
  assert.equal(g.nodes[2].body,'守灯人。\n夜里先点海边第一盏灯。')
  assert.equal(g.nodes[1].details.when,'世界历 27 年')
  await p.click('#undo')
  const e=await waitFor(dir,s=>s.previous===d.ticket)
  assert.match(e.schema,/阿烛/)
  const undone=replies.get('undo').graph
  assert.equal(undone.nodes[1].details.when,'世界历 21 年')
  assert.equal(undone.nodes[2].body,'守灯人。')
  assert.ok((await client.call('swt_submit',plan)).isError)
  await p.click('#redo')
  const f=await waitFor(dir,s=>s.previous===e.ticket)
  assert.match(f.schema,/子夜/)
  await p.click('#undo')
  const h=await waitFor(dir,s=>s.previous===f.ticket)
  await p.click('#undo')
  const i=await waitFor(dir,s=>s.previous===h.ticket)
  assert.equal(replies.get('undo').graph.nodes.length,2)
  assert.equal(replies.get('undo').graph.links.length,1)
  assert.doesNotMatch(i.schema,/阿烛/)
  return i
}
async function fallback(p,dir,s,client,calls){
  const changes=calls.filter(x=>x==='change').length
  write(dir,s,{cards:[{id:'C1',kind:'设定',title:'不可部分写入'}],
    images:[{target:'C1',file:'missing.png'}]})
  await waitFor(dir,r=>r.status.includes('需要人工核对'))
  assert.equal(await p.locator('#dialog').isVisible(),false)
  await link(p)
  await control(p).uncheck()
  await waitFor(dir,r=>r.ticket===s.ticket&&!r.autoApply)
  await click(p,'查看本轮修改')
  await click(p,'拒绝此轮')
  const a=await waitFor(dir,r=>r.previous===s.ticket&&r.status==='未应用')
  await link(p)
  await control(p).check()
  const next=await waitFor(dir,r=>r.previous===a.ticket&&r.autoApply)
  await click(p,'返回')
  const bad={ticket:next.ticket,append:[{target:'N12',text:'不应写入'}]}
  assert.equal((await client.call('swt_submit',bad)).isError,false)
  await waitFor(dir,r=>r.status.includes('需要人工核对'))
  await link(p)
  await click(p,'查看本轮修改')
  await click(p,'拒绝并等待下一轮')
  const b=await waitFor(dir,r=>r.previous===next.ticket&&r.status==='未应用')
  assert.equal(calls.filter(x=>x==='change').length,changes)
  return b
}
async function switches(p,dir,s,client,calls){
  await link(p)
  await control(p).uncheck()
  const a=await waitFor(dir,r=>r.previous===s.ticket&&!r.autoApply)
  assert.ok((await client.call('swt_submit',{ticket:s.ticket,cards:[{id:'C1',kind:'人物',title:'过期'}]})).isError)
  await click(p,'返回')
  const changes=calls.filter(x=>x==='change').length
  const stateFile=join(dir,'swt-state.json')
  writeFileSync(stateFile,JSON.stringify({...a,autoApply:true}))
  write(dir,a,{append:[{target:'N1',text:'必须人工核对。'}]})
  await p.waitForSelector('.collabList')
  assert.equal(calls.filter(x=>x==='change').length,changes)
  await click(p,'拒绝此轮')
  const b=await waitFor(dir,r=>r.previous===a.ticket&&!r.autoApply)
  await link(p)
  await control(p).check()
  const c=await waitFor(dir,r=>r.previous===b.ticket&&r.autoApply)
  await click(p,'返回')
  const fence=String.fromCharCode(96).repeat(3)
  await client.stop(fence+'swt\n'+JSON.stringify({ticket:c.ticket,append:[{target:'N1',text:'来自本轮明确提交。'}]})+'\n'+fence)
  await waitFor(dir,r=>r.previous===c.ticket&&r.status==='已应用')
  assert.equal(calls.filter(x=>x==='change').length,changes+1)
  // Hold the disconnect in transit. The UI must not advertise completion early.
  await p.evaluate(()=>{
    const send=window.request
    window.request=async payload=>{
      if(payload.collab?.action==='disconnect'){
        window.request=send
        await new Promise(resolve=>{window.finishTestDisconnect=resolve})
      }
      return send(payload)
    }
  })
  await p.click('#home')
  await p.waitForFunction(()=>!!window.finishTestDisconnect)
  assert.equal(await p.isVisible('#syncBadge'),true)
  assert.equal(await p.innerText('#syncBadge'),'正在断开')
  assert.equal(await p.isDisabled('#syncLink'),true)
  await p.evaluate(()=>window.finishTestDisconnect())
  await p.waitForSelector('#syncBadge',{state:'hidden'})
  assert.ok((await client.call('swt_state')).isError)
  assert.ok(!existsSync(stateFile))
  await link(p)
  assert.equal(await control(p).isChecked(),false)
  await click(p,'取消')
}

export async function autoSync(p,calls,replies){
  p.setDefaultTimeout(11000)
  await p.setViewportSize({width:1000,height:700})
  let client
  try{
    const dir=await start(p)
    client=await peer(dir)
    const c=await world(p,dir,client,replies)
    console.log('PASS explicit connection grant, MCP create, file round, image, draft, defaults and no dialog')
    const i=await editUndo(p,dir,c,client,replies)
    console.log('PASS edit + append, one-step undo, redo, undo prior batch, scope refresh, old ticket rejected')
    const b=await fallback(p,dir,i,client,calls)
    console.log('PASS missing image, unauthorized target, no partial save, manual rejection')
    await switches(p,dir,b,client,calls)
    console.log('PASS live switch, forged state cannot authorize, Stop, home disconnect and reset')
  }catch(e){await shot(p,'failure');throw e}
  finally{client?.close()}
  await overLimit(p,calls,replies)
}

async function overLimit(p,calls,replies){
  p.setDefaultTimeout(11000)
  await p.setViewportSize({width:1000,height:700})
  let client
  try{
    const dir=await start(p)
    client=await peer(dir)
    const a=await client.read()
    const cards=Array.from({length:13},(_,i)=>({id:'C'+(i+1),kind:'人物',title:'港口灯手第'+(i+1)+'位'}))
    assert.equal((await client.call('swt_create_world',{ticket:a.ticket,world:'十三人',cards})).isError,false)
    const b=await waitFor(dir,r=>r.previous===a.ticket&&r.status==='已应用')
    const count=replies.get('change').graph.nodes.length
    console.log('committed',count,'receipt',b.applied.length,'last card included',b.schema.includes('港口灯手第13位'))
    assert.equal(count,13);assert.equal(b.applied.length,13)
    assert.ok(b.schema.includes('港口灯手第12位'))
    assert.ok(!b.schema.includes('港口灯手第13位'))
    await p.locator('.collab').getByText(/另有 1 张新卡已保存/).waitFor()
    console.log('PASS 13 saved, 12 visible on followup, limit explained')
    await click(p,'断开同步')
  }catch(e){await shot(p,'failure');throw e}
  finally{client?.close()}
}

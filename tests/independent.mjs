import { moreAction } from './aiMenu.mjs'
import assert from 'node:assert/strict'
import {drop} from './exchange.mjs'
import {createHash} from 'node:crypto'

const b=(p,name)=>p.getByRole('button',{name,exact:true})
const shot=(p,id)=>p.screenshot({path:'build/independent-'+id+'.png'})
const closed=p=>p.waitForSelector('#dialog',{state:'hidden'})
const call=(p,op,data={})=>p.evaluate(q=>window.request(q),{token:-945,op,...data})

async function seed(p) {
  const content='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
  const hash=createHash('sha256').update(Buffer.from(content,'base64')).digest('hex')
  const {result:w}=await call(p,'create',{graph:{name:'雾港日记'}})
  const {result:empty}=await call(p,'testRejectionBackup',{id:w.id})
  const node={id:crypto.randomUUID(),title:'北塔',kind:'地点',body:'岸边的灯塔',images:[hash]}
  const graph={...w.graph,nodes:[node],placements:[{nodeId:node.id,canvasId:'root',x:0,y:0}]}
  const added=await call(p,'change',{graph,id:w.id,revision:w.revision,view:w.view,uploads:[{asset:{hash,content}}]})
  assert.ok(added.result,added.error)
  let world=added.result
  const save=async work=>{
    const r=await call(p,'work',{id:w.id,revision:world.revision,view:world.view,work})
    assert.ok(r.result,r.error)
    world=r.result
  }
  await save({action:'create',name:'潮汐表'})
  await save({action:'create',name:'雾港记'})
  const [a,c]=world.graph.works.map(item=>item.id)
  await save({action:'add',work:a,content:{title:'夜航',text:'同日停航'}})
  const setting=world.graph.works[0].settings[0].id
  await save({action:'share',work:a,setting,readers:[c],confirmed:true})
  await save({action:'reuse',mode:'follow',work:c,setting,version:1,confirmed:true})
  await call(p,'checkpoint',{id:w.id,revision:world.revision})
  const {result:full}=await call(p,'testRejectionBackup',{id:w.id})
  await p.reload()
  await p.locator('.tile .open').filter({hasText:'雾港日记'}).click()
  await p.waitForSelector('.node')
  return {id:w.id,hash,empty,full,revision:world.revision}
}

async function portable(p,fixture,replies) {
  await moreAction(p,'workHub')
  await b(p,'转为独立世界').click()
  await p.waitForSelector('#buttons small:text("已通过完整性检查")')
  assert.match(await p.innerText('.portableChange'),/停止跟随 1 条/)
  await shot(p,'preview')
  await p.keyboard.press('Escape')
  await closed(p)
  assert.equal((await call(p,'catalog')).result.length,1)
  const {id,hash}=fixture
  assert.equal((await call(p,'testMissingOriginal',{id,hash})).result,'1')
  await p.setViewportSize({width:840,height:560})
  await p.click('#worldName')
  await b(p,'转为独立世界').click()
  await p.waitForSelector('.portableMissing')
  const start=b(p,'创建独立副本')
  assert.ok(await start.isDisabled())
  assert.match(await p.innerText('.portableMissing'),/北塔/)
  assert.ok(await b(p,'从备份补齐原件').evaluate(e=>{
    const r=e.getBoundingClientRect()
    return r.top>=0 && r.bottom<=innerHeight && r.width>0 && r.right<=innerWidth
  }))
  await shot(p,'missing')
  const supply=async data=>{
    const [picker]=await Promise.all([p.waitForEvent('filechooser'),b(p,'从备份补齐原件').click()])
    await picker.setFiles({name:'群岛.swt',mimeType:'application/octet-stream',buffer:Buffer.from(data,'base64')})
    await p.waitForFunction(()=>!document.querySelector('.portablePanel').inert)
  }
  await supply(fixture.empty)
  assert.ok(await start.isDisabled())
  await supply(fixture.full)
  await p.waitForSelector('#buttons small:text("已通过完整性检查")')
  assert.ok(await start.isEnabled())
  assert.match(await p.innerText('.portableReport'),/匹配到 1 项/)
  await p.getByLabel('独立副本名称').fill('')
  assert.match(await p.innerText('.portablePanel'),/请填写副本名称/)
  await p.getByLabel('独立副本名称').fill('南岸独立版')
  await shot(p,'ready')
  assert.ok(await start.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight))
  await start.click()
  await closed(p)
  await p.waitForSelector('#worldName:text("南岸独立版")')
  const copy=replies.get('independentFile')
  assert.equal(copy.graph.works[1].pins.length,0)
  assert.equal(copy.graph.works[1].uses[0].local.text,'同日停航')
  const source=(await call(p,'open',{id})).result
  assert.equal(source.graph.works[1].pins[0].follow,true)
  assert.equal(source.revision,fixture.revision)
  return copy
}

export async function checkIndependent(p,calls,replies) {
  try {
    const fixture=await seed(p)
    const copy=await portable(p,fixture,replies)
    await p.reload()
    await p.locator('.tile .open').filter({hasText:'南岸独立版'}).click()
    await p.waitForSelector('.node')
    const pack=await call(p,'testRejectionBackup',{id:copy.id})
    await drop(p,pack.result)
    await p.waitForSelector('#tabs .tab:nth-child(2)')
    assert.deepEqual(replies.get('dropBackup').graph.works,copy.graph.works)
    assert.ok(!calls.some(op=>/assistant|dsh|tool|geography/i.test(op)))
    console.log('PASS T45 inventory, cancel, missing original, wrong and matching backup, independent creation, unchanged parent, reload and restore')
  } catch(e) {
    console.log((await p.innerText('body')).slice(-550))
    await shot(p,'failure')
    throw e
  }
}

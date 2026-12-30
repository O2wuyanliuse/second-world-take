import { moreAction } from './aiMenu.mjs'
// T21 · A local reference to an accepted direction also has a dated relationship.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { initialPlan, startBranch } from '../ui/branches.js'
import { drop } from './exchange.mjs'
import { buildContextPack } from '../ui/contextPack.js'

function fixture() {
  const nodes = ['岚港','冬季航线','海图局'].map(title => ({
    id:randomUUID(), title, body:'虚构资料', kind:'设定'
  }))
  const [port,route,office] = nodes
  const record = {id:randomUUID(),target:route.id,intent:'共同推演',revision:1,label:'方向',
    note:'冬季如何靠港',inputs:[{role:'前提',node:port}]}
  startBranch(record,route,initialPlan(1))
  record.branch.versions[0].status = '已采纳'
  const links = [{id:randomUUID(),from:port.id,to:route.id,label:'始发',period:{start:400,end:405}}]
  const placements = nodes.map((n,i) => ({nodeId:n.id,canvasId:'root',x:(i-1)*300,y:0}))
  for (const owner of [port,office])
    placements.push({nodeId:route.id,canvasId:owner.id,x:320,y:0})
  return {name:'T21 · 局部移除',nodes,links,placements,records:[record]}
}

export async function checkLocalRemoval(p,calls,replies) {
  const created = await p.evaluate(graph => window.request({op:'create',token:-2101,graph}),fixture())
  assert.ok(created.result,created.error)
  const original = created.result.graph
  const [port,route] = original.nodes
  const card = node => p.locator('.node[data-id="'+node.id+'"]')
  const open = () => p.locator('.tile .open').filter({hasText:original.name}).click()
  const closed = () => p.waitForSelector('#dialog',{state:'hidden'})
  const changes = () => calls.filter(op => op === 'change').length
  const before = changes()
  await p.reload()
  await open()
  await card(port).click({button:'right'})
  await p.locator('#context').getByText('进入局部画布',{exact:true}).click()
  await p.waitForSelector('#back')
  await card(port).dblclick()
  await p.waitForSelector('#fields input[name=title]')
  assert.equal(await p.locator('#buttons .danger').count(),0)
  await p.click('#dismiss')
  await closed()
  await card(route).dblclick()
  await p.locator('#buttons').getByText('移除此处引用',{exact:true}).click()
  assert.match(await p.innerText('#fields'),/岚港.*冬季航线/)
  await p.keyboard.press('Escape')
  await closed()
  assert.equal(changes(),before)
  await card(route).click()
  await p.keyboard.press('Delete')
  assert.equal(await p.innerText('#heading'),'移除此处引用')
  await p.click('#buttons .primary')
  await closed()
  await card(route).waitFor({state:'detached'})
  const expected = structuredClone(original)
  expected.placements.find(v => v.canvasId===port.id && v.nodeId===route.id).hidden = true
  assert.deepEqual(replies.get('change').graph,expected)
  assert.equal(changes(),before+1)
  await p.reload()
  await open()
  await p.waitForSelector('#back')
  assert.equal(await card(route).count(),0)
  await p.keyboard.press('Control+z')
  await card(route).waitFor()
  assert.deepEqual(replies.get('undo').graph,original)
  await p.keyboard.press('Control+y')
  await card(route).waitFor({state:'detached'})
  assert.deepEqual(replies.get('redo').graph,expected)
  await p.click('#back')
  await card(route).waitFor()
  await checkLifetime(p,card(route),expected,replies)
  await checkRestore(p,card(route),route,replies)
  await p.reload()
  console.log('PASS T21 local removal: subject, cancel, Delete, other placements, period, decision, reopen, undo/redo')
}

async function menu(p,card,text) {
  await card.click({button:'right'})
  await p.locator('#context').getByText(text,{exact:true}).click()
}

async function commit(p) {
  await p.click('#buttons .primary')
  await p.waitForFunction(() => !document.querySelector('#dialog').open || document.querySelector('#formError').textContent)
  if (await p.isVisible('#dialog')) throw Error(await p.innerText('#formError'))
  await p.waitForFunction(() => !document.querySelector('#stage').inert)
}

async function checkLifetime(p,card,original,replies) {
  await menu(p,card,'结束存在期')
  await p.getByLabel('起始年',{exact:true}).fill('0')
  await p.getByLabel('结束年',{exact:true}).fill('0')
  await p.click('#buttons .primary')
  await p.waitForSelector('#formError:text("结束年须晚于起始年")')
  await p.getByLabel('起始年',{exact:true}).fill('-5')
  await p.locator('#dialog').screenshot({path:'build/t21-life.png'})
  await commit(p)
  const dated = structuredClone(original)
  dated.nodes[1].life = {start:-5,end:0}
  assert.deepEqual(replies.get('change').graph,dated)
  assert.equal(await card.locator('.lifeEnd').innerText(),'止于 0 年')
  await moreAction(p,'markdown')
  assert.match(await p.innerText('.mdBox pre'),/世界历 -5 年起，至 0 年前/)
  await p.click('#dismiss')
  const pack = await buildContextPack(replies.get('change'),'world')
  assert.deepEqual(pack.payload.nodes[1].life,dated.nodes[1].life)
  await menu(p,card,'否决当前方向')
  await commit(p)
  const rejected = replies.get('change').graph
  assert.equal(rejected.records[0].branch.versions.at(-1).status,'已否决')
  assert.deepEqual({...rejected,records:dated.records},dated)
  if (await p.isVisible('#impactReturn')) await p.click('#impactReturn')
  await menu(p,card,'撤回否决')
  await commit(p)
  const approved = replies.get('change').graph
  assert.equal(approved.records[0].branch.versions.at(-1).status,'已采纳')
  assert.deepEqual({...approved,records:dated.records},dated)
  console.log('PASS T21 year validation, zero and negative years, Markdown, context, rejection and reinstatement')
}

async function checkRestore(p,card,route,replies) {
  const before = replies.get('change')
  await menu(p,card,'移入回收站')
  assert.match(await p.innerText('#fields'),/外部副本/)
  await commit(p)
  await card.waitFor({state:'detached'})
  const removed = replies.get('change')
  assert.equal(removed.graph.bin.nodes[0].id,route.id)
  assert.equal(removed.graph.links.length,0)
  assert.ok(!(await buildContextPack(removed,'world')).json.includes(route.title))
  await p.fill('#draft','回收之后新增的航标')
  await p.click('#submit')
  await p.waitForSelector('.node b:text-is("回收之后新增的航标")')
  const added = replies.get('change').graph.nodes.at(-1)
  const backup = await p.evaluate(id => window.request({id,op:'testRejectionBackup',token:-2110}),before.id)
  assert.ok(backup.result,backup.error)
  await p.reload()
  await p.waitForSelector('#hero')
  await drop(p,backup.result,'#hero')
  await p.waitForSelector('.node b:text-is("回收之后新增的航标")')
  assert.notEqual(replies.get('dropBackup').id,before.id)
  await p.click('#recycleBin')
  await p.locator('#dialog').screenshot({path:'build/t21-bin.png'})
  await p.getByRole('button',{name:'恢复「冬季航线」'}).click()
  await commit(p)
  await card.waitFor()
  const restored = replies.get('change').graph
  assert.deepEqual(restored.nodes.find(n => n.id===added.id),added)
  assert.deepEqual(restored.nodes.find(n => n.id===route.id),before.graph.nodes[1])
  for (const field of ['links','records','bin']) assert.deepEqual(restored[field],before.graph[field])
  assert.deepEqual(restored.placements.filter(v=>v.nodeId===route.id),before.graph.placements.filter(v=>v.nodeId===route.id))
  await p.click('#undo')
  await card.waitFor({state:'detached'})
  assert.ok(replies.get('undo').graph.nodes.some(n => n.id===added.id))
  await p.click('#redo')
  await card.waitFor()
  await menu(p,card,'调整存在期')
  await p.getByText('取消止年',{exact:true}).click()
  await commit(p)
  assert.deepEqual(replies.get('change').graph.nodes.find(n => n.id===route.id).life,{start:-5,end:null})
  console.log('PASS T21 recycle, archive, independent restoration, retained later edit, undo, redo and clear end')
}

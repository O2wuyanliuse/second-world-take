// T20 · synthetic v12 branches, real SQLite bridge and a v15 archive round trip.
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {drop} from './exchange.mjs'

const btn = (p,name) => p.getByRole('button',{name,exact:true})
const card = (p,title) => p.locator('.node').filter({has:p.getByText(title,{exact:true})})
const red = '#branchPaths path.brRejected'
const shot = (p,id) => p.screenshot({path:'build/t20-'+id+'.png'})
const camera = p => p.locator('#plane').evaluate(n => n.style.transform)
const settled = p => p.waitForFunction(() => !document.querySelector('#plane').getAnimations().length &&
  !document.querySelector('#stage').inert)
const status = (p,title) => card(p,title).getAttribute('data-impact')
const version = (graph,index) => graph.records[index].branch.versions.at(-1)

function fixture() {
  const titles = ['北岬港','借船接驳','首批清单','轮班计划','码头调度','灯塔传说','陆路储备','外海绕航','临时仓库','补给路线',
    '旧版航程','远海方案','远海码头','远海仓库']
  const nodes = titles.map(title => ({title,id:randomUUID(),kind:'设定',body:title+'的原始方案'}))
  const input = (i,role='前提',pinned=false) => ({node:nodes[i],role,pinned})
  function direction(i,inputs,status='临时') {
    return {id:randomUUID(),target:nodes[i].id,inputs,note:'封港三十天',revision:1,label:'方向',intent:'共同推演',
      branch:{batch:randomUUID(),family:randomUUID(),action:'初次推演',conditions:'当前条件',previous:'',author:'手写',
        versions:[{content:nodes[i],status,action:'初次推演',revision:1,basis:'港口公告',open:'',note:''}]}}
  }
  const records = [direction(1,[input(0)],'已采纳'),direction(2,[input(1)],'已采纳'),
    direction(3,[input(2)]),direction(4,[input(1),input(6)]),direction(5,[input(1,'灵感')]),
    direction(7,[input(0)]),direction(8,[input(3),input(9)]),direction(9,[input(8)]),
    direction(10,[input(1,'限制',true)]),direction(11,[input(0)]),
    direction(12,[input(11)]),direction(13,[input(0)])]
  Object.assign(records[5].branch,{family:records[0].branch.family,batch:records[0].branch.batch})
  // The reserve has an ordinary input from the rejected plan. It still supports the mixed case.
  records.push({id:randomUUID(),target:nodes[6].id,inputs:[input(1)],note:'保留来源',
    revision:1,label:'参考方案',intent:'探索关联'})
  records.push({id:randomUUID(),target:nodes[2].id,inputs:[input(6)],note:'普通依据不能抵消否决',
    revision:1,label:'记录',intent:'自己写'})
  const positions = [[-670,0],[-355,0],[0,0],[365,0],[0,235],[-355,-210],[-355,235],[-670,-210],[710,0],[1060,0],[0,-210],[4250,0],[4600,0],[4600,260]]
  const placements = positions.map(([x,y],i) => ({nodeId:nodes[i].id,canvasId:'root',x,y}))
  const groupId = randomUUID()
  for (const i of [12,13]) Object.assign(placements[i],{groupId,collapsed:true})
  const links = [{id:randomUUID(),from:nodes[0].id,to:nodes[6].id,label:'供应'}]
  const graph = {name:'T20 · 北岬港',nodes,placements,links,records}
  const view = {canvasId:'root',x:315,y:0,zoom:1,selected:'',others:[],trail:[],draft:''}
  const data = Buffer.from(JSON.stringify({format:12,states:[graph],cursor:0,points:[],view}))
  const bytes = Buffer.concat([createHash('sha256').update(data).digest(),data])
  writeFileSync('build/t20-start.swt',bytes)
  return bytes.toString('base64')
}

async function menu(p,title,action) {
  await card(p,title).click({button:'right'})
  await btn(p.locator('#context'),action).click()
}

async function confirm(p,label) {
  await btn(p.locator('#buttons'),label).click()
  await p.waitForFunction(() => !document.querySelector('#dialog').open || document.querySelector('#formError').textContent)
  if (await p.isVisible('#dialog')) throw Error(await p.textContent('#formError'))
  await settled(p)
}

async function reject(p,replies) {
  await card(p,'借船接驳').click()
  await p.click('#branchAction')
  assert.match(await p.innerText('.brImpact'),/普通记录 1 项/)
  await btn(p,'否决当前方向').click()
  assert.match(await p.innerText('.brConsequences summary'),/直接下游 2 · 间接 3 · 其中已采纳 1/)
  await p.getByLabel('否决说明').fill('邻港不再出借船只')
  await shot(p,'01-preview')
  await confirm(p,'确认否决')
  const graph = replies.get('change').graph
  const old = replies.get('dropBackup').graph
  assert.equal(version(graph,0).status,'已否决')
  assert.equal(version(graph,0).note,'邻港不再出借船只')
  assert.deepEqual(graph.records.slice(1),old.records.slice(1))
  assert.deepEqual(graph.links,old.links)
  assert.deepEqual(graph.nodes,old.nodes)
  assert.equal(await status(p,'借船接驳'),'已否决')
  assert.equal(await status(p,'首批清单'),'失效')
  assert.match(await card(p,'首批清单').innerText(),/已采纳/)
  assert.equal(await status(p,'码头调度'),'待核')
  for (const title of ['灯塔传说','外海绕航','陆路储备','旧版航程']) assert.equal(await status(p,title),null)
  assert.equal(await p.locator(red).count(),6)
  assert.equal(await p.locator(red+'[data-from="'+graph.nodes[6].id+'"]').count(),0)
  assert.equal(await p.locator('#branchPaths .brSoft').count(),2)
  assert.equal(await p.locator(red).first().evaluate(n => getComputedStyle(n).stroke),'rgb(255, 130, 121)')
  assert.equal(await p.locator('.brReview').evaluate(n => getComputedStyle(n).animationName),'brPulse')
  assert.ok(parseInt(await p.innerText('#scale')) < 100)
  const bounds = await p.locator('#stage').boundingBox()
  for (const box of await p.locator('.node[data-impact]').all()) {
    const rect = await box.boundingBox()
    assert.ok(rect.x>=bounds.x && rect.x+rect.width<=bounds.x+bounds.width)
    assert.ok(rect.y>=bounds.y && rect.y+rect.height<=bounds.y+bounds.height)
  }
  await shot(p,'02-impact')
  await card(p,'陆路储备').click()
  await p.click('#inputHistory')
  assert.match(await p.innerText('.record'),/普通记录.*不参与否决传播/)
  await p.keyboard.press('Escape')
  assert.equal(await p.locator(red).count(),6)
  assert.equal(await status(p,'陆路储备'),null)
}

async function separateGroup(p) {
  await p.click('#focus')
  await menu(p,'远海方案','否决当前方向')
  await confirm(p,'确认否决')
  assert.equal(await p.locator('.folded').getAttribute('data-impact'),'失效')
  assert.equal(await p.locator('.folded .brBadge').innerText(),'组内 · 失效')
  assert.equal(await p.locator(red).count(),7)
  await p.click('#focus')
  await menu(p,'借船接驳','推演与修订')
  await btn(p,'查看影响范围').click()
  await settled(p)
  assert.ok(parseInt(await p.innerText('#scale')) > 60)
  assert.ok((await p.locator('.folded').boundingBox()).x > p.viewportSize().width)
  await p.keyboard.press('Control+z')
  await p.waitForSelector('.folded:not([data-impact])')
  assert.equal(await p.locator(red).count(),6)
}

async function history(p,replies) {
  await menu(p,'借船接驳','撤回否决')
  await confirm(p,'撤回')
  assert.equal(version(replies.get('change').graph,0).status,'已采纳')
  assert.equal(await p.locator(red).count(),0)
  await p.keyboard.press('Control+z')
  await p.waitForSelector('.brDenied')
  await p.keyboard.press('Control+y')
  await p.waitForSelector('.brDenied',{state:'detached'})
  await p.keyboard.press('Control+z')
  await p.waitForSelector('.brDenied')
  await menu(p,'首批清单','推演与修订')
  assert.match(await p.innerText('.brReason'),/借船接驳 → 首批清单/)
  await shot(p,'03-path')
  await btn(p,'独立保留').click()
  await confirm(p,'独立保留')
  assert.equal(await status(p,'首批清单'),'独立保留')
  assert.equal(await status(p,'轮班计划'),null)
  assert.equal(await p.locator(red).count(),1)
  const graph = replies.get('change').graph
  assert.equal(version(graph,1).status,'已采纳')
  assert.equal(version(graph,1).mode,'独立保留')
  assert.deepEqual(graph.records[1].inputs,replies.get('dropBackup').graph.records[1].inputs)
  await p.keyboard.press('Control+z')
  await p.waitForSelector('.node.brRejected')
  await menu(p,'首批清单','独立保留下游')
  await confirm(p,'独立保留')
  await shot(p,'04-retain')
}

async function reopen(p,replies) {
  const w = replies.get('change')
  const backup = await p.evaluate(id => window.request({op:'testRejectionBackup',token:-2030,id}),w.id)
  assert.ok(backup.result,backup.error)
  const data = Buffer.from(backup.result,'base64')
  const archive = JSON.parse(data.subarray(32).toString())
  assert.equal(archive.format,23)
  assert.ok(archive.packedStates.every(s=>s.startsWith('SWTZ1:')))
  assert.ok(archive.packedStates.length > 1)
  assert.equal(archive.states,undefined)
  writeFileSync('build/t20-retained.swt',data)
  await p.waitForFunction(() => document.querySelector('#saved').textContent === '已保存')
  await p.reload()
  await p.locator('.tile .open').filter({hasText:'T20 · 北岬港'}).first().click()
  await p.waitForSelector('.brIndependent')
  assert.equal(await p.locator(red).count(),1)
  await menu(p,'借船接驳','推演与修订')
  assert.match(await p.innerText('.brDetails'),/邻港不再出借船只/)
  await btn(p,'查看影响范围').click()
  await p.waitForSelector('#impactReturn')
  await drop(p,backup.result)
  await p.waitForSelector('#tabs .tab:nth-child(2)')
  assert.notEqual(replies.get('dropBackup').id,w.id)
  assert.deepEqual(replies.get('dropBackup').graph.records,w.graph.records)
  assert.equal(await status(p,'陆路储备'),null)
  assert.equal(await status(p,'码头调度'),'待核')
  assert.equal(await p.isVisible('#impactReturn'),false)
  assert.equal(await status(p,'首批清单'),'独立保留')
  await menu(p,'首批清单','否决当前方向')
  await confirm(p,'确认否决')
  await menu(p,'首批清单','撤回否决')
  await confirm(p,'撤回')
  assert.equal(await status(p,'首批清单'),'独立保留')
  assert.equal(await p.locator(red).count(),1)
}

async function removeSource(p) {
  await menu(p,'借船接驳','移入回收站')
  await confirm(p,'确认移入')
  assert.equal(await status(p,'码头调度'),'来源已移除')
  assert.equal(await status(p,'首批清单'),'独立保留')
  assert.equal(await status(p,'灯塔传说'),null)
  await menu(p,'码头调度','推演与修订')
  assert.match(await p.innerText('.brDetails'),/来源已移除/)
  await btn(p,'输入快照').click()
  assert.match(await p.innerText('.record'),/来源已移除/)
  await p.locator('.record summary').first().click()
  assert.match(await p.innerText('.record'),/借船接驳的原始方案/)
  await p.keyboard.press('Escape')
  await p.click('#undo')
  await p.waitForSelector('.brReview')
  assert.equal(await status(p,'码头调度'),'待核')
  assert.equal(await p.locator('.brMissing').count(),0)
}

export async function checkRejection(p,replies) {
  if (await p.isVisible('#editor')) await p.click('#home')
  await p.setViewportSize({width:1440,height:900})
  await p.emulateMedia({reducedMotion:'no-preference'})
  await drop(p,fixture(),'#hero')
  await p.waitForSelector('.brCard')
  await p.click('#drawer')
  await p.uncheck('#reduceMotion')
  await p.click('#closePanel')
  const before = await camera(p)
  await menu(p,'借船接驳','否决当前方向')
  await btn(p.locator('#buttons'),'取消').click()
  assert.equal(await p.isDisabled('#undo'),true)
  await reject(p,replies)
  await p.fill('#draft','查看影响时写下的草稿')
  await p.click('#impactReturn')
  await settled(p)
  assert.equal(await camera(p),before)
  assert.equal(await p.inputValue('#draft'),'查看影响时写下的草稿')
  await p.keyboard.press('Control+z')
  await p.waitForSelector('.brDenied',{state:'detached'})
  assert.equal(replies.get('undo').view.draft,'查看影响时写下的草稿')
  await p.keyboard.press('Control+Shift+z')
  await p.waitForSelector('.brDenied')
  await p.click('#drawer')
  await p.emulateMedia({reducedMotion:'reduce'})
  await p.waitForSelector('#reduceMotion:disabled')
  assert.equal(await p.locator('.brReview').evaluate(n => getComputedStyle(n).animationName),'none')
  await p.emulateMedia({reducedMotion:'no-preference'})
  await p.waitForSelector('#reduceMotion:enabled')
  await p.check('#reduceMotion')
  await p.click('#closePanel')
  assert.equal(await p.locator('.brReview').evaluate(n => getComputedStyle(n).animationName),'none')
  await menu(p,'借船接驳','推演与修订')
  await btn(p,'查看影响范围').click()
  assert.equal(await p.locator('#plane').evaluate(n => n.getAnimations().length),0)
  await separateGroup(p)
  await history(p,replies)
  await reopen(p,replies)
  await btn(p,'返回原镜头').click()
  await p.setViewportSize({width:840,height:560})
  await p.click('#focus')
  await menu(p,'借船接驳','推演与修订')
  await btn(p,'查看影响范围').click()
  assert.ok(await p.isVisible('#impactReturn'))
  assert.ok(parseInt(await p.innerText('#scale')) > 45)
  assert.ok(await p.locator(red).isVisible())
  await p.waitForSelector('#toast',{state:'hidden',timeout:5000})
  await shot(p,'05-narrow')
  await removeSource(p)
  await p.reload()
  console.log('PASS T20 preview, scoped red lines, mixed inputs, ordinary exclusions, cycle, motion, camera, context, undo/redo, retention, reload and v15 archive')
}

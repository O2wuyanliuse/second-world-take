import assert from 'node:assert/strict'
import {drop} from './exchange.mjs'

const click=(p,name)=>p.getByRole('button',{name,exact:true}).click()
const closed=p=>p.waitForSelector('#dialog',{state:'hidden'})
const shot=(p,id)=>p.screenshot({path:'build/fusion-'+id+'.png'})
async function seed(p,name,first) {
  await p.click('#hero .create')
  await p.getByLabel('世界名称').fill(name)
  await p.click('#buttons .primary')
  await closed(p)
  if (first) await click(p,'跳过引导')
  for (const title of ['灯塔',name+'私有笔记']) {
    await p.fill('#draft',title)
    await p.press('#draft','Enter')
    await p.waitForSelector('.node b:text-is("'+title+'")')
  }
  await p.click('#home')
  await p.locator('.open').filter({hasText:name}).waitFor()
}
async function branch(p,name,parents) {
  await click(p,'融合两个世界')
  await p.getByLabel('衍生世界名称').fill(name)
  const create=p.getByRole('button',{name:'创建衍生世界'})
  assert.ok(await create.isDisabled())
  for (const [i,id] of parents.entries()) {
    const side=p.locator('.fusionSide').nth(i)
    await side.locator('select').selectOption(id)
    await side.getByLabel('灯塔',{exact:true}).check()
  }
  assert.match(await p.innerText('#buttons'),/同名对象会分开保留/)
  if (name==='晨港') {
    const title=p.getByLabel('衍生世界名称')
    await title.fill('')
    assert.ok(await create.isDisabled())
    assert.match(await p.innerText('#buttons'),/给新世界起名/)
    const first=p.locator('.fusionSide').first()
    await first.locator('select').selectOption('')
    await first.locator('select').selectOption(parents[0])
    assert.ok(await first.getByLabel('灯塔',{exact:true}).isChecked())
    await title.fill(name)
    p.once('dialog',d=>d.dismiss())
    await p.click('#dismiss')
    assert.equal(await title.inputValue(),name)
    await shot(p,'select')
  }
  await create.click()
  await closed(p)
  await p.waitForSelector('.node')
  assert.deepEqual(await p.locator('.node b').allTextContents(),['灯塔','灯塔'])
  assert.equal(await p.locator('.tag').count(),0)
}
export async function checkFusion(p,calls,replies) {
  try {
    assert.ok(await p.isHidden('#fusion'))
    await seed(p,'北海',true)
    const a=replies.get('create').id
    assert.ok(await p.isHidden('#fusion'))
    await seed(p,'南海',false)
    const b=replies.get('create').id
    await p.setViewportSize({width:840,height:560})
    await click(p,'融合两个世界')
    await p.locator('#buttons button').first().click()
    await closed(p)
    assert.equal(calls.filter(x=>x==='fuse').length,0)
    const ids=[]
    for (const name of ['晨港','昼港','夜港']) {
      await branch(p,name,[a,b])
      const w=replies.get('fuse')
      ids.push(w.id)
      assert.deepEqual(w.graph.origins.map(o=>o.world),[a,b])
      assert.equal(new Set(w.graph.nodes.map(n=>n.id)).size,2)
      assert.equal(w.graph.records.length,0)
      assert.equal(w.view.draft,'')
      if (name==='晨港') {
        await p.locator('.node b').first().dblclick()
        await p.fill('[name=title]','晨塔')
        await p.click('#buttons .primary')
        await closed(p)
        await p.click('#worldName')
        await click(p,'查看来源与对象')
        assert.match(await p.innerText('.fusionPanel'),/灯塔 → 晨塔/)
        await shot(p,'origin')
        await click(p,'关闭')
      }
      await p.click('#home')
      await p.locator('.open').filter({hasText:name}).waitFor()
    }
    assert.equal(new Set(ids).size,3)
    await p.reload()
    await click(p,'世界关系')
    assert.equal(await p.locator('.originRow').count(),3)
    await p.setViewportSize({width:1280,height:800})
    await shot(p,'graph')
    await click(p.locator('.originRow').filter({hasText:'晨港'}),'打开世界')
    await p.waitForSelector('.node b:text-is("晨塔")')
    const current=replies.get('open')
    const pack=await p.evaluate(id=>window.request({op:'testRejectionBackup',id,token:-804}),current.id)
    await drop(p,pack.result)
    await p.waitForSelector('#tabs .tab:nth-child(2)')
    assert.deepEqual(replies.get('dropBackup').graph.origins,current.graph.origins)
    for (const id of [a,b,...ids.slice(1)]) {
      const row=await p.evaluate(id=>window.request({op:'open',id,token:-805}),id)
      assert.ok(row.result.graph.nodes.every(n=>n.title!=='晨塔'))
    }
    assert.ok(!calls.some(op=>/assistant|dsh|tool|geography/i.test(op)))
    console.log('PASS T43 select two worlds, cancel, homonyms, three branches, edit in isolation, origins, reload, restore')
  } catch(e) {
    console.log((await p.innerText('body')).slice(-400))
    await shot(p,'failure')
    throw e
  }
}

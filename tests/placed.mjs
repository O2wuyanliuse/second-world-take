import { moreAction } from './aiMenu.mjs'
// Exercise panels on the actual stage using archived fictional documents.
import assert from 'node:assert/strict'

const click=(p,name)=>p.getByRole('button',{name,exact:true}).click()
const text=(p,name,v)=>p.getByLabel(name,{exact:true}).fill(v)
const shot=(p,name)=>p.screenshot({path:'build/placed-'+name+'.png'})

async function work(p){
  await moreAction(p,'workHub')
  await text(p,'作品名称','浅湾来信')
  await click(p,'创建作品')
  await click(p,'＋ 添加设定')
  await text(p,'设定名称','进港暗号')
  await text(p,'设定内容','灯塔闪三下，风声里有一段弦音。')
  await click(p,'保存设定')
  await p.waitForSelector('.workList')
  await click(p.locator('#dialog'),'放置作品面板')
  await p.waitForSelector('.workSheet p:text("灯塔闪三下")')
  await p.dblclick('.workSheet .sheetHead b')
  assert.ok(await p.isHidden('.workSheet .sheetBody'))
  await p.dblclick('.workSheet .sheetHead b')
  assert.ok(await p.isVisible('.workSheet .sheetBody'))
}

export async function verifyPlaced(p,calls,replies){
  p.setDefaultTimeout(8500)
  try{
    await p.locator('.tile .open').filter({hasText:'鸣潮港'}).first().click()
    await p.click('#materials')
    await p.locator('.sourceRow button').filter({hasText:'灯船来信'}).first().click()
    await click(p.locator('#dialog'),'放在画布')
    await p.waitForSelector('.sourceSheet p:text("灯手说")')
    await p.click('.sourceSheet button:text-is("查阅原件与出处")')
    await p.waitForSelector('.evOpen')
    await p.click('#dismiss')
    await work(p)
    await p.click('#focus')
    await p.waitForTimeout(280)
    await p.mouse.click(174,158,{button:'right'})
    await p.click('#context button:text-is("在此放置年表")')
    await p.waitForSelector('.timeSheet')
    const r=await p.locator('.timeSheet').boundingBox()
    assert.ok(Math.abs(r.x+r.width/2-174)<3)
    assert.ok(Math.abs(r.y+r.height/2-158)<3)
    await p.click('#focus')
    await p.waitForTimeout(310)
    await shot(p,'source')
    await p.click('#studioHub')
    await click(p,'外观与工具')
    await p.selectOption('[aria-label="世界配色"]','暮色')
    await p.selectOption('[aria-label="固定工具"]','time')
    await click(p,'保存外观')
    await p.waitForSelector('#dialog',{state:'hidden'})
    assert.equal(replies.get('change').graph.studio.theme,'暮色')
    await p.reload()
    await p.click('#resumeWorld')
    await p.waitForSelector('.sourceSheet p:text("灯手说")')
    assert.equal(await p.locator('.worldSheet').count(),3)
    await p.click('#studioFav')
    await p.waitForSelector('.chronBook')
    await p.click('#dismiss')
    assert.ok(!calls.some(op=>/assistant|dsh|geography|tool/i.test(op)))
    console.log('PASS U01/02/08 source, original, work, fold, contextual exact placement, fit, theme, favorite, resume and reload')
  }catch(error){
    await shot(p,'failure')
    console.error((await p.innerText('body')).slice(-280))
    throw error
  }
}

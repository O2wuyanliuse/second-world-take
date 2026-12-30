// Exercise the offline desktop marker without granting permissions or accessing a real client.
import assert from 'node:assert/strict'
import { assistantTask, moreAction } from './aiMenu.mjs'
import { MAX_TEXT } from '../ui/roundtrip.js'

const btn = (p,name) => p.locator('#dialog').getByRole('button',{name,exact:true})
const shot = (p,key) => p.screenshot({path:'build/assist-care-'+key+'.png'})
const closed = p => p.waitForSelector('#dialog',{state:'hidden'})

async function offline(p,calls) {
  await p.evaluate(() => document.querySelectorAll('.offlineMark').forEach(el => { el.hidden = false }))
  await assistantTask(p,'assistantSetup')
  assert.match(await p.innerText('.setupLead'),/本机模拟/)
  assert.ok(await btn(p,'继续接入').isDisabled())
  await p.check('.setupCheck input')
  await btn(p,'继续接入').click()
  await p.waitForSelector('.setupConfig')
  await p.getByLabel('目标工作台').selectOption('harness')
  for (const mode of ['tools','direct']) {
    await p.getByLabel('希望使用的方式').selectOption(mode)
    assert.match(await p.innerText('.setupRoute'),/离线模拟/)
    assert.ok(await p.isHidden('.setupVersion'))
  }
  await shot(p,'setup')
  await btn(p,'返回首页').click()
  await closed(p)
  assert.ok(!calls.includes('clientVersion'))
}

async function empty(p) {
  await p.click('#hero .create')
  await p.getByLabel('世界名称',{exact:true}).fill('冬渡')
  await p.click('#buttons .primary')
  await closed(p)
  await p.click('#firstUseGuide button:text-is("跳过引导")')
  await p.click('#assistHub')
  assert.match(await p.innerText('#aiScope'),/先添加对象或导入/)
  await p.click('#roundtrip')
  await p.waitForSelector('.rt')
  assert.equal(await btn(p,'下一步：整理提问').count(),0)
  await shot(p,'empty')
  await btn(p,'去资料库导入').click()
  await p.waitForSelector('.materials-box')
  await p.keyboard.press('Escape')
  await closed(p)
  await moreAction(p,'workHub')
  await p.getByLabel('作品名称',{exact:true}).fill('渡船笔记')
  await btn(p,'创建作品').click()
  await p.waitForSelector('.workList')
  await btn(p,'返回画布').click()
  await closed(p)
  await moreAction(p,'markdown')
  assert.match(await p.innerText('.mdBox'),/已保存 1 部作品.*添加到画布/)
  assert.ok(await btn(p,'另存为 .md').isDisabled())
  assert.ok(await btn(p,'读者版预览').isDisabled())
  assert.equal(await p.innerText('#formError'),'')
  await shot(p,'export-empty')
  await p.keyboard.press('Escape')
  await closed(p)
}

async function manual(p,calls,replies) {
  await assistantTask(p,'roundtrip')
  await btn(p,'去添加对象').click()
  await p.fill('[name=title]','渡客')
  await p.click('#buttons .primary')
  await closed(p)
  await p.waitForSelector('.node')
  const count = () => calls.filter(op => op === 'change').length
  const before = count()
  await assistantTask(p,'roundtrip')
  await p.locator('.rtGroup input').first().check()
  await btn(p,'下一步：整理提问').click()
  await p.getByLabel('要问的问题').fill('他去了哪里？')
  await btn(p,'下一步：粘贴回复').click()
  const all = btn(p,'整段转为待审候选')
  const text = '他暂住在北岸。'
  await p.fill('.rtReply',text)
  await btn(p,'解析回复').click()
  assert.match(await p.innerText('.rtStatus'),/本页保留/)
  assert.ok(await all.isVisible())
  await shot(p,'free')
  await p.fill('.rtReply','字'.repeat(MAX_TEXT+1))
  await btn(p,'解析回复').click()
  assert.ok(await all.isHidden())
  assert.match(await p.innerText('.rtProblems'),/请选中一段/)
  await p.fill('.rtReply',text)
  await btn(p,'解析回复').click()
  assert.equal(count(),before)
  await all.click()
  await p.waitForSelector('.rtSave:text("候选已保存")')
  assert.equal(count(),before+1)
  const graph = replies.get('change').graph
  assert.equal(graph.candidates[0].text,text)
  assert.equal(graph.claims.length,0)
  assert.ok(await btn(p,'确认写入').isDisabled())
  await btn(p,'完成').click()
  await closed(p)
  await assistantTask(p,'roundtrip')
  await p.waitForSelector('.rtCandidate')
  await btn(p,'完成').click()
  await closed(p)
}

async function exports(p,calls) {
  const start = calls.length
  for (const method of ['Escape','dismiss','cancel']) {
    await moreAction(p,'markdown')
    await btn(p,'世界 JSON').click()
    await p.waitForSelector('.exchangeCounts')
    if (method === 'Escape') await p.keyboard.press('Escape')
    else if (method === 'dismiss') await p.click('#dismiss')
    else await p.click('#buttons button:text-is("取消")')
    await p.waitForSelector('.mdBox')
    if (method === 'Escape') await p.keyboard.press('Escape')
    else await p.click('#dismiss')
    await closed(p)
  }
  await moreAction(p,'markdown')
  await btn(p,'读者版预览').click()
  await p.waitForSelector('.readerPage')
  assert.ok(await btn(p,'导出读者稿').isDisabled())
  await p.keyboard.press('Escape')
  await closed(p)
  assert.ok(!calls.slice(start).some(op => ['change','share','markdown','readerPage','exchangeSave'].includes(op)))
}

export async function checkAssistCare(p,calls,replies) {
  p.setDefaultTimeout(7500)
  await p.setViewportSize({width:840,height:560})
  try {
    await offline(p,calls)
    await empty(p)
    await manual(p,calls,replies)
    await exports(p,calls)
    assert.ok(!calls.some(op => /assistant|tool|send|geography|dsh/i.test(op)))
    console.log('PASS simulation disclosure, start from empty, manual review, work scope, reader and JSON back/close')
  } catch (error) {
    await shot(p,'error')
    throw error
  }
}

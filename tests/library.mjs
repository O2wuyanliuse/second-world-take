import assert from 'node:assert/strict'
import { moreAction } from './aiMenu.mjs'

const click = (p,name) => p.locator('#dialog').getByRole('button',{name,exact:true}).click()
const shot = async (p,name) => {
  await p.mouse.move(3,3)
  await p.screenshot({path:'build/library-'+name+'.png'})
  const fits = await p.evaluate(() => {
    const dialog = document.querySelector('#dialog')
    return dialog.scrollHeight <= dialog.clientHeight + 1 && dialog.scrollWidth <= dialog.clientWidth + 1 &&
      [...document.querySelectorAll('.library .sourceText')].every(t => t.clientHeight >= 120)
  })
  assert.ok(fits,name + ' exceeded available reading space')
}

async function start(p) {
  await p.click('#hero .create')
  await p.getByLabel('世界名称',{exact:true}).fill('孤帆夜航')
  await p.click('#buttons .primary')
  await p.click('#firstUseGuide button:text-is("跳过引导")')
  await p.click('#materials')
  await p.waitForSelector('.materials-empty')
  await shot(p,'empty')
  const items = [
    ['01-夜泊.txt','第一章　夜泊\n潮声落下，白塔的灯亮了。\n沈舟的船停在旧码头。他没有上岸。\n月色从船舷漫到他的掌心。\n阿禾问：“你在等谁？”\n“等一艘没有挂灯的船。”'],
    ['02-回澜.txt','第二章　回澜\n沈舟推开木门。\n又一个潮汐过去了。'],
    ['03-港口设定.md','# 渡月港\n地点：渡月港，北侧的小港。\n门外仍在落雪。']
  ]
  await p.setInputFiles('.materials-bar input:not([webkitdirectory])',
    items.map(([name,text]) => ({name,buffer:Buffer.from(text),mimeType:'text/plain'})))
  await p.waitForSelector('.sourceCount:text("选中 3")')
  assert.ok(await p.isHidden('.sourceMeta'))
  await shot(p,'import')
  await p.setViewportSize({width:840,height:560})
  await p.click('.sourceDetails summary')
  assert.equal(await p.getByLabel('文本编码').inputValue(),'utf-8')
  assert.equal(await p.getByLabel('章节',{exact:true}).inputValue(),'01-夜泊')
  await shot(p,'details')
  await click(p,'导入 3 份')
  await p.waitForSelector('#dialog',{state:'hidden'})
}

async function read(p) {
  await p.click('#materials')
  await p.waitForSelector('.sourceText section')
  assert.match(await p.innerText('.libraryScope'),/当前.*夜泊/)
  assert.doesNotMatch(await p.innerText('.library'),/指纹|utf-8|文本编码|行 1|快照|找类似/)
  assert.equal(await p.locator('.simFind').count(),1)
  assert.ok(await p.isDisabled('.simFind'))
  await shot(p,'small')
  await p.setViewportSize({width:1280,height:800})
  await shot(p,'read')
  const first = p.locator('.sourceText section').first()
  await first.focus()
  await p.keyboard.press('ArrowDown')
  await p.keyboard.press('Enter')
  assert.match(await p.innerText('.paragraphTools'),/行 2/)
  await p.locator('.sourceText section').nth(2).click()
  assert.match(await p.innerText('.paragraphTools'),/行 3/)
  await click(p,'查找相似段落')
  await p.waitForSelector('.simArea')
  await click(p,'返回选段')
  await p.waitForSelector('.selectedText')
  assert.match(await p.innerText('.selectedText'),/旧码头/)
  const search = p.getByLabel('搜索文件、作品或章节')
  await search.fill('旧港设定')
  await p.waitForSelector('.libraryNoMatch')
  assert.ok(await p.isDisabled('.libraryActions button:first-child'))
  await search.fill('')
  await p.waitForSelector('.evOpen')
  assert.equal(await p.locator('.sourceRow.active').count(),1)
  await p.getByLabel('选择 01-夜泊.txt').check()
  await search.fill('回澜')
  await p.waitForSelector('.sourceText section:has-text("推开木门")')
  assert.equal(await p.locator('.sourceRow:visible').count(),1)
  await click(p,'全选结果')
  await p.waitForSelector('.revOpen:text("对比所选")')
  assert.match(await p.innerText('.libraryScope'),/已选 2 份.*筛选外 1/)
  await shot(p,'multiple')
  await click(p,'核对设定与关系')
  assert.equal(await p.locator('[aria-label="用哪份设定稿对照"] option').count(),3)
  await click(p,'返回')
  await p.waitForSelector('.sourceText')
  assert.equal(await p.locator('.sourceRow input:checked').count(),2)
  await click(p,'回到画布')
}

export async function checkLibrary(p,calls,replies) {
  p.setDefaultTimeout(8000)
  try {
    await start(p)
    const writes = calls.filter(op => op === 'change').length
    assert.equal(replies.get('change').graph.sources.length,3)
    await read(p)
    assert.equal(calls.filter(op => op === 'change').length,writes)
    for (const palette of ['松林','暮色','羊皮卷','水墨']) {
      await moreAction(p,'appearance')
      await click(p,palette)
      await click(p,'保存外观')
      await p.waitForSelector('#dialog',{state:'hidden'})
      await p.click('#materials')
      await p.waitForSelector('.evOpen')
      await shot(p,palette)
      await click(p,'回到画布')
    }
    assert.ok(!calls.some(op => /assistant|dsh|geography|tool/i.test(op)))
    console.log('PASS library reading, metadata, paragraph focus and return, filtered selection, scope, width, palette, no implicit changes')
  } catch(error) {
    await p.screenshot({path:'build/library-failure.png'})
    throw error
  }
}

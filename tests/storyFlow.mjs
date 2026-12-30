import assert from 'node:assert/strict'

const sample = [
  '第一章 返城',
  '唐岑推开虚掩的门。她曾经干过几桩见不得人的差事，习惯先打量周围。',
  '两年的奔波让她不再信任陌生人。她恨不得立刻离开。',
  '唐岑是北砚城的修钟师。她的故乡是青槐镇。',
  '她低声说：“过桥必须付钱。”',
  '唐岑加入了清晖公会。她后来不得不借宿在旧客栈。',
  '第二章 潮期',
  '她的故乡是柳湾。',
  '港务署规定，所有入港船只必须悬挂白灯。'
]
const click = (p,name)=>p.locator('#dialog').getByRole('button',{name,exact:true}).click()
const shot = (p,name)=>p.screenshot({path:'build/fiction-'+name+'.png'})
const close = p=>p.waitForSelector('#dialog',{state:'hidden'})

async function enter(p) {
  await p.click('#hero .create')
  await p.getByLabel('世界名称',{exact:true}).fill('返城 · 钟楼')
  await p.click('#buttons .primary')
  await p.click('#firstUseGuide button:text-is("跳过引导")')
  await p.click('#materials')
  await p.setInputFiles('.materials-bar input:not([webkitdirectory])',
    {name:'灯影.txt',mimeType:'text/plain',buffer:Buffer.from(sample.join('\n'))})
  await p.waitForSelector('.sourceCount:text("选中 1")')
  await shot(p,'import')
  await click(p,'导入并整理')
  await p.waitForSelector('.profileEntry')
}

async function checkProfile(p) {
  const list = await p.innerText('.outlineList')
  assert.match(list,/修钟师|唐岑/)
  assert.doesNotMatch(list,/不得不|见不得|恨不得|过桥必须|两年的|她低声/)
  assert.equal(await p.locator('.profileEntry button:text-is("唐岑")').count(),1)
  await p.getByLabel('选取 唐岑',{exact:true}).check()
  const body = p.getByLabel('卡片上写什么',{exact:true})
  assert.equal(await body.inputValue(),'身份 · 北砚城的修钟师')
  const clue = p.locator('.profileQuote').filter({hasText:'青槐镇'})
  await shot(p,'profile')
  assert.equal(await clue.locator('input').isChecked(),false)
  assert.doesNotMatch(await p.innerText('.outlineDetail'),/柳湾/)
  await clue.locator('input').check()
  assert.match(await body.inputValue(),/指代待核.*青槐镇/)
  await clue.getByRole('button',{name:'核对原文'}).click()
  await p.waitForSelector('.evBlock mark:text("青槐镇")')
  await click(p,'返回整理')
  assert.match(await body.inputValue(),/青槐镇/)
  await shot(p,'quotes')
}

async function recoverSelection(p) {
  const term = p.getByLabel('原文关键词')
  await term.fill('虚掩')
  await click(p,'查找原句')
  const excerpt = p.getByLabel('选取 虚掩',{exact:true})
  await excerpt.check()
  p.once('dialog',d => d.dismiss())
  await click(p,'回到整理结果')
  assert.equal(await term.inputValue(),'虚掩')
  assert.ok(await excerpt.isChecked())
  await excerpt.uncheck()
  await click(p,'回到整理结果')
  await click(p,'核对设定与关系')
  await click(p,'唐岑')
  const quotes = p.locator('.crossQuote input')
  const kept = await quotes.evaluateAll(items=>items.map(e=>e.checked))
  for (const [i,keep] of kept.entries()) if (keep) await quotes.nth(i).uncheck()
  await p.getByLabel('筛选核对结果').fill('无人匹配')
  await click(p,'预览画布')
  assert.match(await p.innerText('#formError'),/唐岑.*勾选一条原句/)
  assert.equal(await p.getByLabel('卡片名称',{exact:true}).inputValue(),'唐岑')
  for (const [i,keep] of kept.entries()) if (keep) await quotes.nth(i).check()
  await click(p,'返回')
}

async function returnTrip(p,calls) {
  const change = calls.filter(op=>op==='change').length
  const name = p.getByLabel('卡片名称',{exact:true})
  const pick = text => p.getByLabel('选取 '+text,{exact:true})
  await name.fill('唐师傅')
  const filter = p.getByLabel('筛选线索类型')
  await filter.selectOption('地点')
  await click(p,'核对设定与关系')
  assert.ok(await pick('唐师傅').isChecked())
  await click(p,'唐师傅')
  await name.fill('唐先生')
  const line = pick('唐先生 → 加入 → 清晖公会')
  await line.check()
  await click(p,'清晖公会')
  assert.match(await p.getByLabel('卡片内容',{exact:true}).inputValue(),/唐先生 → 加入 → 清晖公会/)
  await p.getByLabel('筛选核对结果').fill('加入')
  await click(p,'返回')
  assert.equal(await filter.inputValue(),'地点')
  await filter.selectOption('')
  assert.ok(await pick('唐先生').isChecked())
  assert.ok(await pick('清晖公会').isChecked())
  await click(p,'核对设定与关系')
  assert.equal(await p.getByLabel('筛选核对结果').inputValue(),'加入')
  assert.ok(await line.isChecked())
  await shot(p,'roundtrip')
  await click(p,'预览画布')
  assert.equal(await p.locator('.crossPlan svg line').count(),1)
  await click(p,'返回调整')
  await click(p,'返回')
  await pick('清晖公会').uncheck()
  await click(p,'唐先生')
  await name.fill('唐岑')
  await click(p,'核对设定与关系')
  await p.getByLabel('筛选核对结果').fill('')
  assert.ok(!await pick('唐岑 → 加入 → 清晖公会').isChecked())
  await click(p,'返回')
  assert.equal(calls.filter(op=>op==='change').length,change)
}

export async function storyFlow(p,calls,replies){
  p.setDefaultTimeout(10000)
  p.on('pageerror',e=>console.error(e.message))
  try{
    await enter(p)
    const before = calls.filter(c=>c==='change').length
    await checkProfile(p)
    await recoverSelection(p)
    await returnTrip(p,calls)
    const scans = calls.filter(op => op === 'sourceBlocks').length
    await click(p,'核对设定与关系')
    await p.waitForSelector('.crossList')
    assert.ok(await p.getByLabel('选取 唐岑',{exact:true}).isChecked())
    const search = p.getByLabel('筛选核对结果')
    await search.fill('没有这样的句子')
    assert.match(await p.innerText('.crossSummary'),/隐藏了 1 项/)
    await click(p,'帮我勾选')
    assert.equal(await search.inputValue(),'没有这样的句子')
    await search.fill('')
    assert.equal(await p.locator('.crossList input:checked').count(),1)
    await click(p,'唐岑')
    assert.match(await p.getByLabel('卡片内容',{exact:true}).inputValue(),/青槐镇/)
    assert.equal(calls.filter(op => op === 'sourceBlocks').length,scans)
    await click(p,'返回')
    await p.waitForSelector('.outlineBox')
    await p.setViewportSize({width:840,height:560})
    await shot(p,'narrow')
    await click(p,'预览所选 · 1')
    assert.equal(calls.filter(c=>c==='change').length,before)
    await click(p,'确认添加')
    await close(p)
    const g = replies.get('change').graph
    assert.equal(g.nodes.length,1)
    assert.equal(g.links.length,0)
    assert.equal(g.nodes[0].title,'唐岑')
    assert.equal(g.claims[0].evidence.length,2)
    assert.ok(g.claims[0].layer.review)
    assert.equal(g.claims[0].layer.truth,'未知')
    await p.reload()
    await p.click('#resumeWorld')
    await p.waitForSelector('.node b:text-is("唐岑")')
    await p.click('#materials')
    await p.waitForSelector('.sourceText section')
    await shot(p,'library')
    await click(p,'核对设定与关系')
    await click(p,'开始核对')
    await p.waitForSelector('.crossList')
    assert.doesNotMatch(await p.innerText('.crossList'),/见不得|恨不得|两年的|她低声/)
    await click(p,'唐岑')
    assert.equal(await p.getByLabel('卡片内容',{exact:true}).inputValue(),'身份 · 北砚城的修钟师')
    await p.keyboard.press('Escape')
    await p.click('#undo')
    await p.waitForSelector('.node',{state:'detached'})
    assert.equal(replies.get('undo').graph.sources.length,1)
    assert.ok(!calls.some(op=>/assistant|dsh|geography|tool/i.test(op)))
    console.log('PASS unlabelled prose in both entry points, selective inference, review, reopen, undo and narrow view')
  }catch(error){
    await shot(p,'failure')
    console.error((await p.innerText('body')).slice(-410))
    throw error
  }
}

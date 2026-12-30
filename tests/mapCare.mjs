import assert from 'node:assert/strict'

const click = (p,name) => p.locator('#dialog').getByRole('button',{name,exact:true}).click()
const field = (p,name) => p.getByLabel(name,{exact:true})
const closed = p => p.waitForSelector('#dialog',{state:'hidden'})
const shot = (p,id) => p.screenshot({path:'build/map-care-'+id+'.png'})
const camera = p => p.locator('#plane').evaluate(el => el.style.transform)

async function firstPair(p) {
  await p.setViewportSize({width:840,height:560})
  await p.click('#quickClock')
  await field(p,'世界名称').fill('初次放置年表')
  await p.click('#buttons .primary')
  await click(p,'填写年份，建立年代')
  await field(p,'年代名称').fill('北境洪水')
  await field(p,'年代起年').fill('100')
  await field(p,'年代止年').fill('310')
  await field(p,'新建开始事件').fill('雪国立碑')
  await field(p,'新建结束事件').fill('淮水初定')
  await click(p,'创建年代')
  await p.waitForSelector('.eraJump')
  const before = await camera(p)
  await click(p,'放在画布')
  await closed(p)
  await p.waitForSelector('#timeThreads path:nth-child(2)')
  const visible = await p.evaluate(() => {
    const rect = selector => document.querySelector(selector).getBoundingClientRect()
    const items = document.querySelectorAll('.node,.timeSheet')
    return items.length === 3 && [...items].every(item => {
      const r = item.getBoundingClientRect()
      return r.left > rect('.rail').right && r.right < innerWidth &&
        r.top > rect('#toolbar').bottom && r.bottom < rect('#timeDock').top
    })
  })
  assert.ok(visible,'The first timeline panel and both event cards must fit')
  await shot(p,'pair')
  await p.click('#backToSheet')
  assert.equal(await camera(p),before)
  await p.click('#timeline')
  console.log('PASS first timeline placement fits two events and preserves the prior camera')
}

async function keepDraft(p, messages) {
  await p.click('#map')
  await click(p,'关闭')
  await closed(p)
  assert.equal(messages.length,0,'A pristine blank map must not prompt')
  await p.click('#map')
  await click(p,'折线')
  await field(p,'地物名称').fill('引水河')
  for (const [x,y] of [[71,83],[160,140],[284,98],[354,158]]) {
    await p.locator('.mapCanvas').click({position:{x,y}})
  }
  const points = field(p,'坐标 · 每行一组 x,y')
  const drawn = await points.inputValue()
  assert.equal(drawn.split('\n').length,4)
  await click(p,'折线')
  assert.equal(messages.length,0)
  await click(p,'区域')
  await click(p,'新建空图')
  await p.keyboard.press('Escape')
  await p.click('#dismiss')
  await click(p,'关闭')
  assert.equal(messages.length,5)
  assert.equal(await field(p,'地物名称').inputValue(),'引水河')
  assert.equal(await points.inputValue(),drawn)
  await shot(p,'sketch')
  await click(p,'完成地物')
  await p.keyboard.press('Escape')
  await p.click('#dismiss')
  assert.equal(messages.length,7)
  assert.ok(await p.isVisible('.mapCanvas'))
  console.log('PASS mode, reset, Escape, close icon and footer protect shapes and completed local edits')
}

async function blankMap(p,messages) {
  const count = messages.length
  await p.click('#map')
  await click(p,'新建空图')
  await p.click('.mapSettings summary')
  await field(p,'地图名称').fill('西川舆图')
  await field(p,'图宽（公里，可空）').fill('1800')
  await click(p,'关闭')
  assert.equal(messages.length,count+1)
  assert.equal(await field(p,'地图名称').inputValue(),'西川舆图')
  assert.equal(await field(p,'图宽（公里，可空）').inputValue(),'1800')
}

export async function checkMapCare(p,calls,replies) {
  p.setDefaultTimeout(7000)
  const messages = []
  let discard = false
  const confirm = async dialog => {
    messages.push(dialog.message())
    if (discard) await dialog.accept()
    else await dialog.dismiss()
  }
  p.on('dialog',confirm)
  try {
    await firstPair(p)
    const writes = () => calls.filter(op => op === 'map').length
    const before = writes()
    await keepDraft(p,messages)
    assert.equal(writes(),before)
    await click(p,'保存地图')
    await closed(p)
    assert.equal(writes(),before+1)
    const river = replies.get('map').graph.maps[0].features[0]
    assert.equal(river.name,'引水河')
    assert.equal(river.points.length,4)
    await blankMap(p,messages)
    discard = true
    await p.click('#dismiss')
    await closed(p)
    assert.equal(messages.length,9)
    await p.click('#map')
    await p.waitForSelector('.mapCanvas')
    await p.keyboard.press('Escape')
    await closed(p)
    await p.click('#moreHub')
    await p.click('#appearance')
    await p.click('#dismiss')
    await closed(p)
    assert.equal(messages.length,9,'Map listeners must not outlive the map dialog')
    assert.equal(writes(),before+1)
    console.log('PASS blank map metadata, discard, save once and guard cleanup')
  } catch (error) {
    await shot(p,'failure')
    throw error
  } finally {
    p.off('dialog',confirm)
  }
}

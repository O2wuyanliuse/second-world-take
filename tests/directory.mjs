// Synthetic placements saved through the same isolated Bridge as the gesture tests.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export function sample() {
  const rows = [
    ['地点','雾灯塔','北岬的石塔，冬夜燃蓝色灯油。',-370,-100],
    ['地点','雾灯塔','外海浮标上的木塔。',410,0],
    ['组织','海图局','测绘北部群岛，保管三套海图。',0,0],
    ['人物','陆青','值守外海的引航员。',410,-205],
    ['人物','白栎','绘图师，每月出海两次。',0,-205],
    ['事件','潮汐观测','每逢朔月记录潮线。',410,205],
    ['设定','潮汐历','以初潮为每月第一日。',0,205],
    ['地点','北岬','玄武岩峭壁下的避风港。',-370,100],
    ['组织','西湾船行','经营群岛间的短途客船。',-780,0],
    ['地点','潮音湾','旧港以西的浅滩。',-780,205],
    ['事件','新航道试航','入冬前的最后一次试航。',820,0],
    ['问题','谁点亮了旧灯？','查阅交接簿。',820,-205]
  ]
  const nodes = rows.map(([kind,title,body]) => ({ id:randomUUID(), title, kind, body }))
  const id = i => nodes[i].id
  const groupId = randomUUID()
  const placements = rows.map(([, , ,x,y],i) => ({ canvasId:'root', nodeId:id(i), x,y,
    ...([0,7].includes(i) ? { groupId, collapsed:true } : {}) }))
  placements.push({ canvasId:id(2), nodeId:id(0), x:-370, y:0,
    pinned:{ ...nodes[0], body:'旧塔记录，尚未改用蓝色灯油。' } },
    { canvasId:id(2), nodeId:id(1), x:370, y:0 },
    { canvasId:id(3), nodeId:id(1), x:0, y:0, hidden:true })
  const pairs = [[2,0,'管辖'],[2,1,'管辖'],[3,1,'值守'],[4,2,'任职'],[2,5,'安排'],
    [5,6,'依据'],[1,5,'观测点'],[3,4,'同行'],[7,6,'沿用'],[8,7,'停靠'],
    [8,9,'经营'],[1,10,'引航'],[11,10,'线索'],[8,0,'维护'],[3,10,'参与'],
    [2,6,'修订'],[3,11,'提出'],[4,0,'测绘'],[9,7,'相邻'],[6,9,'起源']]
  const links = pairs.map(([a,b,label]) => ({ id:randomUUID(), from:id(a), to:id(b), label }))
  return { name:'雾海群岛', nodes, links, placements }
}

async function capture(page, name) {
  await page.waitForFunction(() => document.querySelector('#saved').textContent === '已保存')
  await page.mouse.move(1190, 715)
  await page.screenshot({ path:'build/t06-' + name + '.png' })
}

async function directory(page, graph) {
  const center = await page.locator('#compose').boundingBox()
  await page.click('#drawer')
  assert.deepEqual(await page.locator('#compose').boundingBox(), center)
  assert.equal(await page.textContent('#matches'), '3 张画布')
  const group = page.locator('#results summary').filter({ hasText:'编组 1' }).first()
  await group.click()
  const member = page.locator('#results button[data-canvas=root]').first()
  assert.ok(await member.isHidden())
  await group.click()
  await capture(page, 'tree')
  await member.click()
  assert.equal(await page.getAttribute('.node.chosen','data-id'), graph.nodes[0].id)
  await page.locator('.foldButton').filter({ hasText:'收起预览' }).click()
  assert.ok(await page.isVisible('.folded'))
  await page.keyboard.press('Control+f')
  await page.fill('#search','雾灯塔')
  const matches = page.locator('#results button')
  assert.equal(await matches.count(),4)
  await page.selectOption('#scope','here')
  assert.equal(await matches.count(),2)
  await page.selectOption('#scope','all')
  await capture(page,'search')
  await matches.filter({ hasText:'固定版本' }).click()
  assert.equal(await page.textContent('#worldName'),'海图局 · 局部')
  assert.match(await page.textContent('.chosen.fixed p'),/旧塔记录/)
  await capture(page,'pinned')
  await page.click('#drawer')
  await page.fill('#search','外海浮标')
  await page.selectOption('#scope','here')
  assert.equal(await matches.count(),1)
  await page.press('#search','Enter')
  assert.equal(await page.getAttribute('.node.chosen','data-id'),graph.nodes[1].id)
  assert.equal(await page.textContent('#worldName'),'海图局 · 局部')
  await page.mouse.move(640,430)
  await page.mouse.wheel(0,3000)
  await page.waitForSelector('#near')
  await page.mouse.wheel(0,-5000)
  await page.waitForFunction(() => document.querySelector('#scale').textContent === '300%')
  assert.equal(await page.textContent('#worldName'),'海图局 · 局部')
  await page.click('#back')
  assert.ok(await page.isHidden('#back'))
  assert.ok(await page.isVisible('.folded.chosen'))
}

async function distance(page) {
  await page.mouse.click(820,170)
  await page.click('#focus')
  await page.click('#scale')
  const original = await page.getAttribute('#plane','style')
  // Straight SVG paths can have a zero-width or zero-height bounding rectangle.
  const count = selector => page.locator(selector).evaluateAll(nodes =>
    nodes.filter(n => getComputedStyle(n).display !== 'none').length)
  const total = await count('.edge')
  const zoomOut = () => page.evaluate(() => {
    for (let i=0; i<6; i++) document.querySelector('#minus').click()
  })
  await zoomOut()
  assert.ok(await page.isVisible('#near'))
  assert.equal(await count('.edge'), await page.locator('.node').count()-1)
  assert.ok(await count('.edge') < total)
  assert.equal(await count('.edgeHit'), await count('.edge'))
  assert.equal(await page.locator('.tag:visible').count(),0)
  await capture(page,'far')
  const fly = () => page.evaluate(() => {
    document.querySelector('#near').click()
    return document.querySelector('#plane').getAnimations().length
  })
  assert.equal(await fly(),1)
  await page.waitForFunction(() => !document.querySelector('#plane').getAnimations().length)
  assert.equal(await page.getAttribute('#plane','style'),original)
  assert.equal(await count('.edge'),total)
  assert.equal(await page.locator('.tag:visible').count(),total)
  await capture(page,'near')
  await page.locator('.edge.secondary').first().dispatchEvent('click')
  await zoomOut()
  assert.equal(await count('.edge.secondary.chosen'),1)
  assert.equal(await count('.edgeHit.secondary.chosen'),1)
  assert.equal(await count('.edge'),await page.locator('.node').count())
  await page.click('#clearSelection')
  assert.equal(await count('.edge.secondary'),0)
  await page.click('#near')
  await page.click('#drawer')
  await page.check('#reduceMotion')
  await page.click('#closePanel')
  await zoomOut()
  assert.equal(await fly(),0)
  assert.ok(await page.isHidden('#back'))
  await page.click('#drawer')
  await page.setViewportSize({ width:840,height:620 })
  assert.ok((await page.locator('#results').boundingBox()).height > 80)
  assert.equal(await page.locator('#compose').evaluate(n => n.offsetLeft),420)
  await page.fill('#search','雾灯塔')
  await page.locator('#results button').first().click()
  assert.equal(await page.locator('#plane').evaluate(n => n.getAnimations().length),0)
  await page.setViewportSize({ width:1280,height:800 })
}

export async function checkDirectory(page, calls) {
  const graph = sample()
  const response = await page.evaluate(graph => window.request({ token:-6, op:'create', graph }),graph)
  assert.ok(response.result,response.error)
  await page.reload()
  const open = () => page.locator('.open').filter({ hasText:graph.name }).click()
  await open()
  await page.fill('#draft','临时校对条目')
  await page.click('#submit')
  await page.waitForSelector('.node.chosen b:text-is("临时校对条目")')
  await page.click('#undo')
  await page.waitForSelector('#redo:enabled')
  const start = calls.length
  await directory(page,graph)
  await distance(page)
  await page.reload()
  await open()
  await page.waitForSelector('#redo:enabled')
  await page.click('#drawer')
  assert.ok(await page.isChecked('#reduceMotion'))
  await page.uncheck('#reduceMotion')
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.waitForFunction(() => document.querySelector('#reduceMotion').disabled)
  assert.ok(await page.isChecked('#reduceMotion'))
  await page.emulateMedia({ reducedMotion:'no-preference' })
  await page.click('#closePanel')
  assert.ok(!calls.slice(start).includes('change'))
  console.log('PASS T06 tree, homonyms, folded member, pin, hidden reference, scope, zoom, motion and no graph edits')
}

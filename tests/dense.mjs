import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

function network() {
  const nodes = ['北境议会','岚港','西湾船行','旧灯塔','海图局','外海哨所','潮汐所','南岸码头']
    .map((title,i) => ({ title, id:randomUUID(), kind:i%2 ? '地点' : '组织', body:'' }))
  const placements = nodes.map((n,i) => ({
    nodeId:n.id, x:i%2 ? 435 : -435, y:(Math.floor(i/2)-1.5)*147 - 28
  }))
  const links = []
  const names = ['管辖','维护','补给','封锁','停靠','巡查','修缮','租用','测绘','委托','驻守','联络','观测','登记','通航','移交']
  for (let i=0; i<4; i++) {
    for (let j=0; j<4; j++) links.push({
      id:randomUUID(), from:nodes[i*2].id, to:nodes[j*2+1].id, label:names[i*4+j]
    })
  }
  links.push({ id:randomUUID(), from:nodes[1].id, to:nodes[0].id, label:'申报' })
  links.push({ id:randomUUID(), from:nodes[0].id, to:nodes[1].id, label:'征税' })
  return { name:'岚港 · 港务网', nodes, placements, links }
}

async function collisions(page) {
  return page.evaluate(() => {
    const boxes = Array.from(document.querySelectorAll('.tag rect,.node'), n => n.getBoundingClientRect())
    return boxes.reduce((sum, a, i) => sum + boxes.slice(i+1).filter(b =>
      b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top).length,0)
  })
}

export async function dense(page) {
  const graph = network()
  const response = await page.evaluate(graph => window.request({ token:-7, op:'create', graph }),graph)
  assert.ok(response.result,response.error)
  await page.reload()
  await page.locator('.open').filter({ hasText:graph.name }).click()
  await page.waitForSelector('.tag')
  const overlap = await collisions(page)
  console.log('Dense label and card overlaps:', overlap)
  await page.screenshot({ path:'build/dense.png' })
  assert.equal(overlap,0)
  const tags = page.locator('.tag')
  assert.equal(await tags.count(),18)
  for (const tag of await tags.all()) await tag.click({ modifiers:['Shift'] })
  assert.equal(await page.textContent('#count'),'18 条关系')
  await page.click('#clearSelection')
  await tags.nth(6).click()
  assert.equal(await page.inputValue('#relationName'),graph.links[6].label)
  await page.click('#dismiss')
  await page.click('#minus')
  await page.click('#scale')
  assert.equal(await collisions(page),0)
  console.log('PASS dense crossing, parallel and reverse labels, selection and editing')
}

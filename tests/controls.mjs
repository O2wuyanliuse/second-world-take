import assert from 'node:assert/strict'

const shot = (p, name) => p.screenshot({path:'build/controls-' + name + '.png'})
const button = (p, name) => p.getByRole('button', {name, exact:true})
const click = (p, name) => button(p.locator('#dialog'), name).click()
const style = (locator, property) => locator.evaluate((b,k) => getComputedStyle(b)[k], property)

async function examples(p) {
  await p.click('#quickClock')
  await p.getByLabel('世界名称',{exact:true}).fill('落星港')
  await p.click('#buttons .primary')
  await p.waitForSelector('.historyStart')
  await p.mouse.move(5, 5)
  await shot(p, 'years')
  const choices = p.locator('.historyStart button')
  const surfaces = await choices.evaluateAll(items => items.map(item => {
    const s = getComputedStyle(item)
    return [s.backgroundColor,s.fontWeight,s.borderRadius,s.color,s.fontSize,s.height]
  }))
  await click(p, '返回画布')
  await p.click('#map')
  await p.waitForSelector('.mapCanvas')
  await p.mouse.move(5,5)
  await p.waitForTimeout(160)
  await shot(p, 'map')
  assert.deepEqual(surfaces[0], surfaces[1])
}

export async function checkControls(p, calls) {
  p.setDefaultTimeout(6500)
  await menuCheck(p, calls)
  await examples(p)
  const browse = button(p,'浏览')
  const line = button(p,'折线')
  assert.equal(await browse.getAttribute('aria-pressed'),'true')
  await line.click()
  assert.equal(await browse.getAttribute('aria-pressed'),'false')
  assert.equal(await line.getAttribute('aria-pressed'),'true')
  assert.equal(await style(line,'outlineStyle'),'none')
  await p.keyboard.press('Tab')
  assert.equal(await style(button(p,'区域'),'outlineStyle'),'solid')
  assert.equal(await line.getAttribute('aria-pressed'),'true')
  await shot(p, 'focus')
  await p.keyboard.press('Enter')
  assert.equal(await button(p,'区域').getAttribute('aria-pressed'),'true')
  await browse.click()
  assert.equal(await p.locator('.mapModes [aria-pressed=true]').count(),1)
  assert.equal(await p.locator('.mapLayers [aria-pressed=true]').count(),1)
  for (const name of ['种子生成地图','保存地图','地理助手','规划路网','关闭']) {
    assert.notEqual(await style(button(p,name),'backgroundColor'),'rgba(0, 0, 0, 0)')
  }
  assert.equal(await p.locator('.mapPanel .primary').count(),0)
  assert.equal(await p.locator('#buttons .primary').count(),1)
  assert.ok(!calls.includes('change'))
  await click(p, '关闭')
  await p.click('#moreHub')
  await checkMenuPosition(p)
  await shot(p, 'menu')
  await p.keyboard.press('Escape')
  await receipt(p, calls)
  console.log('PASS equal yearbook choices, map tool state, pointer and keyboard focus, explicit save, no edit')
}

async function menuCheck(p, calls) {
  const count = calls.length
  const hub = await p.locator('#moreHub').boundingBox()
  assert.ok(hub.x < 30 && hub.y > p.viewportSize().height-80)
  await p.focus('#moreHub')
  await p.keyboard.press('ArrowUp')
  await p.waitForSelector('#updates summary:focus')
  await p.keyboard.press('Escape')
  await p.waitForSelector('#moreMenu',{state:'hidden'})
  await p.focus('#moreHub')
  await p.keyboard.press('ArrowDown')
  await p.waitForSelector('#appearance:focus')
  const menu = await p.locator('#moreMenu').boundingBox()
  assert.ok(menu.x === hub.x && menu.y + menu.height < hub.y && menu.y >= 0)
  assert.ok(await p.isHidden('#workHub'))
  await p.keyboard.press('End')
  await p.waitForSelector('#updates summary:focus')
  await p.keyboard.press('Enter')
  const offline = p.getByRole('switch',{name:'更新离线'})
  assert.ok(await offline.isChecked())
  await p.keyboard.press('Tab')
  await p.keyboard.press('Space')
  assert.ok(!await offline.isChecked())
  await p.waitForSelector('#updateStatus:text("本机偏好已保存")')
  await shot(p, 'updates')
  await p.keyboard.press('Escape')
  await p.waitForSelector('#moreMenu', {state:'hidden'})
  assert.equal(await p.getAttribute('#moreHub','aria-expanded'), 'false')
  assert.deepEqual(calls.slice(count).filter(op => !['tick','catalog','upgradeInfo','ready'].includes(op)), [])
  await p.reload()
  await p.click('#moreHub')
  await p.click('#updates summary')
  assert.ok(!await offline.isChecked())
  await offline.check()
  await p.keyboard.press('Escape')
  assert.ok(!calls.some(op => /checkUpdate|release|change/i.test(op)))
  console.log('PASS menu navigation, Escape, persisted offline switch, no update request or world write')
}

async function receipt(p, calls) {
  await p.click('header .create')
  await p.getByLabel('世界名称',{exact:true}).fill('另一个世界')
  await p.click('#buttons .primary')
  await p.waitForSelector('#tabs .tab:nth-child(2)')
  await p.emulateMedia({reducedMotion:'reduce'})
  await p.waitForSelector('#reduceMotion:checked', {state:'attached'})
  const edits = calls.filter(op => op === 'change').length
  await p.evaluate(() => {
    const send = window.request
    window.request = async q => {
      if (q.op !== 'view') return send(q)
      window.request = send
      return {token:q.token,error:'模拟草稿失败'}
    }
  })
  await p.fill('#draft','雾中选字')
  await p.dispatchEvent('#draft','keydown',{key:'Enter',code:'Enter',isComposing:true,keyCode:229})
  assert.equal(await p.inputValue('#draft'),'雾中选字')
  await p.waitForSelector('#saved[data-state=failed]:enabled')
  await shot(p, 'retry')
  await p.click('#tabs .tab:first-child button')
  await p.waitForSelector('#saved[data-state=saved]:disabled')
  await p.click('#tabs .tab:nth-child(2) button')
  await p.click('#saved[data-state=failed]')
  await p.waitForSelector('#saved[data-state=saved]:disabled')
  assert.equal(await p.inputValue('#draft'),'雾中选字')
  assert.equal(calls.filter(op => op === 'change').length, edits)
  await p.press('#draft','Enter')
  await p.waitForSelector('.node.chosen')
  const card = await p.locator('.node.chosen').boundingBox()
  await p.mouse.move(card.x + 50,card.y + 45)
  await p.mouse.down()
  await p.mouse.move(card.x + 90,card.y + 70,{steps:6})
  await p.waitForSelector('#stage.moving')
  await p.mouse.up()
  await p.waitForSelector('#stage:not(.moving):not([inert])')
  assert.ok(!calls.some(op => /assistant|dsh|geography|tool/i.test(op)))
  console.log('PASS simulated IME, reduced motion, tab-scoped failed draft and retry, drag start and release')
}

async function checkMenuPosition(p) {
  for (const [width,height] of [[820,560],[960,640],[1120,560],[1280,800]]) {
    await p.setViewportSize({width,height})
    const layout = await p.evaluate(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect()
      const hub = rect('#moreHub')
      const menu = rect('#moreMenu')
      const dock = rect('#timeDock')
      const hit = document.elementFromPoint(hub.x+hub.width/2,hub.y+hub.height/2)
      return [hub.x<30, hub.bottom<=innerHeight, hub.right<dock.x, menu.bottom<hub.y, menu.y>=0,
        hit?.closest('button')?.id==='moreHub',rect('.zoom').right<=innerWidth,
        document.querySelector('#timeDock').scrollWidth<=document.querySelector('#timeDock').clientWidth]
    })
    assert.ok(layout.every(Boolean),width+' × '+height+' '+JSON.stringify(layout))
    if (width===820) {
      await shot(p,'menu-small')
      await p.click('#updates summary')
      await p.locator('#offlineUpdates').scrollIntoViewIfNeeded()
      assert.ok(await p.isVisible('#offlineUpdates'))
      await p.click('#updates summary')
    }
  }
}

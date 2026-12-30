import { moreAction } from './aiMenu.mjs'
import assert from 'node:assert/strict'

const shot = (p, name) => p.screenshot({path:'build/look-' + name + '.png'})
const click = (p, name) => p.locator('#dialog').getByRole('button', {name, exact:true}).click()
const colors = p => p.evaluate(() => [document.documentElement.dataset.palette, document.querySelector('#app').dataset.art])
async function apply(p) {
  await click(p, '保存外观')
  await p.waitForSelector('#dialog', {state:'hidden'})
}

async function home(p, calls) {
  await moreAction(p,'appearance')
  await combinations(p,'home')
  await click(p, '星轨')
  await click(p, '暮色')
  await shot(p, 'preview')
  await p.keyboard.press('Escape')
  await p.waitForSelector('html[data-palette=深色模式] #app[data-art=on]')
  await moreAction(p,'appearance')
  await click(p, '星轨')
  await click(p, '暮色')
  await apply(p)
  await p.reload()
  await p.waitForSelector('#hero')
  assert.deepEqual(await colors(p), ['暮色','orbit'])
  await shot(p, 'orbit')
  await moreAction(p,'appearance')
  await click(p, '水墨')
  await apply(p)
  await p.reload()
  await p.waitForSelector('#app[data-art=ink] #hero')
  await shot(p, 'ink')
  for (const name of ['深色模式','松林','羊皮卷','暮色']) {
    await moreAction(p,'appearance')
    await click(p,name)
    await apply(p)
    await p.mouse.move(2,2)
    await p.waitForTimeout(160)
    assert.deepEqual(await colors(p),[name,'ink'])
    await shot(p,'landscape-'+name)
  }
  await moreAction(p,'appearance')
  await click(p, '星轨')
  await apply(p)
  assert.ok(!calls.includes('change'))
  console.log('PASS home previews, Escape rolls back, local art and home colour persist')
}

async function desk(p, calls, replies) {
  await p.click('#hero .create')
  await p.getByLabel('世界名称',{exact:true}).fill('青石灯塔')
  await p.click('#buttons .primary')
  await p.click('#firstUseGuide button:text-is("跳过引导")')
  assert.deepEqual(await colors(p), ['深色模式','orbit'])
  await p.fill('#draft','落星港')
  await p.keyboard.press('Enter')
  await p.waitForSelector('.node')
  const initial = replies.get('change')
  const writes = () => calls.filter(op => op === 'change').length
  const before = writes()
  await moreAction(p,'appearance')
  await combinations(p,'desk')
  await click(p, '星轨')
  const motifs = new Set()
  const schemes = new Set()
  for (const name of ['深色模式','松林','羊皮卷','暮色']) {
    await click(p, name)
    motifs.add(await p.locator('.node').evaluate(n => getComputedStyle(n,'::before').backgroundImage))
    await p.locator('.node').screenshot({path:'build/motif-' + name + '.png'})
    schemes.add(await p.locator('#stage').evaluate(n => getComputedStyle(n).backgroundColor))
  }
  assert.equal(schemes.size, 4)
  assert.equal(motifs.size, 4)
  assert.ok(!motifs.has('none'))
  await click(p, '水墨')
  await p.locator('.node').screenshot({path:'build/motif-水墨.png'})
  await click(p, '简洁模式')
  await p.click('#dismiss')
  await p.waitForSelector('html[data-palette=深色模式] #app[data-art=orbit]')
  await moreAction(p,'appearance')
  await click(p, '简洁模式')
  await apply(p)
  assert.equal(writes(), before)
  assert.equal(await p.locator('.node').evaluate(n => getComputedStyle(n,'::before').display),'none')
  await moreAction(p,'appearance')
  await click(p, '羊皮卷')
  await apply(p)
  assert.equal(writes(), before + 1)
  assert.equal(replies.get('change').graph.studio.theme, '琥珀')
  assert.deepEqual(replies.get('change').graph.nodes, initial.graph.nodes)
  await p.reload()
  await p.click('#resumeWorld')
  await p.waitForSelector('.node')
  assert.deepEqual(await colors(p), ['羊皮卷','off'])
  assert.doesNotMatch(await p.innerText('body'), /琥珀/)
  await p.locator('.node b').click()
  await shot(p, 'paper')
  await p.click('#timeline')
  await p.click('#map')
  await p.waitForSelector('.mapCanvas')
  await shot(p, 'paper-map')
  await click(p, '关闭')
  await p.setViewportSize({width:820,height:560})
  await moreAction(p,'appearance')
  await shot(p, 'narrow')
  await click(p, '恢复默认外观')
  assert.deepEqual(await colors(p), ['深色模式','on'])
  await apply(p)
  await p.click('#undo')
  await p.waitForSelector('html[data-palette=羊皮卷]')
  assert.deepEqual(await colors(p), ['羊皮卷','on'])
  await shot(p, 'paper-art')
  await darkInk(p,replies)
}

async function darkInk(p,replies) {
  await moreAction(p,'appearance')
  await click(p,'水墨')
  await click(p,'深色模式')
  await apply(p)
  assert.equal(replies.get('change').graph.studio.theme,'海湾')
  await p.reload()
  await p.click('#resumeWorld')
  await p.waitForSelector('.node')
  assert.deepEqual(await colors(p), ['深色模式','ink'])
  assert.ok(await p.evaluate(() => {
    const rect = selector => document.querySelector(selector).getBoundingClientRect()
    return rect('#moreHub').right < rect('#compose').left && rect('#compose').right < rect('.zoom').left
  }))
  await shot(p, 'ink-dark-small')
  await p.setViewportSize({width:1280,height:800})
  await shot(p, 'ink-dark-desk')
  await p.click('#moreHub')
  await shot(p,'ink-dark-menu')
  await p.keyboard.press('Escape')
  await moreAction(p,'appearance')
  await click(p, '归航')
  await apply(p)
  await p.click('#home')
  await p.waitForSelector('#hero')
  assert.deepEqual(await colors(p), ['暮色','on'])
  console.log('PASS all four world palettes, no preview or local-only revision, reload, reset, undo, home independence')
}

export async function checkAppearance(p, calls, replies) {
  p.setDefaultTimeout(6500)
  try {
    await home(p, calls)
    await desk(p, calls, replies)
    assert.ok(!calls.some(op => /assistant|dsh|geography|tool/i.test(op)))
  } catch (error) {
    await shot(p, 'failure')
    throw error
  }
}

async function surfaces(p) {
  return p.evaluate(() => {
    const root = getComputedStyle(document.documentElement)
    const colors = ['--desk','--base','--panel','--ink','--accent','--control','--focus','--selected']
    const values = colors.map(name => root.getPropertyValue(name))
    for (const selector of ['body','header','#stage','#toolbar','#dialog','.studioPrefs select','#buttons .primary']) {
      const style = getComputedStyle(document.querySelector(selector))
      values.push(style.color,style.backgroundColor)
    }
    return {scheme:root.colorScheme,values}
  })
}

async function combinations(p, scene) {
  const expected = new Map()
  const palettes = ['深色模式','松林','暮色','羊皮卷']
  for (const [label,key] of [['归航','on'],['水墨','ink'],['星轨','orbit'],['简洁模式','off']]) {
    await click(p,label)
    for (const name of palettes) {
      await click(p,name)
      assert.deepEqual(await colors(p),[name,key])
      const actual = await surfaces(p)
      assert.equal(actual.scheme,name === '羊皮卷' ? 'light' : 'dark')
      if (!expected.has(name)) expected.set(name,actual)
      assert.deepEqual(actual,expected.get(name),scene+' · '+label+' × '+name)
      if (key === 'ink') {
        await p.mouse.move(2,2)
        await p.waitForTimeout(130)
        await shot(p, scene+'-'+name)
      }
    }
  }
  assert.equal(new Set([...expected.values()].map(row => row.values[0])).size,4)
  console.log('PASS '+scene+' all 16 art/palette combinations, stable surfaces, text, controls and focus')
}

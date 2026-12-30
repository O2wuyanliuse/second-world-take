import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { drop } from './exchange.mjs'
const { PNG } = createRequire(import.meta.url)('pngjs')
const sample = JSON.parse(readFileSync('tests/t14.json','utf8'))
const quote = sample.quote
const text = ['第一章　'+sample.place,'晨雾散尽，水手将缆绳绕上桩头。',sample.speaker+'望向钟楼。',quote,'潮水漫过最下一级石阶。']
const inserted = ['序章　潮汐','天亮之前，先升起蓝旗。',...text]
const twice = ['序章　旧港',quote,'那是几年前的规矩。',...text]
const removed = text.map(v=>v===quote?'这回只看旗语。':v)
const manuscript = rows => ({name:'钟楼笔记.txt',mimeType:'text/plain',buffer:Buffer.from(rows.join('\n'))})
const btn = (p,name) => p.getByRole('button',{name,exact:true})
const graph = r => r.get('change').graph
const count = calls => calls.filter(c=>c==='change').length

function chart(cx) {
  const png = new PNG({width:480,height:320})
  for (let x=0;x<480;x++) for (let y=0;y<320;y++) {
    let color = y>196 ? [36,83,97] : [174,205,196]
    if (y>145+Math.sin(x/45)*22 && y<197) color=[80,121,120]
    if (y>218 && (x*13+y*77)%253<7) color=[101,158,165]
    if ((x-392)**2+(y-67)**2<1000) color=[255,218,156]
    const d = Math.abs(x-cx)
    if (y>100 && y<225 && d<29) color=[231,201,151]
    if (y>113 && y<152 && d<15) color=[51,61,61]
    if (y<103 && y>63 && d<y-63) color=[154,70,52]
    if (y>178 && y<225 && d<11) color=[61,55,56]
    if (y>224 && y<240 && d<57) color=[67,74,69]
    png.data.set([...color,255],4*(x+y*480))
  }
  return {name:'月港钟楼.png',mimeType:'image/png',buffer:PNG.sync.write(png)}
}

async function library(p,name,action='对比版本') {
  await p.click('#materials')
  await p.locator('.sourceRow button').filter({hasText:name}).first().click()
  await btn(p,action).click()
}

async function draw(p,locator,x) {
  await locator.locator('img').evaluate(i=>i.decode())
  const box=await locator.boundingBox()
  await p.mouse.move(box.x+(x-45)*box.width/480,box.y+box.height*.17)
  await p.mouse.down()
  await p.mouse.move(box.x+(x+45)*box.width/480,box.y+box.height*.78,{steps:4})
  await p.mouse.up()
}

async function prepare(p) {
  if (await p.isVisible('#editor')) await p.click('#home')
  await p.setViewportSize({width:1280,height:800})
  await p.click('#hero .create')
  await p.fill('#fields input:not([type=file])','月港钟楼 · 版本演练')
  await p.click('#buttons .primary')
  await p.selectOption('#quickType','设定')
  await p.fill('#draft','月港 · 开航信号')
  await p.click('#submit')
  await p.waitForSelector('.node')
  await p.fill('#draft','核对钟声与旗语')
  await p.click('#materials')
  await p.setInputFiles('.materials-bar input:not([webkitdirectory])',[manuscript(text),chart(125)])
  await btn(p,'导入 2 份').click()
  await p.waitForSelector('#dialog',{state:'hidden'})
  for (const [file,claim] of [['钟楼笔记','离港须等三声钟'],['月港钟楼','钟楼位于西侧码头']]) {
    await library(p,file,'查看引用')
    if (file==='钟楼笔记') await p.locator('.evLine').filter({hasText:quote}).click()
    else await draw(p,p.locator('.evBoard'),125)
    await p.fill('.evSide textarea',claim)
    await btn(p,'保存引用').click()
    await p.waitForSelector('.evCard')
    await btn(p,'回到画布').click()
  }
}

async function load(p,file,waitFor) {
  await p.setInputFiles('.revBar input',file)
  await p.getByText(waitFor,{exact:true}).first().waitFor()
}

async function writings(p,replies,calls) {
  await library(p,'钟楼笔记')
  const writes = count(calls)
  await load(p,manuscript(text),'与原版内容和读取方式相同，无需重复保存。')
  await load(p,chart(120),'请用图片对比图片，文档对比文档。')
  await load(p,manuscript(inserted),'1 处命中 · 已选')
  await p.locator('.revList button').first().click()
  assert.equal(await p.locator('.revPanel:last-child .revChanged').count(),2)
  await p.screenshot({path:'build/t14-diff.png'})
  await p.locator('.revList button').last().click()
  assert.equal(count(calls),writes)
  await btn(p,'保存新版并追加引用').click()
  await btn(p,'此处已有引用').waitFor()
  const [old,added] = graph(replies).claims[0].evidence
  assert.equal(added.block,5)
  assert.equal(old.block,3)
  assert.notEqual(old.key,added.key)
  await load(p,manuscript(twice),'2 处命中 · 待选择')
  const input=p.getByLabel('新版候选')
  assert.equal(await input.inputValue(),'')
  assert.ok(await btn(p,'保存新版并追加引用').isDisabled())
  assert.match(await input.locator('option').nth(1).textContent(),/行 7.*同章节/)
  await input.selectOption('1')
  assert.match(await p.textContent('.revHint'),/行 2/)
  await input.selectOption('0')
  await p.screenshot({path:'build/t14-choice.png'})
  await btn(p,'保存新版并追加引用').click()
  await p.getByText('已追加新版引用，原引用保留。').waitFor()
  assert.equal(graph(replies).claims[0].evidence.at(-1).block,6)
  await load(p,manuscript(removed),'未找到原句 · 可重选')
  assert.ok(await btn(p,'保存新版并追加引用').isDisabled())
  const other=p.locator('.revPanel:last-child .evBlock').filter({hasText:'这回只看旗语'})
  await other.getByText('选作新出处').click()
  await other.getByText('✓ 已选整段').waitFor()
  assert.match(await p.textContent('.revDecision'),/不同.*未保存.*行 4.*离港须等三声钟/)
  await p.locator('.helpCircle').hover()
  await p.locator('.helpTip').waitFor()
  await p.screenshot({path:'build/t14-help.png'})
  await p.locator('.revDecision button').click()
  assert.ok(await btn(p,'保存新版并追加引用').isDisabled())
  await other.locator('.evLine').click()
  assert.ok(await btn(p,'保存新版并追加引用').isEnabled())
  await btn(p,'仅保存新版').click()
  await p.getByText('已保存新版，原引用未改动。').waitFor()
  assert.equal(graph(replies).claims[0].evidence.length,3)
  assert.deepEqual(graph(replies).claims[0].evidence[0],old)
  assert.equal(count(calls),writes+3)
  await p.screenshot({path:'build/t14-missing.png'})
  await p.click('#dismiss')
}

async function images(p,replies,calls) {
  const before=count(calls)
  const original=graph(replies).claims[1].evidence[0]
  for (const cancel of [true,false]) {
    await library(p,'月港钟楼')
    await load(p,chart(315),'换图 · 重新框选')
    assert.ok(await btn(p,'保存新版并追加引用').isDisabled())
    const board=p.locator('.revPanel:last-child .evBoard')
    assert.equal(await board.locator('.evRect').evaluate(n=>n.offsetWidth),0)
    await draw(p,board,315)
    if (cancel) {
      await p.keyboard.press('Escape')
      assert.equal(count(calls),before)
    }
  }
  await p.getByLabel('新版引用方向').selectOption('反驳')
  await p.screenshot({path:'build/t14-map.png'})
  await p.setViewportSize({width:840,height:560})
  assert.ok(await p.locator('dialog').evaluate(n=>n.scrollWidth<=n.clientWidth))
  await btn(p,'保存新版并追加引用').click()
  await p.getByText('已追加新版引用，原引用保留。').waitFor()
  const anchors=graph(replies).claims[1].evidence
  assert.deepEqual(anchors[0],original)
  assert.equal(anchors[1].direction,'反驳')
  assert.equal(anchors[0].direction,'支持')
  assert.ok(anchors[1].x>5000 && anchors[0].x<2000)
  assert.notEqual(anchors[0].key,anchors[1].key)
  await p.click('#dismiss')
  await p.click('#undo')
  await p.waitForSelector('#redo:enabled')
  assert.equal(replies.get('undo').graph.claims[1].evidence.length,1)
  await p.click('#redo')
  await p.waitForSelector('#redo:disabled')
  assert.equal(replies.get('redo').graph.claims[1].evidence.length,2)
}

async function checkSelection(p,calls) {
  const before=count(calls)
  let dialogs=0
  const track=()=>dialogs++
  p.on('filechooser',track)
  await p.click('#materials')
  const texts=p.locator('.sourceRow').filter({hasText:'钟楼笔记'})
  const tick=i=>texts.nth(i).locator('input')
  const pictures=p.locator('.sourceRow').filter({hasText:'月港钟楼'})
  const back=()=>btn(p,'返回资料库').click()
  await pictures.first().locator('button').click()
  await p.waitForSelector('.sourceText img')
  await tick(0).check()
  const chosen=p.waitForEvent('filechooser')
  await btn(p,'更新所选…').click()
  const picker=await chosen
  assert.match(await picker.element().getAttribute('accept'),/txt/)
  await picker.setFiles(manuscript(inserted))
  await btn(p,'此处已有引用').waitFor()
  await back()
  assert.ok(await tick(0).isChecked())
  await tick(2).check()
  await p.screenshot({path:'build/t14-selection.png'})
  await btn(p,'对比所选 · 2').click()
  await p.locator('.revTools b').filter({hasText:'2 处命中'}).waitFor()
  assert.equal(await p.locator('.revBar input').count(),0)
  assert.equal(await p.locator('.revPanel:first-child mark').textContent(),quote)
  assert.equal(await p.getByLabel('新版候选').inputValue(),'')
  await p.screenshot({path:'build/t14-direct.png'})
  await back()
  await tick(1).check()
  await btn(p,'对比所选 · 3').press('Enter')
  const versions=p.getByLabel('选择对照版本')
  assert.equal(await versions.locator('option').count(),2)
  await versions.selectOption({index:1})
  await btn(p,'此处已有引用').waitFor()
  await back()
  await tick(0).uncheck()
  await tick(1).uncheck()
  await tick(0).check()
  await btn(p,'对比所选 · 2').click()
  await p.locator('.revPanel:first-child mark').waitFor()
  assert.match(await p.textContent('.revPanel:first-child .evActive small'),/行 7/)
  await back()
  await pictures.first().locator('input').check()
  await btn(p,'对比所选 · 3').click()
  assert.match(await p.textContent('#formError'),/不能混合/)
  await tick(0).uncheck()
  await tick(2).uncheck()
  await pictures.last().locator('input').check()
  await btn(p,'对比所选 · 2').click()
  await p.locator('.revPanel:last-child img').waitFor()
  assert.equal(dialogs,1)
  assert.equal(count(calls),before)
  p.off('filechooser',track)
  await p.click('#dismiss')
  console.log('PASS one picker for one checked file, direct 2/3, order, back, mixed rejection and pictures')
}

export async function checkRevision(p,replies,calls) {
  await prepare(p)
  const pose=()=>p.locator('#plane').evaluate(n=>n.style.transform)
  const original=await pose()
  await writings(p,replies,calls)
  assert.equal(await pose(),original)
  await images(p,replies,calls)
  assert.equal(await p.inputValue('#draft'),'核对钟声与旗语')
  const world=replies.get('redo')
  const demo=await p.evaluate(id=>window.request({op:'testRevisionDemo',token:-2,id}),world.id)
  assert.equal(demo.result,'2')
  await p.setViewportSize({width:1280,height:800})
  await p.reload()
  await p.locator('.tile').filter({hasText:'月港钟楼'}).filter({hasNotText:'恢复副本'}).locator('.open').first().click()
  await library(p,'钟楼笔记')
  await p.getByLabel('选择对照版本').selectOption(world.graph.claims[0].evidence[1].source)
  await btn(p,'此处已有引用').waitFor()
  await p.click('#dismiss')
  await drop(p,readFileSync('build/t14-demo.swt','base64'))
  await p.waitForFunction(()=>document.getElementById('worldName').textContent.includes('恢复副本'))
  await p.click('.node')
  await p.click('.evEntry')
  await p.locator('.evJump').first().click()
  await p.locator('mark').waitFor()
  assert.equal(await p.textContent('mark'),quote)
  assert.match(await p.textContent('.evSelection'),/行 4/)
  await p.click('#dismiss')
  await checkSelection(p,calls)
  console.log('PASS T14 insert, multiple hits, missing, manual selection, image, cancel, undo, redo, reopen and archive')
}

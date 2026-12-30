import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { drop } from './exchange.mjs'

const sample = JSON.parse(readFileSync('tests/t15.json','utf8'))
const btn = (p,name) => p.getByRole('button',{name,exact:true})
const field = (p,name) => p.getByLabel(name,{exact:true})
const items = p => p.locator('.evClaims .evCard')
const claims = r => r.get('change').graph.claims

async function create(p) {
  if (await p.isVisible('#editor')) await p.click('#home')
  await p.setViewportSize({width:1280,height:800})
  await p.click('#hero .create')
  await p.fill('#fields input:not([type=file])','浮桥夜航 · 信息层次演练')
  await p.click('#buttons .primary')
  await p.selectOption('#quickType','设定')
  await p.fill('#draft','浮桥 · 谁在守夜')
  await p.click('#submit')
  await p.waitForSelector('.node')
  await p.click('.node')
  await p.click('.evEntry')
  assert.ok(await btn(p,'引用资料').isDisabled())
  await btn(p,'新建说法').click()
  await field(p,'说法原意').fill('守桥人用的是化名。')
  await field(p,'说法身份').selectOption('作者设定')
  await field(p,'内容真值').selectOption('明确为真')
  await field(p,'世界时间').fill('潮历 21 年 · 春')
  await field(p,'首次呈现章次').fill('0')
  await btn(p,'保存说法').click()
  assert.match(await p.textContent('#formError'),/章次/)
  await field(p,'首次呈现章次').fill('6')
  await btn(p,'保存说法').click()
  await p.waitForSelector('.evCard')
  assert.match(await items(p).first().textContent(),/暂无证据/)
  await btn(p,'回到画布').click()
}

async function speech(p,r) {
  await p.click('#materials')
  const text = [sample.place,'苏砚：「守桥人叫什么？」',sample.speaker+'：「'+sample.words+'」','旁白：白鹭只是个化名。']
  await p.setInputFiles('.materials-bar input:not([webkitdirectory])',[
    {name:'浮桥见闻.txt',mimeType:'text/plain',buffer:Buffer.from(text.join('\n'))}])
  await btn(p,'导入 1 份').click()
  await p.waitForSelector('#dialog',{state:'hidden'})
  await p.click('#materials')
  await btn(p,'查看引用').click()
  await p.locator('.evLine').filter({hasText:sample.words}).click()
  await field(p,'说法身份').selectOption('角色发言')
  await p.fill('.evSide textarea',sample.words)
  await btn(p,'保存引用').click()
  const card=items(p).filter({hasText:sample.words})
  await btn(card,'编辑层次').click()
  for (const [name,value] of [['发言或感知者',sample.speaker],['听者','苏砚'],['认知主体','苏砚'],
    ['首次呈现章次','5'],['世界时间','潮历 21 年 · 秋'],['依据与推论过程','此处是化名，尚未对读者揭晓。']])
    await field(p,name).fill(value)
  for (const [name,value] of [['信念','不信'],['理解程度','理解'],['内容真值','明确为假'],['依据','隐瞒']])
    await field(p,name).selectOption(value)
  await field(p,'待复核').check()
  await p.locator('.helpCircle').hover()
  await p.waitForSelector('.helpTip')
  await p.locator('.layerEditor').evaluate(n=>{n.scrollTop=0})
  await p.screenshot({path:'build/t15-edit.png'})
  await p.setViewportSize({width:840,height:560})
  assert.ok(await p.locator('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth))
  await btn(p,'保存说法').click()
  await card.locator('.layerTags').filter({hasText:'待复核'}).waitFor()
  const l=claims(r)[1].layer
  assert.deepEqual([l.kind,l.actor,l.listener,l.understanding,l.belief,l.truth,l.reveal],
    ['角色发言',sample.speaker,'苏砚','理解','不信','明确为假',5])
  await p.setViewportSize({width:1280,height:800})
}

async function add(p,text,kind,chapter) {
  await btn(p,'新建说法').click()
  await field(p,'说法原意').fill(text)
  await field(p,'说法身份').selectOption(kind)
  if (chapter) await field(p,'首次呈现章次').fill(String(chapter))
  if (kind==='推论') await field(p,'依据与推论过程').fill('两枚铜牌都刻有白鹭，可能是轮值的代号。')
  await btn(p,'保存说法').click()
  await p.waitForSelector('.evCard')
}

async function decision(p,r) {
  await add(p,'苏砚怀疑眼前的人在顶替值夜。','角色认知',5)
  await add(p,'白鹭是守夜人的轮值代号。','推论',7)
  await add(p,'北岸的旧牌尚未核实。','转述',0)
  const card=items(p).nth(3)
  await btn(card,'作者决定').click()
  await field(p,'作者决定').selectOption('已采用')
  await field(p,'决定说明').fill('只在支线采用，不提前公开。')
  await btn(p,'记录决定').click()
  await card.locator('summary').filter({hasText:'已采用'}).waitFor()
  assert.equal(claims(r)[3].layer.kind,'推论')
  assert.equal(claims(r)[3].layer.truth,'未知')
  await btn(card,'编辑层次').click()
  await field(p,'说法原意').fill('白鹭可能是两位守夜人轮用的代号。')
  await btn(p,'保存说法').click()
  await card.locator('summary').filter({hasText:'旧稿'}).click()
  assert.match(await card.locator('.decisionRecord').textContent(),/白鹭是守夜人的轮值代号/)
  await p.screenshot({path:'build/t15-decision.png'})
  await btn(p,'按章预览').click()
  for (const n of [5,6,7]) {
    await field(p,'截至第几章').fill(String(n))
    const visible=await p.locator('.chapterView').textContent()
    assert.equal(visible.includes('守桥人用的是化名'),n>=6)
    assert.ok(!/北岸|内容真值|明确为假|支线|尚未对读者/.test(visible))
    if (n===6) for (const v of sample.cases)
      assert.equal(await items(p).filter({hasText:'第 '+v.chapter+' 章'}).count()>0,v.visible)
    if (n===5) await p.screenshot({path:'build/t15-chapter.png'})
  }
  await btn(p,'返回说法').press('Enter')
  await btn(p,'回到画布').click()
}

export async function checkLayers(p,r) {
  if (process.env.SWT_T15_OLD_SAMPLE) {
    await drop(p,readFileSync(process.env.SWT_T15_OLD_SAMPLE,'base64'),'#hero')
    await p.waitForSelector('#editor')
    await p.click('.node')
    await p.click('.evEntry')
    assert.equal(await items(p).filter({hasText:'未分类'}).count(),2)
    await btn(p,'回到画布').click()
  }
  await create(p)
  await speech(p,r)
  await decision(p,r)
  const demo=await p.evaluate(id=>window.request({op:'testLayerDemo',token:-3,id}),r.get('change').id)
  assert.equal(demo.result,'5')
  await drop(p,readFileSync('build/t15-demo.swt','base64'))
  await p.waitForFunction(()=>document.getElementById('worldName').textContent.includes('恢复副本'))
  await p.click('.node')
  await p.click('.evEntry')
  assert.equal(await items(p).count(),5)
  await items(p).nth(1).locator('summary').click()
  assert.match(await items(p).nth(1).textContent(),/不信/)
  await p.screenshot({path:'build/t15-list.png'})
  await btn(items(p).nth(1),'解除').click()
  await btn(p,'确认解除').click()
  await items(p).nth(1).getByText('暂无证据').waitFor()
  assert.equal(claims(r).length,5)
  await btn(p,'回到画布').click()
  await p.click('#undo')
  await p.waitForSelector('#redo:enabled')
  assert.equal(r.get('undo').graph.claims[1].evidence.length,1)
  console.log('PASS T15 attribution, no evidence, author decision history, chapter cutoff, backup and undo')
}

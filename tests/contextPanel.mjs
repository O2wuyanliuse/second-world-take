import { assistantTask, moreAction } from './aiMenu.mjs'
// Real isolated loopback storage. Never read or modify the user's clipboard.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { sample } from './directory.mjs'
import { drop } from './exchange.mjs'

const click = (p,name) => p.getByRole('button',{name,exact:true}).click()
const shot = (p,id) => p.screenshot({path:'build/t181-' + id + '.png'})
const question = '海图局如何区分两座同名的雾灯塔？请给出一条可核对的建议。'

async function crossEntry(p) {
  await moreAction(p,'markdown')
  await click(p,'AI 上下文包')
  await p.locator('.dsStandalone select').selectOption('canvas')
  await p.waitForSelector('.dsStandalone .dsNode')
  await click(p,'返回')
  await p.waitForSelector('.mdBox')
  await p.click('#dismiss')
  await assistantTask(p,'roundtrip')
  const row = p.locator('.rtGroups input').first()
  await row.check()
  await click(p,'AI 上下文包')
  await p.locator('.dsStandalone select').selectOption('canvas')
  await p.waitForSelector('.dsStandalone .dsNode')
  await p.keyboard.press('Escape')
  await p.waitForSelector('.rtGroups')
  assert.ok(await row.isChecked())
  await click(p,'下一步：整理提问')
  await click(p,'下一步：粘贴回复')
  await p.locator('.rtReply').fill('未解析草稿')
  await click(p,'AI 上下文包')
  await p.click('#dismiss')
  assert.equal(await p.locator('.rtReply').inputValue(),'未解析草稿')
  await click(p,'完成')
  await click(p,'仍然关闭')
  await p.waitForSelector('#dialog',{state:'hidden'})
}

async function start(p,legacy = false,mixed = false) {
  if (await p.isVisible('#editor')) await p.click('#home')
  await p.setViewportSize({width:1440,height:900})
  const g = sample()
  if (legacy) g.name = '雾海群岛 · 旧版关联核对'
  if (mixed) g.name = '潮时差演练'
  if (legacy) g.nodes[4].details = { 来源:'T18 讨论 · 批次 T18-旧版 · 讨论对象 ' + g.nodes[2].id }
  const view = { canvasId:'root', x:0, y:0, zoom:0.72, selected:g.nodes[2].id, others:[], trail:[], draft:'' }
  const data = Buffer.from(JSON.stringify({format:7,states:[g],cursor:0,points:[],view,documents:[]}))
  const bytes = Buffer.concat([createHash('sha256').update(data).digest(),data])
  if (!legacy && !mixed) writeFileSync('build/t18-1-demo.swt',bytes)
  await drop(p,bytes.toString('base64'),'#hero')
  await p.waitForSelector('#editor')
  await crossEntry(p)
  await p.evaluate(() => Object.defineProperty(navigator,'clipboard',
    { configurable:true, value:{writeText:async text => { window.demoCopy = text }} }))
  await assistantTask(p,'discussion')
  await p.waitForSelector('.dsHow[open]')
  const scope = p.locator('.dsPackage select')
  if (!await scope.inputValue()) {
    assert.ok(await p.locator('.dsExports .primary').isDisabled())
    await click(p,'关闭')
    await p.locator('.node').filter({hasText:'海图局'}).first().click()
    await assistantTask(p,'discussion')
  }
  await scope.selectOption('nearby')
  await p.locator('.dsCompose textarea').fill(mixed ? '各地初潮时间不同，如何处理潮汐历的地区误差？' : question)
  await click(p,'作为提问')
  await p.waitForSelector('.dsQuestion button')
  await p.waitForSelector('.dsNode')
  await shot(p,'pack')
}

async function save(p,replies) {
  await click(p,'复制上下文包')
  const text = await p.evaluate(() => window.demoCopy)
  const packet = JSON.parse(text.split('\x60\x60\x60json\n')[1].split('\n\x60\x60\x60')[0])
  assert.equal(packet.question,question)
  assert.equal(packet.nodes.length,6)
  assert.equal(packet.links.length,5)
  for (const [name,op,ext] of [['MD','markdown','md'],['JSON','contextJson','json']]) {
    await click(p,'导出 '+name)
    await p.locator('.dsFeedback').filter({hasText:'已保存 ' + (ext === 'md' ? 'Markdown' : 'JSON')}).waitFor()
    const result = readFileSync(replies.get(op),'utf8')
    if (ext === 'md') assert.ok(result.includes(JSON.stringify(packet,null,2)))
    else assert.deepEqual(JSON.parse(result),packet)
    writeFileSync('build/t181.' + ext,result)
  }
  await p.evaluate(() => { navigator.clipboard.writeText = async () => { throw Error('denied') } })
  await click(p,'复制上下文包')
  const raw = p.locator('.dsContextPreview textarea')
  assert.equal(await raw.inputValue(),text)
  assert.ok(await raw.evaluate(t => t.selectionStart === 0 && t.selectionEnd === t.value.length))
  await click(p,'返回预览')
  return packet
}

async function paste(p,text) {
  const input = p.locator('.dsCompose textarea')
  await input.fill(text)
  await click(p,'解析回复')
  await p.waitForFunction(() => document.querySelector('.dsCompose textarea')?.value === '')
  await p.waitForSelector('.dsThread')
}

async function read(p) {
  const msg = ['## 同名灯塔的辨认方式','先看**位置和材质**，再核对管理关系。',
    '- 北岬的石塔，冬夜燃蓝色灯油。','- 外海的木塔，立在浮标上。',
    '> 两座灯塔都由海图局管辖。仅凭同名不能合并。'].join('\n')
  await paste(p,msg)
  assert.equal(await p.locator('.dsThread strong').textContent(),'位置和材质')
  assert.equal(await p.locator('.dsThread li').count(),2)
  assert.ok(await p.locator('.dsArticle').last().evaluate(e => e.classList.contains('current')))
  await shot(p,'reader')
  await p.locator('.dsArticle button').first().click()
  assert.ok(await p.locator('.dsAuthor.current').isVisible())
  await p.getByText('右栏阅读',{exact:true}).last().click()
  assert.ok(await p.locator('.dsArticle').last().evaluate(e => e.classList.contains('current')))
  await paste(p,'<img src=x onerror=alert(1)>')
  assert.equal(await p.locator('.dsThread img').count(),0)
}

async function repair(p,replies,old,office) {
  await p.locator('.node[data-id="'+old.id+'"]').dblclick()
  await p.click('.dsEditLinks summary')
  const box = p.locator('.dsEditLinks input[value="'+office.id+'"]')
  assert.ok(!await box.isChecked())
  await box.check()
  await shot(p,'repair')
  await p.click('#buttons .primary')
  await p.waitForFunction(() => document.querySelectorAll('.derived').length === 4)
  const g = replies.get('change').graph
  assert.equal(g.nodes.length,13)
  assert.equal(g.claims[1].node,old.id)
  assert.deepEqual(g.claims[1].sharedWith,[office.id])
  assert.equal(g.links.length,20)
  await p.click('#undo')
  await p.waitForFunction(() => document.querySelectorAll('.derived').length === 3)
}

async function linkedNode(p,replies) {
  await start(p,true)
  await click(p,'复制上下文包')
  const packet = await p.evaluate(() => JSON.parse(window.demoCopy.split('\x60\x60\x60json\n')[1].split('\n\x60\x60\x60')[0]))
  const [a,b,office] = packet.nodes
  const mark = '<<<SWT-ROUNDTRIP>>>'
  const text = [mark,'标题：建议用地点前缀区分（推测）',
    '内容：海图局可把两座塔分别记作“北岬雾灯塔”和“浮标雾灯塔”。这是建议，尚无记录证明已采用。',
    '依据：节点 '+a.id+' 位于北岬，节点 '+b.id+' 是外海浮标上的木塔。',
    '目标节点：'+office.id,'上下文指纹：'+packet.snapshot.hash,mark].join('\n')
  await p.locator('.dsCompose textarea').fill(text)
  assert.ok(await p.getByRole('button',{name:'作为提问'}).isDisabled())
  await click(p,'解析回复')
  const choices = p.locator('.dsChoices')
  await p.waitForSelector('.dsChoices input:checked')
  assert.equal(await choices.locator('input:checked').count(),3)
  assert.equal(await p.locator('.dsMessage:last-child details[open]').count(),0)
  const second = choices.locator('input[value="'+b.id+'"]')
  await second.uncheck()
  assert.equal(await choices.locator('input:checked').count(),2)
  await click(p,'纠正误解')
  await click(p.locator('#buttons'),'取消')
  await p.waitForSelector('.dsChoices input:checked')
  assert.ok(!await second.isChecked())
  await second.check()
  await p.locator('.dsProposal').scrollIntoViewIfNeeded()
  assert.match(await p.locator('.dsThread [data-snapshot]').innerText(),/N1 雾灯塔/)
  await shot(p,'links')
  await click(p,'新建并关联 3 项')
  await p.locator('.dsReceipt').filter({hasText:'关联 3 个节点'}).waitFor()
  const g = replies.get('change').graph
  const node = g.nodes.at(-1)
  assert.equal(g.nodes.length,13)
  assert.equal(g.links.length,20)
  assert.equal(g.claims.length,1)
  assert.equal(g.claims[0].node,node.id)
  assert.deepEqual(new Set(g.claims[0].sharedWith),new Set([a.id,b.id,office.id]))
  assert.equal(g.claims[0].layer.truth,'未知')
  await click(p,'在画布查看')
  await p.waitForSelector('.node.chosen[data-id="'+node.id+'"]')
  assert.equal(await p.locator('.derived').count(),3)
  await p.mouse.move(20,5)
  await p.waitForFunction(() => document.querySelector('#saved').textContent === '已保存' && !document.querySelector('#plane').getAnimations().length)
  await shot(p,'canvas')
  await p.click('#undo')
  await p.waitForSelector('.derived',{state:'detached'})
  assert.equal(await p.locator('.node[data-id="'+node.id+'"]').count(),0)
  await p.click('#redo')
  await p.waitForSelector('.derived')
  await p.click('#home')
  await p.locator('.tile .open').filter({hasText:'雾海群岛 · 旧版关联核对'}).click()
  await p.waitForSelector('.node[data-id="'+node.id+'"]')
  await p.waitForSelector('.derivedTag')
  assert.equal(await p.locator('.derivedTag').count(),3)
  await p.locator('.derivedTag text').first().click()
  assert.match(await p.locator('.evJump').innerText(),/建议用地点前缀/)
  await p.click('#dismiss')
  await repair(p,replies,g.nodes[4],office)
  await p.reload()
  console.log('PASS T18.2 one composer, three verified owners, no formal links, undo/redo and reopened derivation')
}

export async function mixedReply(p,replies,seed = false) {
  await start(p,false,true)
  await click(p,'复制上下文包')
  const packet = await p.evaluate(() => JSON.parse(window.demoCopy.split('\x60\x60\x60json\n')[1].split('\n\x60\x60\x60')[0]))
  const office = packet.nodes.find(n => n.title === '海图局')
  const tide = packet.nodes.find(n => n.title === '潮汐历')
  const watch = packet.nodes.find(n => n.title === '潮汐观测')
  const marker = '<<<SWT-ROUNDTRIP>>>'
  const block = fields => [marker,...fields,'上下文指纹：'+packet.snapshot.hash,marker].join('\n')
  const link = block(['标题：各港校准','内容：海图局核对各地的潮汐观测。','关系候选：'+office.id+' → 校准 → '+watch.id])
  const node = block(['标题：各港潮时对照表','内容：试用同一个观测基准，另记各港初潮时差。',
    '目标节点：'+tide.id,'关联节点：'+office.id+'，'+watch.id])
  if (seed) {
    await click(p,'导出 JSON')
    await p.locator('.dsFeedback').filter({hasText:'已保存 JSON'}).waitFor()
  }
  await paste(p,link+'\n'+node)
  await p.waitForSelector('.dsChoices input:checked')
  if (seed) {
    await click(p,'暂回画布 · 保留 2 条')
    await p.reload()
    await p.locator('.tile button').filter({hasText:'潮时差演练'}).first().click()
    await p.waitForSelector('#assistHub[data-pending="2"]')
    await assistantTask(p,'discussion')
    await p.waitForSelector('.dsChoices input:checked')
    assert.equal(await p.locator('.dsProposal .primary:enabled').count(),2)
    await p.locator('.dsProposal').first().scrollIntoViewIfNeeded()
    await shot(p,'start')
    await click(p,'暂回画布 · 保留 2 条')
    writeFileSync('build/t183-files.txt',replies.get('contextJson').replace(/\.json$/,''))
    console.log('PASS isolated demo, two pending proposals')
    return
  }
  await p.locator('.dsChoices input[value="'+watch.id+'"]').uncheck()
  await p.getByLabel('节点类别').selectOption('灵感')
  await p.locator('.dsProposal').last().getByText('纠正误解').click()
  await p.getByLabel('纠正说明').fill('只在北部群岛试用。')
  await click(p,'记下纠正')
  await click(p,'采纳为关系')
  await p.locator('.dsReceipt').filter({hasText:'已添加关系'}).waitFor()
  assert.equal(replies.get('change').graph.links.length,21)
  assert.equal(replies.get('change').graph.nodes.length,12)
  await p.waitForSelector('.dsChoices input:checked')
  await p.locator('.dsCompose textarea').fill('下一轮再核对地方历')
  await shot(p,'mixed')
  await click(p,'暂回画布 · 保留 1 条')
  await p.waitForSelector('#dialog',{state:'hidden'})
  await p.waitForSelector('#assistHub[data-pending="1"]')
  await p.waitForFunction(() => !document.querySelector('#plane').getAnimations().length)
  assert.match(await p.textContent('.tag.chosen text'),/校准/)
  await shot(p,'continue')
  await assistantTask(p,'discussion')
  await verifyKept(p,watch)
  assert.equal(await p.locator('.dsCompose textarea').inputValue(),'下一轮再核对地方历')
  await p.keyboard.press('Escape')
  await p.waitForSelector('#dialog',{state:'hidden'})
  await p.reload()
  await p.locator('.tile button').filter({hasText:'潮时差演练'}).first().click()
  await p.waitForSelector('#assistHub[data-pending="1"]')
  await assistantTask(p,'discussion')
  await verifyKept(p,watch)
  assert.equal(await p.locator('.dsCompose textarea').inputValue(),'')
  await shot(p,'resumed')
  await click(p,'新建并关联 2 项')
  await p.locator('.dsReceipt').filter({hasText:'已新建灵感节点'}).waitFor()
  const g = replies.get('change').graph
  assert.equal(g.nodes.length,13)
  assert.equal(g.links.length,21)
  assert.equal(g.claims[0].sharedWith.length,2)
  await click(p,'处理记录')
  assert.equal(await p.locator('.dsDone').count(),2)
  await click(p,'在画布查看')
  await assistantTask(p,'discussion')
  await p.waitForSelector('.dsStatus')
  assert.equal(await p.locator('.dsProposal').count(),0)
  await click(p,'关闭')
  await recoverOld(p,packet,link,node)
  console.log('PASS T18.3 mixed relationship then node, retained edits, Esc, reopen, counts, history and legacy recovery')
}

async function verifyKept(p,watch) {
  await p.waitForSelector('.dsChoices input:checked')
  assert.equal(await p.locator('.dsProposal').count(),1)
  assert.equal(await p.getByLabel('节点类别').inputValue(),'灵感')
  assert.equal(await p.locator('.dsChoices input:checked').count(),2)
  assert.ok(!await p.locator('.dsChoices input[value="'+watch.id+'"]').isChecked())
  assert.match(await p.innerText('.dsMeta'),/只在北部群岛/)
  assert.ok(await p.locator('.dsProposal .primary').isEnabled())
}

async function recoverOld(p,packet,link,node) {
  const message = {id:randomUUID(),role:'助手',at:'旧记录',batch:'old',node:'',
    text:link+'\n'+node.replace('各港潮时对照表','旧版遗留试算表')}
  await p.evaluate(input => window.request(input),{op:'addDiscussion',id:packet.world.id,token:-65,message})
  await assistantTask(p,'discussion')
  await click(p,'从原文找回提案')
  await p.locator('.dsPackage select').selectOption('canvas')
  await p.waitForSelector('.dsNode')
  assert.equal(await p.locator('.dsProposal').count(),1)
  assert.ok(await p.locator('.dsProposal .primary').isDisabled())
  await click(p,'按当前范围重新核对')
  await p.waitForSelector('.dsChoices input:checked')
  await click(p,'暂回画布 · 保留 1 条')
  await p.click('#undo')
  await p.waitForSelector('#redo:enabled')
  await assistantTask(p,'discussion')
  await p.waitForSelector('.dsProposal .dsError')
  assert.match(await p.innerText('.dsError'),/画布已变化/)
  assert.ok(await p.locator('.dsProposal .primary').isDisabled())
  await click(p,'清空讨论')
  await click(p,'清空')
  await p.waitForSelector('.dsMessages:empty',{state:'attached'})
  await click(p,'关闭')
  await p.reload()
}

export async function checkContextPanel(p,replies) {
  await start(p)
  const packet = await save(p,replies)
  await read(p)
  const [a,b] = packet.nodes.filter(n => n.title === '雾灯塔')
  const mark = '<<<SWT-ROUNDTRIP>>>'
  const reply = (target,hash) => [mark,'标题：区分两塔','内容：两座灯塔可作为彼此的对照。',
    '依据：位置与材质不同。','目标节点：'+target,'上下文指纹：'+hash,
    '关系候选：'+a.id+' → 对照 → '+b.id,mark].join('\n')
  const valid = reply(a.id,packet.snapshot.hash)
  await paste(p,[reply('unknown',packet.snapshot.hash),reply(a.id,'BAD'),valid].join('\n'))
  await p.waitForSelector('.dsLink')
  assert.equal(await p.locator('.dsProposal .primary:disabled').count(),2)
  assert.equal(await p.locator('.dsProposal').count(),3)
  assert.match(await p.locator('.dsLink').textContent(),/N1 雾灯塔 → 对照 → N2 雾灯塔/)
  await p.locator('.dsProposal').last().scrollIntoViewIfNeeded()
  assert.equal(await p.locator('.dsOriginal').count(),3)
  await shot(p,'review')
  await p.locator('.dsProposal .primary:enabled').click()
  await p.locator('.dsReceipt').filter({hasText:'已添加关系'}).waitFor()
  assert.equal(replies.get('change').graph.links.length,21)
  assert.equal(replies.get('change').graph.nodes.length,12)
  await paste(p,valid)
  await p.waitForSelector('.dsNode',{state:'attached'})
  assert.match(await p.locator('.dsProposal').last().textContent(),/画布已变化/)
  assert.equal(await p.locator('.dsProposal .primary:enabled').count(),0)
  await p.locator('#buttons .dsPeek').click()
  await p.reload()
  await linkedNode(p,replies)
  await mixedReply(p,replies)
  console.log('PASS T18.1 isolated MD/JSON, copy fallback, linked conversation, explicit relation and stale reply')
}

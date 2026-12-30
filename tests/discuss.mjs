import { assistantTask } from './aiMenu.mjs'
// T18 浏览器专项：提案先通知、圈选成提案、纠正误解、采纳成节点、迟到不抢焦点、换世界不误写。
// 讨论去向取决于桥是否认识讨论操作：认识则随世界存侧挂库，否则退回窗口内存。
import assert from 'node:assert/strict'

const btn = (p, name) => p.getByRole('button', { name, exact: true })
const rpc = (p, q) => p.evaluate(payload => window.request(payload), q)
const world = async (p, id, token) => (await rpc(p, { op: 'open', id, token })).result
const nodes = async (p, id, token) => (await world(p, id, token)).graph.nodes.length

// 能力按操作本身探测，不用格式号判断：旧程序可能格式更高却不认识讨论操作。
async function supportsDiscussions(p, id) {
  try { await rpc(p, { op: 'discussions', id, token: -59 }); return true }
  catch { return false }
}

// 追加是异步的，读回前先等它落盘。
async function settleMessages(p, id, expected) {
  let list
  for (let i = 0; i < 40; i++) {
    try { list = (await rpc(p, { op: 'discussions', id, token: -58 })).result }
    catch { return null }
    if (list.length === expected) return list
    await new Promise(done => setTimeout(done, 100))
  }
  assert.equal(list.length, expected, '讨论应在保存后落盘')
  return list
}

const MARK = '<<<SWT-PROPOSAL>>>'
const good = [
  MARK, '标题：守夜人换成了简禾', '内容：潮台守夜人由简禾接任。', '依据：两段称呼一致', MARK,
  MARK, '标题：鹤纹灯只在封港夜点亮', '内容：鹤纹灯只在封港夜点亮。', '依据：第二段直述', MARK
].join('\n')

async function openDiscussion(p) {
  await assistantTask(p,'discussion')
  await p.waitForSelector('.ds')
}

async function closeDiscussion(p) {
  await p.locator('#buttons .dsPeek').click()
  await p.waitForSelector('#dialog', { state: 'hidden' })
}

async function fresh(p) {
  if (await p.isVisible('#editor')) await p.click('#home')
  await p.setViewportSize({ width: 1280, height: 800 })
  await p.click('#hero .create')
  await p.fill('#fields input:not([type=file])', '潮汐灯塔 · 讨论演练')
  await p.click('#buttons .primary')
  await p.waitForSelector('#editor')
  return (await rpc(p, { op: 'catalog', token: -60 })).result.find(w => w.name.includes('讨论演练'))
}

// 提案一律先通知：解析只进待处置列表，不写入世界。
async function proposalsNotifyFirst(p, created, persist) {
  await openDiscussion(p)
  assert.match(await p.textContent('.ds'), persist ? /随世界保存在侧挂库/ : /不支持保存讨论/)
  const before = await nodes(p, created.id, -61)
  await p.locator('.dsCompose textarea').fill(good)
  await btn(p, '解析回复').click()
  await p.waitForSelector('.dsProposal')
  assert.equal(await p.locator('.dsProposal').count(), 2)
  assert.match(await p.textContent('.dsStatus'), /待处置 2 条/)
  assert.equal(await nodes(p, created.id, -62), before, '解析不得写入世界')
  const states = await p.locator('.dsState').allTextContents()
  assert.deepEqual(states, ['待确认', '待确认'], '未经处置不得自动采纳')
  await p.locator('.dsProposal').first().scrollIntoViewIfNeeded()
  await p.screenshot({ path: 'build/t18-1-先通知.png' })
  if (persist) {
    // 讨论消息进侧挂库，但不进世界图：图里没有讨论字段。
    const stored = await settleMessages(p, created.id, 1)
    assert.equal(stored[0].role, '助手')
    assert.equal(stored[0].text, good)
    assert.match(stored[0].batch, /^T18-/)
    assert.equal(stored[0].id.length, 36, '消息标识应为 GUID')
    const graph = (await world(p, created.id, -57)).graph
    assert.equal(graph.discussions, undefined, '讨论不得进世界图')
  } else {
    assert.equal(await settleMessages(p, created.id, 1), null, '不支持时不应有侧挂库')
  }
}

// 重开后面板仍能看到讨论，顺序不变；这是侧挂库的真实持久化。
async function reopenKeepsDiscussion(p, persist) {
  if (!persist) return
  // 上一步已关闭面板，这里直接重开：读的是侧挂库，不是窗口内存。
  await openDiscussion(p)
  // 侧挂库里是两条助手消息：结构化那条和自由文本那条。作者消息本轮未发送。
  const rows = p.locator('.dsMessage')
  assert.equal(await rows.count(), 2, '重开后讨论消息应仍在')
  assert.equal(await rows.first().locator('textarea').inputValue(), good, '重开后消息正文与顺序不变')
  assert.match(await rows.nth(1).locator('textarea').inputValue(), /应该是同一个人/, '第二条顺序不变')
  await p.screenshot({ path: 'build/t18-2-讨论可追-重开.png' })
  await closeDiscussion(p)
}

// 圈选消息成提案：只取选区，不带无关内容。
async function excerptFromMessage(p) {
  const free = '我觉得这两段说的应该是同一个人。\n不过第二段的灯没有提到时间。'
  await p.locator('.dsCompose textarea').fill(free)
  await btn(p, '解析回复').click()
  await p.waitForSelector('.dsMessage:nth-child(2)')
  assert.equal(await p.locator('.dsProposal').count(), 2, '自由文本不产生提案')
  const row = p.locator('.dsMessage').last()
  const area = row.locator('textarea')
  await area.evaluate((t, end) => { t.focus(); t.setSelectionRange(0, end) }, free.indexOf('\n'))
  await btn(row, '把选中文字转为提案').click()
  assert.equal(await p.locator('.dsProposal').count(), 3)
  assert.equal(await p.textContent('.dsProposal:last-child p'), '我觉得这两段说的应该是同一个人。')
  assert.match(await p.textContent('.dsProposal:last-child .dsMeta'), /手选/)
  await p.locator('.dsProposal').last().scrollIntoViewIfNeeded()
  await p.screenshot({ path: 'build/t18-5-圈选成提案.png' })
}

// 纠正误解：保留原提案正文，只记下说明，状态转为已纠正。
async function correctionKeepsOriginal(p) {
  const first = p.locator('.dsProposal').first()
  const original = await first.locator('p').textContent()
  await btn(first, '纠正误解').click()
  await p.getByLabel('纠正说明').fill('助手把守夜人和掌灯人混为一谈了。')
  await btn(p, '记下纠正').click()
  const after = p.locator('.dsProposal').first()
  assert.equal(await after.locator('p').textContent(), original, '纠正不得覆盖原提案正文')
  assert.equal(await after.locator('.dsState').textContent(), '已纠正')
  assert.match(await after.locator('.dsMeta').textContent(), /混为一谈/)
  await after.scrollIntoViewIfNeeded()
  await p.screenshot({ path: 'build/t18-3-纠正误解.png' })
  await btn(after, '纠正误解').click()
  await p.getByLabel('纠正说明').fill('   ')
  await btn(p, '记下纠正').click()
  assert.match(await p.textContent('#formError'), /纠正说明为空/)
  // 弹窗右上角的关闭按钮 title 也是「取消」，这里按按钮区限定，避免选择器撞名。
  await p.locator('#buttons').getByRole('button', { name: '取消', exact: true }).click()
}

// 采纳成节点：正文进 body，来源与批次进资料栏，可撤销重做。
async function adoptWritesNode(p, created) {
  const before = await nodes(p, created.id, -63)
  const first = p.locator('.dsProposal').first()
  await first.locator('select').selectOption('人物')
  await btn(first, '采纳为节点').click()
  await p.waitForFunction(n => document.querySelectorAll('.dsProposal').length === n, 2)
  assert.equal(await nodes(p, created.id, -64), before + 1)
  const written = await world(p, created.id, -65)
  const node = written.graph.nodes.at(-1)
  assert.equal(node.title, '守夜人换成了简禾')
  assert.equal(node.kind, '人物')
  assert.equal(node.body, '潮台守夜人由简禾接任。')
  assert.match(node.details['来源'], /T18 讨论 · 批次 T18-/)
  assert.match(node.details['来源'], /依据 两段称呼一致/)
  await p.locator('.dsProposal').first().scrollIntoViewIfNeeded()
  await p.screenshot({ path: 'build/t18-4-采纳成节点-面板.png' })
  await closeDiscussion(p)
  await p.screenshot({ path: 'build/t18-4-采纳成节点-画布.png' })
  await p.click('#undo')
  await p.waitForSelector('#redo:enabled')
  assert.equal(await nodes(p, created.id, -66), before, '撤销应移除采纳的节点')
  await p.click('#redo')
  await p.waitForSelector('#undo:enabled')
  assert.equal(await nodes(p, created.id, -67), before + 1)
}

// 否决不写入世界；关闭时提示待处置数量。
async function rejectAndCloseNotice(p, created) {
  await openDiscussion(p)
  const before = await nodes(p, created.id, -68)
  const kept = await p.locator('.dsProposal').count()
  assert.equal(kept,2,'重开后未处置提案仍在')
  await p.locator('.dsCompose textarea').fill(good)
  await btn(p, '解析回复').click()
  await p.waitForFunction(n => document.querySelectorAll('.dsProposal').length === n,kept+2)
  await btn(p.locator('.dsProposal').first(), '否决').click()
  assert.equal(await p.locator('.dsProposal').count(), kept+1, '否决只移出一条待处置')
  assert.equal(await nodes(p, created.id, -69), before, '否决不得写入世界')
  await p.click('#dismiss')
  await p.waitForSelector('#dialog', { state: 'hidden' })
}

// 换世界后不得把讨论写到别的项目；清空只影响本世界。
async function worldIsolation(p, created) {
  await p.click('#home')
  await p.click('#hero .create')
  await p.fill('#fields input:not([type=file])', '另一世界')
  await p.click('#buttons .primary')
  await p.waitForSelector('#editor')
  await openDiscussion(p)
  assert.equal(await p.locator('.dsMessage').count(), 0, '新世界不应看到别的世界的讨论')
  await btn(p, '清空讨论').click()
  await btn(p, '清空').click()
  assert.equal(await p.locator('.dsMessage').count(), 0)
  await closeDiscussion(p)
  const original = await world(p, created.id, -70)
  assert.equal(original.graph.nodes.at(-1).title, '守夜人换成了简禾', '清空讨论不得影响已采纳的节点')
}

// 含命令与脚本的消息只当文本渲染。
async function hostileIsText(p) {
  // 上一步已切到「另一世界」，断言必须针对当前世界，不能再查原来的演练世界。
  const current = (await rpc(p, { op: 'catalog', token: -70 })).result.find(w => w.name === '另一世界')
  await openDiscussion(p)
  await p.locator('.dsCompose textarea').fill(
    MARK + '\n标题：<img src=x onerror=alert(1)>\n内容：powershell -Command "Remove-Item C:\\" && ../../etc/passwd\n' + MARK)
  await btn(p, '解析回复').click()
  await p.waitForSelector('.dsProposal')
  assert.equal(await p.locator('.dsProposal img').count(), 0, '消息不得渲染为标记')
  assert.equal(await p.locator('.dsProposal').count(), 1)
  const before = await nodes(p, current.id, -71)
  await btn(p.locator('.dsProposal').first(), '采纳为节点').click()
  await p.waitForFunction(n => document.querySelectorAll('.dsProposal').length === n, 0)
  const written = await world(p, current.id, -72)
  assert.equal(written.graph.nodes.length, before + 1)
  // 节点顺序会受撤销重做影响，按标题查找而不是取末尾。
  const hostileNode = written.graph.nodes.find(n => n.title === '<img src=x onerror=alert(1)>')
  assert.ok(hostileNode, '恶意标题应作为纯文本写入')
  assert.match(hostileNode.body, /Remove-Item/)
  await closeDiscussion(p)
}

// 窄窗口下不横向溢出。
async function narrow(p) {
  await p.setViewportSize({ width: 840, height: 560 })
  await openDiscussion(p)
  assert.ok(await p.locator('#dialog').evaluate(d => d.scrollWidth <= d.clientWidth + 1))
  await p.screenshot({ path: 'build/t18-small.png' })
  await p.setViewportSize({ width: 1280, height: 800 })
  await closeDiscussion(p)
}

export async function checkDiscussion(p) {
  const created = await fresh(p)
  const persist = await supportsDiscussions(p, created.id)
  await proposalsNotifyFirst(p, created, persist)
  await excerptFromMessage(p)
  await correctionKeepsOriginal(p)
  await adoptWritesNode(p, created)
  await reopenKeepsDiscussion(p, persist)
  await rejectAndCloseNotice(p, created)
  await worldIsolation(p, created)
  await hostileIsText(p)
  await narrow(p)
  console.log('PASS T18 proposals notify first, excerpt, correction, adopt, reject, world isolation, hostile text, narrow window and discussions '
    + (persist ? 'persisted' : 'memory only'))
}

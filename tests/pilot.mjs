import { assistantTask } from './aiMenu.mjs'
// T17 浏览器专项：往返全流程、绑定、可追溯、保存三态与旧功能回归。全部使用虚构材料。
import assert from 'node:assert/strict'

const btn = (p, name) => p.getByRole('button', { name, exact: true })
const rpc = (p, q) => p.evaluate(payload => window.request(payload), q)
const world = async (p, id, token) => (await rpc(p, { op: 'open', id, token })).result
const claims = async (p, id, token) => (await world(p, id, token)).graph.claims.length
const rows = p => p.locator('.rtCandidate')
const target = (row,id) => row.locator('.rtChoices input[value="'+id+'"]')

async function watchPayloads(p) {
  await p.evaluate(() => {
    if (window.__payloads) return
    const original = window.request
    window.__payloads = []
    window.request = payload => { window.__payloads.push(payload); return original(payload) }
  })
}

const sentCandidates = p => p.evaluate(() =>
  window.__payloads.filter(x => x.graph && 'candidates' in x.graph).length)

const supportsPersist = async (p, id) =>
  ((await rpc(p, { op: 'catalog', token: -90 })).result.find(w => w.id === id)?.format || 0) >= 10

async function settleCandidates(p, id, expected) {
  let graph
  for (let i = 0; i < 40; i++) {
    graph = (await world(p, id, -91)).graph
    if ((graph.candidates?.length || 0) === expected) return graph
    await new Promise(done => setTimeout(done, 100))
  }
  assert.equal(graph.candidates?.length || 0, expected, '候选应在保存后落盘')
  return graph
}

async function openTrip(p) {
  await assistantTask(p,'roundtrip')
  await p.waitForSelector('.rt')
}

// 关闭前先等保存结束，再按提示决定是否真的关闭。
async function closeTrip(p) {
  await p.waitForFunction(() => !(document.querySelector('.rtSave')?.textContent || '').includes('保存中'))
  await p.click('#dismiss')
  if (await p.locator('.rtWarn').count()) await btn(p, '仍然关闭').click()
  await p.waitForSelector('#dialog', { state: 'hidden' })
}

async function fresh(p) {
  if (await p.isVisible('#editor')) await p.click('#home')
  await p.setViewportSize({ width: 1280, height: 800 })
  await p.click('#hero .create')
  await p.fill('#fields input:not([type=file])', '潮汐灯塔 · 往返演练')
  await p.click('#buttons .primary')
  await p.click('#materials')
  const file = (name, lines) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(lines.join('\n')) })
  await p.setInputFiles('.materials-bar input:not([webkitdirectory])', [
    file('灯塔志.txt', ['潮台守夜人换成了简禾。', '鹤纹灯只在封港夜点亮。', '北岸人称她为夜鸟。']),
    file('灯塔志.txt', ['潮台守夜人换成了岑青。', '鹤纹灯只在开港日点亮。']),
    file('旧录.txt', ['封港夜的灯由谁点亮，记载不一。'])])
  await btn(p, '导入 3 份').click()
  await p.waitForSelector('#dialog', { state: 'hidden' })
  for (const [x, y, title] of [[420, 300, '简禾'], [820, 300, '鹤纹灯']]) {
    await p.mouse.dblclick(x, y)
    await p.fill('#fields input:not([type=file])', title)
    await p.click('#buttons .primary')
    await p.waitForSelector('#dialog', { state: 'hidden' })
  }
  return (await rpc(p, { op: 'catalog', token: -70 })).result.find(w => w.name.includes('往返演练'))
}

// 三段不同来源的摘录，同名不同版本靠指纹区分。
async function pickThree(p, persist) {
  await openTrip(p)
  const sources = p.locator('.rtSource')
  assert.equal(await sources.count(), 3)
  for (const index of [0, 1]) {
    await sources.nth(index).getByRole('button', { name: '读取段落' }).click()
    await sources.nth(index).locator('.rtRow').first().waitFor()
  }
  const first = sources.nth(0).locator('.rtRow')
  const second = sources.nth(1).locator('.rtRow')
  await first.nth(0).locator('input').check()
  await first.nth(1).locator('input').check()
  await second.nth(1).locator('input').check()
  assert.equal(await p.textContent('.rtStatus'), '已选 3 段')
  assert.match(await p.textContent('.rtNote'), persist ? /候选会随世界保存/ : /不支持保存候选/)
  const marks = await p.locator('.rtSource > small').allTextContents()
  assert.equal(new Set(marks).size, 3, '同名不同版本要靠指纹区分')
}

const structured = [
  '<<<SWT-ROUNDTRIP>>>', '标题：简禾即夜鸟', '内容：北岸称简禾为夜鸟，潮台由她守夜。', '来源：M1、M3', '依据：两段称呼一致',
  '<<<SWT-ROUNDTRIP>>>', '<<<SWT-ROUNDTRIP>>>', '标题：封港夜的灯', '内容：鹤纹灯只在封港夜点亮。', '来源：M2', '依据：第二段直述',
  '<<<SWT-ROUNDTRIP>>>'
].join('\n')
const one = structured.split('\n').slice(0, 6).join('\n')
const unique = '<<<SWT-ROUNDTRIP>>>\n标题：保存失败用例\n内容：这条候选只用于验证保存失败与重试。\n来源：M1\n依据：测试\n<<<SWT-ROUNDTRIP>>>'
const hostile = '<<<SWT-ROUNDTRIP>>>\n标题：<img src=x onerror=alert(1)>\n内容：'
  + ['power', 'shell -Command "Remove-Item C:\\" && ../../etc/passwd'].join('') + '\n来源：M1\n<<<SWT-ROUNDTRIP>>>'

async function composeAndCopy(p, created) {
  await btn(p, '下一步：整理提问').click()
  await p.getByLabel('要问的问题').fill('这三段是否指向同一个人？')
  const final = p.getByLabel('最终发送内容')
  const prompt = await final.inputValue()
  assert.match(prompt, /M1 · 原文摘录 · 正文 · 行 1 · 灯塔志 · 指纹/)
  assert.doesNotMatch(prompt, /C:\\|Users|\\.txt/)
  await p.screenshot({ path: 'build/t17-compose.png' })
  await final.fill(prompt + '\n（作者补充：请同时说明依据）')
  await p.evaluate(() => {
    window.__copied = []
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: async text => { window.__copied.push(text) } }
    })
  })
  assert.deepEqual(await p.evaluate(() => window.__copied), [], '未点击不得写剪贴板')
  await btn(p, '复制提问').click()
  await p.waitForFunction(() => window.__copied.length === 1)
  assert.match(await p.textContent('.rtStatus'), /已复制/)
  assert.equal(await claims(p, created.id, -72), 0, '复制不得写入世界')
}

async function parseReplies(p, created, persist) {
  await btn(p, '下一步：粘贴回复').click()
  await p.getByLabel('AI 回复原文').fill(structured)
  await btn(p, '解析回复').click()
  assert.equal(await rows(p).count(), 2)
  assert.equal(await claims(p, created.id, -73), 0, '解析不得写入世界')
  if (persist) {
    const stored = await settleCandidates(p, created.id, 2)
    assert.equal(stored.candidates[0].title, '简禾即夜鸟')
    assert.ok(stored.candidates[0].refs.every(r => r.startsWith('s:')), '来源只存指针')
    assert.equal(stored.candidates[0].batch, stored.candidates[1].batch, '同一次往返共用批次')
  } else {
    assert.equal(await sentCandidates(p), 0, '格式 9 不得发出候选字段')
  }
  await p.screenshot({ path: 'build/t17-candidates.png' })
  await p.getByLabel('AI 回复原文').fill('<<<SWT-ROUNDTRIP>>>\n标题：误引\n内容：引用了没带出的材料。\n来源：M9、潮台\n<<<SWT-ROUNDTRIP>>>')
  await btn(p, '解析回复').click()
  assert.match(await p.textContent('.rtCandidate:first-child small'), /未识别来源 M9、潮台/)
  await p.getByLabel('AI 回复原文').fill(structured)
  await btn(p, '解析回复').click()
  assert.equal(await rows(p).count(), 3, '重复回复不得重复添加候选')
}

async function fallbacks(p) {
  const reply = p.getByLabel('AI 回复原文')
  await reply.fill('<<<SWT-ROUNDTRIP>>>\n标题：半截\n内容：没有结束标记')
  await btn(p, '解析回复').click()
  assert.match(await p.textContent('.rtProblems li'), /缺少结束标记/)
  const before = await sentCandidates(p)
  await reply.fill('   ')
  await btn(p, '解析回复').click()
  assert.match(await p.textContent('.rtProblems li'), /回复为空/)
  assert.equal(await sentCandidates(p), before, '空回复不得产生空历史')
  const free = '我觉得这两段说的应该是同一个人。\n不过第二段的灯没有提到时间。'
  await reply.fill(free)
  await btn(p, '解析回复').click()
  assert.match(await p.textContent('.rtProblems li'), /未找到结构化标记/)
  await reply.evaluate((t, end) => { t.focus(); t.setSelectionRange(0, end) }, free.indexOf('\n'))
  await btn(p, '把选中文字转为候选').click()
  assert.equal(await p.textContent('.rtCandidate:first-child p'), '我觉得这两段说的应该是同一个人。')
  await reply.fill(hostile)
  await btn(p, '解析回复').click()
  assert.equal(await p.locator('.rtCandidate:first-child img').count(), 0, '回复不得渲染为标记')
  await reply.fill('字'.repeat(200001))
  await btn(p, '解析回复').click()
  assert.match(await p.textContent('.rtProblems li'), /超过 200000 字符/)
}

async function copyFailure(p) {
  await p.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: async () => { throw new Error('denied') } }
    })
    document.execCommand = () => false
  })
  await btn(p, '返回整理提问').click()
  await btn(p, '复制提问').click()
  assert.match(await p.textContent('.rtStatus'), /自动复制失败/)
  assert.ok(await p.getByLabel('最终发送内容').evaluate(t => t.selectionEnd > 0), '失败后应全选文本')
  await btn(p, '下一步：粘贴回复').click()
}

// 写入目标按候选保留；重绘、丢弃其他候选都不该把它重置。
async function targetRetained(p, created) {
  const options = await rows(p).first().locator('.rtChoices label').allTextContents()
  assert.ok(options.some(t => /#2$/.test(t)), '重名节点要可辨认')
  await target(rows(p).first(),created.nodeIds[1]).check()
  const before = await rows(p).count()
  await btn(rows(p).nth(1), '丢弃').click()
  await p.waitForFunction(n => document.querySelectorAll('.rtCandidate').length === n, before - 1)
  assert.equal(await target(rows(p).first(),created.nodeIds[1]).isChecked(), true, '丢弃其他候选后目标应保持')
}

async function confirmAndTrace(p, created) {
  const before = await rows(p).count()
  await target(rows(p).first(),created.nodeIds[1]).check()
  await btn(rows(p).first(), '确认写入').click()
  await p.waitForFunction(n => document.querySelectorAll('.rtCandidate').length === n, before - 1)
  const written = await world(p, created.id, -74)
  const claim = written.graph.claims[0]
  assert.equal(claim.text, '北岸称简禾为夜鸟，潮台由她守夜。')
  assert.equal(claim.layer.kind, '推论')
  assert.equal(claim.layer.recorder, '助手提取')
  assert.equal(claim.layer.truth, '未知')
  assert.deepEqual(claim.evidence, [], '推论来源不得自动当成证据')
  assert.match(claim.layer.reasoning, /行 1.*指纹/, '必须能回到具体段落与版本')
  assert.match(claim.layer.reasoning, /问题 这三段是否指向同一个人？/)
  assert.equal(written.graph.nodes.find(n => n.id === claim.node).title, '鹤纹灯')
  await closeTrip(p)
  await p.click('#undo')
  await p.waitForSelector('#redo:enabled')
  assert.equal(await claims(p, created.id, -75), 0)
  await p.click('#redo')
  await p.waitForSelector('#undo:enabled')
  assert.equal(await claims(p, created.id, -76), 1)
}

// 重开直接进入待确认列表；旧候选不得被当次问题覆盖。
async function bindingAcrossReopen(p, created) {
  await openTrip(p)
  assert.equal(await p.locator('.rtGroup').count(), 0, '有候选时直接进入待确认列表')
  assert.ok(await rows(p).count() > 0)
  const stored = (await world(p, created.id, -77)).graph.candidates[0]
  await btn(p, '去选材料').click()
  await p.locator('.rtGroup').first().locator('input').nth(1).check()
  await btn(p, '下一步：整理提问').click()
  await p.getByLabel('要问的问题').fill('另一次提问乙：何时返航？')
  await btn(p, '下一步：粘贴回复').click()
  await p.getByLabel('AI 回复原文').fill(one)
  await btn(p, '解析回复').click()
  const previous = rows(p).filter({ has: p.locator('.rtEarlier') }).first()
  assert.equal(await previous.locator('b').innerText(), stored.title)
  await target(previous,created.nodeIds[0]).check()
  await btn(previous, '确认写入').click()
  await p.waitForTimeout(500)
  const last = (await world(p, created.id, -78)).graph.claims.at(-1)
  assert.equal(last.layer.batch, stored.batch, '旧候选必须保留原批次')
  assert.doesNotMatch(last.layer.reasoning, /提问乙/, '不得用当次问题覆盖旧候选')
  assert.match(last.layer.reasoning, /问题 未知/, '缺失字段显示未知')
}

// 换材料后不得静默复用旧回复。
async function materialRemap(p) {
  await p.getByLabel('AI 回复原文').fill('上一轮的旧回复')
  // 已勾选过材料时返回按钮是「返回整理提问」，两跳回到材料页。
  if (await btn(p, '返回整理提问').count()) {
    await btn(p, '返回整理提问').click()
    await btn(p, '返回选材料').click()
  } else {
    await btn(p, '去选材料').click()
  }
  const boxes = p.locator('.rtGroup').first().locator('input')
  await boxes.nth(0).check()
  await boxes.nth(1).uncheck()
  await btn(p, '下一步：整理提问').click()
  await btn(p, '下一步：粘贴回复').click()
  assert.equal(await p.getByLabel('AI 回复原文').inputValue(), '', '换材料后旧回复必须清空')
}

// 保存三态：失败时不得声称已保存，并提供重试。
async function saveFailure(p, created) {
  await p.evaluate(() => {
    const bridge = window.request
    window.__fail = true
    window.request = async payload => payload.op === 'change' && window.__fail
      ? { token: payload.token, error: '模拟磁盘写入失败' } : bridge(payload)
  })
  const stored = (await world(p, created.id, -92)).graph.candidates.length
  await p.getByLabel('AI 回复原文').fill(unique)
  await btn(p, '解析回复').click()
  await p.getByText(/候选未能保存/).waitFor()
  assert.match(await p.textContent('.rtSave'), /候选未保存/)
  await btn(p, '完成').click()
  const msg = await p.innerText('.rtWarn')
  assert.doesNotMatch(msg, /已随世界保存/, '失败时不得声称已保存')
  assert.match(msg, /模拟磁盘写入失败/)
  const after = (await world(p, created.id, -93)).graph.candidates
  assert.equal(after.length, stored, '失败的保存不得改动库内候选')
  assert.ok(!after.some(c => c.title === '保存失败用例'), '失败的新候选不得落盘')
  await p.evaluate(() => { window.__fail = false })
  await btn(p, '重试保存').click()
  await settleCandidates(p, created.id, await rows(p).count())
  assert.match(await p.textContent('.rtSave'), /候选已保存/)
  await closeTrip(p)
}

// 关闭提示出现时不得继续换页。
async function closeGuardBlocks(p) {
  await openTrip(p)
  await btn(p, '去选材料').click()
  await p.locator('.rtGroup').first().locator('input').nth(0).check()
  await p.click('#dismiss')
  await p.waitForSelector('.rtWarn')
  assert.ok(await btn(p, '下一步：整理提问').isDisabled(), '关闭提示期间不得换页')
  await btn(p, '返回继续').click()
  assert.equal(await p.locator('.rtWarn').count(), 0)
  await btn(p, '下一步：整理提问').click()
  assert.match(await p.textContent('#heading'), /整理提问/)
  await closeTrip(p)
}

// 迟到的响应不得把发起时的世界显示到别的标签下。
async function lateWindow(p) {
  await p.click('#home')
  await p.click('#hero .create')
  await p.fill('#fields input:not([type=file])', '另一世界')
  await p.click('#buttons .primary')
  await p.waitForSelector('#editor')
  await p.evaluate(() => {
    const api = window.request
    window.request = async q => {
      const result = await api(q)
      if (q.op === 'catalog') await new Promise(done => { window.finishCatalog = done })
      return result
    }
    window.__restoreBridge = () => { window.request = api }
  })
  await assistantTask(p,'roundtrip')
  await p.waitForFunction(() => typeof window.finishCatalog === 'function')
  await p.locator('.tab button').filter({ hasText: '潮汐灯塔' }).first().click()
  await p.evaluate(() => window.finishCatalog())
  await p.waitForTimeout(300)
  assert.equal(await p.isVisible('.rt'), false, '过期窗口必须丢弃')
  // 必须还原桥，否则后续任何 catalog 都会一直挂着。
  await p.evaluate(() => { window.__restoreBridge(); delete window.finishCatalog; delete window.__restoreBridge })
}

// 分页读取，跨页保留段号。
async function allBlocks(p) {
  await p.click('#home')
  await p.locator('.tile button').filter({ hasText: '往返演练' }).first().click()
  await p.click('#materials')
  const lines = Array.from({ length: 205 }, (_, n) => '第' + (n + 1) + '段。')
  await p.setInputFiles('.materials-bar input:not([webkitdirectory])',
    [{ name: '远航.txt', mimeType: 'text/plain', buffer: Buffer.from(lines.join('\n')) }])
  await btn(p, '导入 1 份').click()
  await p.waitForSelector('#dialog', { state: 'hidden' })
  await openTrip(p)
  await btn(p, '去选材料').click()
  const ref = p.locator('.rtSource').filter({ hasText: '远航' })
  await btn(ref, '读取段落').click()
  await ref.locator('.rtRow').first().waitFor()
  assert.equal(await ref.locator('.rtRow').count(), 200)
  await ref.getByRole('button', { name: /继续读取/ }).click()
  assert.equal(await ref.locator('.rtRow').count(), 205, '分页后应能读完全部段落')
  await closeTrip(p)
}

// 可用的确认按钮必须看得见。
async function buttonContrast(p) {
  await openTrip(p)
  const style = await btn(rows(p).first(), '确认写入').evaluate(b => {
    const c = getComputedStyle(b)
    return { background: c.backgroundColor, color: c.color }
  })
  assert.notEqual(style.color, style.background, '主按钮字色与底色不得相同')
  assert.doesNotMatch(style.background, /rgba\(255, 255, 255, 0\.0/, '主按钮底色不得被 #fields 规则盖掉')
  await closeTrip(p)
}

async function narrow(p) {
  await p.click('#home')
  await p.locator('.tile button').filter({ hasText: '往返演练' }).first().click()
  await p.setViewportSize({ width: 840, height: 560 })
  await openTrip(p)
  assert.ok(await p.locator('#dialog').evaluate(d => d.scrollWidth <= d.clientWidth + 1))
  assert.ok(await btn(p, '完成').evaluate(b => b.getBoundingClientRect().bottom <= innerHeight), '窄屏的完成按钮应始终可见')
  await p.screenshot({ path: 'build/t17-small.png' })
  await p.setViewportSize({ width: 1280, height: 800 })
  await closeTrip(p)
}

// 完成必须直接退出，不借助 closeTrip 代点「仍然关闭」。
async function finishRoundTrip(p, created) {
  const finish = async () => {
    await btn(p, '完成').click()
    await p.waitForSelector('#dialog', { state: 'hidden' })
  }
  const read = async () => (await world(p, created.id, -115)).graph
  const before = await read()
  const n = before.candidates.length
  assert.ok(n > 0)
  await openTrip(p)
  await finish()
  await openTrip(p)
  const input = p.getByLabel('AI 回复原文')
  await input.fill(one.replace('简禾即夜鸟', '新一轮的疑点'))
  await deferNextChange(p)
  await btn(p, '解析回复').click()
  await p.waitForFunction(() => window.releaseSave)
  await btn(p, '完成').click()
  assert.ok(await p.isVisible('#dialog'), '回执未到不能提前关闭')
  assert.equal(await p.locator('.rtWarn').count(), 0)
  await p.evaluate(() => window.releaseSave())
  await p.waitForSelector('#dialog', { state: 'hidden' })
  assert.equal((await read()).candidates.length, n + 1)
  assert.equal((await read()).claims.length, before.claims.length)
  await openTrip(p)
  await btn(p, '去选材料').click()
  await p.locator('.rtGroup').first().locator('input').nth(0).check()
  await btn(p, '下一步：整理提问').click()
  await btn(p, '下一步：粘贴回复').click()
  await input.fill(one.replace('M1、M3', 'M1').replace('简禾即夜鸟', '船票的疑点').replace('北岸称简禾为夜鸟，潮台由她守夜。','余帆的船票未填日期。'))
  await btn(p, '解析回复').click()
  await p.waitForFunction(() => document.querySelector('.rtSave').textContent.includes('已保存'))
  assert.equal(await p.locator('.rtNew').count(), 1)
  assert.match(await p.innerText('.rtSummary'), new RegExp('待处理 ' + (n + 2)))
  assert.equal(await rows(p).first().locator('b').innerText(), '船票的疑点')
  await target(rows(p).first(),created.nodeIds[0]).check()
  await p.screenshot({ path: 'build/t17-finish.png' })
  await btn(rows(p).first(), '丢弃').click()
  await finish()
  assert.equal((await read()).candidates.length, n + 1)
  await openTrip(p)
  await target(rows(p).last(),created.nodeIds[0]).check()
  await btn(rows(p).last(), '确认写入').click()
  await finish()
  const after = await read()
  assert.equal(after.claims.length, before.claims.length + 1)
  assert.equal(after.claims.at(-1).node, created.nodeIds[0])
  assert.equal(after.candidates.length, n)
  await openTrip(p)
  await input.fill('刚编辑过，不应该静默丢失')
  await btn(p, '完成').click()
  assert.match(await p.innerText('.rtWarn'), /未解析/)
  await btn(p, '返回继续').click()
  assert.equal(await input.inputValue(), '刚编辑过，不应该静默丢失')
  await input.fill('')
  await finish()
  console.log('PASS T17 finish: saved pending, delayed receipt, discard, write, reopen, unparsed draft')
}

async function deferNextChange(p) {
  await p.evaluate(() => {
    const request = window.request
    window.request = async payload => {
      if (payload.op === 'change') {
        window.request = request
        await new Promise(resolve => { window.releaseSave = resolve })
      }
      return request(payload)
    }
  })
}

async function sharedInference(p, created) {
  const read = async () => (await world(p, created.id, -117)).graph
  const before = await read()
  const finish = async () => {
    await btn(p,'完成').click()
    await p.waitForSelector('#dialog',{state:'hidden'})
  }
  const both = created.nodeIds.slice(0,2)
  const answer = ['<<<SWT-ROUNDTRIP>>>','标题：守夜人的职责','内容：简禾或许负责在开港日点亮鹤纹灯。',
    '来源：M1、M2','依据：仅供构思，尚未得到证实。','<<<SWT-ROUNDTRIP>>>'].join('\n')
  for (const n of [1,2]) {
    await openTrip(p)
    assert.equal(await p.locator('.rtReply + .rtActions .rtChoose').count(),1)
    await btn(p,'去选材料').click()
    const choices = p.locator('.rtGroup').first().locator('input')
    await choices.nth(0).check()
    await choices.nth(1).check()
    await btn(p,'下一步：整理提问').click()
    await btn(p,'下一步：粘贴回复').click()
    await p.getByLabel('AI 回复原文').fill(n===1?answer:answer.replace('守夜人的职责','另一种假设').replace('开港日','封港夜'))
    await btn(p,'解析回复').click()
    const row = rows(p).first()
    for (const id of (n===1 ? both : both.slice().reverse())) await target(row,id).check()
    assert.match(await row.locator('.rtEffect').innerText(), /2 个节点共享/)
    if (n===1) await p.screenshot({path:'build/p28-choose.png'})
    await btn(row,'确认写入').click()
    await finish()
    const g = await read()
    assert.equal(g.claims.length,before.claims.length+n)
    assert.deepEqual(g.links,before.links)
    assert.equal(g.claims.at(-1).sharedWith.length,1)
    assert.equal(await p.locator('.derived').count(),1)
    assert.equal(await p.locator('.derivedTag text').textContent(),'推导次数：'+n)
  }
  await p.click('#undo')
  await p.waitForFunction(()=>document.querySelector('.derivedTag text')?.textContent==='推导次数：1')
  await p.click('#redo')
  await p.waitForFunction(()=>document.querySelector('.derivedTag text')?.textContent==='推导次数：2')
  await p.click('#home')
  await p.locator('.tile button').filter({hasText:'往返演练'}).first().click()
  await p.waitForSelector('.derivedTag')
  await p.screenshot({path:'build/p28-lines.png'})
  await p.click('.derivedTag')
  assert.equal(await p.locator('.evJump').count(),2)
  await p.locator('.evJump').first().click()
  assert.match(await p.innerText('.evActive'),/封港夜/)
  await p.click('#dismiss')
  for (const id of both) {
    await p.click('.node[data-id="'+id+'"]')
    await p.click('.evEntry')
    assert.equal(await p.locator('.sharedOwners').count(),2)
    if (id===both[0]) {
      const last = p.locator('.evCard:has(.sharedOwners)').last()
      await btn(last,'编辑层次').click()
      await p.locator('.layerEditor textarea').first().fill('共同推导的同步编辑')
      await btn(p,'保存说法').click()
      await p.waitForSelector('.evActive')
    } else assert.match(await p.innerText('.evClaims'),/共同推导的同步编辑/)
    await p.click('#dismiss')
  }
  await p.keyboard.press('Delete')
  await p.click('#buttons .primary')
  await p.waitForSelector('.derivedTag',{state:'detached'})
  const kept = (await read()).claims.find(c=>c.text==='共同推导的同步编辑')
  assert.equal(kept.node,both[0])
  assert.deepEqual(kept.sharedWith,[])
  await p.click('#undo')
  await p.waitForSelector('.derivedTag')
  console.log('PASS shared edit, deletion of primary owner, retained claim and undo')
  console.log('PASS shared derivation: two owners, one claim, both previews, overlay, count, undo/redo, reopen, drill-down')
}

export async function checkPilot(p) {
  await watchPayloads(p)
  const created = await fresh(p)
  const detail = await world(p, created.id, -71)
  created.nodeIds = detail.graph.nodes.map(n => n.id)
  const persist = await supportsPersist(p, created.id)
  assert.equal(detail.graph.claims.length, 0)

  await pickThree(p, persist)
  await composeAndCopy(p, created)
  await parseReplies(p, created, persist)
  await fallbacks(p)
  await copyFailure(p)
  await targetRetained(p, created)
  await confirmAndTrace(p, created)
  await bindingAcrossReopen(p, created)
  await materialRemap(p)
  await saveFailure(p, created)
  await closeGuardBlocks(p)
  await lateWindow(p)
  await allBlocks(p)
  await buttonContrast(p)
  await narrow(p)
  if (persist) await finishRoundTrip(p, created)
  if ((await rpc(p,{op:'catalog',token:-118})).result.find(w=>w.id===created.id).format>=11) await sharedInference(p,created)
  console.log('PASS T17 round trip, binding, traceability, save states, target retention, close guard, late window, paging, contrast and narrow window')
}

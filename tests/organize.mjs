import assert from 'node:assert/strict'
const click = (p,name) => p.locator('#dialog').getByRole('button',{name,exact:true}).click()
const shot = (p,name) => p.screenshot({path:'build/organize-' + name + '.png'})
const select = (p,name) => p.getByLabel('选取 ' + name,{exact:true}).check()
const close = p => p.waitForSelector('#dialog',{state:'hidden'})
const files = [
  ['01-潮汐.md','# 第一章 夜渡\n人物：沈舟，守灯人。\n地点：雾港，北方海湾。\n事件：潮门初启。\n```\n人物：忽略代码。\n```'],
  ['02-灯火.txt','组织：白帆会，负责巡夜。\n设定：夜航必须持灯。\n🛶叶落无声。沈舟说：“天亮前别走。”\n船头有一枚碎玉。']
]

async function prepare(p) {
  await p.click('#hero .create')
  await p.getByLabel('世界名称',{exact:true}).fill('云帆纪')
  await p.click('#buttons .primary')
  await p.click('#firstUseGuide button:text-is("跳过引导")')
  await p.click('#materials')
  await p.setInputFiles('.materials-bar input:not([webkitdirectory])',
    files.map(([name,text]) => ({name,buffer:Buffer.from(text),mimeType:'text/plain'})))
  await p.waitForSelector('.sourceCount:text("选中 2")')
  await p.click('#buttons .primary')
  await close(p)
}

async function organize(p) {
  await p.click('#materials')
  await click(p,'全选')
  await click(p,'整理人物与设定')
  await p.waitForSelector('.outlineStatus:text("部分内容已跳过")')
}

async function review(p,calls,replies) {
  const before = calls.filter(op => op === 'change').length
  await organize(p)
  // Six sources of evidence, five subjects. Speech belongs under the same name.
  assert.equal(await p.locator('.outlineRow').count(),5)
  assert.equal(await p.locator('.profileQuote').count(),2)
  assert.match(await p.innerText('.outlineStatus'),/6 处原文/)
  assert.doesNotMatch(await p.innerText('.outlineList'), /忽略代码/)
  await p.getByLabel('原文关键词').fill('碎玉')
  await click(p,'查找原句')
  await p.waitForSelector('.outlineRow button:text("碎玉")')
  await click(p,'回到整理结果')
  await p.waitForSelector('.outlineStatus:text("6 处原文")')
  await p.getByLabel('选取 沈舟',{exact:true}).first().check()
  await select(p,'雾港')
  await click(p,'核对原文')
  await p.waitForSelector('.evBlock mark:text("雾港")')
  await click(p,'返回整理')
  await select(p,'白帆会')
  await p.getByLabel('卡片上写什么',{exact:true}).fill('白帆会负责巡夜。')
  await shot(p,'preview')
  await click(p,'预览所选 · 3')
  assert.equal(calls.filter(op => op === 'change').length,before)
  await p.evaluate(() => {
    const send = window.request
    window.request = async q => {
      if (q.op !== 'change') return send(q)
      window.request = send
      return {token:q.token,error:'模拟整理失败'}
    }
  })
  await click(p,'确认添加')
  await p.waitForSelector('#formError:text("模拟整理失败")')
  await shot(p,'retry')
  await click(p,'确认添加')
  await close(p)
  const g = replies.get('change').graph
  assert.equal(calls.filter(op => op === 'change').length,before + 1)
  assert.deepEqual(g.nodes.map(n => n.title).sort(),['沈舟','雾港','白帆会'].sort())
  assert.equal(g.links.length,0)
  assert.equal(new Set(g.placements.map(n => n.x + '/' + n.y)).size,3)
  assert.equal(g.claims.length,3)
  for (const c of g.claims) {
    assert.ok(c.layer.review && c.layer.truth === '未知')
    const a = c.evidence[0]
    assert.equal(a.direction,'相关')
    assert.equal(g.sources.find(r => r.id === a.source).key,a.key)
  }
  await p.click('#undo')
  await p.waitForSelector('.node',{state:'detached'})
  assert.equal(replies.get('undo').graph.nodes.length,0)
  assert.equal(replies.get('undo').graph.sources.length,2)
  await p.click('#redo')
  await p.waitForFunction(() => document.querySelectorAll('.node').length === 3)
  await p.reload()
  await p.click('#resumeWorld')
  await p.waitForFunction(() => document.querySelectorAll('.node').length === 3)
  await shot(p,'cards')
}

export async function checkOrganize(p,calls,replies) {
  p.setDefaultTimeout(8000)
  try {
    await prepare(p)
    await review(p,calls,replies)
    await p.setViewportSize({width:840,height:560})
    await organize(p)
    assert.equal(await p.locator('.outlineRow').count(),3)
    await select(p,'沈舟')
    await click(p,'预览所选 · 1')
    await p.waitForSelector('#formError:text("重名")')
    await shot(p,'duplicate')
    const old = replies.get('open').graph.nodes.find(n => n.title === '沈舟')
    await p.getByLabel('放到哪里').selectOption(old.id)
    await click(p,'预览所选 · 1')
    await click(p,'确认添加')
    await close(p)
    const {nodes,claims} = replies.get('change').graph
    assert.equal(nodes.length,3)
    assert.equal(nodes.find(n => n.id === old.id).body,old.body)
    const c = claims.at(-1)
    assert.equal(c.node,old.id)
    assert.equal(c.evidence[0].start,'🛶叶落无声。'.length)
    assert.equal(c.layer.kind,'角色发言')
    await p.click('#materials')
    await p.setInputFiles('.materials-bar input:not([webkitdirectory])',
      {name:'03-补遗.txt',buffer:Buffer.from('地点：北崖。'),mimeType:'text/plain'})
    await click(p,'导入并整理')
    await p.waitForSelector('.outlineRow button:text("北崖")')
    await p.keyboard.press('Escape')
    await close(p)
    assert.equal(replies.get('change').graph.nodes.length,3)
    assert.equal(replies.get('change').graph.sources.length,3)
    assert.ok(!calls.some(op => /assistant|dsh|geography|tool/i.test(op)))
    console.log('PASS two sources, keyword, evidence, selected transaction, retry, undo, reopen, dedup, attach without overwriting')
  } catch (e) {
    await shot(p,'failure')
    throw e
  }
}

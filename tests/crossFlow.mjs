// Replay the same two fictional files used in the proposed release demonstration.
import assert from 'node:assert/strict'

const sample = [
  ['基准.md','人物：沈舟，守灯人。\n组织：白帆会。\n地点：雾港。\n沈舟加入白帆会。'],
  ['正文.txt','人物：沈舟，修船匠。\n沈舟加入白帆会。\n阿禾抵达雾港。\n传闻阿禾加入白帆会。']
]
const shot = (p,name) => p.screenshot({path:'build/cross-'+name+'.png'})
const click = (p,name) => p.locator('#dialog').getByRole('button',{name,exact:true}).click()
const choose = (p,name) => p.getByLabel('选取 '+name,{exact:true}).check()
const closed = p => p.waitForSelector('#dialog',{state:'hidden'})

async function begin(p,base) {
  await click(p,'核对设定与关系')
  await p.getByLabel('用哪份设定稿对照').selectOption(base)
  await shot(p,'range')
  await click(p,'开始核对')
  await p.waitForSelector('.crossList')
  assert.equal(await p.locator('.crossItem').count(),6)
  assert.match(await p.innerText('.crossCaption'),/4 张卡片 · 2 条关系/)
}

async function prepare(p,replies) {
  await p.click('#hero .create')
  await p.getByLabel('世界名称',{exact:true}).fill('雾港手记')
  await p.click('#buttons .primary')
  await p.click('#firstUseGuide button:text-is("跳过引导")')
  await p.click('#materials')
  await p.setInputFiles('.materials-bar input:not([webkitdirectory])',sample.map(([name,text]) =>
    ({name,buffer:Buffer.from(text),mimeType:'text/plain'})))
  await p.waitForSelector('.sourceCount:text("选中 2")')
  await click(p,'导入并整理')
  await p.waitForSelector('.outlineStatus:text("已读完")')
  const graph = replies.get('change').graph
  const base = graph.sources.find(ref => ref.path === '基准.md').id
  assert.equal(graph.nodes.length,0)
  await begin(p,base)
  return base
}

async function judge(p) {
  // A matching sentence can support both endpoints and their link. Each choice is local.
  await click(p,'白帆会')
  const line = p.locator('.crossQuote').filter({hasText:'沈舟加入白帆会'}).first()
  await line.locator('input').check()
  await line.locator('input').uncheck()
  await click(p,'沈舟 → 加入 → 白帆会')
  assert.equal(await p.locator('.crossQuote input:checked').count(),2)
  await click(p,'白帆会')
  await click(p,'帮我勾选')
  assert.equal(await p.getByLabel('选取 沈舟',{exact:true}).isChecked(),false)
  await choose(p,'沈舟')
  await click(p,'预览画布')
  await p.waitForSelector('#formError:text("差异")')
  await shot(p,'conflict')
  const quotes = p.locator('.crossQuote')
  await quotes.filter({hasText:'守灯人'}).getByRole('button',{name:'核对原文'}).click()
  await p.waitForSelector('.evBlock mark:text("守灯人")')
  await shot(p,'origin')
  await click(p,'返回交叉核对')
  await quotes.filter({hasText:'修船匠'}).locator('input').uncheck()
  await p.getByLabel('卡片内容',{exact:true}).fill('沈舟是守灯人。')
  await p.getByLabel('我已核对，只保留勾选的原句').check()
  await choose(p,'沈舟 → 加入 → 白帆会')
  await shot(p,'link')
  await click(p,'预览画布')
  await p.waitForSelector('.crossPlan')
  assert.equal(await p.locator('.crossPlan svg g').count(),4)
  assert.equal(await p.locator('.crossPlan svg line').count(),2)
  await shot(p,'plan')
}

async function save(p,calls,replies,before) {
  const writes = () => calls.filter(op => op === 'change').length
  assert.equal(writes(),before)
  await p.evaluate(() => {
    const original = window.request
    window.request = async q => {
      if (q.op !== 'change') return original(q)
      window.request = original
      return {token:q.token,error:'模拟磁盘写入失败'}
    }
  })
  await click(p,'添加到画布')
  await p.waitForSelector('#formError:text("模拟磁盘写入失败")')
  await shot(p,'failed-write')
  assert.equal(writes(),before)
  await click(p,'添加到画布')
  await closed(p)
  assert.equal(writes(),before+1)
  const g = replies.get('change').graph
  assert.deepEqual([g.nodes.length,g.links.length,g.claims.length],[4,2,6])
  assert.ok(g.claims.every(c=>c.layer.review && c.layer.truth==='未知'))
  assert.ok(!g.claims.flatMap(c=>c.evidence).some(a=>/传闻|修船匠/.test(a.excerpt)))
  const title=id=>g.nodes.find(n=>n.id===id).title
  const paths=g.links.map(l=>title(l.from)+l.label+title(l.to))
  assert.deepEqual(paths.sort(),['沈舟加入白帆会','阿禾抵达雾港'].sort())
  assert.equal(g.nodes.find(n=>n.title==='沈舟').body,'沈舟是守灯人。')
  const job = g.claims.find(c=>c.text==='沈舟是守灯人。')
  assert.deepEqual(job.evidence.map(a => a.excerpt),['人物：沈舟，守灯人。'])
  assert.doesNotMatch(job.layer.reasoning,/修船匠/)
  await p.waitForTimeout(350)
  await shot(p,'canvas')
  await p.locator('.node b:text-is("沈舟")').click()
  await p.click('#inspector .evEntry')
  const relation = p.locator('.evCard').filter({hasText:'沈舟 → 加入 → 白帆会'})
  assert.equal(await relation.locator('.evJump').count(),2)
  await shot(p,'evidence')
  await relation.locator('.evJump').first().click()
  await p.waitForSelector('.evBlock mark:text("沈舟加入白帆会")')
  await click(p,'回到画布')
  await p.click('#undo')
  await p.waitForSelector('.node',{state:'detached'})
  assert.equal(replies.get('undo').graph.sources.length,2)
  assert.equal(replies.get('undo').graph.links.length,0)
  await p.click('#redo')
  await p.waitForFunction(()=>document.querySelectorAll('.node').length===4)
  await p.reload()
  await p.click('#resumeWorld')
  await p.waitForSelector('.node')
  assert.equal(replies.get('open').graph.claims.length,6)
  await shot(p,'reopen')
}

async function repeat(p,base) {
  await p.setViewportSize({width:840,height:560})
  await p.click('#materials')
  await click(p,'全选')
  await begin(p,base)
  await shot(p,'narrow')
  await choose(p,'沈舟')
  await p.locator('.crossQuote').filter({hasText:'修船匠'}).getByRole('button',{name:'拆为新对象'}).click()
  assert.equal(await p.locator('.crossItem').count(),7)
  await p.keyboard.press('Escape')
  await closed(p)
  await p.click('#materials')
  await click(p,'全选')
  await begin(p,base)
  for (const name of ['沈舟','雾港','阿禾','白帆会']) {
    await choose(p,name)
    await p.getByLabel('放到哪里',{exact:true}).selectOption({index:1})
    if (name==='沈舟') {
      await p.locator('.crossQuote').filter({hasText:'修船匠'}).locator('input').uncheck()
      await p.getByLabel('我已核对，只保留勾选的原句').check()
    }
  }
  await choose(p,'沈舟 → 加入 → 白帆会')
  await choose(p,'阿禾 → 抵达 → 雾港')
  await click(p,'预览画布')
  await p.waitForSelector('.crossPanel b:text("无需重复添加")')
  assert.ok(await p.isDisabled('#buttons .primary'))
  await shot(p,'repeat')
}

async function noBaseline(p,calls,replies) {
  await p.keyboard.press('Escape')
  await closed(p)
  await p.click('header .create')
  await p.getByLabel('世界名称',{exact:true}).fill('只有文字')
  await p.click('#buttons .primary')
  await p.click('#materials')
  const text = '沈舟抵达雾港，随后加入了白帆会。\n传闻阿禾加入白帆会。\n沈舟说：“阿禾住在东城。”'
  await p.setInputFiles('.materials-bar input:not([webkitdirectory])',
    {name:'短篇.txt',buffer:Buffer.from(text),mimeType:'text/plain'})
  await click(p,'导入并整理')
  await p.waitForSelector('.outlineStatus:text("已读完")')
  await click(p,'核对设定与关系')
  await p.waitForSelector('.crossList')
  await click(p,'调整范围')
  const before = calls.filter(op => op === 'change').length
  await p.evaluate(() => {
    const send = window.request
    window.request = async q => {
      if (q.op !== 'sourceBlocks') return send(q)
      window.request = send
      const result = await send(q)
      await new Promise(resolve => { window.finishReading = resolve })
      return result
    }
  })
  await click(p,'开始核对')
  await p.waitForFunction(()=>!!window.finishReading)
  await click(p,'返回')
  await p.evaluate(()=>window.finishReading())
  await p.waitForSelector('.outlineBox')
  await click(p,'核对设定与关系')
  await p.waitForSelector('.crossCaption:text("只看正文")')
  await click(p,'帮我勾选')
  await click(p,'预览画布')
  await p.waitForSelector('.crossPlan')
  await shot(p,'story')
  await click(p,'返回调整')
  await p.getByLabel('选取 沈舟 → 加入 → 白帆会',{exact:true}).uncheck()
  await click(p,'预览画布')
  assert.equal(await p.locator('.crossPlan svg line').count(),1)
  await click(p,'添加到画布')
  await closed(p)
  const graph = replies.get('change').graph
  assert.equal(graph.links.length,1)
  assert.equal(graph.links[0].label,'抵达')
  assert.equal(graph.nodes.length,3)
  assert.ok(!graph.nodes.some(n=>/阿禾|东城/.test(n.title)))
  assert.equal(calls.filter(op => op === 'change').length,before+1)
  console.log('PASS raw narrative without baseline, canceled read, no rumor or quotation link, preview revision')
}

export async function crossFlow(p,calls,replies) {
  p.setDefaultTimeout(10000)
  p.on('pageerror',e=>console.error(e.message))
  try {
    const base = await prepare(p,replies)
    const before = calls.filter(op => op === 'change').length
    await judge(p)
    await save(p,calls,replies,before)
    await repeat(p,base)
    assert.equal(calls.filter(op => op === 'change').length,before+1)
    await noBaseline(p,calls,replies)
    assert.ok(!calls.some(op=>/assistant|dsh|geography|tool/i.test(op)))
    console.log('PASS offline cross-check, direct edges, evidence, conflict decision, split, atomic failure/retry, undo, reload and repeat')
  } catch(error) {
    await shot(p,'failure')
    console.error((await p.innerText('body')).slice(-390))
    throw error
  }
}

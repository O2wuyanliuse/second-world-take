import { assistantTask, moreAction } from './aiMenu.mjs'
// Delay a real receipt or inject a failed write. No test hooks in the shipped UI.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { drop } from './exchange.mjs'

const btn = (p,name) => p.getByRole('button',{name,exact:true})
const title = '#fields input[name=title]'
const idle = p => p.waitForFunction(() => !document.querySelector('#stage').inert)
async function delay(p,fail) {
  await p.evaluate(fail => {
    const send = window.request
    window.request = async q => {
      if (q.op !== 'change') return send(q)
      window.request = send
      const result = fail ? {token:q.token,error:'模拟旧写入失败'} : await send(q)
      await new Promise(resolve => { window.resumeReceipt = () => { delete window.resumeReceipt; resolve() } })
      return result
    }
  },fail)
}

async function late(p,fail) {
  await p.click('#addNode')
  const old = fail ? '旧提交失败' : '旧提交成功'
  const draft = fail ? '失败后新草稿' : '成功后新草稿'
  await p.fill(title,old)
  await delay(p,fail)
  await p.click('#buttons .primary')
  await p.waitForFunction(() => !!window.resumeReceipt)
  await p.keyboard.press('Escape')
  await btn(p,'等待结果').waitFor()
  assert.match(await p.innerText('.discardQuestion'),/关闭后仍会继续/)
  assert.equal(await btn(p,'放弃修改').count(),0)
  await btn(p,'关闭表单').click()
  await p.waitForSelector('#dialog',{state:'hidden'})
  const active = await p.textContent('#worldName')
  await p.locator('#tabs .tab:not(.active) button').first().click()
  assert.equal(await p.textContent('#worldName'),active)
  await p.click('#addNode')
  await p.fill(title,draft)
  await p.fill('#fields [name=body]','不能丢失的正文')
  await p.evaluate(() => window.resumeReceipt())
  await idle(p)
  assert.ok(await p.isVisible('#dialog'))
  assert.equal(await p.inputValue(title),draft)
  assert.equal(await p.inputValue('#fields [name=body]'),'不能丢失的正文')
  assert.equal(await p.textContent('#formError'),'')
  assert.equal(await p.locator('.node b').filter({hasText:old}).count(),fail ? 0 : 1)
  if (fail) assert.match(await p.innerText('#toast'),/模拟旧写入失败/)
  else assert.ok(await p.isEnabled('#undo'))
  await p.click('#buttons .primary')
  await p.waitForSelector('#dialog',{state:'hidden'})
  await p.locator('.node b').filter({hasText:draft}).waitFor()
}

async function retry(p) {
  await p.click('#addNode')
  await p.fill(title,'重试保存')
  await delay(p,true)
  await p.click('#buttons .primary')
  await p.waitForFunction(() => !!window.resumeReceipt)
  await p.click('#dismiss')
  await btn(p,'等待结果').click()
  assert.ok(await p.locator(title).evaluate(input=>!!input.closest('[inert]')))
  await p.keyboard.press('Escape')
  await btn(p,'等待结果').waitFor()
  await p.evaluate(() => window.resumeReceipt())
  await p.waitForSelector('#formError:text("模拟旧写入失败")')
  assert.ok(await p.isHidden('.discardQuestion'))
  assert.ok(await p.locator(title).isEditable())
  assert.equal(await p.inputValue(title),'重试保存')
  await p.click('#buttons .primary')
  await p.waitForSelector('#dialog',{state:'hidden'})
  assert.equal(await p.locator('.node b').filter({hasText:'重试保存'}).count(),1)
}

async function unresolved(p,replies) {
  const graph = replies.get('change').graph
  const key = 'n:'+graph.nodes[0].id
  graph.name = '失效来源隔离演练'
  graph.candidates = ['甲','乙'].map(title => ({id:randomUUID(),title,text:'候选'+title,batch:'虚构',
    refs:[key],unknown:['M9'],origin:'structured',basis:''}))
  const created = await p.evaluate(graph => window.request({op:'create',token:-810,graph}),graph)
  assert.ok(created.result,created.error)
  await p.reload()
  const open = () => p.locator('.tile .open').filter({hasText:graph.name}).first().click()
  await open()
  await p.locator('.node[data-id="'+graph.nodes[0].id+'"]').click({button:'right'})
  await btn(p.locator('#context'),'移入回收站').click()
  await btn(p.locator('#buttons'),'确认移入').click()
  await p.waitForSelector('#dialog',{state:'hidden'})
  await assistantTask(p,'roundtrip')
  const lost = p.locator('.rtCandidate').filter({hasText:'来源已失效'})
  await lost.nth(1).waitFor()
  await btn(lost.first(),'丢弃').click()
  await p.waitForSelector('.rtSave:text("候选已保存")')
  const w = replies.get('change')
  assert.deepEqual(w.graph.candidates[0].lost,[key])
  await btn(p,'完成').click()
  await p.reload()
  await open()
  await assistantTask(p,'roundtrip')
  await lost.first().waitFor()
  assert.match(await lost.innerText(),/M9/)
  await btn(p,'完成').click()
  const copy = await p.evaluate(id => window.request({op:'testRejectionBackup',id,token:-811}),w.id)
  assert.ok(copy.result,copy.error)
  await drop(p,copy.result)
  await p.waitForSelector('#tabs .tab:nth-child(2)')
  assert.deepEqual(replies.get('dropBackup').graph.candidates,w.graph.candidates)
  await assistantTask(p,'roundtrip')
  await lost.first().waitFor()
  assert.ok((await lost.innerText()).includes(key))
  await btn(p,'完成').click()
}

async function capacityWarning(p) {
  await p.evaluate(() => {
    const send = window.request
    window.backupOps = []
    window.largeHistory = false
    window.request = async q => {
      if (!['backupEstimate','backup','snapshotBackup'].includes(q.op)) return send(q)
      window.backupOps.push(q.op)
      const estimate = window.largeHistory ? {bytes:1000000,limit:128000000,expanded:410000000,historyLimit:512000000}
        : {bytes:102400000,limit:128000000,expanded:5000000,historyLimit:512000000}
      return {token:q.token,result:q.op === 'backupEstimate' ? estimate : 'saved'}
    }
    window.resetBackup = () => { window.request = send }
  })
  await moreAction(p,'backup')
  await p.waitForSelector('#heading:text("备份容量提醒")')
  assert.match(await p.innerText('#fields'),/不含撤销历史/)
  await btn(p.locator('#buttons'),'取消').click()
  await p.evaluate(() => { window.largeHistory = true })
  await moreAction(p,'backup')
  await p.waitForSelector('#heading:text("备份容量提醒")')
  assert.match(await p.innerText('#fields'),/历史展开约 410 MB.*512 MB/)
  await btn(p,'另存当前状态副本').click()
  await p.waitForSelector('#dialog',{state:'hidden'})
  assert.deepEqual(await p.evaluate(() => window.backupOps),['backupEstimate','backupEstimate','snapshotBackup'])
  await p.evaluate(() => window.resetBackup())
}

export async function checkHealth(p,replies) {
  await p.setViewportSize({width:1280,height:800})
  if (await p.isVisible('#editor')) await p.click('#home')
  await p.click('#demo')
  await p.click('#buttons .primary')
  await p.waitForSelector('.node')
  await p.click('#home')
  await p.click('#demo')
  await p.fill('#fields input','隔离标签乙')
  await p.click('#buttons .primary')
  await p.waitForSelector('#tabs .tab:nth-child(2)')
  await late(p,false)
  await late(p,true)
  await retry(p)
  await capacityWarning(p)
  await unresolved(p,replies)
  await p.reload()
  console.log('PASS P0/P1 late success/error, dialog ownership, retry, lost references, packed and expanded warnings, reload and archive restore')
}

// Hold the next bridge call deterministically rather than racing the importer's timers.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
const { Document, Packer, Paragraph } = createRequire(import.meta.url)('docx')
const name = '海风文库 · 中断导入'

async function hold(page,op,n) {
  await page.evaluate(({op,n}) => {
    const host = window.chrome.webview
    const send = host.postMessage
    host.postMessage = message => {
      if (message.op === op && --n === 0) {
        window.releaseQueue = () => { host.postMessage = send; send(message); delete window.releaseQueue }
      } else send(message)
    }
  },{op,n})
}

async function backToTask(page) {
  await page.reload()
  await page.locator('.tile .open').filter({hasText:name}).click()
  await page.waitForSelector('#materials.hasTask')
  await page.click('#materials')
  await page.click('.queueEntry')
  await page.waitForSelector('.taskRow')
}

async function start(page,folder) {
  if (await page.isVisible('#editor')) await page.click('#home')
  await page.click('#hero .create')
  await page.fill('#fields input:not([type=file])',name)
  await page.click('#buttons .primary:visible')
  await page.click('#materials')
  await page.click('.queueEntry')
  await page.setInputFiles('.taskStart input[webkitdirectory]',folder)
  await hold(page,'queueStage',3)
  await page.click('#buttons .primary:visible')
  await page.waitForFunction(() => !!window.releaseQueue)
  await backToTask(page)
  assert.equal(await page.locator('[data-state=missing]').count(),8)
  assert.equal(await page.locator('[data-state=pending]').count(),2)
  await hold(page,'queueBytes',4)
  await page.setInputFiles('.taskFill input',folder)
  await page.waitForFunction(() => !!window.releaseQueue)
  assert.equal(await page.locator('[data-state=ready]').count(),3)
  assert.equal(await page.locator('.taskRow:has-text("保存快照")').count(),0)
  await page.getByLabel('查找文件或章节').fill('第2章')
  assert.equal(await page.locator('.taskRow:visible').count(),1)
  await page.getByLabel('查找文件或章节').fill('')
  await page.locator('.taskRow').nth(1).click()
  await page.locator('.sourceText').getByText('航海纪事 · 第2节',{exact:true}).waitFor()
  assert.match(await page.textContent('.taskStatus'),/解析中/)
  await page.screenshot({path:'build/t12-running.png'})
  await page.click('.taskPause')
  await page.evaluate(() => window.releaseQueue())
  await page.waitForSelector('.taskStatus:has-text("已暂停")')
  assert.equal(await page.locator('[data-state=ready]').count(),4)
  await page.click('#buttons .primary:visible')
  await page.waitForFunction(() => document.querySelectorAll('[data-state=published]').length === 4)
  await page.screenshot({path:'build/t12-paused.png'})
  await page.setViewportSize({width:840,height:560})
  assert.ok(await page.evaluate(() => {
    const dialog = document.querySelector('#dialog')
    return dialog.clientHeight >= dialog.scrollHeight && dialog.clientWidth >= dialog.scrollWidth
  }))
  await page.setViewportSize({width:1280,height:800})
}

async function resume(page,calls) {
  const before = calls.filter(op => op === 'queueFinish').length
  await backToTask(page)
  assert.equal(await page.locator('[data-state=pending]').count(),6)
  assert.equal(await page.locator('[data-state=published]').count(),4)
  await page.locator('.taskRow').first().click()
  await page.locator('.sourceText').getByText('航海纪事 · 第1节',{exact:true}).waitFor()
  await hold(page,'queueBytes',2)
  await page.click('.taskPause')
  await page.waitForFunction(() => !!window.releaseQueue)
  await page.getByText('后台处理',{exact:true}).click()
  await page.fill('#draft','正在核对第四节')
  await page.click('#submit')
  await page.waitForSelector('.node')
  await page.evaluate(() => window.releaseQueue())
  await page.waitForFunction(() => document.querySelector('#materials').title.endsWith('10/10'),null,{timeout:12000})
  assert.equal(calls.filter(op => op === 'queueFinish').length-before,6)
  await page.click('#materials')
  assert.equal(await page.locator('.sourceRow').count(),4)
  await page.click('.queueEntry')
  assert.equal(await page.locator('[data-state=failed]').count(),1)
  assert.equal(await page.locator('[data-state=ready]').count(),5)
  await page.getByLabel('处理状态').selectOption('failed,missing')
  assert.equal(await page.locator('.taskRow:visible').count(),1)
  await page.locator('.taskRow[data-state=failed]').click()
  await page.screenshot({path:'build/t12-retry.png'})
  await page.getByLabel('处理状态').selectOption('')
}

async function repair(page,calls,replies) {
  const before = calls.filter(op => op === 'queueFinish').length
  await page.getByText('重试此项',{exact:true}).click()
  await page.waitForSelector('.taskRepair:visible')
  assert.equal(await page.locator('[data-state=failed]').count(),1)
  const doc = new Document({sections:[{children:[new Paragraph('海风如约而至')]}]})
  const file = {name:'附录.docx',mimeType:'application/octet-stream',buffer:await Packer.toBuffer(doc)}
  writeFileSync('build/t12-fixed.docx',file.buffer)
  await page.setInputFiles('.repairFile',{...file,name:'别的文件.docx'})
  await page.waitForSelector('#formError:has-text("同名")')
  await page.setInputFiles('.repairFile',file)
  await page.locator('.sourceText').getByText('海风如约而至',{exact:true}).waitFor()
  assert.equal(calls.filter(op => op === 'queueFinish').length-before,2)
  await page.click('#buttons .primary:visible')
  await page.waitForFunction(() => document.querySelectorAll('[data-state=published]').length === 10)
  const g = replies.get('queuePublish').graph
  assert.equal(g.sources.length,10)
  assert.equal(new Set(g.sources.map(r => r.key)).size,9)
  assert.equal(g.nodes.length,1)
  await page.screenshot({path:'build/t12-done.png'})
  await page.click('.taskEnd')
  await page.waitForSelector('.queueEntry')
  assert.equal(await page.locator('.sourceRow').count(),10)
  await page.click('#dismiss')
  await page.click('#undo')
  await page.waitForSelector('#redo:enabled')
  assert.equal(replies.get('undo').graph.sources.length,4)
  await page.click('#redo')
  await page.waitForSelector('#redo:disabled')
  assert.equal(replies.get('redo').graph.sources.length,10)
}

async function repeated(page,folder,replies) {
  const previous = replies.get('redo').revision
  await page.click('#materials')
  await page.click('.queueEntry')
  await page.setInputFiles('.taskStart input[webkitdirectory]',folder)
  await page.click('#buttons .primary:visible')
  await page.waitForSelector('.taskStatus:has-text("待修复")')
  await page.click('#buttons .primary:visible')
  await page.waitForFunction(() => document.querySelectorAll('.taskRow[data-state=skipped]').length === 9)
  assert.equal(replies.get('queuePublish').revision,previous)
  await page.click('.taskEnd')
  await page.getByText('返回任务',{exact:true}).click()
  await page.click('.taskEnd')
  await page.getByText('放弃未入库资料',{exact:true}).click()
  await page.waitForSelector('.queueEntry')
  assert.equal(await page.locator('.sourceRow').count(),10)
  assert.equal(await page.locator('#materials.hasTask').count(),0)
  await page.click('#dismiss')
}

export async function checkQueue(page,calls,replies) {
  const folder = join(mkdtempSync(resolve('build/tasks-')),'海风文库')
  mkdirSync(folder)
  for (let i=1;i<=9;i++) {
    writeFileSync(join(folder,'第' + i + '章.md'),'# 风向记录\n航海纪事 · 第' + (i===9 ? 8 : i) + '节\n\n风从东北吹来，港口的信号旗转向西南。')
  }
  writeFileSync(join(folder,'附录.docx'),'损坏文件')
  await start(page,folder)
  await resume(page,calls)
  await repair(page,calls,replies)
  await repeated(page,folder,replies)
  assert.equal(readFileSync(join(folder,'附录.docx'),'utf8'),'损坏文件')
  console.log('PASS T12 mid-stage reload, directory refill, early reader, pause, publish, resume, background edit, repair and undo')
}

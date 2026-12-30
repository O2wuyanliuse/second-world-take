// Synthetic manuscripts only. Every run has a fresh folder and a private Loopback world.
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const { PDFDocument } = require('pdf-lib')
const { PNG } = require('pngjs')
const { Document, Packer, Paragraph, HeadingLevel, Table, TableRow, TableCell } = require('docx')

function coast() {
  const png = new PNG({ width:320, height:180 })
  for (let y=0; y<180; y++) for (let x=0; x<320; x++) {
    let color = y > 100 ? [38,79,91] : [160,197,195]
    if ((x-230)**2 + (y-61)**2 < 600) color = [255,218,162]
    if (y > 108 + 17*Math.sin(x/45) + 8*Math.cos(x/18)) color = [26,49,61]
    if (x > 85 && x < 98 && y > 54 && y < 110) color = y < 62 ? [246,214,169] : [61,66,76]
    png.data.set([...color,255],(y*320+x)*4)
  }
  return PNG.sync.write(png)
}

async function pdf(scan) {
  const doc = await PDFDocument.create()
  if (!scan) {
    const page = doc.addPage()
    page.drawText('Fog Harbor / Tides', { x:32, y:720 })
    page.drawText('Day 12 - The light returned at dawn.', { x:32, y:665 })
  }
  doc.addPage().drawImage(await doc.embedPng(coast()),{ x:40, y:420 })
  return doc.save()
}

export async function makeFixture(root) {
  const folder = join(root,'雾海手记')
  mkdirSync(folder)
  for (const dir of ['第二卷','资料','旧稿']) mkdirSync(join(folder,dir))
  const put = (name,content) => writeFileSync(join(folder,name),content)
  const prose = Buffer.from('ce ed ba a3 0a ba a3 ce ed'.replaceAll(' ',''),'hex')
  put('第二卷/第十二章 v2.txt',prose)
  put('旧稿/副本.txt',prose)
  put('第二卷/未命名.md','# 灯塔值班簿\n\n## 清晨\n> 北岬的潮水退了三尺。\n- 归档铜哨\n- 登记船号\n<script>throw Error("素材只读")</script>')
  const cell = new TableCell({ children:[new Paragraph('北岬 · 守灯人')] })
  const doc = new Document({ sections:[{ children:[
    new Paragraph({ text:'雾中来信', heading:HeadingLevel.HEADING_1 }),
    new Paragraph('旧历最后一天，灯塔收到了海图局的来信。'),
    new Paragraph('“请把第三盏灯留给夜航的人。”'),
    new Table({ rows:[new TableRow({ children:[cell] })] })
  ] }] })
  put('第二卷/番外 初稿.docx',await Packer.toBuffer(doc))
  put('资料/航海记录.pdf',await pdf(false))
  put('资料/扫描件.pdf',await pdf(true))
  put('资料/灯塔.png',coast())
  put('资料/损坏样本.docx','故意损坏的测试文件')
  put('资料/不支持.xyz','仅供测试')
  return folder
}

function hashes(folder) {
  return readdirSync(folder,{ recursive:true, withFileTypes:true }).filter(f => f.isFile())
    .map(f => createHash('sha256').update(readFileSync(join(f.parentPath,f.name))).digest('hex')).sort()
}

async function preview(page) {
  const pick = name => page.locator('.sourceRow button').filter({ hasText:name }).click()
  const body = page.locator('.sourceText')
  await page.waitForSelector('.sourceRow',{ timeout:15000 })
  const summary = await page.textContent('.sourceCount')
  console.log(summary)
  assert.match(summary,/共 9 份.*选中 7.*含待提取页 2.*未读入 2/)
  await pick('第十二章')
  await page.click('.sourceDetails summary')
  assert.equal(await page.getByLabel('卷',{exact:true}).inputValue(),'第二卷')
  assert.equal(await page.getByLabel('章节',{exact:true}).inputValue(),'第十二章')
  assert.equal(await page.getByLabel('版本',{exact:true}).inputValue(),'v2')
  const encoding = page.getByLabel('文本编码')
  await encoding.selectOption('utf-8')
  await page.waitForSelector('.materials-pane .sourceWarning')
  await encoding.selectOption('gb18030')
  await body.getByText('雾海',{exact:true}).waitFor()
  await pick('副本.txt')
  assert.match(await page.textContent('.materials-list'),/同内容/)
  await pick('未命名')
  assert.match(await body.textContent(),/标题 1.*标题 2.*引用.*列表.*<script>/s)
  assert.equal(await body.locator('script').count(),0)
  await page.getByLabel('章节',{exact:true}).fill('灯塔值班簿')
  await page.screenshot({path:'build/t11-markdown.png'})
  await pick('扫描件')
  assert.match(await body.textContent(),/页 1.*待提取/)
  await pick('航海记录')
  assert.match(await body.textContent(),/页 1 · 段 1.*Fog Harbor.*段 2.*Day 12.*页 2.*待提取/s)
  await page.screenshot({path:'build/t11-pdf.png'})
  await pick('灯塔.png')
  await page.waitForFunction(() => document.querySelector('.sourceText img')?.naturalWidth === 320)
  await pick('番外')
  assert.match(await body.textContent(),/标题 1.*雾中来信.*表格.*守灯人/s)
  await page.screenshot({path:'build/t11-docx.png'})
  await page.setViewportSize({width:840,height:560})
  await page.screenshot({path:'build/t11-small.png'})
  assert.ok(await page.evaluate(() => {
    const form = document.querySelector('#dialog')
    const pane = document.querySelector('.sourceText')
    return form.scrollWidth <= form.clientWidth && form.scrollHeight <= form.clientHeight && pane.clientHeight >= 120
  }))
  await page.setViewportSize({width:1280,height:800})
  await page.getByLabel('批量修改分类').selectOption('草案')
  assert.equal(await page.locator('.sourceRow small').filter({hasText:'草案'}).count(),7)
}

async function dropAndCancel(page,calls) {
  const before = calls.filter(c => c === 'change').length
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File(['序章\n北岬'],'序章.txt'))
    document.querySelector('#stage').dispatchEvent(new DragEvent('drop',{ bubbles:true,dataTransfer }))
  })
  await page.waitForSelector('.sourceText')
  await page.click('.sourceDetails summary')
  assert.match(await page.textContent('.sourceText'),/章节.*序章.*北岬/)
  await page.click('#dismiss')
  assert.equal(calls.filter(c => c === 'change').length,before)
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer()
    const file = new File(['海图局'], '北岬.txt')
    dataTransfer.items.add(file)
    const source = name => ({ isFile:true, name, file:ok => ok(new File([file],name)) })
    const batches = [[source('北岬.txt')],[source('南岬.txt')],[]]
    const original = DataTransferItem.prototype.webkitGetAsEntry
    DataTransferItem.prototype.webkitGetAsEntry = () => ({
      name:'航线',createReader:() => ({readEntries:ok => ok(batches.shift())})
    })
    try {
      document.querySelector('#stage').dispatchEvent(new DragEvent('drop',{ bubbles:true,dataTransfer }))
    } finally { DataTransferItem.prototype.webkitGetAsEntry = original }
  })
  await page.waitForSelector('.sourceRow')
  assert.match(await page.textContent('.materials-list'),/航线\/北岬.txt.*航线\/南岬.txt/)
  await page.click('#dismiss')
  assert.equal(calls.filter(c => c === 'change').length,before)
}

async function revise(page,replies) {
  await page.click('#materials')
  for (const name of ['航海记录','扫描件']) {
    await page.locator('.sourceRow').filter({hasText:name}).locator('input').check()
  }
  await page.getByLabel('批量修改分类').selectOption('资料')
  await page.click('#buttons .primary')
  await page.waitForSelector('#dialog',{state:'hidden'})
  const refs = replies.get('change').graph.sources
  assert.equal(refs.filter(r => r.category === '资料').length,2)
  assert.equal(refs.filter(r => r.category === '草案').length,5)
  await page.click('#materials')
  const files = await page.evaluate(() => {
    const c = document.createElement('canvas')
    return ['image/jpeg','image/webp'].map(type => c.toDataURL(type).split(',')[1])
  })
  await page.setInputFiles('.materials-bar input:not([webkitdirectory])',[
    { name:'岸.jpg',mimeType:'image/jpeg',buffer:Buffer.from(files[0],'base64') },
    { name:'海.webp',mimeType:'image/webp',buffer:Buffer.from(files[1],'base64') },
    { name:'灯塔.txt',mimeType:'text/plain',buffer:Buffer.from('a\0b\0') }
  ])
  await page.waitForSelector('.sourceRow .sourceWarning')
  await page.locator('.sourceRow button').filter({hasText:'灯塔.txt'}).click()
  if (!await page.isVisible('[aria-label="文本编码"]')) await page.click('.sourceDetails summary')
  await page.getByLabel('文本编码').selectOption('utf-16le')
  await page.locator('.sourceText').getByText('ab',{exact:true}).waitFor()
  assert.match(await page.textContent('.sourceCount'),/选中 3/)
  await page.click('#buttons .primary')
  await page.waitForSelector('#dialog',{state:'hidden'})
  assert.equal(replies.get('change').graph.sources.length,10)
}

export async function checkImport(page,calls,replies) {
  const folder = await makeFixture(mkdtempSync(resolve('build/import-')))
  const originals = hashes(folder)
  if (await page.isVisible('#editor')) await page.click('#home')
  await page.click('#hero .create')
  await page.fill('#fields input:not([type=file])','雾海手记 · 隔离测试')
  await page.click('#buttons .primary')
  await page.waitForSelector('#dialog',{state:'hidden'})
  await dropAndCancel(page,calls)
  await page.click('#materials')
  await page.setInputFiles('input[webkitdirectory]',folder)
  assert.equal(await page.locator('.helpTip:popover-open').count(),0)
  await preview(page)
  await page.click('#buttons .primary')
  await page.waitForSelector('#dialog',{state:'hidden'})
  const graph = replies.get('change').graph
  assert.equal(graph.sources.length,7)
  assert.equal(graph.nodes.length,0)
  assert.ok(graph.sources.every(r => r.category === '草案'))
  assert.equal(new Set(graph.sources.map(r => r.key)).size,6)
  assert.ok(graph.sources.some(r => r.chapter === '灯塔值班簿'))
  await page.click('#undo')
  await page.waitForSelector('#redo:enabled')
  assert.equal(replies.get('undo').graph.sources.length,0)
  await page.click('#redo')
  await page.waitForSelector('#redo:disabled')
  assert.equal(replies.get('redo').graph.sources.length,7)
  await page.reload()
  await page.locator('.tile').filter({hasText:'雾海手记 · 隔离测试'}).locator('.open').first().click()
  await page.click('#materials')
  await page.locator('.sourceRow button').filter({hasText:'航海记录'}).click()
  await page.locator('.sourceText').getByText(/Fog Harbor/).waitFor()
  await page.screenshot({path:'build/t11-library.png'})
  await page.setInputFiles('input[webkitdirectory]',folder)
  await page.waitForFunction(() => document.querySelector('.sourceCount')?.textContent.includes('已存在 7'))
  assert.ok(await page.isDisabled('#buttons .primary'))
  await page.click('#dismiss')
  await revise(page,replies)
  assert.deepEqual(hashes(folder),originals)
  console.log('PASS T11 snapshots, encodings, structure, scans, duplicate paths, undo, redo, reload and source integrity')
}

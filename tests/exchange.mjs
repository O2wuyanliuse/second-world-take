import { moreAction } from './aiMenu.mjs'
// Isolated file exchange. The CLI writes only beside its own temporary SQLite file.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { sample } from './directory.mjs'

const digest = bytes => createHash('sha256').update(bytes).digest()

function fixture() {
  const g = sample()
  const owner = g.nodes[2].id
  g.name = '雾海群岛 · 海图局'
  g.nodes[4].traits = '常年戴一副铜框眼镜。'
  g.nodes[4].details = {identity:'绘图师',affiliation:'海图局',rule:'旧类型字段不外发'}
  g.nodes[4].body = '每月出海两次。\n每次归航，她都要核对两座雾灯塔的灯色。'
  g.nodes[2].details = {orgType:'海事机构',base:'北岬',mission:'绘制海图，校正航线。'}
  g.links[0].period = {start:400,end:420}
  const positions = [[0,-380,-115],[1,380,-115],[4,-380,115],[5,380,115],[6,0,215]]
  for (const [i,x,y] of positions) {
    const nodeId = g.nodes[i].id
    const p = g.placements.find(p => p.canvasId === owner && p.nodeId === nodeId)
    if (p) Object.assign(p,{x,y})
    else g.placements.push({canvasId:owner,nodeId,x,y})
  }
  const original = Buffer.from('合成资料正文不应进入导出')
  const hash = digest(original).toString('hex')
  const key = hash + '/TXT/utf-8'
  const documents = [{key,hash,content:original.toString('base64'),format:'TXT',encoding:'utf-8',
    blocks:[{kind:'正文',at:'行 1',text:original.toString()}]}]
  g.sources = [{id:randomUUID(),path:'仅本机文件夹/潮汐笔记.txt',key,
    category:'资料',work:'雾海群岛',volume:'',chapter:'',edition:'v1'}]
  const view = { canvasId:owner,x:17,y:-48,zoom:0.9,draft:'待核对海图编号',trail:[{canvasId:'root',zoom:0.51}] }
  const data = Buffer.from(JSON.stringify({format:7,states:[g],cursor:0,points:[],view,documents}))
  const bytes = Buffer.concat([digest(data),data])
  writeFileSync('build/exchange.swt',bytes)
  return bytes.toString('base64')
}

export async function drop(page,base64,target = '#stage',mixed = false) {
  await page.evaluate(({base64,target,mixed}) => {
    const dataTransfer = new DataTransfer()
    const data = Uint8Array.from(atob(base64),c => c.charCodeAt(0))
    dataTransfer.items.add(new File([data],'雾海.SwT'))
    if (mixed) dataTransfer.items.add(new File(['mixed'],'笔记.md'))
    document.querySelector(target).dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer,cancelable:true}))
  },{ base64,target,mixed })
}

async function save(page,replies) {
  await page.click('#buttons .primary')
  await page.waitForSelector('#dialog',{state:'hidden'})
  return readFileSync(replies.get('markdown'),'utf8')
}

async function checkScopes(page,replies) {
  await moreAction(page,'markdown')
  const preview = page.locator('.mdBox pre')
  const scope = page.getByLabel('导出范围')
  const text = await preview.textContent()
  assert.match(text,/局部画布 · 海图局 · 6 个节点/)
  assert.match(text,/固定版本[\s\S]*旧塔记录/)
  assert.match(text,/世界历 400 年起，至 420 年前/)
  assert.match(text,/### N1 海图局 · 组织/)
  assert.doesNotMatch(text,/待核对海图编号|旧类型字段|潮汐笔记|西湾船行|冬夜燃蓝色灯油/)
  assert.equal((text.match(/### N\d+ 雾灯塔/g) || []).length,2)
  await page.screenshot({path:'build/exchange-preview.png'})
  await page.setViewportSize({width:840,height:560})
  assert.ok(await page.evaluate(() => {
    const bar = document.querySelector('#toolbar')
    const dialog = document.querySelector('#dialog')
    return bar.scrollWidth <= bar.clientWidth && dialog.scrollHeight <= dialog.clientHeight
  }))
  await page.setViewportSize({width:1280,height:800})
  assert.equal(await save(page,replies),text)
  writeFileSync('build/exchange.md',text)
  await moreAction(page,'markdown')
  await scope.selectOption('world')
  const all = await preview.textContent()
  assert.match(all,/12 个节点 · 20 条关系/)
  assert.match(all,/西湾船行/)
  assert.doesNotMatch(all,/旧塔记录|潮汐笔记|世界 ID/)
  await page.getByText('附世界、',{exact:false}).click()
  await page.getByText('附资料目录',{exact:false}).click()
  const full = await save(page,replies)
  assert.match(full,/世界 ID[\s\S]*关系 ID[\s\S]*潮汐笔记.txt/)
  assert.doesNotMatch(full,/仅本机文件夹|合成资料正文不应进入导出|旧类型字段/)
  await page.click('#back')
  await page.click('.folded')
  await moreAction(page,'markdown')
  await scope.selectOption('selection')
  const group = await save(page,replies)
  assert.match(group,/选中节点 · 2 个节点/)
  assert.match(group,/冬夜燃蓝色灯油/)
  assert.doesNotMatch(group,/海图局 · 组织|旧塔记录|潮汐笔记/)
}

export async function checkExchange(page,calls,replies) {
  if (await page.isVisible('#editor')) await page.click('#home')
  const v6 = readFileSync('tests/v6-backup.b64','utf8').trim()
  await drop(page,v6,'#hero')
  await page.waitForSelector('#editor')
  assert.equal(await page.inputValue('#draft'),'潮汐待查')
  assert.equal(await page.textContent('#worldName'),'云渡测试 · 恢复副本')
  await page.fill('#draft','原标签草稿')
  const before = calls.filter(op => op === 'dropBackup').length
  await drop(page,v6,'#stage',true)
  assert.equal(calls.filter(op => op === 'dropBackup').length,before)
  await drop(page,'AAAA')
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('文件不完整'))
  assert.equal(await page.inputValue('#draft'),'原标签草稿')
  const data = fixture()
  await drop(page,data)
  await page.waitForSelector('#back')
  assert.equal(await page.inputValue('#draft'),'待核对海图编号')
  assert.equal(await page.textContent('#worldName'),'海图局 · 局部')
  assert.equal(await page.locator('#plane').evaluate(n => n.style.transform),'translate(17px, -48px) scale(0.9)')
  assert.equal(await page.isVisible('#dialog'),false)
  await page.waitForSelector('#toast',{state:'hidden',timeout:5000})
  await page.screenshot({path:'build/exchange-local.png'})
  await checkScopes(page,replies)
  await page.locator('.tab button').filter({hasText:'云渡测试'}).first().click()
  assert.equal(await page.inputValue('#draft'),'原标签草稿')
  await moreAction(page,'markdown')
  await drop(page,data,'#dialog')
  assert.match(await page.textContent('#formError'),/先完成/)
  await page.click('#dismiss')
  assert.equal(calls.filter(op => op === 'dropBackup').length,before+2)
  console.log('PASS home/canvas SWT drop, damaged and mixed files, draft, trail, camera, pinned and scoped UTF-8 Markdown')
}

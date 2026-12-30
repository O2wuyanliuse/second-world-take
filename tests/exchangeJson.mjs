import { moreAction } from './aiMenu.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const click=(p,name)=>p.getByRole('button',{name,exact:true}).click()
const closed=p=>p.waitForSelector('#dialog',{state:'hidden'})
const shot=(p,id)=>p.screenshot({path:'build/json-'+id+'.png'})

async function send(p,replies) {
  await p.click('#hero .create')
  await p.getByLabel('世界名称').fill('双岛')
  await p.click('#buttons .primary')
  await closed(p)
  await click(p,'跳过引导')
  await p.fill('#draft','旧塔')
  await p.press('#draft','Enter')
  await p.waitForSelector('.node')
  await p.fill('#draft','不出现在文件中的临时草稿')
  await moreAction(p,'markdown')
  await p.getByText('附世界、',{exact:false}).click()
  await click(p,'另存为 .md')
  await closed(p)
  const md=readFileSync(replies.get('markdown'),'utf8')
  await moreAction(p,'markdown')
  await click(p,'世界 JSON')
  await p.waitForSelector('.exchangeCounts')
  const save=p.getByRole('button',{name:'保存 JSON'})
  assert.ok(await save.isDisabled())
  await p.check('.exchangeBox input')
  await shot(p,'save')
  await save.click()
  await closed(p)
  const raw=readFileSync(replies.get('exchangeSave'),'utf8')
  const packet=JSON.parse(raw)
  assert.equal(packet.format,'swt-world-exchange')
  assert.ok(md.includes(packet.source) && md.includes(packet.world.nodes[0].id))
  assert.doesNotMatch(raw+md,/临时草稿/)
  await p.fill('#draft','新版本')
  await p.press('#draft','Enter')
  await p.waitForSelector('.node:nth-child(2)')
  await p.click('#home')
  return raw
}

async function loadFile(p,text) {
  const [picker]=await Promise.all([p.waitForEvent('filechooser'),p.click('#importJson')])
  await picker.setFiles({name:'双岛.json',mimeType:'application/json',buffer:Buffer.from(text)})
}

export async function checkExchangeJson(p,calls,replies) {
  try {
    const raw=await send(p,replies)
    await p.setViewportSize({width:840,height:560})
    await loadFile(p,'{"format":"unknown"}')
    await p.waitForSelector('#formError:not(:empty)')
    await p.click('#dismiss')
    await loadFile(p,raw)
    await p.waitForSelector('.exchangeCounts')
    await shot(p,'preview')
    await p.keyboard.press('Escape')
    await closed(p)
    assert.equal(calls.filter(op=>op==='exchangeImport').length,0)
    await loadFile(p,raw)
    await click(p,'确认导入')
    await p.waitForSelector('#editor')
    const id=replies.get('exchangeImport').world.id
    assert.equal(await p.locator('.node').count(),1)
    assert.equal(await p.getAttribute('.node','data-id'),JSON.parse(raw).world.nodes[0].id)
    await p.fill('#draft','本地修改保留')
    await p.press('#draft','Enter')
    await p.waitForSelector('.node:nth-child(2)')
    await p.reload()
    await loadFile(p,raw)
    await p.waitForSelector('.exchangeCounts')
    await shot(p,'duplicate')
    await click(p,'打开已有世界')
    await p.waitForSelector('.node b:text-is("本地修改保留")')
    assert.equal(replies.get('exchangeImport').world.id,id)
    assert.equal(replies.get('exchangeImport').duplicate,true)
    await p.click('#worldName')
    await p.waitForSelector('#fields small:text("导入来源")')
    await p.click('#dismiss')
    await p.click('#home')
    await p.waitForSelector('.tile')
    assert.equal(await p.locator('.tile').count(),2)
    assert.ok(!calls.some(op=>/assistant|dsh|tool|geography/i.test(op)))
    console.log('PASS T47 Markdown and JSON IDs, private draft omitted, explicit export, invalid file, cancel, preview, duplicate and local changes')
  } catch(e) {
    await shot(p,'failure')
    console.log((await p.innerText('body')).slice(-410))
    throw e
  }
}

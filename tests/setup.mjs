import { assistantTask } from './aiMenu.mjs'
// T22. The test replaces clipboard writes and uses no real workbench, project or session.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { settingsKey,noticeVersion,options,instructions } from '../ui/setup.js'

const button = (p,name) => p.getByRole('button',{name,exact:true})
const read = p => p.evaluate(key => JSON.parse(localStorage.getItem(key)),settingsKey)
const shot = (p,name) => p.locator('#dialog').screenshot({path:'build/t22-'+name+'.png'})
const closed = p => p.waitForSelector('#dialog',{state:'hidden'})

function privateInputs() {
  const secret = 'SWT-FICTIONAL-SECRET-123'
  const raw = {client:secret,mode:'__proto__',session:'constructor',path:secret,token:secret}
  const text = instructions(raw,{location:'toString',windows64:secret,format:secret},secret)
  assert.deepEqual(options(raw),{client:'other',mode:'manual',session:'fresh'})
  assert.ok(!text.includes(secret))
  assert.match(text,/待核对/)
  assert.match(text,/手动复制粘贴/)
}

async function firstVisit(p,calls) {
  await p.evaluate(key => localStorage.removeItem(key),settingsKey)
  await p.reload()
  await p.waitForSelector('#demo')
  assert.equal(await p.isVisible('#dialog'),false)
  const start = calls.length
  await assistantTask(p,'assistantSetup')
  assert.equal(await p.innerText('#heading'),'关于 SWT 与你的 AI 助手')
  assert.ok(await button(p,'继续接入').isDisabled())
  await shot(p,'notice')
  await button(p,'暂时自主创作').click()
  await closed(p)
  assert.equal(await read(p),null)
  assert.ok(!calls.slice(start).includes('setupInfo'))
  await p.click('#demo')
  await p.fill('#fields input','不能复制的虚构世界名')
  await p.click('#buttons .primary')
  await closed(p)
  await p.waitForSelector('.node')
  await p.fill('#draft','本地草稿不能进入说明')
  await assistantTask(p,'assistantSetup')
  await p.locator('.setupCheck input').check()
  await button(p,'继续接入').click()
  // Loopback runs from build/, whereas the packaged host runs alongside ui/.
  await p.waitForSelector('.setupHost:has-text("Windows x64")')
  const present = ['roundtripView','discussionView'].every(file => existsSync('build/ui/'+file+'.js'))
  assert.match(await p.innerText('.setupHost'),present ? /已找到手动往返/ : /手动模块未找到/)
  assert.deepEqual(await read(p),{version:noticeVersion,preferred:null})
}

async function preview(p) {
  await p.evaluate(() => {
    window.copies = []
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText:async text => { window.copies.push(text) }
    }})
  })
  await p.getByLabel('目标工作台').selectOption('codex')
  await p.getByLabel('希望使用的方式').selectOption('tools')
  await p.getByLabel('希望使用的会话').selectOption('existing')
  await button(p,'保存本机偏好').click()
  assert.deepEqual((await read(p)).preferred,{client:'codex',mode:'tools',session:'existing'})
  await shot(p,'options')
  await button(p,'查看工具接入条件').click()
  const raw = p.getByLabel('接入说明原文')
  const text = await raw.inputValue()
  assert.match(text,/Codex.*工具协作.*已有会话/)
  assert.match(text,/独立 MCP 协作项目.*不要自动写入客户端配置/)
  assert.match(text,/无模型能力检查/)
  assert.match(text,/按备份还原/)
  assert.doesNotMatch(text,/不能复制的虚构世界名|本地草稿|北境议会|[a-z]:[\\/]|[a-f0-9]{8}-[a-f0-9]{4}-/i)
  assert.deepEqual(await p.evaluate(()=>window.copies),[])
  await shot(p,'preview')
  assert.equal(await raw.evaluate(e=>e.scrollTop),0)
  await button(p,'复制接入说明').click()
  assert.deepEqual(await p.evaluate(()=>window.copies),[text])
  await p.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error('denied')}})
  await button(p,'复制接入说明').click()
  await p.waitForSelector('.setupStatus:has-text("Ctrl+C")')
  assert.equal(await raw.evaluate(e=>e.selectionEnd-e.selectionStart),text.length)
  await button(p,'返回设置').click()
  await button(p,'重看告知').click()
  await button(p,'返回接入设置').click()
  await p.keyboard.press('Escape')
  await closed(p)
  assert.equal(await p.inputValue('#draft'),'本地草稿不能进入说明')
}

async function reset(p) {
  await p.reload()
  await assistantTask(p,'assistantSetup')
  await p.waitForSelector('.setupConfig')
  assert.equal(await p.getByLabel('目标工作台').inputValue(),'codex')
  await p.getByLabel('希望使用的方式').selectOption('direct')
  await button(p,'查看待联调说明').click()
  assert.match(await p.inputValue('.setupPreview textarea'),/其他工作台尚未联调/)
  await button(p,'返回设置').click()
  await button(p,'还原设置').click()
  await p.click('#buttons button:first-child')
  assert.equal((await read(p)).preferred.mode,'tools')
  await button(p,'还原设置').click()
  await button(p,'清除并返回').click()
  await closed(p)
  assert.equal(await read(p),null)
  await assistantTask(p,'assistantSetup')
  await p.waitForSelector('.setupCheck')
  await p.keyboard.press('Escape')
  await closed(p)
  await p.evaluate(key=>localStorage.setItem(key,'{"version":0,"preferred":{"mode":"direct"}}'),settingsKey)
  await assistantTask(p,'assistantSetup')
  assert.match(await p.innerText('.setupLead'),/更新/)
  assert.ok(await button(p,'继续接入').isDisabled())
  await p.keyboard.press('Escape')
  await closed(p)
  await p.evaluate(key=>localStorage.removeItem(key),settingsKey)
}

async function delayedProbe(p) {
  await p.evaluate(() => {
    const send = window.request
    window.request = async q => {
      if (q.op !== 'setupInfo') return send(q)
      window.request = send
      await new Promise(done => { window.resumeSetup = done })
      return send(q)
    }
  })
  await assistantTask(p,'assistantSetup')
  await p.locator('.setupCheck input').check()
  await button(p,'继续接入').click()
  await p.waitForFunction(()=>!!window.resumeSetup)
  await p.keyboard.press('Escape')
  await closed(p)
  await p.click('#hero .create')
  await p.fill('#fields input','保留输入')
  await p.evaluate(()=>window.resumeSetup())
  await p.waitForFunction(()=>document.getElementById('heading').textContent==='新建世界')
  assert.equal(await p.inputValue('#fields input'),'保留输入')
  await p.click('#dismiss')
  await closed(p)
}

export async function checkSetup(p,calls) {
  privateInputs()
  await firstVisit(p,calls)
  const start = calls.length
  await preview(p)
  assert.ok(!calls.slice(start).some(op => ['change','create','addDiscussion','saveReview','clientVersion'].includes(op)))
  await p.setViewportSize({width:840,height:560})
  await reset(p)
  await delayedProbe(p)
  await p.evaluate(key=>localStorage.removeItem(key),settingsKey)
  await p.setViewportSize({width:1280,height:800})
  await p.reload()
  console.log('PASS T22 opt-in, cancel, offline draft, privacy, clipboard, reset, notice update, late probe and narrow viewport')
}

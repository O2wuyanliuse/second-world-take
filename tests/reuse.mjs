import { moreAction } from './aiMenu.mjs'
import assert from 'node:assert/strict'
import {drop} from './exchange.mjs'

const click=(p,name)=>p.getByRole('button',{name,exact:true}).click()
const input=(p,name)=>p.getByLabel(name,{exact:true})
const ready=p=>p.waitForSelector('.workList')
const hub=async p=>{await moreAction(p,'workHub');await ready(p)}
const choose=async(p,name)=>{await click(p.locator('.workNav'),name);await ready(p)}
const shot=(p,id)=>p.screenshot({path:'build/reuse-'+id+'.png'})
const card=(p,name)=>p.locator('.workCard').filter({hasText:name})
const modes=['跟随引用','固定版本','创建演绎','作为灵感','独立复制']
const subjects=['航标','港税','夜航','潮汐','渡船']

async function prepare(p) {
  await p.click('#hero .create')
  await input(p,'世界名称').fill('双港年表')
  await p.click('#buttons .primary')
  await click(p,'跳过引导')
  await moreAction(p,'workHub')
  await input(p,'作品名称').fill('北岸记')
  await click(p,'创建作品')
  await ready(p)
  await click(p,'＋ 新建作品')
  await input(p,'作品名称').fill('南港志')
  await click(p,'创建作品')
  await ready(p)
  assert.match(await p.innerText('.workList'),/原作.*设置查阅范围.*可查阅.*用于本作/)
  await choose(p,'北岸记')
  for (const name of subjects) {
    await click(p,'＋ 添加设定')
    await input(p,'设定名称').fill(name)
    await input(p,'设定内容').fill('初稿 · '+name+'以蓝灯为号')
    await click(p,'保存设定')
    await ready(p)
    await click(card(p,name),'设置查阅范围')
    await input(p,'南港志').check()
    await click(p,'保存查阅范围')
    await ready(p)
  }
  await choose(p,'南港志')
}

async function adopt(p) {
  for (const [i,mode] of modes.entries()) {
    await click(p,'可查阅 · '+(5-i))
    const row=card(p,subjects[i])
    await click(row,'用于本作')
    if (!i) {
      await shot(p,'choose')
      await click(p.locator('#buttons'),'取消')
      await ready(p)
      await click(row,'用于本作')
    }
    await click(p,mode)
    if (i===2) {
      await input(p,'本作内容').fill('本港改为夜间禁航')
      await input(p,'演绎理由').fill('礁石多')
      await shot(p,'derive')
    }
    if (i===3) {
      await input(p,'原文摘录').fill('额外文本')
      await click(p,'保存灵感')
      await p.waitForSelector('#formError:text("原文")')
      await input(p,'原文摘录').fill('蓝灯')
      await input(p,'灵感评论（选填）').fill('光色意象')
    }
    await click(p,i===3?'保存灵感':'确认采用')
    await ready(p)
    if (i===3) {
      assert.match(await p.innerText('.workList'),/光色意象/)
      await click(p,'本作生效 · 3')
      assert.doesNotMatch(await p.innerText('.workList'),/光色意象/)
    }
  }
  await click(card(p,'渡船'),'编辑本作内容')
  await input(p,'本作内容').fill('改为每夜两班')
  await click(p,'保存本作修改')
  await ready(p)
  await click(p,'返回画布')
  await p.click('#undo')
  await p.waitForSelector('#toast:text("编辑独立副本")')
  await p.click('#redo')
  await p.waitForSelector('#toast:text("已重做 · 编辑独立副本")')
}

async function revise(p) {
  await hub(p)
  await choose(p,'北岸记')
  assert.doesNotMatch(await p.innerText('.workList'),/每夜两班/)
  for (const name of subjects) {
    await click(card(p,name),'修订')
    if (name==='航标') assert.match(await p.innerText('.workEdit'),/南港志.*同步更新/)
    await input(p,'设定内容').fill('新稿 · '+name+'以黄灯为号')
    await click(p,'保存新版')
    await ready(p)
  }
  await choose(p,'南港志')
  assert.match(await card(p,'航标').innerText(),/新稿/)
  assert.match(await card(p,'港税').innerText(),/初稿/)
  assert.match(await card(p,'渡船').innerText(),/每夜两班/)
  assert.doesNotMatch(await card(p,'渡船').textContent(),/新稿/)
  const d=card(p,'夜航')
  await d.locator('summary').click()
  await d.scrollIntoViewIfNeeded()
  for(const word of ['禁航','礁石多','蓝灯','黄灯']) assert.ok((await d.innerText()).includes(word))
  await shot(p,'compare')
  await p.setViewportSize({width:840,height:560})
  await d.scrollIntoViewIfNeeded()
  await shot(p,'small')
  assert.ok(await p.evaluate(()=>['#dialog','.workLayout','.workList'].every(q=>{
    const e=document.querySelector(q)
    return e.scrollWidth<=e.clientWidth && e.getBoundingClientRect().bottom<=innerHeight
  })))
  await click(p,'灵感 · 1')
  assert.doesNotMatch(await p.locator('.workList').textContent(),/新稿|以蓝灯为号/)
  await click(p,'本作生效 · 4')
  await click(p,'定稿')
  await click(p,'确认定稿')
  await ready(p)
  assert.match(await card(p,'航标').innerText(),/已固定/)
}

export async function checkReuse(p,calls,replies) {
  try {
    await prepare(p)
    await adopt(p)
    await revise(p)
    await click(p,'返回画布')
    await p.reload()
    await p.locator('.open').filter({hasText:'双港年表'}).click()
    await hub(p)
    await choose(p,'南港志')
    assert.match(await card(p,'渡船').innerText(),/每夜两班/)
    const w=replies.get('open')
    await click(p,'返回画布')
    const pack=await p.evaluate(id=>window.request({op:'testRejectionBackup',id,token:-872}),w.id)
    await drop(p,pack.result)
    await p.waitForSelector('#tabs .tab:nth-child(2)')
    assert.deepEqual(replies.get('dropBackup').graph.works,w.graph.works)
    assert.ok(!calls.some(op=>/assistant|dsh|tool|geography/i.test(op)))
    console.log('PASS T42 five choices, source impact, cancel, excerpt, local edits, 3-way review, narrow, lock, undo/redo, restore')
  } catch(e) {
    console.log((await p.innerText('body')).slice(-420))
    await shot(p,'failure')
    throw e
  }
}

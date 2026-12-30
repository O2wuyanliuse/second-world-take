import { moreAction } from './aiMenu.mjs'
import assert from 'node:assert/strict'
const b=(p,name)=>p.getByRole('button',{name,exact:true}).click()
const field=(p,name)=>p.getByLabel(name,{exact:true})
const shot=(p,id)=>p.screenshot({path:'build/scope-'+id+'.png'})
const ready=p=>p.waitForSelector('.workList')
const report=async p=>{await p.click('.scopeCheck');await p.waitForSelector('.scopeReport')}
const count=(p,kind)=>p.locator('.scopeIssue[data-kind='+kind+']').count()

async function prepare(p) {
  await p.click('#hero .create')
  await field(p,'世界名称').fill('第三海峡')
  await p.click('#buttons .primary')
  await b(p,'跳过引导')
  for (const [i,name] of ['岚','岚','灯塔'].entries()) {
    await p.fill('#draft',name)
    await p.press('#draft','Enter')
    await p.locator('.node').nth(i).waitFor()
  }
  await moreAction(p,'workHub')
  await field(p,'作品名称').fill('守望者')
  await b(p,'创建作品')
  await ready(p)
}

async function add(p,name,value,options={}) {
  await b(p,'＋ 添加设定')
  await field(p,'设定名称').fill(name)
  await field(p,'设定内容').fill('岚在港口担任'+value+'。')
  await p.click('.scopeEditor summary')
  await field(p,'适用对象').selectOption({index:options.subject||1})
  if (options.requires) await field(p,'必要引用').selectOption({index:3})
  for (const [key,v] of Object.entries({'属性':'职务','属性值':value,'适用地点':options.place||'北港',
    '适用分支':'主线','历法':options.calendar||'潮历','起年':'0','止年':'30'})) await field(p,key).fill(v)
  await field(p,'同一时段只能有一个值').check()
  if (options.preview) {
    assert.match(await p.innerText('.scopeHint'),/条件冲突/)
    await shot(p,'preview')
  }
  await b(p,'保存设定')
  await ready(p)
}

export async function checkScope(p,calls,replies) {
  try {
    await prepare(p)
    await add(p,'航海日志','领航员')
    await add(p,'灯塔记录','守塔人',{requires:true,preview:true})
    await add(p,'南港名册','港务官',{place:'南港'})
    await add(p,'异历旧档','巡查员',{calendar:'王历'})
    await add(p,'另一位岚','船长',{subject:2})
    const before=structuredClone(replies.get('work'))
    await report(p)
    assert.equal(await count(p,'conflict'),1)
    const text=await p.innerText('.scopeReport')
    for(const reason of ['同名不同对象','地点不同','尚无换算依据']) assert.ok(text.includes(reason))
    await shot(p,'report')
    await p.setViewportSize({width:840,height:560})
    await shot(p,'small')
    assert.ok(await p.evaluate(()=>{
      const fields=document.querySelector('#fields'),footer=document.querySelector('#buttons')
      const fits=['#dialog','#fields','.scopeReport'].every(sel=>{
        const box=document.querySelector(sel)
        return box.scrollWidth<=box.clientWidth
      })
      return fits && fields.getBoundingClientRect().bottom<=footer.getBoundingClientRect().top &&
        footer.getBoundingClientRect().bottom<=innerHeight && getComputedStyle(fields).overflowY==='auto'
    }))
    const last=p.locator('.scopeIssue').last()
    await last.scrollIntoViewIfNeeded()
    assert.ok((await last.boundingBox()).y<(await p.locator('#buttons').boundingBox()).y)
    await p.locator('.scopeIssue[data-kind=conflict] button').last().click()
    assert.ok(await p.isVisible('.scopeGrid'))
    await field(p,'止年').fill('0')
    await b(p,'保存新版')
    await p.waitForSelector('#formError:text("止年")')
    await field(p,'止年').fill('40')
    await field(p,'起年').fill('30')
    await b(p,'保存新版')
    await ready(p)
    await report(p)
    assert.equal(await count(p,'conflict'),0)
    assert.match(await p.innerText('.scopeReport'),/时段不重叠/)
    await b(p,'返回作品')
    await b(p,'返回画布')
    await p.click('#undo')
    await p.waitForSelector('#redo:enabled')
    await p.reload()
    await p.locator('.open').filter({hasText:'第三海峡'}).click()
    await p.waitForSelector('#editor .node')
    assert.equal(replies.get('open').graph.nodes.length,3)
    await moreAction(p,'workHub')
    await report(p)
    assert.equal(await count(p,'conflict'),1)
    await b(p,'返回作品')
    await b(p,'返回画布')
    await p.locator('.node b:text-is("灯塔")').click({button:'right'})
    await b(p.locator('#context'),'移入回收站')
    await b(p.locator('#buttons'),'确认移入')
    await p.waitForSelector('#dialog',{state:'hidden'})
    await moreAction(p,'workHub')
    await report(p)
    assert.equal(await count(p,'conflict'),0)
    assert.match(await p.innerText('.scopeReport'),/必要引用缺失/)
    await b(p,'返回作品')
    await b(p,'＋ 新建作品')
    await field(p,'作品名称').fill('另一部')
    await b(p,'创建作品')
    await ready(p)
    await report(p)
    assert.equal(await p.locator('.scopeIssue').count(),0)
    assert.doesNotMatch(await p.innerText('.scopeReport'),/灯塔记录/)
    assert.ok(before.length>=5)
    assert.ok(!calls.some(op=>/assistant|dsh|tool|geography/i.test(op)))
    console.log('PASS T44 guided fields, live preview, non-blocking save, work scope, correction, exclusive boundary, undo, reload, narrow UI')
  } catch(e) {
    console.log((await p.innerText('body')).slice(-520))
    await shot(p,'failure')
    throw e
  }
}

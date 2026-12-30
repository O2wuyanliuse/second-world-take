import assert from 'node:assert/strict'
const b=(p,name)=>p.getByRole('button',{name,exact:true})
const field=(p,label)=>p.getByLabel(label,{exact:true})
const snap=(p,name)=>p.screenshot({path:'build/combined-'+name+'.png'})
const closed=p=>p.waitForSelector('#dialog',{state:'hidden'})
const submit=async p=>{await p.click('#buttons .primary');await closed(p)}
const item=(p,name)=>p.locator('.node b').filter({hasText:name})
const setYear=async(p,y)=>{
  await field(p,'查看年份').fill(String(y))
  await field(p,'查看年份').press('Enter')
  assert.equal(await p.inputValue('.yearTrack input'),String(y))
}

async function launch(p,calls) {
  await p.click('#hero .create')
  await p.getByLabel('世界名称').fill('灯塔群岛')
  await submit(p)
  await b(p,'跳过引导').click()
  await p.mouse.dblclick(398,310)
  await p.fill('[name=title]','引航会')
  await p.selectOption('[name=kind]','组织')
  await submit(p)
  await p.mouse.dblclick(865,310)
  await p.fill('[name=title]','雾港')
  await p.selectOption('[name=kind]','地点')
  await submit(p)
  await p.waitForSelector('#inspector h2:text-is("雾港")')
  const before=calls.length
  await p.click('#assistHub')
  await p.waitForSelector('#assistMenu:popover-open')
  assert.equal(await p.locator('#assistMenu button:visible').count(),7)
  assert.equal(await p.locator('#assistMenu button:not(#syncLink):visible').count(),6)
  assert.equal(await p.innerText('#syncLabel'),'连接当前对话')
  assert.equal(await p.locator('#toolbar #discussion,header #assistantSetup').count(),0)
  assert.match(await p.innerText('#aiScope'),/雾港/)
  await snap(p,'assistant')
  await p.keyboard.press('Escape')
  assert.ok(!calls.slice(before).some(op=>/assistant|dsh|tool|geography/i.test(op)))
  assert.ok(await p.isHidden('#assistMenu'))
  assert.ok(!calls.slice(before).some(op=>['agentList','collab','syncLink'].includes(op)))
  console.log('PASS launcher, six existing paths plus sync, current object and no implicit detection or calls')
}

async function connect(p,replies) {
  await item(p,'引航会').click({button:'right'})
  await snap(p,'menu')
  await p.click('#context button:text-is("建立关系")')
  await item(p,'雾港').click()
  await p.fill('#relationName','管辖')
  assert.match(await p.innerText('.linkPreview'),/引航会.*管辖.*雾港/s)
  assert.ok(!await p.isVisible('.periodFields'))
  await snap(p,'link')
  await p.click('.inputPanel summary')
  await field(p,'开始年').fill('100')
  await field(p,'结束年（不含）').fill('99')
  await p.click('#buttons .primary')
  await p.waitForSelector('#formError:text("晚于")')
  await field(p,'结束年（不含）').fill('400')
  await submit(p)
  assert.equal(replies.get('change').graph.links[0].period.end,400)
  await p.click('#timeline')
  await setYear(p,399)
  assert.equal(await p.locator('.tag:visible').count(),1)
  await field(p,'拖动查看年份').press('ArrowRight')
  assert.equal(await p.inputValue('[aria-label="查看年份"]'),'400')
  assert.equal(await p.locator('.tag:visible').count(),0)
  await setYear(p,300)
  console.log('PASS right click, simple connection, invalid end rejected, exclusive end synchronized')
}

async function events(p,calls,replies) {
  await item(p,'雾港').click()
  await p.click('#inspector button:text-is("添加事件")')
  assert.equal(await field(p,'发生年份').inputValue(),'300')
  assert.match(await field(p,'关联对象').evaluate(n=>n.selectedOptions[0].textContent),/雾港/)
  await field(p,'事件名称').fill('重启航道')
  await field(p,'事件内容（选填）').fill('引航会恢复南线通航。')
  await snap(p,'event')
  await submit(p)
  const first=replies.get('change')
  assert.equal(first.graph.nodes.length,3)
  assert.equal(first.graph.links.length,2)
  assert.equal(await p.locator('.eventNow').count(),1)
  const count=()=>calls.filter(x=>['change','chronology','map','assistant','dsh'].includes(x)).length
  const n=count()
  const track=await p.locator('.yearTrack input').boundingBox()
  await p.mouse.move(track.x+track.width/2,track.y+10)
  await p.mouse.down()
  await p.mouse.move(track.x+track.width*.23,track.y+10,{steps:9})
  await p.mouse.up()
  assert.notEqual(await field(p,'查看年份').inputValue(),'300')
  assert.equal(await p.locator('.eventNow').count(),0)
  await p.click('.yearMark[data-year="300"]')
  assert.equal(count(),n)
  await p.click('.eventChip')
  await field(p,'发生年份').fill('305')
  await submit(p)
  await p.waitForSelector('.yearMark[data-year="305"]')
  await p.click('#undo')
  await p.waitForSelector('.yearMark[data-year="300"]')
  await p.click('#redo')
  await p.waitForSelector('.yearMark[data-year="305"]')
  await snap(p,'axis')
  console.log('PASS event card and subject in one revision, read-only drag, date edit and undo/redo')
}

async function place(p,replies) {
  await item(p,'雾港').click({button:'right'})
  await p.click('#context button:text-is("在地图上定位")')
  await p.waitForSelector('.mapDock:has-text("放置")')
  const map=p.locator('.mapCanvas')
  await map.click({position:{x:388,y:202}})
  await snap(p,'map')
  await b(p,'保存地图').click()
  await closed(p)
  const graph=replies.get('map').graph
  assert.equal(graph.maps[0].features[0].node,graph.nodes[1].id)
  await setYear(p,401)
  await p.click('#map')
  await b(p,'在图上添加事件').click()
  await map.click({position:{x:422,y:241}})
  await field(p,'事件名称').fill('西堤决口')
  assert.equal(await field(p,'发生年份').inputValue(),'401')
  await p.click('.eventExtra summary:text("地图位置")')
  await snap(p,'location')
  await submit(p)
  assert.equal(replies.get('change').graph.maps[0].features.length,2)
  await p.click('#undo')
  await p.waitForSelector('#redo:enabled')
  assert.equal(replies.get('undo').graph.maps[0].features.length,1)
  assert.equal(replies.get('undo').graph.nodes.length,3)
  await p.click('#redo')
  await p.waitForSelector('.eventChip:text("西堤决口")')
  await p.click('#map')
  await p.click('.mapSettings summary')
  assert.equal(await p.locator('[aria-label="当前地物"] option').count(),3)
  await field(p,'地图年份').press('ArrowLeft')
  assert.equal(await p.locator('[aria-label="当前地物"] option').count(),2)
  await b(p,'关闭').click()
  assert.equal(await field(p,'查看年份').inputValue(),'400')
  console.log('PASS object pin, map event, synchronized years, atomic undo and redo')
}

async function inspectYear(p,calls) {
  const before=calls.filter(op=>['change','chronology','map'].includes(op)).length
  await item(p,'雾港').click()
  const meta=p.locator('#inspector .objectMeta')
  await meta.waitFor()
  assert.match(await meta.innerText(),/关系 2/)
  await snap(p,'inspector')
  await setYear(p,399)
  assert.match(await meta.innerText(),/关系 1/)
  await field(p,'拖动查看年份').press('ArrowRight')
  assert.match(await meta.innerText(),/关系 0/)
  assert.equal(await p.locator('#inspector .objectLinks').count(),0)
  await b(p,'收起时间轴').click()
  assert.match(await meta.innerText(),/关系 2/)
  await p.click('#timeline')
  assert.match(await meta.innerText(),/关系 0/)
  await setYear(p,305)
  await snap(p,'detailYear')
  for (const width of [840,1120,840]) {
    await p.setViewportSize({width,height:560})
    await p.waitForFunction(()=>{
      const box=selector=>document.querySelector(selector).getBoundingClientRect()
      const zoom=box('.zoom'), dock=box('#timeDock'), items=box('.yearItems')
      const labels=[...document.querySelectorAll('.markText:not([hidden])')]
      return zoom.left>=dock.left && zoom.right<=items.left && zoom.bottom<=dock.bottom &&
        zoom.top>=box('.yearTicks').bottom && labels.length===2 && labels.every(label=>{
          const r=label.getBoundingClientRect()
          return r.left>=dock.left && r.right<=dock.right
        })
    })
    await p.waitForFunction(()=>{
      const rect=id=>document.getElementById(id).getBoundingClientRect()
      const info=rect('inspector'), dock=rect('timeDock')
      const buttons=[...document.querySelectorAll('.objectActions button')]
      return info.width>0 && info.left>=0 && info.right<=innerWidth && info.bottom<dock.top &&
        buttons.length>=4 && buttons.every(btn=>{
          const r=btn.getBoundingClientRect()
          return r.top>=info.top && r.bottom<=info.bottom && r.left>=info.left && r.right<=info.right
        })
    })
  }
  assert.equal(calls.filter(op=>['change','chronology','map'].includes(op)).length,before)
  await b(p,'关闭详情').click()
  await b(p,'400–401 年 · 2 个变化年份').click()
  await p.locator('.eventRow button').filter({hasText:'西堤决口'}).click()
  assert.equal(await field(p,'查看年份').inputValue(),'401')
  assert.equal(await p.locator('.yearMark.here').count(),1)
  await setYear(p,305)
  console.log('PASS narrow inspector stays open, filters relations, restores all years and avoids dock without writes')
}

async function narrow(p,calls) {
  await p.reload()
  await p.locator('.open').filter({hasText:'灯塔群岛'}).click()
  await p.setViewportSize({width:840,height:560})
  await p.click('#timeline')
  await setYear(p,305)
  await snap(p,'small')
  await inspectYear(p,calls)
  await b(p,'事件列表').click()
  assert.match(await p.innerText('#fields'),/西堤决口/)
  await p.click('#dismiss')
  await p.click('#assistHub')
  await snap(p,'narrowAI')
  await p.keyboard.press('Escape')
  assert.ok(await p.evaluate(()=>['toolbar','timeDock'].every(id=>{
    const box=document.getElementById(id)
    return box.scrollWidth<=box.clientWidth&&box.getBoundingClientRect().bottom<=innerHeight
  })))
  await p.click('#map')
  await p.waitForSelector('.mapCanvas')
  await snap(p,'smallMap')
  const save=await b(p,'保存地图').boundingBox()
  assert.ok(save.y+save.height<=560)
  await b(p,'关闭').click()
  console.log('PASS reopen, saved events, narrow toolbar, ruler and map actions')
}

export async function creationFlow(p,calls,replies) {
  p.on('pageerror',err=>console.error(err.message))
  try {
    await launch(p,calls)
    await connect(p,replies)
    await events(p,calls,replies)
    await place(p,replies)
    await narrow(p,calls)
  } catch(e) {
    await snap(p,'failure')
    console.log((await p.innerText('body')).slice(-500))
    throw e
  }
}

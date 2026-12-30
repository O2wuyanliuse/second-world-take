// Release rehearsal and redistributable fictional fixtures. No injected demo UI or accounts.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {writeFileSync,mkdirSync} from 'node:fs'
import {drop} from './exchange.mjs'
const samples={}
const click=(p,name)=>p.getByRole('button',{name,exact:true}).click()
const input=(p,name)=>p.getByLabel(name,{exact:true})
const snap=(p,n)=>p.screenshot({path:'build/route-'+n+'.png'})
const close=p=>p.waitForSelector('#dialog',{state:'hidden'})
const submit=async p=>{await p.click('#buttons .primary');await close(p)}
const node=(p,n)=>p.locator('.node b').filter({hasText:n})
const call=(p,op,data)=>p.evaluate(q=>window.request(q),{token:-551,op,...data})

async function create(p,name,first=true) {
  await p.click('#hero .create')
  await input(p,'世界名称').fill(name)
  await submit(p)
  if(first) await click(p,'跳过引导')
}

async function object(p,x,y,title,kind,body) {
  await p.mouse.dblclick(x,y)
  await p.fill('[name=title]',title)
  await p.selectOption('[name=kind]',kind)
  await p.fill('[name=body]',body)
  await submit(p)
  await p.keyboard.press('Escape')
}

async function link(p,a,b,start,end) {
  await node(p,a).click({button:'right'})
  await p.click('#context button:text-is("建立关系")')
  await node(p,b).click()
  await p.fill('#relationName','管辖')
  await p.click('.inputPanel summary')
  await input(p,'开始年').fill(String(start))
  await input(p,'结束年（不含）').fill(String(end))
  await submit(p)
}

async function harbor(p) {
  await create(p,'鸣潮港')
  await object(p,330,260,'白帆议会','组织','议员凭灯塔的值班簿轮任。')
  await object(p,830,372,'鸣潮港','地点','退潮后，码头下露出三道刻痕。')
  await object(p,330,500,'引潮社','组织','向船主借来粮仓，为移港船队补给。')
  await link(p,'白帆议会','鸣潮港',100,400)
  await link(p,'引潮社','鸣潮港',400,600)
  await p.click('#timeline')
  await input(p,'查看年份').fill('399')
  await input(p,'查看年份').press('Enter')
  await snap(p,'01-harbor')
  await p.click('#map')
  await p.click('.mapSettings summary')
  await input(p,'地图名称').fill('双湾海图')
  await click(p.locator('#dialog'),'点位')
  await input(p,'关联节点').selectOption({label:'鸣潮港 · 地点'})
  const map=p.locator('.mapCanvas')
  await map.click({position:{x:185,y:167}})
  await click(p,'完成地物')
  await click(p,'迁址')
  await map.click({position:{x:413,y:208}})
  await input(p,'迁址年份').fill('300')
  await click(p,'确认迁址')
  await snap(p,'02-map')
  await click(p,'保存地图')
  await close(p)
}

async function clock(p,replies) {
  await p.click('.clockName')
  await input(p,'主纪年名称').fill('白帆历')
  await click(p,'保存纪年名称')
  await close(p)
  await p.waitForSelector('.clockName:text("白帆历")')
  await p.click('.clockName')
  await input(p,'要更正的边界').selectOption({index:1})
  await input(p,'更正为（年）').fill('405')
  await click(p,'预览影响')
  await p.waitForSelector('.clockPanel p:text("共 5 年")')
  const base=replies.get('map').graph.maps
  await snap(p,'03-correction')
  await click(p,'确认更正')
  await close(p)
  const corrected=replies.get('chronology')
  assert.equal(corrected.graph.links[0].period.end,405)
  assert.equal(corrected.graph.links[1].period.start,405)
  assert.deepEqual(corrected.graph.maps,base)
  await p.click('#undo')
  await p.waitForSelector('#redo:enabled')
  assert.equal(replies.get('undo').graph.links[0].period.end,400)
  await click(p,'世界推演')
  for(const mode of ['terrain','climate','trade','封港']) {
    await input(p,'推演类型').selectOption(mode)
    await input(p,'推演要求').fill('封港后如何运粮？')
    await click(p,'预览方案')
    await p.waitForSelector('.traceView')
    assert.equal(await p.locator('.timePlan').count(),3)
    assert.match(await p.innerText('.timePlans'),/第30天/)
  }
  await p.locator('.timePlan input').nth(1).check()
  await p.locator('.timePlans').evaluate(n=>n.scrollTop=0)
  for(const [width,height] of [[840,560],[1280,800]]) {
    await p.setViewportSize({width,height})
    await p.waitForFunction(()=>{
      const dialog=document.getElementById('dialog'),box=dialog.getBoundingClientRect()
      const save=document.querySelector('#buttons .primary').getBoundingClientRect()
      return dialog.scrollHeight<=dialog.clientHeight && save.bottom<box.bottom && save.right<=box.right
    })
  }
  await snap(p,'04-plan')
  await click(p,'存入待审候选')
  await close(p)
  const saved=replies.get('chronology')
  assert.equal(saved.graph.candidates.length,1)
  assert.match(saved.graph.candidates[0].basis,/如何运粮/)
  await click(p,'世界推演')
  await p.waitForSelector('.timePanel summary')
  await p.click('#dismiss')
  await p.click('#timeline')
  console.log('PASS T36-40 named year, correction, undo, map retained, three views, four modes, partial review')
}

async function evidence(p,replies) {
  const folder='build/灯船资料'
  mkdirSync(folder,{recursive:true})
  writeFileSync(folder+'/灯船来信.txt','白帆历四百年，东湾。\n灯手说，船没有沉。\n引水人却在礁滩捡到了一面破帆。')
  await p.click('#materials')
  await p.setInputFiles('input[webkitdirectory]',folder)
  await p.waitForSelector('.sourceCount:text("选中 1")')
  await submit(p)
  await p.click('#materials')
  await p.locator('.sourceRow button').filter({hasText:'灯船来信'}).first().click()
  await p.click('.evOpen')
  const line=p.locator('.evLine').filter({hasText:'灯手说'})
  await line.evaluate(el=>{
    const sel=getSelection()
    sel.setBaseAndExtent(el.firstChild,0,el.firstChild,el.firstChild.length)
    el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))
  })
  await p.fill('.evSide textarea','灯手声称灯船仍在海上')
  await click(p,'保存引用')
  await p.waitForSelector('.evCard')
  await p.click('.evCard .evJump')
  await p.waitForSelector('mark')
  assert.match(await p.textContent('mark'),/船没有沉/)
  await snap(p,'05-source')
  await click(p,'回到画布')
  await close(p)
  return replies.get('change')
}

async function archive(p,w,name,replies) {
  const {result,error}=await call(p,'testRejectionBackup',{id:w.id})
  assert.ok(result,error)
  const bytes=Buffer.from(result,'base64')
  samples[name+'.swt']=createHash('sha256').update(bytes).digest('hex')
  writeFileSync('build/'+name+'.swt',bytes)
  await p.reload()
  await p.waitForSelector('#hero .create')
  await drop(p,result,'#hero')
  await p.waitForSelector('.node')
  const restored=replies.get('dropBackup')
  assert.notEqual(restored.id,w.id)
  for(const k of ['nodes','links','maps','claims','candidates']) assert.deepEqual(restored.graph[k],w.graph[k])
  assert.ok(restored.canUndo)
  await p.click('#home')
  return w.id
}

async function combine(p,ids,replies) {
  await click(p,'融合两个世界')
  await input(p,'衍生世界名称').fill('逆潮航路')
  for(const [i,id] of ids.entries()) {
    const side=p.locator('.fusionSide').nth(i)
    await side.locator('select').selectOption(id)
    await side.getByLabel(['鸣潮港','听雨塔'][i],{exact:true}).check()
  }
  await click(p,'创建衍生世界')
  await close(p)
  assert.equal(replies.get('fuse').graph.origins.length,2)
  await p.click('#focus')
  await snap(p,'06-combined')
  await p.click('#worldName')
  await click(p,'转为独立世界')
  await p.waitForSelector('#buttons small:text("已通过完整性检查")')
  await click(p,'创建独立副本')
  await close(p)
  assert.equal(replies.get('independent').graph.nodes.length,2)
  await snap(p,'07-copy')
}

export async function journey(p,calls,replies) {
  p.setDefaultTimeout(6500)
  try {
    await snap(p,'00-home')
    await harbor(p)
    await clock(p,replies)
    const a=await archive(p,await evidence(p,replies),'鸣潮港',replies)
    await create(p,'群岛夜航',false)
    await object(p,475,374,'听雨塔','地点','下雨时能听见旧港的钟声。')
    await object(p,865,316,'引水人桑梨','人物','要在潮水盖过石阶前找回失踪的船。')
    const b=await archive(p,replies.get('change'),'群岛夜航',replies)
    await combine(p,[a,b],replies)
    assert.ok(!calls.some(op=>/assistant|dsh|tool|geography/i.test(op)))
    writeFileSync('build/fiction.json',JSON.stringify(samples))
    console.log('PASS T51 no guide, two original examples, evidence, archive reload, copy, fusion and independence')
  } catch(e) {
    await snap(p,'error')
    console.log((await p.innerText('body')).slice(-410))
    throw e
  }
}

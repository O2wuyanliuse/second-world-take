// Procedural generation tests use only synthetic data. The console path also exercises
// field replay from a cold recipe, independent of the editor and the desktop host.
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {initial,targets,generate} from '../ui/worldSeed.js'
import {W,H,fields,margin} from '../ui/terrain.js'

function compare(a,b,op) {
  let n=0
  for(let i=0;i<W*H;i++) {
    const p=i*4
    if(a[p]===b[p]&&a[p+1]===b[p+1]&&a[p+2]===b[p+2]) continue
    assert.ok(margin(i%W,Math.floor(i/W),op)>0,'Protected pixel changed')
    n++
  }
  assert.ok(n>1000)
}
function pure() {
  const op={config:initial,layers:targets('all',[]),rect:null,locks:[]}
  const make=()=>generate({op,held:[],prior:[]})
  const a=make(),b=make()
  assert.ok(Buffer.from(a.pixels).equals(Buffer.from(b.pixels)))
  assert.deepEqual(a.features,b.features)
  assert.ok(!a.conflicts.length)
  const held=['land','rain']
  const change={...op,config:{...initial,seed:'山雨'},layers:targets('ridge',held),
    rect:[.06,.16,.76,.72],locks:[[.24,.25,.47,.68]]}
  const fixed={type:'point',points:[[.34,.27]],node:'author',name:'保留手绘点'}
  const next=generate({before:a.recipe,op:change,held,prior:[...a.features,fixed]})
  compare(a.pixels,next.pixels,change)
  assert.ok(next.features.filter(f=>f.generated==='rivers').length>0)
  assert.ok(next.features.includes(fixed))
  const old=fields({},op),modified=fields(old,change)
  assert.ok(old.land===modified.land,'Held coastline was replaced')
  assert.ok(old.rain===modified.rain,'Held climate was replaced')
  const one={...op,config:{...initial,seed:'寂海'},layers:['rain']}
  // Climate is a raster layer. Only a rivers-only operation may omit raster output.
  const borders=generate({before:next.recipe,op:one,held:[],prior:next.features})
  assert.ok(borders.pixels?.length===W*H*4,'Missing climate raster')
  assert.ok(!Buffer.from(next.pixels).equals(Buffer.from(borders.pixels)),'Climate did not change')
  const water=generate({before:borders.recipe,op:{...one,layers:['rivers']},held:[],prior:borders.features})
  assert.ok(water.pixels===null,'Waterways must not repaint terrain')
  assert.equal(borders.features.filter(f=>f.generated==='rivers').length,
    next.features.filter(f=>f.generated==='rivers').length)
  assert.equal(borders.features.filter(f=>f.generated).some(f=>['towns','roads','states'].includes(f.generated)),false)
  console.log('PASS same-seed reconstruction, locked layers and pixels, bounded reroll, manual marks, natural-only output')
}
if(process.argv.includes('--pure')) pure()

const b=(p,name)=>p.locator('#dialog').getByRole('button',{name,exact:true})
const wait=p=>p.waitForFunction(()=>document.querySelector('.seedWait')?.hidden&&
  (!document.querySelector('.seedMessage')||document.querySelector('.seedMessage').textContent.length>0),null,{timeout:26000})
async function drag(p,x,y,r,d) {
  const box=await p.locator('.seedCanvas').boundingBox()
  await p.mouse.move(box.x+box.width*x,box.y+box.height*y)
  await p.mouse.down()
  await p.mouse.move(box.x+box.width*r,box.y+box.height*d,{steps:6})
  await p.mouse.up()
}
async function png(p,name) {
  const str=await p.locator('.seedCanvas').evaluate(c=>c.toDataURL('image/png').split(',')[1])
  writeFileSync('build/'+name+'.png',Buffer.from(str,'base64'))
}
async function save(p,replies) {
  await b(p,'保存为新版').click()
  await p.waitForFunction(()=>document.querySelector('.mapCanvas')||document.querySelector('#formError').textContent,null,{timeout:22000})
  const error=await p.innerText('#formError')
  assert.ok(!error,error)
  return replies.get('map').graph.maps
}
async function exercise(p,replies) {
  await p.click('#demo')
  await p.fill('#fields input','虚构 · 晴岚群岛')
  await p.click('#buttons .primary')
  await p.click('#map')
  await b(p,'种子生成地图').click()
  await wait(p)
  assert.ok(await b(p,'保存为新版').isEnabled())
  assert.equal(await p.getByLabel('聚落数量').count(),0)
  assert.equal(await p.getByLabel('势力分区').count(),0)
  await png(p,'seed-original')
  await p.screenshot({path:'build/seed-editor.png'})
  const first=(await save(p,replies))[0]
  assert.equal(JSON.parse(first.recipe).config.seed,initial.seed)
  assert.equal(first.features.filter(f=>f.generated==='towns').length,0)
  await b(p,'重掷地图').click()
  await p.getByLabel('锁定海岸').check()
  await p.getByLabel('锁定水系').check()
  await drag(p,.2,.21,.42,.57)
  await b(p,'锁住选区').click()
  await b(p,'重掷山脉').click();await wait(p)
  await b(p,'对照初稿').click()
  await b(p,'返回新方案').click()
  await drag(p,.48,.16,.88,.85)
  await b(p,'重掷气候').click();await wait(p)
  await p.screenshot({path:'build/seed-locks.png'})
  await b(p,'清除选区').click()
  await b(p,'上一步 / 切回').click()
  await b(p,'上一步 / 切回').click()
  const maps=await save(p,replies)
  assert.equal(maps.length,2)
  assert.equal(first.hash,maps[0].hash)
  assert.notEqual(first.hash,maps[1].hash)
  const towns=m=>m.features.filter(f=>f.generated==='towns').map(f=>[f.name,f.points])
  assert.deepEqual(towns(maps[0]),towns(maps[1]))
  assert.equal(JSON.parse(maps[1].recipe).locks.length,1)
  await b(p,'导出 PNG').click()
  await p.waitForSelector('#toast:has-text("已导出")',{timeout:16000})
  assert.ok(replies.get('mapPng')>100000)
  await b(p,'关闭').click()
  await p.click('#undo')
  await p.waitForSelector('#redo:enabled')
  assert.equal(replies.get('undo').graph.maps.length,1)
  await p.click('#redo')
  await p.waitForSelector('#redo:disabled')
  await p.reload()
  await p.locator('.tile .open').first().click()
  await p.click('#map')
  await b(p,'重掷地图').click()
  assert.ok(await p.getByLabel('锁定海岸').isChecked())
  assert.ok(await b(p,'解锁上一处').isEnabled())
  const latest=await save(p,replies)
  assert.equal(latest.at(-1).hash,maps.at(-1).hash)
  await b(p,'重掷地图').click()
  await p.getByLabel('锁定海岸').uncheck()
  await p.getByLabel('锁定水系').uncheck()
  await b(p,'解锁上一处').click()
  await p.getByLabel('世界种子').fill('乘风')
  await p.getByLabel('大陆布局').selectOption('isles')
  assert.ok(await b(p,'保存为新版').isDisabled())
  await b(p,'立即预览').click();await wait(p)
  assert.ok(await b(p,'保存为新版').isEnabled())
  await png(p,'seed-isles')
  p.once('dialog',d=>d.dismiss())
  await p.click('#dismiss')
  assert.equal(await p.getByLabel('世界种子').inputValue(),'乘风')
  p.once('dialog',d=>d.accept())
  await b(p,'返回地图').click()
  await p.waitForSelector('.mapCanvas')
}
export async function checkSeed(p,replies,calls) {
  p.setDefaultTimeout(10000)
  p.on('pageerror',e=>console.error(e.stack))
  try {
    await exercise(p,replies)
    assert.ok(!calls.some(op=>op.startsWith('dsh')||op==='geography'))
    console.log('PASS offline seed preview, protection, scoped reroll, history, export, restore, natural layers only and custom seed')
  } catch(e) {
    console.error('screen',await p.innerText('#heading'),await p.innerText('#formError'))
    await p.screenshot({path:'build/seed-error.png'})
    throw e
  }
}

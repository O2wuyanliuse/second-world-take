import assert from 'node:assert/strict'
import { validateDraft } from '../ui/mapGeometry.js'
import { settingsKey } from '../ui/setup.js'
const btn=(p,name)=>p.locator('#dialog').getByRole('button',{name,exact:true})
const field=(p,name)=>p.getByLabel(name,{exact:true})
const done=p=>p.waitForSelector('#dialog',{state:'hidden'})
const board=p=>p.locator('.mapCanvas')
const open=async p=>{await p.click('#map');await board(p).waitFor()}
const save=async p=>{await btn(p,'保存地图').click();await done(p)}
const demo=async p=>{
  await p.reload()
  await p.click('#demo')
  await p.fill('#fields input','地图联合验收')
  await p.locator('#buttons .primary').click()
  await done(p)
  await open(p)
}
function invalid() {
  const f={id:'a',name:'甲',layer:'港区',why:'潮汐',risk:'风浪',type:'point',points:[[.3,.4]]}
  const geo={map:'v1',revision:2,unit:'normalized',items:[f,{...f,points:[[1.2,0]]},
    {...f,id:'b',type:'line',from:'a',to:'missing',points:[[.2,.2],[.3,.4]]},
    {...f,id:'c',type:'area',points:[[0,0],[0,1],[1,1],[.2,.4]]}]}
  const errors=validateDraft(geo,{id:'v2'},2).join(',')
  for(const text of ['底图版本','越界','重复','端点','未闭合']) assert.ok(errors.includes(text),errors)
}

async function manual(p,replies) {
  await demo(p)
  await p.click('.mapSettings summary')
  await field(p,'地图名称').fill('岚港底图')
  await field(p,'底图宽度').fill('1200')
  await field(p,'底图高度').fill('800')
  await field(p,'新图层').fill('航线')
  await btn(p,'添加图层').click()
  await btn(p,'点位').click()
  await field(p,'关联节点').selectOption({index:2})
  await board(p).click({position:{x:170,y:120}})
  await btn(p,'完成地物').click()
  await btn(p,'迁址').click()
  await board(p).click({position:{x:260,y:130}})
  await field(p,'迁址年份').fill('300')
  await btn(p,'确认迁址').click()
  await btn(p,'折线').click()
  await board(p).click({position:{x:150,y:220}})
  await board(p).click({position:{x:350,y:250}})
  await btn(p,'完成地物').click()
  await btn(p,'测量折线或区域').click()
  await p.waitForSelector('.mapResult:has-text("仅显示相对值")')
  await field(p,'图宽（公里，可空）').fill('100')
  await btn(p,'测量折线或区域').click()
  await p.waitForSelector('.mapResult:has-text("公里")')
  await save(p)
  const map=replies.get('map').graph.maps[0]
  assert.equal(map.features.length,3)
  assert.equal(map.features[0].period.end,300)
  assert.equal(map.features[1].period.start,300)
  await open(p)
  assert.equal(await field(p,'地图名称').inputValue(),'岚港底图')
  await btn(p,'生成离线地理草案').click()
  await btn(p,'保存为待审候选').click()
  await p.waitForSelector('.rtReview')
  assert.equal(replies.get('map').graph.candidates[0].batch,'地图草案')
  await btn(p,'稍后处理').click()
  await done(p)
}

async function base(p,replies) {
  await demo(p)
  const png=await p.evaluate(()=>{
    const c=document.createElement('canvas');c.width=480;c.height=300
    const g=c.getContext('2d');g.fillStyle='#345571';g.fillRect(0,0,480,300)
    g.fillStyle='#99b899';g.fillRect(0,0,255,300)
    return c.toDataURL().split(',')[1]
  })
  await p.locator('#mapFile').setInputFiles({name:'岸.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
  await p.waitForFunction(()=>document.querySelector('[aria-label="地图名称"]').value==='岸.png')
  await btn(p,'点位').click()
  await board(p).click({position:{x:345,y:243}})
  await btn(p,'完成地物').click()
  await save(p)
  assert.ok(replies.get('map').graph.maps[0].hash)
  await open(p)
  await p.click('.mapVersions summary')
  await btn(p,'裁剪底图').click()
  await btn(p,'裁剪为新版').click()
  await p.waitForFunction(()=>document.querySelector('[aria-label="地图名称"]')?.value.includes('裁剪'))
  await save(p)
  const maps=replies.get('map').graph.maps
  assert.equal(maps[1].width,384)
  assert.equal(maps[1].features.length,0)
  await open(p)
  await p.click('.mapVersions summary')
  await field(p,'底图版本').selectOption(maps[1].id)
  await p.waitForSelector('.mapVersions:not([open])')
  await p.click('.mapVersions summary')
  await btn(p,'校准迁移').click()
  await field(p,'旧图范围 · 左、上、右、下').fill('0.1,0.1,0.9,0.9')
  await btn(p,'预览迁移').click()
  await btn(p,'确认迁移').click()
  await btn(p,'导出 PNG').click()
  await p.waitForSelector('#toast:has-text("已导出")')
  assert.ok(replies.get('mapPng')>100)
  await save(p)
  assert.equal(replies.get('map').graph.maps[1].features.length,1)
  assert.equal(replies.get('map').graph.maps[0].features.length,1)
}

async function generate(p,mode) {
  await btn(p,'地理助手').click()
  await p.waitForSelector('.mapDock:has-text("需要连接助手")')
  assert.equal(await btn(p,'确认生成草案').count(),0)
  await btn(p,'连接地理助手').click()
  if(await p.locator('.setupCheck').count()) {
    await p.locator('.setupCheck input').check()
    await btn(p,'继续接入').click()
  }
  await field(p,'地理任务').selectOption(mode)
  if(mode==='terrain') {
    await btn(p,'核对发送内容').click()
    assert.match(await p.innerText('#formError'),/文字依据/)
  }
  if(mode==='image') {
    await field(p,'本次使用的模型').selectOption({index:2})
    await field(p,'地理描述').fill('文字海岸')
    await btn(p,'核对发送内容').click()
    assert.match(await p.innerText('#formError'),/不支持出图/)
    await field(p,'本次使用的模型').selectOption({index:0})
  }
  await field(p,'地理描述').fill('河口浅滩，东南海风。')
  await btn(p,'核对发送内容').click()
  await p.locator('.geoConfirm input[type=checkbox]').check()
  assert.doesNotMatch(await p.textContent('.geoConfirm pre'),/100 年建港|北境议会/)
  await btn(p,'确认生成草案').click()
  await p.waitForSelector(mode==='image'?'.geoImage':'.geoChoice',{timeout:20000})
}

export async function checkMapDsh(p,replies) {
  await demo(p)
  await save(p)
  await p.fill('#draft','本机私稿')
  await open(p)
  await generate(p,'vector')
  assert.equal(replies.get('dshDetect').simulated,false)
  await btn(p,'采纳所选').click()
  await done(p)
  const map=replies.get('change').graph.maps[0]
  assert.equal(map.features[0].name,'回环浅滩')
  assert.equal(map.features[0].layer,'沙洲')
  assert.equal(await p.inputValue('#draft'),'本机私稿')
  console.log('PASS installed DSH map draft, scoped payload, explicit adoption and preserved draft')
}

async function city(p,replies) {
  await generate(p,'city')
  await p.locator('.geoChoice').filter({hasText:'哨塔'}).locator('input').uncheck()
  await btn(p,'编辑「回潮城」').click()
  await field(p,'候选名称').fill('回潮新城')
  await btn(p,'保存候选修改').click()
  await p.waitForSelector('.geoChoice:has-text("回潮新城")')
  await p.locator('#dialog').screenshot({path:'build/map-city.png'})
  await btn(p,'采纳所选').click()
  await done(p)
  const graph=replies.get('change').graph
  assert.ok(!graph.nodes.some(n=>n.title==='外湾哨塔'))
  for(const title of ['回潮新城','盐栈街','半帆酒馆','引水员阿芦']) assert.ok(graph.nodes.some(n=>n.title===title))
  const inn=graph.nodes.find(n=>n.title==='半帆酒馆')
  await open(p)
  const m=graph.maps.at(-1)
  await p.click('.mapVersions summary')
  await field(p,'底图版本').selectOption(m.id)
  await p.waitForSelector('.mapVersions:not([open])')
  await p.click('.mapSettings summary')
  await field(p,'当前地物').selectOption(m.features.find(f=>f.node===inn.id).id)
  await btn(p,'进入局部画布').click()
  await p.waitForSelector('.node:has-text("引水员阿芦")')
}

async function scenarios(p,replies) {
  await open(p)
  await generate(p,'terrain')
  await btn(p,'修改草案').click()
  const raw=field(p,'修正草案')
  const ok=await raw.inputValue()
  const bad=JSON.parse(ok)
  bad.items[0].points=[[3,4]]
  await raw.fill(JSON.stringify(bad))
  await btn(p,'重新校验').click()
  await p.waitForSelector('.geoConfirm:has-text("越界")')
  await raw.fill(ok)
  await btn(p,'重新校验').click()
  await btn(p,'稍后处理').click()
  await btn(p,'查看待审地图').click()
  await btn(p,'舍弃草案').click()
  await generate(p,'scenario')
  await btn(p,'舍弃草案').click()
  await generate(p,'vector')
  await btn(p,'采纳所选').click()
  await done(p)
  assert.ok(replies.get('change').graph.maps.at(-1).features.some(f=>f.type==='area'))
  await open(p)
  await generate(p,'image')
  await btn(p,'用作新底图').click()
  await p.waitForSelector('.mapCanvas')
  await save(p)
  const image=replies.get('map').graph.maps.at(-1)
  assert.ok(image.hash)
  assert.equal(image.features.length,0)
  await open(p)
  await city(p,replies)
}

export async function checkMap(p,replies) {
  invalid()
  p.setDefaultTimeout(6000)
  p.on('pageerror',e=>console.error('UI',e.stack))
  try {
    await p.evaluate(key=>localStorage.removeItem(key),settingsKey)
    await manual(p,replies)
    console.log('PASS map edit, layers, relocation, scale and existing review')
    await base(p,replies)
    console.log('PASS imported raster, crop, explicit calibration, export')
    await scenarios(p,replies)
    console.log('PASS scoped simulation, editable drafts, rejection, images, city, tavern and person')
  } catch(e) {
    console.error('Screen',await p.innerText('#heading'),await p.innerText('#formError'),await p.innerText('#buttons'))
    await p.screenshot({path:'build/map-issue.png'})
    throw e
  }
}

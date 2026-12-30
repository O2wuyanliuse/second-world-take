// The RC1 archive is the fictional sample from the preserved portable distribution.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {drop} from './exchange.mjs'
const click=(p,name)=>p.locator('#dialog').getByRole('button',{name,exact:true}).click()

async function twoBanks(p){
  const png=await p.evaluate(()=>{
    const canvas=document.createElement('canvas')
    canvas.width=600;canvas.height=300
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#8ebc83';ctx.fillRect(0,0,600,300)
    ctx.fillStyle='#224075';ctx.fillRect(270,0,60,300)
    return canvas.toDataURL().split(',')[1]
  })
  await p.click('#map')
  await p.locator('#mapFile').setInputFiles({name:'两岸.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
  await p.waitForFunction(()=>document.querySelector('[aria-label="地图名称"]')?.value==='两岸.png')
  const canvas=p.locator('.mapCanvas')
  const size=await canvas.boundingBox()
  const at=(x,y)=>canvas.click({position:{x:size.width*x,y:size.height*y}})
  for(const [name,x,y] of [['西岸',.28,.44],['南码头',.35,.66],['东岸',.74,.41]]){
    await click(p,'点位')
    await at(x,y)
    await p.getByLabel('地物名称',{exact:true}).fill(name)
    await click(p,'完成地物')
  }
  await click(p,'规划路网')
  await at(.5,.55)
  await p.waitForSelector('.routePanel small:text("蓝色禁行")')
  await p.locator('.routePanel .roadOptions').first().locator('label').filter({hasText:'西岸'}).click()
  await p.locator('.routePanel .roadOptions').first().locator('label').filter({hasText:'东岸'}).click()
  await click(p,'预览路网')
  await p.waitForSelector('.roadResult:has-text("未能连接")')
  assert.equal(await p.locator('.roadResult input').count(),0)
  await p.locator('.routePanel .roadOptions').first().locator('label').filter({hasText:'东岸'}).click()
  await p.locator('.routePanel .roadOptions').first().locator('label').filter({hasText:'南码头'}).click()
  await click(p,'预览路网')
  await p.check('.roadResult .optCheck input')
  assert.equal(await p.locator('.routeChart').count(),0)
  await p.screenshot({path:'build/shore.png'})
  await click(p,'采用勾选路段')
  await click(p,'保存地图')
  await p.waitForSelector('#dialog',{state:'hidden'})
}

export async function compatibility(p,calls,replies){
  p.setDefaultTimeout(9000)
  const file=readFileSync('tests/v21-backup.b64','utf8').trim()
  assert.equal(JSON.parse(Buffer.from(file,'base64').subarray(32)).format,21)
  await drop(p,file,'#hero')
  await p.waitForSelector('.node')
  const w=replies.get('dropBackup')
  assert.equal(w.graph.studio.sheets.length,0)
  assert.equal(w.graph.claims.length,1)
  assert.equal(w.graph.maps[0].features.length,2)
  await twoBanks(p)
  assert.equal(replies.get('map').graph.maps.at(-1).features.length,4)
  await p.reload()
  await p.click('#resumeWorld')
  await p.waitForSelector('.node')
  assert.equal(replies.get('open').graph.maps.at(-1).features.at(-1).generated,'roads')
  assert.ok(!calls.some(op=>/assistant|dsh|geography|tool/i.test(op)))
  console.log('PASS U06/09 genuine RC1 .swt, image sea mask, no water connection, land path, no fake elevation, reopen')
}

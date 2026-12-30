// A reproducible world assembled from original fictional data, never a user library.
import {createRequire} from 'node:module'
import {createHash,randomUUID as uid} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {generate,initial,targets} from '../ui/worldSeed.js'
import {W,H} from '../ui/terrain.js'
import {network,rebuild} from '../ui/roadEngine.js'
import {drop} from './exchange.mjs'

const {PNG}=createRequire(import.meta.url)('pngjs')
const hash=b=>createHash('sha256').update(b).digest('hex')
const data=[
 ['白帆港',422,266,'山路尽头的海港。北隘封闭后，港外等候卸货的车队排到了钟楼。'],
 ['金原',478,154,'北部粮仓。秋收时节，马车从这里向南出发。'],
 ['镜湖驿',570,298,'山脊东侧的换马站。驿长总会为晚到的车队留一盏灯。'],
 ['青枝谷',654,362,'谷口的木筏沿河入海。']
]
const call=async(p,op,input)=>{
  const r=await p.evaluate(data=>window.request(data),{op,token:-789,...input})
  assert.ok(!r.error,r.error)
  return r.result
}
const click=(p,name)=>p.getByRole('button',{name,exact:true}).click()
const shot=(p,name)=>p.screenshot({path:'build/atlas-'+name+'.png'})

function terrain(nodes){
  const config={...initial,seed:'海风与山道',pattern:'single',sea:52,peaks:63}
  const op={config,layers:targets('all',[]),rect:null,locks:[]}
  const {pixels,features,recipe}=generate({op,prior:[],held:[]})
  const bytes=PNG.sync.write({width:W,height:H,data:Buffer.from(pixels)})
  const asset={hash:hash(bytes),content:bytes.toString('base64')}
  const places=data.map(([name,x,y,note],i)=>({name,type:'point',node:nodes[i].id,layer:'地点',id:uid(),
    points:[[x/W,y/H]],note}))
  const h=rebuild(recipe)
  const old=network(h,places.slice(0,2)).lines[0]
  const shore=network(h,[places[0],places[2],places[3]]).lines
  const roads=[{...old,name:'北隘直道',period:{start:300,end:400}},...shore]
  const map={name:'双湾驿路',id:uid(),layers:['地点','水系','道路'],features:[...places,
    ...features.map(f=>({...f,id:uid()})),...roads.map(f=>({...f,id:uid()}))],
    width:W,height:H,hash:asset.hash,recipe:JSON.stringify(recipe)}
  return {map,asset}
}

async function makeWorld(p){
  const nodes=data.map(([title,x,y,body])=>({id:uid(),kind:'地点',title,body}))
  const event=(title,y,body)=>({id:uid(),kind:'事件',title,body,details:{when:'世界历 '+y+' 年'}})
  nodes.push(event('商道开通',300,'北隘直道第一次开放。'),event('北隘封山',400,'粮车从金原经镜湖驿绕道进入白帆港。'))
  const placements=nodes.map((n,i)=>({nodeId:n.id,x:[-444,0,444,444,-444,0][i],y:[12,112,12,180,180,320][i]}))
  const links=[[1,0,'直运粮食',300,400],[1,2,'改道',400],[2,0,'转运',400],[5,2,'涉及',400]]
    .map(([a,b,label,start,end])=>({id:uid(),from:nodes[a].id,to:nodes[b].id,label,period:{start,end:end??null}}))
  const {map,asset}=terrain(nodes)
  const world=await call(p,'create',{graph:{name:'松岬半岛',nodes,placements,links}})
  const saved=await call(p,'map',{id:world.id,revision:world.revision,view:world.view,mapAction:'save',map,uploads:[{asset}]})
  const g=saved.graph
  const sheet=(kind,target,x,y)=>({id:uid(),canvas:'root',kind,target,x,y})
  g.studio.sheets=[sheet('atlas',map.id,0,-205),sheet('time',null,-444,387),sheet('card',nodes[2].id,444,387)]
  g.studio.eras=[{id:uid(),name:'北隘通商期',track:'交通史',fromId:nodes[4].id,toId:nodes[5].id,start:300,end:400,follow:true}]
  g.studio.major=[nodes[5].id]
  return call(p,'change',{id:world.id,revision:saved.revision,graph:g,view:{...world.view,zoom:.73,y:-52}})
}

export async function roads(p,calls,replies){
  p.setDefaultTimeout(18000)
  try{
    const w=await makeWorld(p)
    await p.reload()
    await p.click('.open')
    await p.waitForSelector('.worldSheet.atlasSheet')
    await p.setViewportSize({width:1500,height:960})
    await p.locator('.node b:text-is("金原")').click()
    await p.locator('.node b:text-is("镜湖驿")').click({modifiers:['Shift']})
    await p.click('#roadSelected')
    await p.waitForSelector('.routePanel .optCheck')
    assert.equal(await p.locator('.routePanel input:checked').count(),2)
    await click(p,'预览路网')
    await p.waitForSelector('.routeChart')
    await p.check('.roadResult .optCheck input')
    await p.getByLabel('通车年份').fill('400')
    await shot(p,'route')
    await click(p,'采用勾选路段')
    await click(p,'保存地图')
    await p.waitForSelector('#dialog',{state:'hidden'})
    const updated=replies.get('map')
    assert.equal(updated.graph.maps[0].features.length,w.graph.maps[0].features.length+1)
    const current=updated.graph.maps[0].features.at(-1)
    assert.equal(current.period.start,400)
    assert.equal(current.generated,'roads')
    const pack=await call(p,'testRejectionBackup',{id:w.id})
    const bytes=Buffer.from(pack,'base64')
    writeFileSync('build/松岬半岛.swt',bytes)
    writeFileSync('build/atlas-fiction.json',JSON.stringify({'松岬半岛.swt':hash(bytes)}))
    await p.waitForTimeout(2850)
    await shot(p,'canvas')
    await p.click('.timeSheet .sheetLine:text("封山")')
    assert.equal(await p.getByLabel('查看年份',{exact:true}).inputValue(),'400')
    await p.click('.atlasSheet button:text-is("打开地图")')
    await p.click('.mapSettings summary')
    const select=p.getByLabel('当前地物',{exact:true})
    await select.selectOption(current.id)
    await click(p,'路线剖面')
    await p.waitForSelector('.routeChart')
    await click(p,'关闭')
    await p.click('#undo')
    await p.waitForSelector('#redo:enabled')
    assert.equal(replies.get('undo').graph.maps[0].features.length,w.graph.maps[0].features.length)
    await drop(p,pack)
    await p.waitForSelector('.tab:nth-child(2)')
    assert.equal(replies.get('dropBackup').graph.studio.sheets.length,3)
    assert.deepEqual(replies.get('dropBackup').graph.maps,updated.graph.maps)
    assert.ok(!calls.some(op=>/assistant|dsh|geography|tool/i.test(op)))
    console.log('PASS U06 linked canvas sheets, years, route, adoption, profile, undo, isolated backup restore')
  }catch(e){
    await shot(p,'failure')
    console.error((await p.innerText('body')).slice(-390))
    throw e
  }
}

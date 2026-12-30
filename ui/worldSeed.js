// A versioned recipe stores deterministic terrain operations. The frozen PNG and
// editable features can still be read offline without replaying any generator code.
import { W,H,setFrame,validFrame,fields, surface, paintTerrain } from './terrain.js'
import { populate } from './settlement.js'

export const names={land:'海岸',ridge:'山脉',rain:'气候',rivers:'水系'}
export const natural=['land','ridge','rain']
export const initial={seed:'852741',pattern:'world',sea:62,peaks:58,rain:53,towns:0,states:0}
export const limits={sea:[38,80],peaks:[5,95],rain:[5,95],towns:[0,0],states:[0,0]}
export const patterns={world:'多陆世界',split:'双陆相望',single:'中央大陆',isles:'群岛海域'}

export function targets(key,held) {
  const deps={all:Object.keys(names),land:Object.keys(names),ridge:['ridge','rivers'],
    rivers:['rivers']}
  return (deps[key]||[key]).filter(x=>!held.includes(x))
}

function validConfig(c) {
  return c&&validFrame(c)&&typeof c.seed==='string'&&c.seed.trim()&&c.seed.length<=48&&Object.hasOwn(patterns,c.pattern)&&
    Object.entries(limits).every(([k,[lo,hi]])=>Number.isInteger(c[k])&&c[k]>=lo&&c[k]<=hi)
}
const region=b=>Array.isArray(b)&&b.length===4&&b.every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&b[2]>b[0]&&b[3]>b[1]
const regions=l=>Array.isArray(l)&&l.length<=12&&l.every(region)
const groups=l=>Array.isArray(l)&&l.length<=7&&l.every(x=>Object.hasOwn(names,x))
export function sameGrid(a,b){
  return (a.width??960)===(b.width??960)&&(a.height??480)===(b.height??480)&&
    (a.scale??'classic')===(b.scale??'classic')
}
export function check(recipe) {
  if(!recipe||recipe.v!==1||!validConfig(recipe.config)||!groups(recipe.held)||!regions(recipe.locks)||
    !Array.isArray(recipe.steps)||!recipe.steps.length||recipe.steps.length>48||
    !recipe.steps.every(s=>validConfig(s.config)&&sameGrid(s.config,recipe.config)&&groups(s.layers)&&regions(s.locks)&&(!s.rect||region(s.rect)))||
    !natural.every(key=>recipe.steps.some(s=>s.layers.includes(key)&&!s.rect&&!s.locks.length)))
    throw Error('本版生成参数不可复用。仍可查看原图、编辑和导出。')
}

export function plan(before,op,held) {
  let steps=before?.steps||[]
  const raster=op.layers.filter(k=>natural.includes(k))
  if(raster.length) {
    if(!op.rect&&!op.locks.length) {
      steps=steps.map(step=>({...step,layers:step.layers.filter(k=>!raster.includes(k))})).filter(s=>s.layers.length)
    }
    steps=[...steps,{...op,layers:raster}]
  }
  if(steps.length>48) throw Error('局部地形操作已达 48 步。可先保存，再解除框选做整层重掷。')
  const sources={...before?.sources}
  for(const k of op.layers) sources[k]=op.config.seed
  const recipe={v:1,steps,config:op.config,sources,held,locks:op.locks}
  check(recipe)
  return recipe
}

let cached=null,stamp=''
export function generate({before,op,held,prior}) {
  if(before) check(before)
  setFrame(op.config)
  const recipe=plan(before,op,held)
  let terrain={}
  if(before&&stamp===JSON.stringify(before.steps)) terrain=cached
  else if(before) for(const step of before.steps) terrain=fields(terrain,step)
  terrain=fields(terrain,op)
  const height=surface(terrain)
  const result=populate(height,prior,op)
  const pixels=op.layers.some(k=>natural.includes(k))?paintTerrain(terrain,height,op.config):null
  cached=terrain
  stamp=JSON.stringify(recipe.steps)
  return {...result,recipe,pixels,width:W,height:H}
}

if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope) {
  self.onmessage=e=>{
    try {
      const result=generate(e.data)
      self.postMessage(result,result.pixels?[result.pixels.buffer]:[])
    } catch(error) {self.postMessage({error:error.message})}
  }
}

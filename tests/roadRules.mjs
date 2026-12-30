import {network,safeSegment,rebuild,profile} from '../ui/roadEngine.js'
import {initial,plan,targets} from '../ui/worldSeed.js'
import {W,H} from '../ui/terrain.js'
import assert from 'node:assert/strict'

const config={...initial,seed:'海风与山道',pattern:'single',sea:52,peaks:63}
const h=rebuild(plan(null,{config,layers:targets('all',[]),rect:null,locks:[]},[]))
const points=[[114,150],[226,202],[302,106],[422,266],[478,154],[606,94],[570,298],[654,362],[758,270],[806,382]]
const stops=points.map(([x,y],i)=>({name:'地点'+i,points:[[x/W,y/H]]}))
const pairs=[[0,1],[1,2],[1,3],[2,4],[3,4],[4,5],[3,6],[6,7],[7,9],[8,9],[5,8],[6,8],[4,6],[2,5],[5,6]]
for(const [a,b] of pairs){
  const {lines}=network(h,[stops[a],stops[b]])
  assert.equal(lines.length,1)
  const route=lines[0].points
  assert.deepEqual(route[0],stops[a].points[0])
  assert.deepEqual(route.at(-1),stops[b].points[0])
  assert.ok(profile(h,route).every(([,v])=>v>0))
  assert.ok(route.every((p,i)=>i===0||safeSegment(h,route[i-1],p)))
}
const split=new Float32Array(W*H).fill(.06)
for(let i=0;i<H;i++)split[i*W+190]=-1
assert.equal(network(split,stops.slice(0,2)).lines.length,0)
assert.equal(network(h,stops,'tree').lines.length,9)
assert.throws(()=>network(h,[]))
assert.throws(()=>network(h,[{...stops[0],period:{end:40}},{...stops[1],period:{start:40}}]))
console.log('PASS U06 15 shoreline routes, endpoint accuracy, disconnected mask, 10-city tree and periods')

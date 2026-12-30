import assert from 'node:assert/strict'
import {initial,targets,generate,check} from '../ui/worldSeed.js'
import {validFrame} from '../ui/terrain.js'
import {rebuild,network} from '../ui/roadEngine.js'

const op=config=>({config,layers:targets('all',[]),rect:null,locks:[]})
const build=config=>generate({op:op({...initial,...config}),prior:[],held:[]})
const config={width:800,height:600,scale:'planet'}
const a=build(config)
assert.ok(a.pixels.length===800*600*4)
const h=rebuild(a.recipe)
const coverage=h.reduce((sum,z)=>sum+(z<=0?1:0),0)/h.length
assert.ok(Math.abs(coverage-initial.sea/100)<.008)
const region=build({...config,scale:'region'})
assert.ok(!Buffer.from(a.pixels).equals(Buffer.from(region.pixels)))
const other=build({width:512,height:768,scale:'continent'})
assert.equal(other.width,512)
assert.equal(other.height,768)
const again=build(config)
assert.ok(Buffer.from(a.pixels).equals(Buffer.from(again.pixels)))
assert.ok(JSON.stringify(a.features)===JSON.stringify(again.features))
const incompatible=structuredClone(again.recipe)
incompatible.steps[0].config={...incompatible.steps[0].config,width:400}
assert.throws(()=>check(incompatible))
for(const [width,height] of [[0,900],[500,2000],[2048,2048],[900.1,600],[800,-4],[900,9000]])assert.ok(!validFrame({width,height}))
const land=new Float32Array(800*600).fill(.1)
const stops=[[.12,.6],[.82,.2],[.66,.46]].map((points,i)=>({name:String(i),points:[points]}))
assert.equal(network(land,stops,'tree').lines.length,2)
console.log('PASS rectangular and portrait grids, repeatability across frames, ocean coverage '+(coverage*100).toFixed(2)+'%, mixed recipe rejection and road alignment')

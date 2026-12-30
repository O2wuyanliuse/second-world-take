import assert from 'node:assert/strict'
import {parseYear,eventYear,indexTime,slice,neighbors,periodOf,updateLink} from '../ui/timeModel.js'
import {readFileSync} from 'node:fs'
const fixture=JSON.parse(readFileSync('tests/harbor.json','utf8'))
const g={nodes:fixture.nodes.map(n=>({...n,title:n.name})),links:fixture.relations.map(l=>({...l,label:l.type,period:{start:l.start,end:l.end}})),
  maps:[{features:fixture.positions.map(p=>({...p,period:{start:p.start,end:p.end}}))}]}
g.nodes.push(...fixture.events.map((e,i)=>({id:'e'+i,title:e.name,kind:'事件',details:{when:'世界历 '+e.year+' 年'}})))
const index=indexTime(g)
for(const e of fixture.expect) {
  const r=slice(g,index,e.year)
  assert.equal(r.features[0]?.bank??null,e.bank)
  assert.equal(r.links[0]?.from??null,e.governor)
  assert.equal(r.events.length,fixture.events.filter(item=>item.year===e.year).length)
}
assert.deepEqual(index.years,[100,300,400,600])
assert.equal(parseYear('-1'),-1)
assert.equal(parseYear('0'),0)
for (const v of ['1.4','1e4','2147483648','-2147483649']) assert.throws(()=>parseYear(v))
assert.equal(eventYear({kind:'事件',details:{when:'潮历三年'}}),null)
assert.throws(()=>periodOf('','20'))
assert.throws(()=>periodOf('12','12'))
g.links.push({id:'unrelated',label:'贸易',from:'sea',to:'port',period:{start:400,end:600}})
assert.equal(neighbors(g,g.links[1]).length,1)
updateLink(g,'r2','governs',periodOf('405','600'),'r1')
assert.equal(g.links[0].period.end,405)
assert.equal(g.links[2].period.start,400)
assert.equal(slice(g,index,404).links[0].from,'north')
assert.equal(slice(g,index,405).links[0].from,'sea')
console.log('PASS dates, eight harbor slices, unknown dates, adjacent boundaries, unrelated trade retained')

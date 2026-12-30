import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildIndex, search, annotations, suggestions, matchRanges } from '../ui/similarity.js'
const [a,b]=JSON.parse(readFileSync('tests/t16.json'))
const refs=['a','b','c'].map(id=>({id,key:id,edition:id}))
const blocks=(...texts)=>texts.map(text=>({text}))
const assets=new Map([['a',blocks('风停',a.text+'又见鹤纹灯。','潮落')],['b',blocks(b.text,'新造词落星阀，简禾守夜。')]])
const index=buildIndex(refs,assets)
const anchor={source:'a',block:1,start:0,excerpt:a.text}
const opts={scope:{},exclude:'',near:true,terms:['鹤纹灯'],relations:true}
const g={nodes:[],claims:[],links:[]}
const run=(data={},idx=index)=>search(idx,anchor,annotations(g,anchor),{...opts,...data})
assert.equal(index.skipped,1)
assert.deepEqual(run().map(x=>x.row.text),[assets.get('a')[1].text,'风停','潮落'])
assert.deepEqual(matchRanges(run()[0].row.text,['鹤纹灯'],anchor),[[11,14]])
for (const term of ['简禾','落星阀','阀，简']) assert.equal(run({near:false,terms:[term]}).length,1)
assert.equal(run({near:false,terms:['守']}).length,2)
assert.equal(run({near:false,terms:[a.text]}).length,0)
for (const [id,t] of [['a',a],['b',b]]) {
  g.nodes.push({id,title:t.actor,details:{aliases:id==='a'?'夜鸟':''}})
  g.claims.push({id,node:id,text:t.text,evidence:[{source:id,block:id==='a'?1:0,start:0,excerpt:t.text}],layer:{actor:t.actor}})
  g.nodes.push({id:id+'2',title:t.where})
  g.links.push({id,from:id,to:id+'2',label:'代守'})
}
assert.ok(suggestions(g,'夜鸟在何处').includes('简禾'))
const only={near:false,terms:[]}
assert.match(run(only)[0].reasons.join(''),/同向关系 · 代守/)
assert.equal(run({...only,relations:false}).length,0)
assert.equal(run({...only,exclude:'烽火'}).length,0)
assert.equal(run({...only,scope:{edition:'a'}}).length,0)
Object.assign(g.links[1],{from:'b2',to:'b'})
assert.match(run(only)[0].reasons.join(''),/反向关系/)
g.nodes[0].details.keywords=g.nodes[2].details.keywords='互助'
const before=JSON.stringify(g)
assert.match(run(only,buildIndex(refs,assets))[0].reasons.join(''),/共同主题/)
assert.equal(JSON.stringify(g),before)
const bulk=Array.from({length:50000},(_,i)=>({text:i===49999?'潮台甲':'夜雨落下'}))
assert.equal(run({...only,terms:['潮台甲']},buildIndex([refs[0]],new Map([['a',bulk]])))[0].row.block,49999)
console.log('PASS T16 literal, nearby, aliases, short quotes, directed edges, filters, topics, rebuild, 50k blocks')

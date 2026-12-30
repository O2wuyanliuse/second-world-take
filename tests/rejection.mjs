import assert from 'node:assert/strict'
import {rejectionImpacts,rejectionView,impacts as direct,missingInputs,inputKind} from '../ui/branches.js'

const node = id => ({id,title:id.toUpperCase(),kind:'设定',body:id,traits:'',details:{},images:[]})
const input = (id,role='前提',pinned=false) => ({role,pinned,node:node(id)})
const record = (id,inputs,status='临时',mode='依赖',action='继续推演') => ({
  id:'record-'+id,target:id,inputs,note:'',intent:'共同推演',label:action,revision:1,
  branch:{batch:'batch-'+id,family:'family-'+id,previous:'',action,conditions:'当前结果',author:'手写',
    versions:[{content:node(id),revision:1,action,status,mode,basis:'',open:'',note:''}]}
})

function fixture() {
  const ids = ['root','a','b','c','d','e','f','g','h','i','x']
  const records = [
    record('a',[input('root')],'已否决'),
    record('b',[input('a')],'已采纳'),
    record('c',[input('a','灵感')]),
    record('d',[input('b')],'已采纳'),
    record('e',[input('b')],'已采纳','独立保留'),
    record('f',[input('root')]),
    record('g',[input('b'),input('x')]),
    record('h',[input('b'),input('i')]),
    record('i',[input('h')])
  ]
  return {name:'T20 传播规则',nodes:ids.map(node),links:[],records,placements:[]}
}

const impacts = rejectionImpacts(fixture(),'a')
const byId = new Map(impacts.map(item => [item.id,item]))
assert.equal(byId.get('b').state,'失效')
assert.equal(byId.get('d').state,'失效')
assert.equal(byId.get('g').state,'待核')
assert.equal(byId.get('e').state,'独立保留')
assert.equal(byId.get('e').independent,true)
assert.equal(byId.get('c').state,'参考')
assert.equal(byId.get('c').soft,true)
assert.equal(byId.get('h').cycle,true)
assert.equal(byId.get('i').state,'失效')
assert.equal(byId.has('f'),false)
assert.equal(new Set(impacts.map(item => item.id)).size,impacts.length)

const restored = fixture()
restored.records[0].branch.versions[0].status = '临时'
assert.deepEqual(rejectionImpacts(restored,'a'),[])

const mixed = fixture()
mixed.records.push(record('p',[input('a','限制',true)]),record('q',[input('b','反例')]),
  record('j',[input('g')]),record('k',[input('b'),input('d')]),
  record('l',[{edge:{from:'a',to:'x',id:'route'},role:'前提'}]))
mixed.nodes.push(...['p','q','j','k','l'].map(node))
const original = structuredClone(mixed)
for (const records of [mixed.records,[...mixed.records].reverse()]) {
  const view = rejectionView({...mixed,records})
  assert.equal(view.get('p').state,'参考')
  assert.equal(view.get('q').state,'参考')
  assert.equal(view.get('j').state,'待核')
  assert.equal(view.get('k').cycle,false)
  assert.equal(view.get('k').state,'失效')
  assert.equal(view.get('h').state,'失效')
  assert.equal(view.get('l').state,'待核')
  assert.equal(view.get('g').inputs.size,1)
  assert.deepEqual(view.get('g').path,['a','b','g'])
}
assert.deepEqual(mixed,original)
mixed.records.push(record('x',[input('root')],'已否决'))
assert.equal(rejectionView(mixed).get('g').state,'失效')
assert.equal(rejectionView(mixed).get('j').state,'失效')
mixed.records[0].inputs = [input('d')]
assert.equal(rejectionView(mixed).has('a'),false)
assert.equal(rejectionView(mixed).get('d').cycle,true)

const ordinary = fixture()
ordinary.records.push({target:'x',inputs:[input('a')],intent:'自己写'})
assert.equal(direct(ordinary,'a').find(i => i.id === 'x').kind,'普通记录')
assert.equal(direct(ordinary,'a').find(i => i.id === 'x').soft,true)
assert.equal(rejectionView(ordinary).has('x'),false)
const relation = {role:'限制',edge:{id:'ab',from:'a',to:'b'}}
ordinary.records.push({target:'root',inputs:[relation],intent:'探索关联'})
assert.ok(missingInputs(ordinary).has(relation))
ordinary.links.push(relation.edge)
assert.equal(missingInputs(ordinary).size,0)
for (const intent of ['自己写','建立关系','留未知','探索关联','质疑关联','共同推演']) {
  for (const role of ['主对象','前提','限制','灵感','反例']) {
    const g = fixture()
    const plain = {target:'x',intent,inputs:[input('a',role),relation]}
    const additional = {target:'b',intent,inputs:[input('root',role)]}
    const downstream = record('f',[input('x')])
    g.records = [...g.records.filter(r=>r.target!=='f'),plain,additional,downstream]
    for (const record of [plain,additional]) for (const i of record.inputs)
      assert.equal(inputKind(record,i),'普通记录')
    for (const records of [g.records,[...g.records].reverse()]) {
      const view = rejectionView({...g,records})
      assert.equal(view.has('x'),false)
      assert.equal(view.has('f'),false)
      assert.equal(view.get('b').state,'失效')
      assert.equal(view.get('g').state,'待核')
      assert.equal(view.get('b').inputs.size,1)
      assert.equal(rejectionImpacts({...g,records},'a',true).some(i=>i.id==='x'),false)
    }
  }
}
console.log('PASS T20 propagation, references, 6 ordinary intents x 5 roles, mixed targets, independent retention and cycle guard')

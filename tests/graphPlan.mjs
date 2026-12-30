import assert from 'node:assert/strict'
import { planGraph, writePlan, anchorId } from '../ui/graphPlan.js'
import { standardSize } from '../ui/canvasGeometry.js'
import { layoutFor } from '../ui/local.js'

const origin = {x:0,y:0}
const key = 'fiction/TXT/utf-8'
const evidence = (block,type = 'direct') => ({
  anchor:{source:'book',key,block,start:3,excerpt:'砚舟加入海图局。'},type,reason:'行文动词'
})
const row = (id,title,kind,attach = '') => ({id,title,kind,attach,text:title+'的设定',evidence:[evidence(0)]})
const a = row('a','砚舟','人物')
const b = row('b','海图局','组织')
const edge = {id:'e',from:'a',to:'b',label:'加入',evidence:[evidence(0)]}

function world() {
  return {
    view:{canvasId:'root'},
    graph:{sources:[{id:'book',key}],nodes:[],links:[],claims:[],placements:[],studio:{sheets:[]}}
  }
}

function append(canvasId = 'root') {
  return (graph,node,point) => {
    graph.nodes.push(node)
    graph.placements.push({nodeId:node.id,canvasId,...point})
    if (canvasId !== 'root') graph.placements.push({nodeId:node.id,canvasId:'root',x:500,y:0})
  }
}

function verifyReuse() {
  const w = world()
  const g = w.graph
  const input = [{...a,evidence:[evidence(0),evidence(0)]},b]
  const preview = planGraph(w,input,[edge],origin)
  assert.deepEqual(g,world().graph)
  assert.equal(preview.nodes[0].evidence.length,1)
  assert.equal(input[0].evidence.length,2)
  assert.deepEqual(preview.stats,{newNodes:2,attached:0,newLinks:1,existingLinks:0,
    newClaims:3,skippedClaims:0,addedEvidence:0})
  assert.equal(writePlan(g,preview,append()),true)
  const [person,team] = g.nodes
  assert.deepEqual(g.links.map(l => [l.from,l.label,l.to]),[[person.id,'加入',team.id]])
  const link = g.claims.at(-1)
  assert.equal(link.node,person.id)
  assert.ok(link.layer.batch.includes(g.links[0].id))
  for (const c of g.claims) {
    assert.equal(c.layer.review,true)
    assert.equal(c.layer.truth,'未知')
    assert.equal(c.evidence.length,1)
    assert.equal(c.evidence[0].direction,'相关')
    assert.equal(anchorId(c.evidence[0]),anchorId(evidence(0).anchor))
    assert.ok(!c.sharedWith?.length)
  }
  person.body = '世界中的原稿'
  const attached = [{...a,attach:person.id},{...b,attach:team.id}]
  const baseline = structuredClone(g)
  const repeat = planGraph(w,attached,[edge],origin)
  assert.equal(repeat.changed,false)
  assert.equal(repeat.stats.skippedClaims,3)
  assert.equal(repeat.stats.existingLinks,1)
  assert.equal(writePlan(g,repeat,append()),false)
  assert.deepEqual(g,baseline)
  const add = planGraph(w,[{...attached[0],evidence:[evidence(1)]},attached[1]],
    [{...edge,evidence:[evidence(2)]}],origin)
  assert.equal(add.stats.addedEvidence,2)
  writePlan(g,add,append())
  assert.equal(g.nodes[0].body,'世界中的原稿')
  assert.equal(g.claims.length,3)
  assert.deepEqual(g.claims.map(c => c.evidence.length),[2,1,2])
  assert.equal(g.links.length,1)
  assert.equal(link.evidence.length,1)
  g.links[0].period = {start:14,end:98}
  assert.throws(() => planGraph(w,attached,[edge],origin), /时间范围/)
  const reverse = planGraph(w,attached,[{...edge,from:'b',to:'a'}],origin)
  assert.equal(reverse.stats.newLinks,1)
  writePlan(g,reverse,append())
  assert.equal(g.links.length,2)
}

function rejectUnsafe() {
  const w = world()
  const wrong = (rows,edges,pattern) => assert.throws(() => planGraph(w,rows,edges,origin), pattern)
  wrong([a,a],[],/重复/)
  wrong([a,{...a,id:'x'}],[],/重名/)
  wrong([a], [edge], /不同/)
  wrong([a], [{...edge,to:'a'}], /不同/)
  wrong([a,b], [edge,{...edge,id:'x'}], /重复/)
  wrong([a,b], [{...edge,evidence:[evidence(0,'negative')]}], /直接出处/)
  wrong([a,b], [{...edge,evidence:[evidence(0,'rumor')]}], /直接出处/)
  wrong([{...a,evidence:[]}],[],/出处/)
  wrong([{...a,text:'字'.repeat(1001)}],[],/说法/)
  wrong([{...a,evidence:[evidence(-1)]}],[],/位置无效/)
  wrong([{...a,attach:'missing'}],[],/非固定/)
  const plan = planGraph(w,[a,b],[edge],origin)
  assert.throws(() => writePlan(w.graph,plan,(g,n,p) => {
    if (g.nodes.length) throw Error('模拟第二个对象失败')
    append()(g,n,p)
  }),/第二个对象/)
  assert.deepEqual(w,world())
  w.graph.studio.sheets.push({canvas:'root',kind:'atlas',...origin})
  assert.throws(() => writePlan(w.graph,plan,append()),/画布已变化/)
  assert.equal(w.graph.nodes.length,0)
  w.graph.studio.sheets = []
  w.graph.sources[0].key = 'changed'
  assert.throws(() => writePlan(w.graph,plan,append()),/版本/)
  assert.equal(w.graph.nodes.length,0)
}

function verifyLocal() {
  const w = world()
  const g = w.graph
  append()(g,{id:'owner',title:'灯塔',kind:'地点'},origin)
  append()(g,{id:'visitor',title:'据点',kind:'地点',images:['image']},{x:400,y:0})
  g.links.push({id:'old',from:'owner',to:'visitor',label:'相关'})
  g.studio.sheets.push({kind:'atlas',canvas:'owner',x:-332,y:0},{kind:'time',canvas:'root',x:0,y:200})
  w.view.canvasId = 'owner'
  const existing = row('keep','灯塔','地点','owner')
  const next = {...edge,id:'other',from:'keep',to:'a',label:'雇用'}
  const plan = planGraph(w,[existing,a,b],[edge,next],origin)
  const before = structuredClone(g.placements)
  assert.deepEqual([plan.nodes[0].x,plan.nodes[0].y],[0,0])
  assert.equal(writePlan(g,plan,append('owner')),true)
  assert.deepEqual(g.placements.slice(0,2),before)
  for (const canvasId of ['root','owner']) {
    const all = layoutFor(g,canvasId)
    assert.equal(all.length,4)
    for (const n of all.filter(item => !['owner','visitor'].includes(item.id))) {
      for (const p of all.filter(item => n.id !== item.id)) {
        const wide = p.id === 'visitor'
        assert.ok(Math.abs(n.x-p.x) > (wide ? 328 : 216) || Math.abs(n.y-p.y) > (wide ? 291 : 116))
      }
      const sheet = g.studio.sheets.find(s => s.canvas === canvasId)
      assert.ok(Math.abs(n.x-sheet.x) > 316 || Math.abs(n.y-sheet.y) > 191)
    }
  }
  const visitor = row('existing','据点','地点','visitor')
  g.placements.push({canvasId:'owner',nodeId:'visitor',x:400,y:0,pinned:g.nodes[1]})
  assert.throws(() => planGraph(w,[visitor],[],origin),/固定/)
  g.placements.at(-1).pinned = null
  g.placements.at(-1).hidden = true
  assert.throws(() => planGraph(w,[visitor],[],origin),/可见/)
}

function verifyLayout() {
  const w = world()
  const rows = Array.from({length:100},(_,i) => row('n'+i,'地点'+i,'地点'))
  const links = rows.slice(1).map((r,i) => ({...edge,id:'e'+i,from:rows[i].id,to:r.id}))
  const plan = planGraph(w,rows,links,origin)
  assert.deepEqual(planGraph(w,rows,links,origin), plan)
  assert.throws(() => planGraph(w,[...rows,a],links,origin), /100/)
  for (const n of plan.nodes) {
    for (const other of plan.nodes) {
      if (n === other) continue
      assert.ok(Math.abs(n.x-other.x)>standardSize.w || Math.abs(n.y-other.y)>standardSize.h)
    }
  }
}

verifyReuse()
rejectUnsafe()
verifyLocal()
verifyLayout()

function verifyAuthoredText() {
  const w = world()
  writePlan(w.graph,planGraph(w,[a],[],origin),append())
  const change = {...a,edited:true,text:'任职于灯塔',attach:w.graph.nodes[0].id}
  const next = planGraph(w,[change,b],[],origin)
  assert.equal(next.stats.newClaims,2)
  writePlan(w.graph,next,append())
  assert.ok(w.graph.claims.some(c => c.text === change.text))
  assert.equal(planGraph(w,[change],[],origin).changed,false)
}
verifyAuthoredText()
console.log('PASS cross-check layout, local/root, pinned and hidden references, directional links, precise anchors, reimport and failed write rollback')

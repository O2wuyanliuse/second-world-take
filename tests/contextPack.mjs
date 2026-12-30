import assert from 'node:assert/strict'
import { sample } from './directory.mjs'
import { buildContextPack } from '../ui/contextPack.js'
import { derivationView } from '../ui/claimNodes.js'
import { parseProposals, reviewProposal, relatedIds, attachDiscussion } from '../ui/discussion.js'

const graph = sample()
const id = i => graph.nodes[i].id
const view = { canvasId:'root', draft:'私有草稿' }
const world = { graph, id:'world-1', revision:7, view, discussions:['私有讨论'] }
graph.nodes[4].traits = '眼镜'
graph.nodes[4].details = { identity:'绘图师', rule:'私有旧字段', 来源:'私有注释' }
graph.nodes[4].images = [{ data:'私有图片' }]
graph.links[0].period = { start:400, end:420 }
graph.sources = [{ path:'C:\\私有文件夹\\潮汐.txt', key:'版本一', text:'私有原文' }]
graph.nodes[2].body += '\nhttps://example.invalid/\nC:\\私有路径\n' + '\x60'.repeat(3)
const build = (scope, opts) => buildContextPack(world,scope,opts)
assert.equal((await build()).payload.nodes.length,0)
await assert.rejects(build('bad'))
view.selected = 'group:' + graph.placements[0].groupId
assert.deepEqual((await build()).payload.scope.nodeIds,[id(0),id(7)])
view.selected = id(2)
assert.deepEqual((await build()).payload.scope.nodeIds,[id(2)])
const pack = await build('nearby')
const { payload:p } = pack
assert.equal(p.nodes.length,6)
assert.equal(p.links.length,5)
assert.equal(p.nodes.filter(n => n.title === '雾灯塔').length,2)
assert.equal(p.nodes.find(n => n.id === id(4)).details.identity,'绘图师')
assert.match(pack.markdown,/世界历 400 年起/)
assert.match(pack.json,/https:/)
assert.deepEqual(JSON.parse(pack.json),p)
for (const s of [pack.markdown, pack.clipboard]) {
  assert.ok(s.includes(pack.json))
  assert.doesNotMatch(s,/私有|潮汐\.txt/)
}
const hash = p.snapshot.hash
assert.equal((await build('nearby')).payload.snapshot.hash, hash)
assert.notEqual((await build('nearby',{question:'问题'})).payload.snapshot.hash,hash)
const all = await build('world',{catalog:true})
assert.equal(all.payload.nodes.length,12)
assert.equal(all.payload.sources[0].file,'潮汐.txt')
assert.doesNotMatch(all.markdown,/私有/)
assert.equal((await build('world')).payload.sources.length,0)
const mark = '<<<SWT-ROUNDTRIP>>>'
const raw = [mark,'标题：灯色','内容：核查','目标节点：'+id(0),'上下文指纹：'+hash,mark].join('\n')
const proposal = parseProposals(raw,'m').proposals[0]
const review = fields => reviewProposal({...proposal,...fields},pack,world)
assert.match(review({}).note,/已核对/)
assert.ok(review({target:id(8)}).error)
assert.ok(review({hash:'XYZ'}).error)
assert.ok(review({hash:''}).error)
assert.ok(review({relation:id(2)+' → 管辖 → '+id(0)}).error)
assert.ok(review({relation:id(0)+' → 相望 → '+id(1)}).link)
assert.ok(review({relation:id(0)+' → 相望 → '}).error)
assert.ok(parseProposals(raw.replace('标题：','目标节点：x\n标题：')).proposals[0].malformed)
const cited = { ...proposal, related:id(1)+'，'+id(2), basis:id(1)+' 和 '+id(2) }
assert.deepEqual(relatedIds(cited),[id(0),id(1),id(2)])
assert.ok(review({related:id(10)}).error)
assert.ok(review({related:'unknown'}).error)
assert.deepEqual(relatedIds({...cited,hash:''}),[])
const card = {id:'proposal', title:'区分方式', body:'建议'.repeat(700), details:{}}
const state = {nodes:[...graph.nodes,card],claims:[]}
attachDiscussion(state,card,relatedIds(cited),cited,'new','T18-demo')
assert.ok(state.claims[0].text.length <= 1000)
assert.equal(card.body.length,1400)
const items = new Map(state.nodes.map(n=>[n.id,n]))
const allLines = () => derivationView(items,state.claims,state.nodes).lines
assert.equal(allLines().length,3)
assert.ok(allLines().every(l => l.from === card.id || l.to === card.id))
items.delete(card.id)
assert.equal(allLines().length,0)
state.claims.push({id:'ordinary',node:id(0),sharedWith:[id(1)]})
assert.equal(allLines()[0].derivations.length,1)
assert.throws(() => attachDiscussion(state,card,[id(0),id(0)],cited,'bad','T18-demo'))
console.log('PASS T18.2 verified references, hub-only lines, missing hub and independent derivation counts')
world.revision++
assert.ok(review({}).error)
assert.notEqual((await build('nearby')).payload.snapshot.hash,hash)
view.canvasId = id(2)
const local = await build('canvas')
assert.match(local.json,/旧塔记录/)
assert.doesNotMatch(local.json,/冬夜燃/)
assert.ok(reviewProposal({hash:local.payload.snapshot.hash,relation:id(0)+' → 相望 → '+id(1)},local,world).error)
view.canvasId = id(3)
assert.ok(!(await build('canvas')).names.has(id(1)))
console.log('PASS T18.1 scoped snapshot, privacy, pinned data, stable IDs, same-name nodes and reply checks')

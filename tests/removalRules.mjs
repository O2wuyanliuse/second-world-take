// Separate node and link restoration across edits, without the browser or an undo cursor.
import assert from 'node:assert/strict'
import { lifetime, recycle, restoreNode, restoreEdge, removalScope } from '../ui/removal.js'
import { claimNodes } from '../ui/claimNodes.js'
import { missingInputs, rejectionView } from '../ui/branches.js'

assert.deepEqual(lifetime('','0'),{start:null,end:0})
assert.deepEqual(lifetime('-400','-1'),{start:-400,end:-1})
for (const value of ['','1.5','2147483648','abc','1e3']) assert.throws(() => lifetime('',value))
assert.throws(() => lifetime('400','399'))

const [a,b,c] = ['a','b','c'].map(id => ({id,title:id,life:null}))
const first = {id:'ab',from:'a',to:'b'}, second = {id:'bc',from:'b',to:'c'}
const ref = {node:a,role:'前提'}
const g = {
  nodes:[a,b,c],links:[first,second],
  records:[{target:'a',inputs:[{node:c}],branch:{versions:[{status:'已否决'}]}},
    {target:'b',inputs:[ref],branch:{versions:[{status:'已采纳'}]}}],
  placements:[a,b,c].map(n => ({canvasId:'root',nodeId:n.id,groupId:n===c ? null : 'grp',collapsed:n!==c})),
  claims:[{id:'claim',node:'a',sharedWith:['c'],text:'原文'}],candidates:[{refs:['n:a']}],
  bin:{nodes:[],placements:[],links:[],separate:[],groups:[],records:[],claims:[]}
}
g.placements.push({canvasId:'a',nodeId:'b',pinned:{...b,title:'旧版'}})
const impact = removalScope(g,new Set(['a']),new Set())
assert.deepEqual(impact.targets,[b])
assert.equal(impact.candidates.length,1)
assert.equal(impact.shared.length,1)
assert.equal(rejectionView(g).get('b').state,'失效')
recycle(g,new Set(),new Set(['bc']))
recycle(g,new Set(['a']),new Set())
assert.ok(missingInputs(g).has(ref))
assert.equal(rejectionView(g).size,0)
assert.deepEqual(claimNodes(g.claims[0]),['c'])
g.claims[0].text = '之后的修订'
recycle(g,new Set(['b']),new Set())
assert.throws(() => restoreEdge(g,'bc'))
restoreNode(g,'b')
assert.equal(g.links.length,0)
assert.ok(missingInputs(g).has(ref))
restoreNode(g,'a')
assert.deepEqual(g.links,[first])
assert.equal(g.claims[0].text,'之后的修订')
assert.deepEqual(new Set(claimNodes(g.claims[0])),new Set(['a','c']))
assert.equal(missingInputs(g).size,0)
assert.equal(rejectionView(g).get('b').state,'失效')
assert.equal(g.placements.filter(p => p.groupId === 'grp' && p.collapsed).length,2)
assert.equal(g.placements.find(p => p.canvasId==='a').pinned.title,'旧版')
restoreEdge(g,'bc')
assert.deepEqual(g.links,[first,second])
assert.ok(Object.values(g.bin).every(entries => !entries.length))
console.log('PASS T21 undated start, separate links, delayed endpoints, pin, group, shared edits and rejection restoration')

// Candidate grouping is a reading aid. Check anchors and negative examples before any UI action.
import assert from 'node:assert/strict'
import { crossCheck, limits } from '../ui/crossCheck.js'

function document(id,...lines) {
  return {
    ref:{id,key:'version-'+id,path:id+'.txt'},
    blocks:lines.map((line,i) => typeof line === 'string' ? {text:line,kind:'正文',at:'行 '+(i+1)} : line)
  }
}
const story = text => crossCheck([document('正文',text)],{})
const edges = result => result.links.map(link => {
  const node = id => result.nodes.find(n => n.id === id).title
  return [node(link.from),link.label,node(link.to)]
})

function paired() {
  const docs = [
    document('设定','人物：沈舟，守灯人。','沈舟加入白帆会。','地点：雾港，北方海湾。','地点：北崖。'),
    document('正文',{kind:'标题 1',text:'# 第一章',at:'行 1'},
      '🛶。 人物：沈舟，修船匠。','沈舟加入白帆会。','阿禾抵达雾港。','沈舟说：“阿禾离开雾港。”')
  ]
  const original = JSON.stringify(docs)
  const result = crossCheck(docs,{},'设定')
  const node = title => result.nodes.find(n => n.title === title)
  assert.equal(node('沈舟').status,'conflict')
  assert.match(node('沈舟').reason,/守灯人.*修船匠/)
  assert.equal(node('白帆会').status,'aligned')
  assert.equal(node('雾港').status,'review')
  assert.equal(node('北崖').status,'missing')
  assert.match(node('北崖').reason,/仅基准/)
  assert.equal(node('阿禾').status,'missing')
  assert.match(node('阿禾').reason,/基准未检出/)
  assert.equal(result.links[0].status,'aligned')
  assert.equal(result.links[1].status,'missing')
  assert.equal(result.links.length,2)
  assert.equal(result.stats.duplicates,1)
  assert.equal(result.stats.evidence,8)
  assert.equal(result.stats.blocks,9)
  assert.equal(result.stats.partial,false)
  for (const item of [...result.links,...result.nodes]) {
    assert.ok(item.evidence.length > 0)
    for (const {anchor:a,baseline,heading,at,reason} of item.evidence) {
      const doc = docs.find(d => d.ref.id === a.source)
      const b = doc.blocks[a.block]
      assert.equal(b.text.slice(a.start,a.start+a.excerpt.length),a.excerpt)
      assert.equal(doc.ref.key,a.key)
      assert.equal(at,b.at)
      assert.ok(reason)
      assert.equal(baseline,a.source === '设定')
      if (!baseline) assert.equal(heading,'# 第一章')
    }
  }
  assert.deepEqual(crossCheck(docs,{},'设定'),result)
  assert.equal(JSON.stringify(docs),original)
  assert.throws(() => crossCheck(docs,{},'别的版本'),/基准/)
}

function narrative() {
  const direct = story('沈舟加入白帆会。阿禾抵达雾港。')
  assert.deepEqual(edges(direct),[['沈舟','加入','白帆会'],['阿禾','抵达','雾港']])
  assert.ok([...direct.nodes,...direct.links].every(n => n.status === 'review'))
  const text = '沈舟抵达雾港，随后加入了白帆会。阿禾抵达雾港，沈舟认识阿禾。阿禾是沈舟的弟子。'
  const mixed = story(text)
  assert.deepEqual(edges(mixed),[
    ['沈舟','抵达','雾港'],['沈舟','加入','白帆会'],['阿禾','抵达','雾港'],
    ['沈舟','认识','阿禾'],['阿禾','弟子','沈舟']
  ])
  for (const item of [...mixed.nodes,...mixed.links]) for (const {anchor:a} of item.evidence)
    assert.equal(text.slice(a.start,a.start+a.excerpt.length),a.excerpt)
  const repeated = story('阿禾加入白帆会。阿禾加入白帆会。')
  assert.equal(repeated.links.length,1)
  assert.equal(repeated.links[0].evidence.length,2)
  assert.notEqual(...repeated.links[0].evidence.map(e => e.anchor.start))
  assert.equal(story('沈舟的出生地是雾港。沈舟的出生地是北崖。').nodes[0].status,'conflict')
  assert.equal(story('设定：夜航必须持灯。设定：夜航不得持灯。').nodes[0].status,'conflict')
  assert.equal(story('沈舟是守灯人。沈舟是修船匠。').nodes[0].status,'conflict')
}

function unsafeRelations() {
  for (const text of [
    '沈舟与阿禾在雾港。','沈舟没加入白帆会。沈舟从未加入白帆会。','听说沈舟加入白帆会。',
    '据说，沈舟加入白帆会。','沈舟可能加入白帆会。','如果沈舟加入白帆会，他会留下。','她加入白帆会。',
    '沈舟说：“天明了。阿禾加入白帆会。”','“沈舟加入白帆会。”','沈舟问：“阿禾加入白帆会了吗？”',
    '他声称，沈舟加入白帆会。','他说，阿禾加入白帆会。','假如沈舟加入白帆会。','沈舟可以加入白帆会。'
  ]) assert.deepEqual(edges(story(text)),[],text)
  const positive = '沈舟加入白帆会。'
  const negative = '沈舟没有加入白帆会。'
  for (const text of [positive+negative,negative+positive]) {
    const {links} = story(text)
    assert.equal(links.length,1)
    assert.equal(links[0].status,'conflict')
    assert.deepEqual(links[0].evidence.map(e => e.type),['direct','negative'])
  }
  const rumor = story('听说沈舟加入白帆会。'+positive)
  assert.equal(rumor.links[0].evidence[1].type,'rumor')
  const actor = story('沈舟说：“天亮了。”'+positive).nodes[0]
  assert.deepEqual(actor.evidence.map(e => e.type),['direct','speech'])
}

function boundaries() {
  const a = document('基准','人物：沈舟。')
  const b = document('章节','地点：雾港。',{kind:'代码',text:'阿禾抵达雾港。'},{kind:'待提取',text:''})
  const world = {nodes:[{id:'a',title:'安平',kind:'人物',details:{aliases:'阿舟、沈舟'}},{id:'b',title:'沈舟',kind:'人物'}]}
  const result = crossCheck([a,b,document('图片')],world,'基准')
  assert.equal(result.nodes.length,2)
  assert.deepEqual(result.nodes[0].existingIds,['a','b'])
  assert.equal(result.links.length,0)
  assert.equal(result.stats.skipped,2)
  assert.equal(result.stats.skippedDocs,1)
  assert.equal(result.stats.partial,true)
  assert.ok(result.nodes.every(n => n.status === 'review'))
  const many = story('沈舟抵达雾港。'.repeat(limits.perItem+1))
  assert.ok(many.stats.truncated && many.stats.capped)
  assert.equal(many.links[0].evidence.length,limits.perItem)
  assert.ok(story('夜'.repeat(limits.units+1)).stats.truncated)
  assert.ok(story('夜'.repeat(1000)).stats.partial)
  assert.equal(crossCheck([],{}).stats.evidence,0)
}
paired()
narrative()
unsafeRelations()
boundaries()

for (const join of ['接着','并且','然后','随后']) {
  assert.deepEqual(edges(story('沈舟抵达雾港，'+join+'加入白帆会。')).at(-1),['沈舟','加入','白帆会'])
  assert.deepEqual(edges(story('沈舟抵达雾港，'+join+'阿禾加入白帆会。')).at(-1),['阿禾','加入','白帆会'])
}
for (const terms of [['必须','不得'],['不得','必须']]) {
  const rule = story(terms.map(t => '设定：夜航'+t+'持灯。').join('')).nodes[0]
  assert.equal(rule.status,'conflict')
  assert.doesNotMatch(rule.title,/必须|不得/)
}
console.log('PASS local cross-check, dual scope, difference review, attribution, exact anchors, alias ambiguity and caps')

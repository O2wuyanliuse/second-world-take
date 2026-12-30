import assert from 'node:assert/strict'
import { crossCheck } from '../ui/crossCheck.js'
import { withContext, profileText, refreshProfiles } from '../ui/prose.js'

const scan = (...lines) => crossCheck([{
  ref:{id:'sketch',key:'edition-1'},
  blocks:lines.map((text,i) => ({at:'行 '+(i+1),text,kind:text.startsWith('第') ? '章节':'正文'}))
}],{})
function checkNarrativeRoles() {
  const story = scan('天还没亮，沈遥就赶到了石桥镇。','林舟推开窗，把一只纸船递给沈遥。',
    '“白苇已经走了。”林舟说。','沈遥摇了摇头。她明明看见白苇站在岸边。',
    '听说镇上的钟楼从来没响过。','白苇走进钟楼，摸到了刻在木门背面的字。')
  assert.deepEqual(story.nodes.map(n => n.title).sort(),['林舟','沈遥','白苇','石桥镇'].sort())
  assert.equal(story.links.length,0)
  for (const node of story.nodes.filter(n => n.kind === '人物')) {
    assert.ok(node.evidence.every(e => e.type === 'mention'))
    assert.equal(new Set(node.evidence.map(e => e.anchor.block)).size,2)
    assert.doesNotMatch(node.evidence.map(e => e.anchor.excerpt).join(''),/听说|已经走了/)
  }
  for (const lines of [
    ['阿木没有走来。','她看见阿木站在门外。'],
    ['信交给阿木。','信递给阿木。'], ['他看见小童站在门口。','第二章 归来','小童打开窗。'],
    ['白露看见白露站在岸边。'], ['听说他看见阿木站在雨里。','阿木走出门。'],
    ['“别把信交给阿木。”','阿木推开门。'], ['她看见阿木站在门外。','阿木没有走来。']
  ]) assert.deepEqual(scan(...lines).nodes,[])
}
checkNarrativeRoles()
const family = scan('柳思是江遥的妹妹。')
for (const row of family.nodes) for (const e of row.evidence) e.keep = true
const brother = family.nodes.find(n => n.title === '江遥')
const sister = family.nodes.find(n => n.title === '柳思')
Object.assign(brother,{title:'江哥哥',text:'保留江遥手写稿',edited:true})
refreshProfiles(family.nodes,family.links,new Map())
assert.equal(sister.text,'柳思 → 妹妹 → 江哥哥')
assert.equal(sister.evidence[0].anchor.excerpt,'柳思是江遥的妹妹。')
assert.equal(brother.text,'保留江遥手写稿')
const falseHits = [
  '他向来干着见不得人的差使，常在天黑后才出门。',
  '她恨不得跑快一点，偏偏腿脚不听使唤。', '他不得不另找一辆车。',
  '两年的奔波让他十分疲惫。', '半年的练习终于有了回报。', '三年多的风吹日晒换来了一身病。',
  '她低声说：“所有客船必须缴费。”', '他心里清楚，这件事急不得。'
]
assert.deepEqual(scan(...falseHits).nodes,[])
const book = scan('第一章 归途','唐岑推开了门。','唐岑是北砚城的修钟师。她的故乡是青槐镇。',
  '第二章 风起','她的故乡是南石村。','唐岑加入了清晖公会。','港务署规定，所有入港船只必须悬挂白灯。')
const person = book.nodes.find(n=>n.title==='唐岑')
assert.ok(person)
assert.ok(person.evidence.some(e=>e.fact?.[1]==='北砚城的修钟师'))
const pronoun = person.evidence.find(e=>e.type==='context')
assert.equal(pronoun.anchor.excerpt,'她的故乡是青槐镇。')
assert.equal(pronoun.context.anchor.excerpt,'唐岑是北砚城的修钟师。')
assert.equal(withContext([pronoun]).length,2)
assert.ok(!person.evidence.some(e=>e.anchor.excerpt.includes('南石村')))
assert.equal(book.links.length,1)
assert.ok(book.nodes.every(n=>!/[。，]/.test(n.title)))
assert.equal(profileText(person.evidence.map(e=>({...e,keep:e.type==='direct' && !!e.fact}))), '身份 · 北砚城的修钟师')
assert.equal(scan('林舟是画师。叶遥是商人。她的故乡是青槐镇。').nodes.find(n=>n.title==='林舟').evidence.length,1)
assert.equal(scan('林舟和叶遥并肩走在路上。她的故乡是青槐镇。').nodes.some(n=>n.evidence.some(e=>e.type==='context')),false)
assert.equal(scan('林舟是药师。','他说：“每艘船都必须系铃。”','她的故乡是星港。').nodes[0].evidence.length,1)
const namesakes = scan('南街里的夏至是个郎中。','剧团里的夏至才十一岁。','一到夏至，蝉就开始叫了。')
const summer = namesakes.nodes.find(n=>n.title==='夏至')
assert.equal(summer.status,'conflict')
assert.equal(summer.evidence.length,2)
assert.equal(scan('徐瑛打开箱子。徐瑛放下了手上的灯。').nodes[0].title,'徐瑛')
assert.equal(scan('没想到他不得不去。','她仍然舍不得那把伞。').nodes.length,0)
const job = scan('乔莹从前替星灯印社刻章，前年在芦苇镇租下这间小铺。','乔岭在青烟社做事。')
assert.deepEqual(job.nodes.map(n => n.title).sort(),['星灯印社','乔莹','芦苇镇','乔岭','青烟社'].sort())
assert.equal(job.links.length,0)
const same = scan('闻秋在集市见到一个也叫闻秋的人，比她年长十岁。')
assert.equal(same.nodes.find(n => n.title==='闻秋').status,'conflict')
assert.equal(scan('‘乔莹是个画师。’').nodes.some(n => n.evidence.some(e => e.type === 'direct')),false)
console.log('PASS contextual profile, tentative antecedent with two anchors, distinct scenes, recurrence, idioms and duration counterexamples')

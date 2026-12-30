import assert from 'node:assert/strict'
import { outline } from '../ui/outline.js'

const ref = Object.freeze({id:'虚构文本',key:'快照版本',chapter:'卷首'})
const row = (text, kind = '正文') => Object.freeze({kind,text,at:'行 7'})
const sample = Object.freeze([
  row('人物：沈舟，守灯人。'),
  row('第一章 守灯','章节'),
  row('地点：雾港，北方海湾。组织：白帆会，负责巡夜。'),
  row('事件：潮门初启。设定：夜航必须持灯。'),
  row('🛶。  沈舟说：“天亮前别走。”沈舟说：“天亮前别走。”'),
  row('# 回航','标题 1'),
  row('   - **角色：** 船长，沉默寡言。','列表'),
  row('【地点】北岸。'),
  row('人物：不要提取。','代码'),
  row('地点：不要提取。','待提取')
])
const rows = [...outline(ref, sample)]
assert.deepEqual(rows.map(r => [r.kind,r.title]), [
  ['人物','沈舟'],['地点','雾港'],['组织','白帆会'],['事件','潮门初启'],['设定','夜航必须持灯'],
  ['人物','沈舟'],['人物','沈舟'],['人物','船长'],['地点','北岸']
])
assert.equal(rows[0].heading,'卷首')
assert.equal(rows[2].heading,'第一章 守灯')
assert.equal(rows.at(-1).heading,'# 回航')
assert.deepEqual(rows[5].anchor, {source:ref.id,key:ref.key,block:4,start:5,excerpt:'沈舟说：“天亮前别走。”'})
assert.equal(rows[6].anchor.start,5 + rows[5].anchor.excerpt.length)
for (const {anchor,at,reason} of rows) {
  const {block,start,excerpt} = anchor
  assert.equal(sample[block].text.slice(start,start + excerpt.length),excerpt)
  assert.equal(at,sample[block].at)
  assert.ok(reason)
}

const story = row('沈舟抵达雾港。沈舟加入白帆会。潮历三年，渡口重开。每艘船必须悬灯。')
assert.deepEqual([...outline(ref,[story])].map(r => [r.kind,r.title]), [
  ['地点','雾港'],['组织','白帆会'],['事件','渡口重开'],['设定','每艘船必须悬灯']
])
assert.deepEqual([...outline(ref,[
  row('如果抵达雾港，就开灯。听说沈舟加入白帆会。大家说：“出发。”你必须走吗？'),
  row('第九章 抵达雾港','章节'),
  row('三年后，海上起了雾。他说：「停船。」'),
  row('   ')
])],[])
assert.deepEqual([...outline(ref,sample,'不要提取')],[])
const phrase = '灯[9]+'
const long = row('🛶'.repeat(700) + 'x' + phrase + '🛶'.repeat(900))
const found = [...outline(ref,[long],phrase)]
assert.equal(found.length,1)
const {start,excerpt} = found[0].anchor
assert.ok(excerpt.includes(phrase))
assert.equal(long.text.slice(start,start + excerpt.length),excerpt)
assert.ok(excerpt.length <= 900 && excerpt.isWellFormed())
assert.match(found[0].reason,/局部摘录/)
const longest = '雪'.repeat(700)
assert.ok([...outline(ref,[row('🛶'.repeat(130) + longest)],longest)][0].anchor.excerpt.endsWith(longest))
assert.throws(() => [...outline(ref,[story],'舟'.repeat(701))],/检索词过长/)
assert.ok([...outline(ref,[row('人物：'+'🛶'.repeat(800))])][0].title.isWellFormed())
assert.deepEqual([...outline(ref,[])],[])
assert.deepEqual([...outline(ref,[row('风'.repeat(2000000))])],[])
console.log('PASS offline outline labels, attribution, narrative hints, chapter inheritance, exact UTF-16 evidence, literal search and bounds')

// Fictional prose contains idiomatic negatives, elapsed time and quoted instructions.
// None of them is a rule or dated occurrence just because a phrase resembles one.
const hints = text => [...outline(ref,[row(text)])]
for (const fragment of [
  '那是件见不得人的旧事。灯芯受潮，老住户不得不回屋。','小季恨不得立刻放晴。孩子巴不得下雨。',
  '他舍不得扔掉那枚棋子。河底究竟有什么，至今不得而知。','他顾不得回头。她不由得想起往事。',
  '于舟必须赶回家。现在必须追上他。','这些年谁也不许她去。','旅行者说，入城必须报姓名。',
  '三年多的风雨磨平了碑文。两年的奔波让她学会了游泳。半年之后，灯塔建成。',
  '一年一度的庆典终于重开。三年后，白塔倒塌。','十年间他经历三年旱灾。经历三年，古桥重开。',
  '公元五百年的风雨。三百年以前，王朝覆灭。','雪历三年，夜色清澈。雪历三年，她想起渡口重开的消息。',
  '雪历五年，渔船将要启航。雾历九年冬，港口尚未开放。','如果明日抵达雾港，就去拜访舅父。',
  '路过的人问，她是否加入白帆会。','据闻书童加入了青石会。','她低声说：“每艘船必须悬灯。”',
  '他轻声问：“听见那声「开门」了吗？所有入城者必须登记。天黑了。”',
  '她说：“听好了。雪历三年，渡口重开。所有入城者必须登记。”',
  '沈雁抵达雾港口岸时，灯塔熄灭了。','老人想加入机会不多的行列。','他离开了旧城的角落。'
]) assert.deepEqual(hints(fragment),[],fragment)

assert.deepEqual(hints('木兰抵达了霜月港。阿和加入了南山公会。').map(x=>x.title),['霜月港','南山公会'])
const declaration = hints('港务署规定，所有入港船只必须悬挂白灯。')[0]
assert.equal(declaration.title,'所有入港船只必须悬挂白灯')
assert.deepEqual(declaration.rule,{context:'港务署规定，所有入港船只',word:'必须',action:'悬挂白灯'})
assert.match(declaration.summary,/港务署规定.*悬挂白灯/)
const condition = '城规规定，除巡夜人外，所有进入青禾城的访客不得携带烽火石，参加春祭者除外。'
const law = hints(condition)[0]
assert.ok(law.title.length<=16)
assert.match(law.summary,/除巡夜人外.*不得携带烽火石.*春祭者除外/)
assert.equal(law.rule.context+law.rule.word+law.rule.action,condition.slice(0,-1))
assert.equal(law.anchor.excerpt,condition)
assert.equal(hints('岭北商会规定所有学徒必须登记。')[0].rule.action,'登记')
assert.equal(hints('夜航不得持灯。')[0].rule.word,'不得')
const date = '青岑历七年春，望海城重开南门，第一批盐商在山脚等了三天。'
assert.deepEqual(hints(date).map(x => [x.kind,x.title,x.summary,x.anchor.excerpt]),
  [['事件','望海城重开南门','青岑历七年春 · 望海城重开南门',date]])
assert.equal(hints('公元1315年，白塔倒塌。')[0].title,'白塔倒塌')
assert.equal(hints('灯历二百年春，港口迎来了第一场雪。')[0].title,'港口迎来了第一场雪')
const quoted = [row('他低声说：“别过去。'),row('每艘船必须悬灯。看！雪历三年，雾港重开。”')]
assert.deepEqual([...outline(ref,quoted)],[])
assert.equal([...outline(ref,quoted,'悬灯')][0].anchor.excerpt,'每艘船必须悬灯。')
assert.equal(hints('“'+'夜'.repeat(1000)+'。”每艘船必须悬灯。')[0].title,'每艘船必须悬灯')
assert.equal(hints('事件：'+ '风'.repeat(902)+'。').length,0)
assert.equal(hints('元历六年，'+ '风'.repeat(902)+'。').length,0)
assert.equal(hints('设定：所有入港者必须登记，'+ '风'.repeat(902)+'。').length,0)
assert.equal(hints('苏明低声说：“别过去。每艘船必须悬灯。”')[0].title,'苏明')
assert.equal(hints('苏明低声说：“别过去。每艘船必须悬灯。”').length,1)
console.log('PASS idioms, durations, reported statements, qualified rule structure, abbreviated event titles and name boundaries')

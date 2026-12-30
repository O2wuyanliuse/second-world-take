// Local narrative cues. Surface only attributable statements. Pronouns get a separate,
// opt-in interpretation with the antecedent attached as evidence, never a formal edge.
import { clip } from './replyText.js'
export const anchorId = a => JSON.stringify([a.source,a.key,a.block,a.start,a.excerpt])

const profession = /(?:邮差|教员|郎中|医师|医生|院长|船长|匠|师|学徒|骑士|侍卫|卫兵|士兵|守卫|守夜人|守灯人|猎人|工人|盲人|商人|诗人|军官|向导|水手|领主|国王|女王|王子|公主|队长|会长|首领|掌柜|老板|长老|祭司|侦探|刺客|剑客|学者|记者|作者|店主|警察|护卫|矿工|哨兵|巡夜人|看守|修理工|见习生|管理员|信使|药商|护工|队员|档案员|领航员|驾驶员|研究员|调查员|巡查员|指挥官|守门人|工程师|学生|教官|队医|馆长)$/u
const location = /(?:城|港|岛|湾|镇|村|郡|国|州|府|山|谷|岭|寨|庄|堡|关|省|市|县|群岛|区|站|巷|路|镇子|城邦|平原|山脉|码头|大陆)$/u
const excluded = /^(?:我|你|他|她|它|谁|有人|众人|几人|所有|大家|别人|眼前|这个|那个|这些|那些|这里|那里|这位|那位|一个|一名|当年|此时|现在|最后|刚才|今天|昨日|从前|当时|后来|原来|因此|因为|可是|随后|接着|然后|虽然|已经|而且|若是|听说|据说|好像|仿佛|似乎|也许|或许|可能|只要|于是|终于|没有|如果|果然|不过|直到|只见|窗外|父亲|母亲|老人|男人|女人|少女|少年|男孩|女孩|对方|自己|那人|此人|两人|一切|无论|天色|窗前|远处|路上|光线|街上|旁边|风声|身后|耳边|屋里|舅舅|妹妹|姐姐|哥哥|弟弟|大伙|阿姐|师娘|半个|多年|三年|年轻人|一阵)/u
const person = /^[\p{Script=Han}]{2,4}$/u
const cue = /^([\p{Script=Han}]{2,4}?)(?:轻轻|缓缓|忽然|终于|低头|抬头|默默|悄悄)?(推开|走进|走出|望着|看着|握住|握紧|攥紧|转过身|转身|抬起|抬头|低下|低头|抬眼|抬手|点了点头|摇了摇头|皱了皱眉|停下|接过|收起|拿起|放下|捡起|站在|坐在|躺在|靠在|睁开|闭上|笑了|叹了口气|喊道|答道|问道|说道|忽然想起|记得|伸手|回头|醒来|在|把|随|从来没|从没|没回头|摇摇头|没有|站起身|推门|抬眸|走到|回到|望向|转头|听见|走了|打开|靠近|微笑|盯着|停住|抬脚|站起|终于|抓起|伸出|闭上|不由得|一边|摸出)/u
const titleOf = /^(?:清晨|傍晚|凌晨|半夜|天亮时|入夜后|翌日|这时|那天|当天|此时|当晚|次日|第二天|夜里|多年后|不久后|从那以后|只见|此刻|[一二三四五六七八九十百千万两0-9]+年[前后]|[\p{Script=Han}]{1,5}那天|[\p{Script=Han}]{1,5}[〇零一二三四五六七八九十百千万两0-9]+年(?:腊月|[春夏秋冬]|[一二三四五六七八九十0-9]+月)?)[，,、\s]+/u

export function plausibleActor(name) {
  return person.test(name) && !excluded.test(name) && !profession.test(name) &&
    !/[的也仍才只还已正却又就不没是在将把让被叫向与和了都从对]$/u.test(name)
}

function attributeOf(value) {
  const age = value.match(/^(?:今年|年仅|年满|现年|才)?([零一二三四五六七八九十百两〇\d]{1,5}岁)$/u)
  if (age) return ['年龄',age[1]]
  const alias = value.match(/^(?:人称|外号(?:是|叫)?|绰号(?:是|叫)?|又名|别名(?:是|叫|为)?|化名(?:为)?)([\p{Script=Han}·]{2,9})$/u)
  if (alias) return ['别名',alias[1]]
  const born = value.match(/^(?:出生在|出生于|生在|生于|的出生地是|的故乡是|的籍贯是|的家乡是)([\p{Script=Han}]{2,10})$/u)
  if (born && location.test(born[1])) return [/(故乡|家乡)/.test(value) ? '故乡' : /籍贯/.test(value) ? '籍贯' : '出生地',born[1]]
  const work = value.match(/^(?:是|担任|任职为|当上了|做了|成了|是一名|成为了?|是一位|是个|的职业是|的身份是)?(?:一个|一名|一位|个)?([\p{Script=Han}·]{2,16})$/u)?.[1]
  if (!work || /[不像没并却想曾似猜说]/u.test(work) || !profession.test(work)) return
  if (/^(?:一名|一位|一个)/u.test(work)) return ['身份',work.slice(2)]
  return ['身份',work]
}

function description(text) {
  const parts = text.split(/[，,]/u)
  const first = parts.shift()
  const scoped = first.match(/^([\p{Script=Han}]{1,8}?(?:里|中|内|门口))的([\p{Script=Han}]{2,4}?)((?:是|今年|年仅|才|年满).+)$/u)
  if (scoped && plausibleActor(scoped[2])) {
    const fact = attributeOf(scoped[3])
    if (fact) return {name:scoped[2],place:scoped[1],fact}
  }
  const position = first.match(/^([\p{Script=Han}]{2,6}?)([\p{Script=Han}]{2,4}?)(?:在|向|从|把|推开|走进|拿起|说|正|站在|坐在)/u)
  if (position && profession.test(position[1]) && plausibleActor(position[2]))
    return {name:position[2],fact:['身份',position[1]]}
  const intro = first.match(/^(?:那位|这位|一名|一个|一位)?([\p{Script=Han}]{2,8}?)(?:名叫|名为|叫作)([\p{Script=Han}]{2,4})$/u)
  if (intro && profession.test(intro[1])) return {name:intro[2],fact:['身份',intro[1]]}
  const named = first.match(/^(?:他|她|这个人|这孩子|少年|少女|来人|那人|那姑娘|那少年|那少女)(?:名叫|叫作|叫|名为)([\p{Script=Han}]{2,4})$/u)
  const claim = first.match(/^([\p{Script=Han}]{2,4}?)((?:是|担任|当上了|成了|成为|又名|人称|绰号|外号|别名|化名|今年|年仅|现年|年满|才).+)$/u)
  const name = named?.[1] || claim?.[1] || first
  if (!plausibleActor(name)) return
  const fact = attributeOf(claim?.[2] || parts[0] || '')
  if (!fact && !named) return
  return {name,fact}
}

const mentionedPlace = /(?:[抵到]达|赶到了?|到了|走进|进入|来到|经过|迁入|途经|去往|去过|去|生在|身在|住在|在|从|进了|前往|那年)([\p{Script=Han}]{1,7}?(?:山脉|群岛|城|港|岛|湾|镇|村|郡|岭|县|巷|码头|州|台))(?=的|[里外内中]|[，、。,\s]|$|收|守|住|生|停|码头|港口|长大|找到|生活|遇到|待了|工作|落了|当差|租|一路|任职|做事)/gu
const mentionedGroup = /(?:来自|隶属|拜访|进入|加入|哪怕是|就连|即使是|包括|抵在|交给|属于|写着|送去|前往|由|在|替|供职于)(?:了)?([\p{Script=Han}]{1,7}?(?:商会|公会|议会|戏班|联盟|学会|王朝|军团|学院|营|卫队|教会|印社|社))(?=的|里|内|总部|后台|任职|做事|工作|刻|当差|[，、。,\s]|$)/gu

function* places(line) {
  for (const [kind,pattern] of [['地点',mentionedPlace],['组织',mentionedGroup]]) {
    for (const m of line.matchAll(pattern)) {
      const name = m[1]
      if (/^(?:了|这|那|我|她|他|你|一[个座片家条]|某|所有|整座|全|小|大)[个座片家条]|[在到向去从是否有与把和的得不还可没了就将又这那]/u.test(name)) continue
      if (/(?:[未没无不]|并非|从来没)$/u.test(line.slice(0,m.index))) continue
      if (/^(?:柜台|阳台|后台|天台|电台|平台|前台|窗口|码头|房间|那里|街上|本地|城里|去年|附近|此处)$/u.test(name)) continue
      yield {name,kind,summary:kind+'提及 · '+name,reason:'介词或动作后出现'+kind+'名称',type:'mention'}
    }
  }
}

function narrativeDetails(text) {
  const same = text.match(/^([\p{Script=Han}]{2,4}?)在.{1,15}(?:遇到|见到|认识|发现).{0,7}(?:也叫|同样叫|也名叫)\1(?:的|[，,]|$)/u)
  if (same && plausibleActor(same[1])) {
    return {name:same[1],ambiguous:true,summary:'文中还有一位同名人物',reason:'同句中出现两位同名人物',type:'mention'}
  }
  const job = text.match(/^([\p{Script=Han}]{2,4}?)(?:从前|过去|现在|一直|曾经|曾|如今|倒真|现)?(在|替|为|供职于)([\p{Script=Han}]{1,7}?(?:商会|公会|社|署|营|局|团|会|台|院|所))(?:做事|当差|工作|任职|服务|刻章|跑腿|打工)/u)
  if (!job || !plausibleActor(job[1]) || /[听没不未说想传]/u.test(job[1])) return
  return {name:job[1],summary:'工作线索 · '+text.split(/[，,]/u)[0],reason:'叙述中提到工作地点或服务对象',type:'mention'}
}

// A recipient or a person seen in a scene needs a separate subject occurrence.
// Never infer a relationship or use the object as the next sentence's antecedent.
function observeActor(repeated,entries,row,name,verb,object = false) {
  if (!name || !plausibleActor(name) || location.test(name)) return
  const first = repeated.get(name)
  if (!first) {
    if (repeated.size < 4096) repeated.set(name,{row,verb,object})
    return
  }
  if (first.row === row || first.verb === verb || (object && first.object)) return
  const negative = /^(?:没有|从没|从来没|没回头)$/u
  if ((object && negative.test(first.verb)) || (first.object && negative.test(verb))) return
  const reason = object || first.object ? '在不同原句中既是动作主语，也被其他人提及' : '多处叙事中出现相同动作主语'
  const lead = {name,reason,type:'mention',summary:'人物线索 · '+name}
  entries.push({...lead,row:first.row},lead)
}

function observeOthers(repeated,entries,row,text) {
  const pattern = /(递给|交给|还给|转交给)([\p{Script=Han}]{2,4})(?=[，,]|$)|(看见|瞧见|看着|发现)([\p{Script=Han}]{2,4}?)(?=站在|坐在|走进|走出|躺在|推开)/gu
  for (const m of text.matchAll(pattern)) {
    if (/[没未不别勿]/u.test(text.slice(0,m.index))) continue
    observeActor(repeated,entries,row,m[2] || m[4],m[1] || m[3],true)
  }
}

// A single unambiguous antecedent can support a suggestion, never an automatic link.
// Each invocation tracks one source. Names from other files cannot fill a missing subject.
export function readingContext() {
  let previous
  const repeated = new Map()
  return (row,line,blocked) => {
    const prior = previous
    previous = null
    if (row.isHeading) { repeated.clear(); return [] }
    if (blocked || row.partial) return []
    if (row.hint?.reason.startsWith('原文标注')) {
      if (row.hint.kind === '人物') previous = {name:row.hint.title,row}
      return []
    }
    const text = line.replace(titleOf,'')
    const entries = [...places(text)]
    observeOthers(repeated,entries,row,text)
    const extra = narrativeDetails(text)
    if (extra) entries.push(extra)
    const earlier = text.match(/^([\p{Script=Han}]{2,4}?)(?:出生在|出生于|来自|住在)[\p{Script=Han}]{2,9}[，,](?:曾经|原本|原|曾)是(?:一位|一名|个)?([\p{Script=Han}]{2,8})(?:[，,]|$)/u)
    if (earlier && plausibleActor(earlier[1]) && profession.test(earlier[2])) {
      entries.push({name:earlier[1],type:'direct',reason:'只描述过去的身份',fact:['过去身份',earlier[2]],summary:'过去身份 · '+earlier[2]})
    }
    const pronoun = text.match(/^[他她](.+)$/u)
    if (pronoun && prior && row.heading === prior.row.heading &&
        row.anchor.block-prior.row.anchor.block <= 1) {
      const fact = attributeOf(pronoun[1].split(/[，,]/u)[0])
      if (fact) entries.push({name:prior.name,fact,previous:prior.row,type:'context',
        reason:'前句主语可能延续，需确认指代',summary:'指代待核 · '+fact.join(' · ')})
      return entries
    }
    const info = description(text)
    const speaker = row.afterQuote && text.match(/^([\p{Script=Han}]{2,4}?)(?:低声|轻声|笑着)?(说|问|回答|答)$/u)
    const m = speaker || text.match(cue)
    const name = info?.name || m?.[1]
    if (!name || !plausibleActor(name) || location.test(name)) return entries
    if (!speaker && !/[与和及、]|[，,].+[他她]|两人|对方|同行|朋友|兄弟|妹妹|姐姐|弟弟|哥哥|父亲|母亲|看着|遇到|跟随|抓住|交给|递给|还给|看见|瞧见|告诉|认识|替|向/u.test(text)) {
      previous = {name,row}
    }
    if (info) {
      const summary = info.fact ? info.fact.join(' · ') : '文中明确姓名 · '+name
      entries.push({...info,summary:(info.place ? info.place+' · ' : '')+summary,
        reason:info.place ? '同名对象的场景线索' : '人物的自述或叙述说明',type:'direct'})
      const area = info.fact?.[1].split('的')[0]
      if (area && location.test(area) && area !== name && area.length >= 2) {
        entries.push({name:area,kind:'地点',type:'mention',reason:'人物说明中的地名',summary:'地点提及 · '+area})
      }
      return entries
    }
    observeActor(repeated,entries,row,name,m[2])
    return entries
  }
}

export function describeEvidence(e) {
  if (e.type === 'speech') return '发言记录 · '+clip(e.anchor.excerpt,80)
  if (e.type === 'negative') return '原文否定 · '+clip(e.anchor.excerpt,80)
  if (e.type === 'rumor') return '转述待核 · '+clip(e.anchor.excerpt,80)
  if (e.summary) return e.summary
  if (e.fact) return e.fact.join(' · ')
  return e.anchor.excerpt
}

export function profileText(evidence) {
  const selected = evidence.filter(e => e.keep)
  const texts = [...new Set(selected.map(describeEvidence))]
  const full = texts.join('\n')
  return full.length > 1000 ? clip(full,999)+'…' : full
}

// Update generated relationship text by identity. Never replace words in a quotation or a draft.
export function refreshProfiles(rows,links,existing) {
  const names = new Map(rows.map(r => [r.id,existing.get(r.attach)?.title || r.title]))
  const summaries = new Map()
  for (const l of links) {
    const a = names.get(l.from)
    const b = names.get(l.to)
    if (a && b) summaries.set(l.id,[a,l.label,b].join(' → '))
  }
  for (const r of rows) {
    let changed = false
    for (const e of r.evidence) {
      if (!summaries.has(e.linkId) || e.summary === summaries.get(e.linkId)) continue
      e.summary = summaries.get(e.linkId)
      changed = true
    }
    if (changed && !r.edited) r.text = profileText(r.evidence)
  }
}

export function withContext(evidence) {
  const positions = new Set()
  const result = []
  for (const e of evidence) {
    for (const entry of [e,e.context]) {
      if (!entry) continue
      const a = entry.anchor
      const key = anchorId(a)
      if (!positions.has(key)) result.push(entry)
      positions.add(key)
    }
  }
  return result
}

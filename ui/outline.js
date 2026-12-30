// Read-only hints over versioned blocks. A match proposes a title, never a fact or a link.
import { headings } from './relocation.js'
import { clip } from './replyText.js'

const labels = new Map([
  ['人物','人物'], ['角色','人物'], ['姓名','人物'],
  ['地点','地点'], ['地名','地点'], ['场景','地点'],
  ['组织','组织'], ['势力','组织'], ['阵营','组织'],
  ['事件','事件'], ['大事','事件'], ['时间线','事件'],
  ['设定','设定'], ['规则','设定'], ['制度','设定'], ['禁忌','设定'], ['法则','设定']
])

const dialogue = /^([\p{Script=Han}·]{2,6}?)(?:低声|轻声|小声|大声|笑着|缓缓|悄声|高声|小心翼翼地)?(?:说道|问道|答道|回答|说|问|喊|道|答)?[：:]\s*[“「『"]/u
const unnamed = /^(?:[他她它我你您谁]|有人|众人|大家|对方|自己|一个人|那人|这个人|来人|两人|一人|那位)/u
const travel = /(?:抵达|到达|来到|前往|来自|位于|穿过|驶入|进入|离开|迁至|驻扎在)(?:了)?([\p{Script=Han}·]{1,8}?(?:山脉|群岛|半岛|平原|峡谷|海峡|码头|港|镇|村|城|岛|山|湾|国|湖|河|谷|郡|洲|寺|塔))(?=$|[，,、\s])/u
const alliance = /(?:加入|隶属于?|成立|组建|效力于|创立)(?:了)?([\p{Script=Han}·]{1,8}?(?:议会|商会|公会|联盟|军团|教团|协会|家族|王朝|学会|学派|学院|王国|会|帮|盟))(?=$|[，,、\s])/u
const unclearName = /^(?:了|一[个家座片支]|那[个位座片]|这[个位座片]|机会|社会|大会|误会|体会|约会|那里|某个)|[的与和]/u
const uncertain = /(?:传闻|听说|据说|据闻|据传|听闻|是否|会不会|假如|也许|可能|或许|有人说|并未|从未|打算|计划|猜测|怀疑|[说问道答喊称][，,:：]|据称|似乎|[？?“”「」『』‘’"])/u

// Require a calendar expression or an absolute year with a boundary after the date.
const datePrefix = /^(?:(?:公元前?|[\p{Script=Han}]{1,5}历)\s*[〇零一二三四五六七八九十百千两元0-9]{1,8}|[0-9]{3,6}|[〇零一二三四五六七八九]{4})\s*年(?:[春夏秋冬初末]|[0-9一二三四五六七八九十]{1,3}月(?:[0-9一二三四五六七八九十]{1,3}日)?)?(?=[，、,:：\s])/u
const happening = new RegExp([
  '封了|封闭',
  '重开|重建|复航|开航|停航|启用|落成|启航|开港|封港|封城|开城|封关|开通|通航|决堤|倒塌|沦陷|陷落|坍塌|建成|建国|建城',
  '成立|创立|建立|爆发|攻陷|攻占|失守|签订|签署|停战|宣战|起义|抵达|迁都|迁至|撤离|失踪|离世|出生|继位|登基|退位|遇袭|遇难|沉没|覆灭|开放|关闭|初启|开启|毁于|冲毁|烧毁|重启|迎来|起火|失火|失窃|失陷|夺回|解散|改名|发生|遭遇|袭击',
  '建造|颁布|废除|开战|战役|大火|地震|海啸|洪灾|大旱|叛乱'
].join('|'),'u')
const speculativeEvent = /(?:本应|之前|以后|此前|以来|如果|要是|希望|准备|想要|尚未|没有|不曾|禁止|不得|必须|应当|取消了对|预言|据传|预定|将要)/u

function datedEvent(line) {
  const reign = line.match(/^([\p{Script=Han}]{2,4})[元一二三四五六七八九十百千〇零两0-9]{1,7}年(?:腊月|[春夏秋冬]|[一二三四五六七八九十0-9]{1,3}月)(?=[，,])/u)
  const identified = reign && !/(?:在|这|那|第|过|又|已|整|前|后|了|的|等|来|去|只|和|有|足|约|近|每|到|时|历经)/u.test(reign[1])
  const date = line.match(datePrefix)?.[0] || (identified ? reign[0] : '')
  if (!date || /(?:经历|日历|阅历|简历|游历|履历|历历)/u.test(date)) return
  const text = line.slice(date.length).replace(/^[，、,:：\s]+/u,'')
  if (!text || speculativeEvent.test(text)) return
  const parts = text.split(/[，,]/u).map(part => part.trim())
  const title = parts.slice(0,3).find(part => {
    const verb = part.match(happening)
    if (!verb || part.length > 18 || part.length < 3) return false
    if (/[未不没将欲拟若待]$/u.test(part.slice(0,verb.index))) return false
    return !/(?:的时候|的日子|之前|以前|以来|的话|的事|之后|的故事|在即|的消息)$/u.test(part)
  })
  if (!title) return
  const details = parts.slice(0,parts.indexOf(title)+1).join('，')
  if (details.length > 66) return
  return {kind:'事件',title,summary:date+' · '+details,reason:'纪年与事件 · '+date}
}

const obligation = /不可擅自|必须|应当|不得|严禁|禁止|不许|一律|方可|方能|须/u
const idiom = /[见恨舍巴怪顾谈免由怨急记等忍难求乐显动说摸]不得|不得(?:不|已|而知|了|其|要领|分身|志|安宁|好死|其解|劲)|[无莫]须|胡须|发须|[不未没]必|不许愿/u
const normative = /^(?:根据|按照|遵照|依照|依|按)?(?:《[^》]{1,24}》|[^，,:：]{0,16}(?:规定|明令|法令|条令|禁令|法则|条例|章程|契约|戒律|规章|守则|城规|港规|馆规|族规|军规|会规|法典|律法|律例|禁忌|制度|规约|公约|规则|通告|告示|法条|军令|条约))(?:要求|规定|明确规定|写明|载明|所述)?(?=[，,:：\s]|$)/u
const scoped = /^(?:凡是|凡|所有|任何|一切|任一|每(?:一)?(?:艘|名|位|个|家|条|辆|座|支|户|人|船|只|匹|组)|无论|唯有|只有|除.+外|持有.+者|在.+期间|每逢)|(?:者|船只|船舶|商船|客船|渔船|访客|旅客|行人|领航员|船长|居民|市民|船员|守卫|士兵|商旅|夜航|入港|出港|入城|出城|通行|过桥|宵禁期间|禁区内|境内)(?:都|均|皆|一概)?$/u
const inlineSource = /^([^，,:：]{1,12}(?:署|府|司|院|会|局|守则|条例|法典|部|馆|厂|团|厅|委员会|法规|章程))(?:规定|明令|要求)/u
const forbidden = /(?:不得|严禁|禁止|不许|不可擅自)/u

function regulation(text, tagged = false) {
  const match = text.match(obligation)
  if (!match || idiom.test(text)) return
  const word = match[0]
  const context = text.slice(0,match.index).trim()
  const action = text.slice(match.index+word.length).trim()
  if (!context || !action || /^([，,、]|不[得能可])/u.test(action)) return
  const parts = context.split(/[，,:：]/u).map(s => s.trim()).filter(Boolean)
  const actor = parts.at(-1)
  const source = context.match(normative)?.[0] || context.match(inlineSource)?.[0]
  if (!actor || (!tagged && !source && !scoped.test(actor))) return
  if (!tagged && !source && /^(?:我|他|她|你|它|每天|每次我|每次他|每次她)/u.test(actor)) return
  if (text.length > 150 || obligation.test(action)) return
  const act = action.split(/[，,]/u,1)[0].trim()
  if (!act || act.length > 34) return
  const subject = source && actor.startsWith(source) ? actor.slice(source.length) : actor
  const simple = subject+word+act
  let title
  if (simple.length <= 14 && subject) title = simple
  else if (act.length <= 12) title = act + (forbidden.test(word) ? '禁令' : '规定')
  else if (subject && subject.length <= 10) title = subject + (forbidden.test(word) ? '禁令' : '规定')
  if (!title) return
  const summary = source ? source+' · '+text.slice(source.length).replace(/^[，,:：\s]+/u,'') : text
  return {kind:'设定',title,summary,rule:{context,word,action},reason:source?'规范来源 · '+source:'适用范围与约束用语'}
}

function labelled(line) {
  const tag = line.match(/^(?:【([^】]{2,4})】|([^：:]{2,4})[：:])\s*/u)
  if (!tag) return
  const label = tag[1] || tag[2]
  const kind = labels.get(label)
  if (!kind) return
  const rest = line.slice(tag[0].length).replace(/^[：:* ]+/u,'').trim()
  if (!rest) return
  const reason = '原文标注「'+label+'」'
  if (kind === '设定') {
    const rule = regulation(rest,true)
    if (rule) return {...rule,reason}
  }
  if (kind === '事件') {
    const event = datedEvent(rest)
    if (event) return {...event,reason}
  }
  const title = rest.split(/[，,、：:（(—]/u,1)[0].trim().replace(/[*]+$/u,'')
  if (!title) return
  if (title.length > 18 && ['事件','设定'].includes(kind)) return
  if (title.length > 60) return {kind,title:kind+'标注（请命名）',reason,summary:'名称过长，需核对原文'}
  return {kind,title,reason,summary:rest}
}

function infer(sentence, isHeading, partial) {
  const line = sentence.replace(/^(?:#{1,6}\s+|[-+*]\s+|\d{1,5}\.\s+|>\s*)?(?:\*\*)?/u,'')
    .replace(/[。！？!?；;]+$/u,'').trim()
  const tagged = labelled(line)
  if (tagged && (!partial || !['事件','设定'].includes(tagged.kind))) return tagged
  if (isHeading || !line || partial) return
  const speaker = line.match(dialogue)?.[1]
  if (speaker) {
    if (unnamed.test(speaker)) return
    return {kind:'人物',title:speaker,reason:'引号前的发言者',summary:speaker+'的发言'}
  }
  if (uncertain.test(sentence) || /^(?:如果|若是|也许|假设|若)/u.test(line)) return
  const event = datedEvent(line)
  if (event) return event
  const rule = regulation(line)
  if (rule) return rule
  if (/[没未不勿别禁]/u.test(line)) return
  const group = line.match(alliance)?.[1]
  if (group && !unclearName.test(group))
    return {kind:'组织',title:group,reason:'组织动词与名称后缀',summary:group+' · 组织线索'}
  const place = line.match(travel)?.[1]
  if (place && !unclearName.test(place))
    return {kind:'地点',title:place,reason:'方位或行程与地名后缀',summary:place+' · 地点线索'}
}

// Work in the original string so offsets still identify repeated sentences and emoji.
// Long literal hits keep the keyword in the window, even at the end of a full page.
function* sentences(text, keyword) {
  for (const match of text.matchAll(/[^。！？!?；;\r\n]+[。！？!?；;]*[”」』"]*/gu)) {
    const raw = match[0]
    const line = raw.trim()
    if (!line) continue
    const hit = keyword ? line.indexOf(keyword) : 0
    if (hit < 0) continue
    let offset = Math.max(0, hit - 199)
    if (/[\uDC00-\uDFFF]/.test(line[offset])) offset--
    const start = match.index + raw.length - raw.trimStart().length + offset
    const excerpt = clip(line.slice(offset),900)
    yield {start,excerpt,partial:excerpt.length < line.length,line}
  }
}

const closeQuote = new Map([['“','”'],['「','」'],['『','』'],['‘','’'],['"','"']])
function updateQuotes(stack,line) {
  for (const m of line.matchAll(/[“”「」『』‘’"]/gu)) {
    if (m[0] === stack.at(-1)) stack.pop()
    else if (closeQuote.has(m[0])) stack.push(closeQuote.get(m[0]))
  }
}

export function* outlineSentences(ref, blocks, keyword = '') {
  const term = keyword.trim()
  if (term.length > 700) throw Error('检索词过长，请缩短到 700 字以内。')
  const chapters = headings(blocks)
  const quotes = []
  for (const [block, row] of blocks.entries()) {
    if (row.kind === '代码' || row.kind === '待提取') continue
    const isHeading = /^(章节|标题)/u.test(row.kind)
    const heading = clip(chapters[block] || ref.chapter || '',160)
    let afterQuote = false
    for (const {start,excerpt,partial,line} of sentences(row.text, term)) {
      const inQuote = quotes.length > 0
      let hint
      if (term) hint = {kind:'设定',title:term,reason:'原句含检索词'}
      else {
        if (!inQuote) hint = infer(excerpt,isHeading,partial)
        // Quotes may span blocks, including an omitted tail beyond the excerpt boundary.
        updateQuotes(quotes,line)
      }
      const anchor = {source:ref.id,key:ref.key,block,start,excerpt}
      yield {hint,heading,at:row.at,anchor,isHeading,partial,inQuote,afterQuote}
      afterQuote = /[”」』’"]$/u.test(line)
    }
  }
}

export function* outline(ref, blocks, keyword = '') {
  for (const {hint,heading,at,anchor,partial} of outlineSentences(ref,blocks,keyword)) {
    if (!hint) continue
    const title = clip(hint.title,60)
    const reason = hint.reason + (partial ? ' · 局部摘录' : '')
    yield {...hint,title,reason,heading,at,anchor}
  }
}

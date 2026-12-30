// Offline comparison over selected, immutable snapshots. Candidates never imply identity or truth.
// Preserve distinct UTF-16 anchors even if the same sentence appears twice.
import { outlineSentences } from './outline.js'
import { words } from './similarity.js'
import { clip } from './replyText.js'
import { readingContext } from './prose.js'

export const limits = { blocks:24000, units:1500000, nodes:320, links:480, perItem:40, hits:10000 }
const names = /^[\p{Script=Han}a-zA-Z·]{1,24}$/u
const weakSubject = /^(?:他|她|它|我|你|谁|这|那|自己|两人|众人|有人|大家|当时|昨日|今天|昨天|突然|随后|后来|最后|于是|如果|据|若|听|曾经|所有|一名|一个|一位|原来|没有|并未|不可|不能|是否|任何|他们|少年|少女|老人|男孩|女孩|船长|导师|国王|主角|朋友|对方)/u
const uncertain = /(?:据说|听说|有人说|(?:说|称|道|答|问|喊|传言|听闻|转述|回答)[，,:：]|传闻|传说|谣传|传言|听闻|似乎|好像|也许|猜测|可能|如果|假如|假使|假设|据传|要是|打算|准备|想要|想去|想加入|希望|计划|会不会|是否|将要|曾说|声称|说过|据称|怀疑|应该|可以|愿意|能够|或许|似要|不知|传出|转述|也许|^若|万一|[？?])/u
const denial = /(?:从来没有|从未|并未|并不|没有|不曾|从不|未曾|不再|并非|不是|未|没|不)$/u
const relation = /^([\p{Script=Han}a-zA-Z·]{1,24}?)(加入|隶属于|隶属|归属|属于|效力于|任职于|创建|组建|创立|成立|领导|率领|管理|管辖|统治|抵达|来到|到达|前往|进入|离开|迁至|位于|坐落于|驻扎在|出生于|生于|出生在|来自|住在|居住在|发生在|发生于|拜访|结识|师从|收养|救下|认识|保护|跟随|背叛|讨厌|喜欢|帮助|杀死|追随)(?:了)?([\p{Script=Han}a-zA-Z·]{1,24})$/u
const groupVerb = /^(?:加入|隶属|归属|属于|效力于|任职于|创建|组建|创立|成立|领导|率领)/u
const placeVerb = /^(?:抵达|来到|到达|前往|进入|离开|迁至|位于|坐落于|驻扎在|出生于|生于|出生在|来自|住在|居住在|管理|管辖|统治|发生)/u
const attribute = /^([\p{Script=Han}a-zA-Z·]{1,20}?)(?:的)?(出生地|故乡|籍贯|出生年|生年|生日|年龄|性别|身份|职业|真实姓名|父亲|母亲|师父|师傅|首都|总部|负责人|领袖|成立年份|所属组织|所属势力)(?:是|为|在|[:：])(.{1,70})$/u
const role = /^(?:身份|职业|地点|组织|类型|设定|简介|所属势力|所属组织|现任|角色|属性|别名)$/u

function clean(str) {
  return str.replace(/^(?:#{1,6}\s+|[-*+>]\s+|\d{1,5}\.\s+)?/u,'')
    .replace(/\*\*/gu,'').replace(/[。！？!?；;]+$/u,'').trim()
}

function roster(graph) {
  const index = new Map()
  for (const node of graph.nodes || []) {
    for (const name of new Set([node.title,...words(node.details?.aliases || '')])) {
      if (!index.has(name)) index.set(name, [])
      index.get(name).push(node)
    }
  }
  return index
}

// Ambiguous graph names are hints for manual resolution, never aliases to merge.
function subject(state, text, kind = '人物') {
  if (!names.test(text) || role.test(text)) return
  const known = state.existing.get(text) || []
  if (known.length === 1 && !state.kinds.has(text)) kind = known[0].kind
  if (state.kinds.has(text)) kind = state.kinds.get(text) || kind
  else if (!known.length) {
    if (weakSubject.test(text)) return
    if (kind === '人物' && /[的和与会才再就想将要可让被把去能曾已在说问向替对称]$/u.test(text)) return
    if (kind === '人物' && (text.length < 2 || text.length > 4) && !/^[a-zA-Z]+$/u.test(text)) return
  }
  return {title:text,kind}
}

function predicate(state, line) {
  const match = line.match(relation)
  if (!match) return
  const [,prefix,verb,object] = match
  const negative = denial.test(prefix)
  const actor = prefix.replace(denial,'').replace(/(?:已经|曾经|终于|正式|再次|曾|已|也)$/u,'')
  if (/[不未没]/u.test(actor)) return
  let kind = '人物'
  if (/^(?:管理|管辖|统治|驻扎在)/u.test(verb) && /[会盟国团]$/u.test(actor)) kind = '组织'
  if (/^(?:位于|坐落于)$/u.test(verb)) kind = '地点'
  if (/^发生/u.test(verb)) kind = '事件'
  const from = subject(state,actor,kind)
  const targetKind = groupVerb.test(verb) ? '组织' : placeVerb.test(verb) ? '地点' : '人物'
  const to = subject(state,object,targetKind)
  if (!from || !to || actor === object) return
  if (!state.kinds.has(object) && !state.existing.has(object)) {
    if (object.length > 10 || /(?:之后|之前|以后|成员|附近|失败|成功|并|然后|却|又|的话|[了过的吧吗呢])$/u.test(object)) return
    if (targetKind === '地点' && !/(?:城邦|崖|原|镇|港|湾|海|村|镇|城|岛|山|塔|河|湖|寨|州|国|省|市|都|郡|关|门|谷|庄|宫|堡|站|院|寺|沙漠|大陆|半岛|山脉|码头|平原|海峡|群岛|森林)$/u.test(object)) return
    if (targetKind === '组织' && !/(?:会|团|队|局|部|帮|盟|社|军|门|派|司|族|院|组织|集团|王朝|协会|联盟)$/u.test(object)) return
  }
  return {from,to,label:verb,negative}
}

function taggedFact(line, hint) {
  if (!hint?.reason.startsWith('原文标注')) return
  const fields = line.slice(line.indexOf(hint.title)+hint.title.length).replace(/^[，,:：—\s]+/u,'')
  if (!fields) return
  const key = fields.match(/^([^：:，,]{1,8})[：:](.+)$/u)
  if (key) return [key[1],key[2]]
  if (hint.kind === '人物' && /^[\p{Script=Han}]{2,12}$/u.test(fields)) return ['身份',fields]
  return ['条目说明',fields]
}

function fieldFact(state,line) {
  const match = line.match(attribute)
  if (!match) return
  const [,title,key,value] = match
  const kind = /^(?:领袖|总部|成立年份|负责人)$/u.test(key) ? '组织' : key === '首都' ? '地点' : '人物'
  const node = subject(state,title,kind)
  if (!node) return
  return {node,fact:[key,value]}
}

function sourceRow(row, baseline, reason, type = 'direct', fact) {
  const {anchor,heading,at} = row
  return {anchor,heading,at,baseline,type,fact,reason:reason + (row.partial ? ' · 局部摘录' : '')}
}

function addEvidence(state, item, evidence) {
  if (!item) return
  if (item.evidence.length >= limits.perItem) {
    state.stats.capped++
    state.stats.truncated = item.capped = true
    return
  }
  const a = evidence.anchor
  const same = e => e.anchor.source === a.source && e.anchor.block === a.block && e.anchor.start === a.start
  if (item.evidence.some(e => same(e) && (e.type === evidence.type || evidence.type === 'mention') &&
      !(e.relation && evidence.fact) && !(e.fact && evidence.relation))) return
  if (evidence.type === 'direct') item.evidence = item.evidence.filter(e => !same(e) || e.type !== 'mention')
  item.evidence.push(evidence)
  const id = a.source+'#'+a.block+'#'+a.start
  if (!state.anchors.has(id)) {
    if (state.text.has(a.excerpt)) state.stats.duplicates++
    state.anchors.add(id)
    state.text.add(a.excerpt)
  }
}

function addNode(state, candidate, evidence) {
  const {nodes,kinds,existing} = state
  const {title,kind} = candidate
  const key = kind+'#'+title
  if (!nodes.has(key)) {
    if (nodes.size >= limits.nodes) {
      state.stats.truncated = true
      return
    }
    const existingIds = (existing.get(title) || []).map(n => n.id)
    const node = {id:'n'+nodes.size,title,kind,existingIds,evidence:[]}
    nodes.set(key,node)
    if (!kinds.has(title)) kinds.set(title,kind)
    else if (kind !== kinds.get(title)) kinds.set(title,null)
  }
  const node = nodes.get(key)
  addEvidence(state,node,evidence)
  return node
}

function addRelation(state, parsed, evidence) {
  const {links} = state
  evidence.relation = true
  evidence.summary = [parsed.from.title,parsed.label,parsed.to.title].join(' → ')
  const from = addNode(state,parsed.from,evidence)
  const to = addNode(state,parsed.to,evidence)
  if (!from || !to) return
  const {label} = parsed
  const key = from.id+'#'+label+'#'+to.id
  if (!links.has(key)) {
    if (links.size >= limits.links) {
      state.stats.truncated = true
      return
    }
    links.set(key,{id:'l'+links.size,from:from.id,to:to.id,label,evidence:[]})
  }
  evidence.linkId = links.get(key).id
  addEvidence(state,links.get(key),evidence)
}

function kinship(state, line) {
  const m = line.match(/^([\p{Script=Han}·]{2,6})是([\p{Script=Han}·]{2,6})的(师父|老师|徒弟|弟子|父亲|母亲|哥哥|姐姐|妹妹|弟弟|朋友|盟友|同伴|对手|宿敌)$/u)
  if (!m) return
  const from = subject(state,m[1])
  const to = subject(state,m[2])
  if (from && to && m[1] !== m[2]) return {from,to,label:m[3]}
}

function clauses(state, row, baseline, rumor) {
  const {excerpt,start} = row.anchor
  let previous
  let found = false
  for (const part of excerpt.matchAll(/[^，,]+/gu)) {
    let phrase = clean(part[0])
    if (rumor) phrase = phrase.replace(/^(?:据说|听说|传闻|传说|谣传|听闻|也许|可能)/u,'')
    const tail = phrase.replace(/^(?:并且|并|随后|又|接着|然后)/u,'')
    let parsed = predicate(state,tail) || kinship(state,tail)
    let continued = false
    // Inherit the actor only when the next phrase starts with a recognized verb.
    if (!parsed && previous) {
      const next = predicate(state,previous+tail)
      if (next?.from.title === previous) {
        parsed = next
        continued = true
      }
    }
    previous = parsed?.from.title
    if (!parsed) continue
    found = true
    const source = continued || rumor || part[0] === excerpt ? row :
      {...row,anchor:{...row.anchor,excerpt:part[0],start:start+part.index}}
    if (rumor || parsed.negative) {
      const reason = rumor ? '转述或假设，不能据此建立关系' : '原文否定了此关系'
      const evidence = sourceRow(source,baseline,reason,rumor ? 'rumor':'negative')
      state.cautions.push({parsed,evidence})
    } else {
      addRelation(state,parsed,sourceRow(source,baseline,'原句明确两端及关系「'+parsed.label+'」'))
    }
  }
  return found
}

function readNarration(state,row,baseline,observe,line) {
  const blocked = row.inQuote || /[“”「」『』‘’"]/u.test(line) || uncertain.test(line)
  const entries = observe(row,line,blocked)
  for (const detail of entries) {
    const item = {kind:detail.kind || '人物',title:detail.name}
    const e = sourceRow(detail.row || row,baseline,detail.reason,detail.type,detail.fact)
    e.summary = detail.summary
    e.place = detail.place
    e.ambiguous = detail.ambiguous
    if (detail.previous) e.context = sourceRow(detail.previous,baseline,'相邻主语，需人工确认','context')
    addNode(state,item,e)
  }
}

function collect(state, row, baseline, observe) {
  const {hint, anchor} = row
  const line = clean(anchor.excerpt)
  readNarration(state,row,baseline,observe,line)
  if (row.inQuote || (row.isHeading && !hint?.reason.startsWith('原文标注'))) return
  if (hint?.reason.includes('发言者')) {
    addNode(state,hint,sourceRow(row,baseline,hint.reason,'speech'))
    return
  }
  if (/[“”「」『』‘’"]/u.test(line) || row.partial) return
  const rumor = uncertain.test(line)
  const linked = clauses(state,row,baseline,rumor)
  if (rumor || (linked && hint?.kind !== '事件')) return
  const fact = fieldFact(state,line)
  if (fact) {
    addNode(state,fact.node,sourceRow(row,baseline,'明确属性「'+fact.fact[0]+'」','direct',fact.fact))
    return
  }
  if (!hint) return
  if (!hint.reason.startsWith('原文标注') && /[不未没]/u.test(line) && hint.kind !== '设定') return
  if (hint.kind === '组织' || hint.kind === '地点') hint.title = hint.title.replace(/^了/u,'')
  const evidence = sourceRow(row,baseline,hint.reason,'direct',taggedFact(line,hint))
  if (hint.summary && (!evidence.fact || hint.kind === '设定' || hint.kind === '事件'))
    evidence.summary = hint.summary
  if (hint.rule) {
    const {context,word,action} = hint.rule
    const key = context+'#'+action
    evidence.neutralTitle = clip(context+' · '+action,60)
    evidence.fact = ['同一条件',/^(?:不得|严禁|禁止|不许|不可擅自)$/u.test(word) ? '禁止' : '要求']
    if (!state.rules.has(key)) state.rules.set(key,hint.title)
    hint.title = state.rules.get(key)
  }
  addNode(state,{kind:hint.kind,title:clip(hint.title,60)},evidence)
}

// Negative and speculative phrases can contest an explicit link, but cannot create one.
function attachCautions(state) {
  for (const {parsed,evidence} of state.cautions) {
    const {from,to,label} = parsed
    const a = state.nodes.get(from.kind+'#'+from.title)
    const b = state.nodes.get(to.kind+'#'+to.title)
    addEvidence(state,a,evidence)
    if (!a || !b) continue
    addEvidence(state,state.links.get(a.id+'#'+label+'#'+b.id),evidence)
  }
}

function issue(status,reason) { return {status,reason} }

function factConflict(evidence) {
  const values = new Map()
  for (const e of evidence) {
    if (!e.fact) continue
    const [attribute,value] = e.fact
    if (!values.has(attribute)) values.set(attribute,value)
    const previous = values.get(attribute)
    if (value === previous) continue
    const label = attribute === '同一条件' ? '规则相反' : '疑似差异'
    return issue('conflict',label+' · '+attribute+'「'+clip(previous,26)+'」与「'+clip(value,26)+'」，核对对象、时间与适用范围')
  }
}

function judge(state, item) {
  const direct = item.evidence.filter(e => e.type === 'direct')
  if (item.from && item.evidence.some(e => e.type === 'negative'))
    return issue('conflict','同一方向的关系同时出现肯定与否定。请核对时段和叙事视角')
  if (item.evidence.some(e => e.ambiguous)) return issue('conflict','文中有两个同名人物，请分别命名，避免合成一个人')
  const scenes = new Set(direct.map(e=>e.place).filter(Boolean))
  if (scenes.size > 1) return issue('conflict','同名出现在不同场景，核对是否需要拆为不同对象')
  const conflict = factConflict(direct)
  if (conflict) return conflict
  if (item.title && !state.kinds.get(item.title))
    return issue('conflict','同名条目出现不同类型，需核对是否为同一对象')
  if (item.existingIds?.length > 1)
    return issue('review','已有多个同名或同别名对象，不自动合并')
  if (item.capped) return issue('review','该项出处超过上限，请缩小范围复核')
  if (!direct.length) return issue('review','只有间接线索，请对照原文判断。')
  if (!state.stats.baselineId) return issue('review','来自所选正文，请确认是否保留。')
  const base = direct.filter(e => e.baseline)
  const other = direct.filter(e => !e.baseline)
  if (!base.length || !other.length) {
    if (state.stats.partial) return issue('review','本次扫描不完整，尚不能判断缺项')
    if (item.evidence.some(e => e.baseline !== !!base.length))
      return issue('review','另一侧只有发言、转述或否定，待人工复核')
    return issue('missing',base.length ? '仅基准提及，选中正文未检出' : '正文有线索，基准未检出')
  }
  if (item.from) return issue('aligned','基准和正文均有相同方向和动词的陈述')
  const same = base.some(a => other.some(b =>
    a.anchor.excerpt === b.anchor.excerpt || (a.fact && b.fact && a.fact[0] === b.fact[0] && a.fact[1] === b.fact[1])))
  if (same) return issue('aligned','基准与正文有相同原句或明确属性，其他细节仍需核对')
  return issue('review','两侧名称相同，缺少相同陈述或属性，身份待确认')
}

function scan(state, doc) {
  const {stats} = state
  const blocks = []
  for (const b of doc.blocks || []) {
    if (stats.blocks >= limits.blocks || stats.units + b.text.length > limits.units) {
      stats.truncated = true
      break
    }
    stats.blocks++
    stats.units += b.text.length
    if (b.kind === '代码' || b.kind === '待提取' || !b.text.trim()) stats.skipped++
    blocks.push(b)
  }
  if (!blocks.length) {
    stats.skippedDocs++
    return
  }
  const baseline = doc.ref.id === stats.baselineId
  const observe = readingContext()
  for (const row of outlineSentences(doc.ref,blocks)) {
    if (state.anchors.size + state.cautions.length >= limits.hits) {
      stats.truncated = true
      break
    }
    if (row.partial) stats.longSentences++
    collect(state,row,baseline,observe)
  }
}

export function crossCheck(docs, graph, baselineId = '') {
  if (baselineId && !docs.some(d => d.ref.id === baselineId)) throw Error('基准资料不在本轮选区。')
  const stats = {
    baselineId, documents:docs.length, blocks:0, units:0, skipped:0, skippedDocs:0,
    totalBlocks:docs.reduce((n,d) => n+(d.blocks?.length || 0),0),
    longSentences:0, truncated:false, capped:0, duplicates:0
  }
  const state = {
    stats, existing:roster(graph), kinds:new Map(), rules:new Map(), nodes:new Map(),
    links:new Map(), anchors:new Set(), text:new Set(), cautions:[]
  }
  for (const doc of docs) scan(state,doc)
  attachCautions(state)
  stats.evidence = state.anchors.size
  stats.partial = !!(stats.truncated || stats.skipped || stats.skippedDocs || stats.longSentences)
  const nodes = [...state.nodes.values()]
  const links = [...state.links.values()]
  for (const item of [...nodes,...links]) {
    item.evidence.sort((a,b) => Number(b.type === 'direct') - Number(a.type === 'direct'))
    Object.assign(item,judge(state,item))
    if (item.status === 'conflict' && item.evidence[0]?.neutralTitle) {
      item.title = item.evidence[0].neutralTitle
      item.existingIds = (state.existing.get(item.title) || []).map(n => n.id)
    }
  }
  return {nodes,links,stats}
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = ({data}) => {
    try {
      self.postMessage(crossCheck(data.docs, data.graph, data.baseline))
    } catch (error) {
      self.postMessage({error:error.message})
    }
  }
}

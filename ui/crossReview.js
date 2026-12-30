// A grouped name is only a proposed identity. Authors choose evidence and endpoints before preview.
import { $, el, button, modal, uid } from './ui.js'
import { reader } from './evidence.js'
import { layoutFor } from './local.js'
import { planGraph, anchorId } from './graphPlan.js'
import { previewGraph } from './graphPreview.js'
import { profileText, refreshProfiles, withContext } from './prose.js'

const names = {conflict:'有出入',missing:'单侧提及',review:'待核对',aligned:'说法一致'}
const voices = {speech:'发言',rumor:'传闻',negative:'否定',direct:'原句',context:'指代待核',mention:'文中提及'}

function title(s,row) {
  if (row.from) return title(s,s.byId.get(row.from)) + ' → ' + row.label + ' → ' + title(s,s.byId.get(row.to))
  return s.available.get(row.attach)?.title || row.title || '未命名'
}

function directText(row) {
  return profileText(row.evidence)
}

function reset(row) {
  row.checked = row.resolved = row.edited = false
  row.attach = ''
  // One occurrence can support two objects and their relation. Their decisions are independent.
  const described = !row.from && row.evidence.some(e => !e.relation && e.type === 'direct')
  row.evidence = row.evidence.map(e => ({...e,keep:e.type === 'direct' && (!described || !e.relation)}))
  row.evidence.sort((a,b) => Number(!!b.fact)-Number(!!a.fact))
  if (!row.from) row.text = directText(row)
}

function count(s) {
  const nodes = s.nodes.filter(n => n.checked).length
  const links = s.links.filter(l => l.checked).length
  const invalid = nodes > 100 || links > 200
  const hidden = nodes + links - s.visible.filter(r => r.checked).length
  s.preview.disabled = !nodes || invalid
  s.summary.textContent = invalid ? '每批最多 100 张卡片、200 条关系' :
    '已选 ' + nodes + ' 张卡片 · ' + links + ' 条关系' + (hidden ? '（筛选隐藏了 '+hidden+' 项）' : '')
}

function invalidate(s,row) {
  row.resolved = false
  if (!row.from) {
    for (const link of s.links) {
      if (link.from !== row.id && link.to !== row.id) continue
      link.checked = false
      link.resolved = false
      if (link.check) link.check.checked = false
      if (link.button) link.button.textContent = title(s,link)
      if (link.check) link.check.setAttribute('aria-label','选取 '+title(s,link))
    }
  }
  count(s)
}

function field(name,input) {
  const label = el('label',name)
  input.setAttribute('aria-label',name)
  label.append(input)
  return label
}

function changeName(s,r,wrap) {
  const existing = el('select')
  existing.add(new Option('在当前画布新建卡片',''))
  const found = new Set(r.existingIds)
  const nodes = [...s.available.values()].sort((a,b) => Number(found.has(b.id))-Number(found.has(a.id)))
  for (const [i,n] of nodes.entries()) {
    const hint = found.has(n.id) ? '同名或别名 · ' : ''
    existing.add(new Option(hint+n.title+' · '+n.kind+' #'+(i+1),n.id))
  }
  existing.value = r.attach
  const input = el('input')
  input.value = r.title
  input.maxLength = 100
  const kind = el('select')
  for (const k of new Set([r.kind,'人物','组织','地点','事件','设定','灵感','问题'])) {
    if (k !== '图片') kind.add(new Option(k,k))
  }
  kind.value = r.kind
  function update() {
    r.attach = existing.value
    r.title = input.value.trim()
    if (r.check) r.check.setAttribute('aria-label','选取 '+title(s,r))
    r.kind = kind.value
    r.button.textContent = title(s,r)
    r.meta.textContent = (s.available.get(r.attach)?.kind || r.kind)+' · '+r.evidence.length+' 处'+(r.attach?' · 追加':'')
    input.disabled = kind.disabled = !!r.attach
    invalidate(s,r)
    refreshProfiles(s.nodes,s.links,s.available)
    if (r.input) r.input.value = r.text
  }
  input.oninput = kind.onchange = () => {
    update()
    const check = s.detail.querySelector('.crossDecision input')
    if (check) check.checked = false
  }
  existing.onchange = () => {
    update()
    showDetail(s,r)
  }
  input.disabled = kind.disabled = !!r.attach
  const split = el('div','','crossPair')
  split.append(field('卡片类型',kind),field('卡片名称',input))
  wrap.append(field('放到哪里',existing))
  if (!r.attach) wrap.append(split)
  else {
    const old = s.available.get(r.attach)
    wrap.append(el('small','追加到「'+old.title+'」 · 现有正文保持不变'),
      el('blockquote',old.body || '这个对象暂无正文。','crossOld'))
  }
  const text = el('textarea')
  text.value = r.text
  text.maxLength = 1000
  text.oninput = () => {
    r.edited = text.value.trim() !== directText(r)
    r.text = text.value
  }
  wrap.append(field('卡片内容',text))
  r.input = text
}

function linkFields(s,r,wrap) {
  const pair = el('div','','crossPair')
  for (const [key,name] of [['from','起点'],['to','终点']]) {
    const pick = el('select')
    for (const [i,n] of s.nodes.entries()) pick.add(new Option(title(s,n)+' #'+(i+1),n.id))
    pick.value = r[key]
    pick.onchange = () => {
      r[key] = pick.value
      r.status = 'conflict'
      r.reason = '端点已调整，请对照原句重新核实。'
      r.checked = r.resolved = false
      draw(s,r)
    }
    pair.append(field(name,pick))
  }
  const label = el('input')
  label.maxLength = 100
  label.value = r.label
  label.oninput = () => {
    r.label = label.value.trim()
    refreshProfiles(s.nodes,s.links,s.available)
    r.check.setAttribute('aria-label','选取 '+title(s,r))
    r.button.textContent = title(s,r)
  }
  wrap.append(pair,field('关系名称',label),el('small','取消任一端的卡片也会取消连线。添加后，点第一张卡片的「说法与出处」就能找到这条线的原文。'))
}

function separate(s,row,e) {
  const next = {...row,id:uid(),evidence:[e],status:'review',reason:'已拆出一条原文，请命名并核对。'}
  row.evidence = row.evidence.filter(entry => entry !== e)
  next.title = ''
  reset(next)
  s.nodes.splice(s.nodes.indexOf(row)+1,0,next)
  s.byId.set(next.id,next)
  row.checked = false
  if (!row.edited) row.text = directText(row)
  invalidate(s,row)
  for (const link of s.links) {
    if (link.from !== row.id && link.to !== row.id) continue
    if (!link.evidence.some(entry => anchorId(entry.anchor) === anchorId(e.anchor))) continue
    link.status = 'conflict'
    link.reason = '同名对象已拆开，请重新选定这条关系的两端。'
    if (link.evidence.length === 1) {
      if (link.from === row.id) link.from = next.id
      if (link.to === row.id) link.to = next.id
    }
  }
  s.filter.value = ''
  s.query.value = ''
  draw(s,next)
  next.button.scrollIntoView({block:'nearest'})
}

function evidence(s,r,e,confirm) {
  const ref = s.sources.get(e.anchor.source)
  const card = el('div','','crossQuote')
  const pick = el('input')
  pick.type = 'checkbox'
  pick.checked = e.keep
  const heading = ref.path.split('/').at(-1).replace(/\.[^.]+$/, '') === e.heading ? '' : e.heading
  const caption = [e.baseline ? '基准' : '',voices[e.type],ref.path,ref.edition,heading,e.at].filter(Boolean).join(' · ')
  pick.setAttribute('aria-label','保留出处 '+caption)
  const label = el('label')
  label.append(pick,el('span',caption))
  const actions = el('div','','crossQuoteTools')
  const open = button('核对原文',() => reader('',ref,e.anchor,'',() => show(s),'返回交叉核对'))
  actions.append(el('small',e.reason),open)
  if (!r.from && r.evidence.length > 1) actions.append(button('拆为新对象',() => separate(s,r,e)))
  pick.onchange = () => {
    e.keep = pick.checked
    confirm.checked = r.resolved = false
    if (!r.from && !r.edited) r.input.value = r.text = directText(r)
  }
  card.append(label)
  if (e.context) card.append(el('small','可能指向前句 · '+e.context.anchor.excerpt))
  card.append(el('blockquote',e.anchor.excerpt),actions)
  return card
}

function showDetail(s,r) {
  $('formError').textContent = ''
  s.current?.button?.classList.remove('active')
  s.current = r
  r.button.classList.add('active')
  const detail = s.detail
  const status = el('strong',names[r.status]+' · '+r.reason,'crossReason')
  status.dataset.state = r.status
  const editor = el('section','','crossEdit')
  const confirm = el('input')
  confirm.type = 'checkbox'
  confirm.checked = r.resolved
  confirm.onchange = () => {
    r.resolved = confirm.checked
    $('formError').textContent = ''
  }
  const accept = el('label','','crossDecision')
  accept.append(confirm,'我已核对，只保留勾选的原句')
  accept.hidden = r.status !== 'conflict'
  if (r.from) linkFields(s,r,editor)
  else changeName(s,r,editor)
  const quotes = el('div','','crossQuotes')
  quotes.append(...r.evidence.map(e => evidence(s,r,e,confirm)))
  detail.replaceChildren(status,quotes,accept,editor)
  detail.scrollTop = 0
}

function itemButton(s,r) {
  const box = el('div','','crossItem')
  const check = r.check = el('input')
  check.type = 'checkbox'
  check.checked = r.checked
  check.setAttribute('aria-label','选取 '+title(s,r))
  check.onchange = () => {
    $('formError').textContent = ''
    r.checked = check.checked
    if (!r.checked && !r.from) invalidate(s,r)
    if (r.checked && r.from) {
      // A line requires both endpoints. Make the effect visible and reversible.
      for (const id of [r.from,r.to]) {
        const endpoint = s.byId.get(id)
        endpoint.checked = true
        if (endpoint.check) endpoint.check.checked = true
      }
    }
    showDetail(s,r)
    count(s)
  }
  const open = r.button = button(title(s,r),() => showDetail(s,r))
  const tag = el('small',names[r.status])
  tag.dataset.state = r.status
  const line = el('div','','crossItemText')
  const hint = r.attach ? ' · 追加' : r.existingIds?.length ? ' · 已有同名或别名' : ''
  r.meta = el('small',(r.from ? '关系' : r.kind)+' · '+r.evidence.length+' 处'+hint)
  line.append(open,r.meta)
  box.append(check,line,tag)
  return box
}

function draw(s,focus = s.current) {
  const filter = s.filter.value
  const q = s.query.value.trim().toLowerCase()
  const rows = s.visible = [...s.nodes,...s.links].filter(r => {
    if (filter === 'links' && !r.from) return false
    if (filter === 'checked' && !r.checked) return false
    if (names[filter] && r.status !== filter) return false
    return !q || title(s,r).toLowerCase().includes(q) || r.evidence.some(e => e.anchor.excerpt.toLowerCase().includes(q))
  })
  s.list.replaceChildren(...rows.map(r => itemButton(s,r)))
  if (rows.length) showDetail(s,rows.includes(focus) ? focus : rows[0])
  else s.detail.replaceChildren(el('p','没有匹配项。调整筛选或检索词后重试。'))
  count(s)
}

function suggest(s) {
  const safe = r => !r.capped && r.status !== 'conflict' && r.evidence.some(e => e.keep && e.type === 'direct')
  const visible = new Set(s.visible)
  const before = s.visible.filter(r => r.checked).length
  for (const n of s.nodes) {
    if (visible.has(n) && safe(n) && !n.existingIds?.length && n.title && !n.edited) n.checked = true
  }
  for (const l of s.links) {
    if (visible.has(l) && safe(l) && s.byId.get(l.from).checked && s.byId.get(l.to).checked) l.checked = true
  }
  draw(s)
  if (before === s.visible.filter(r => r.checked).length)
    s.summary.textContent += ' · 没有新增勾选，请逐项核对原句'
}

function preview(s) {
  if (s.api.current() !== s.world) throw Error('世界已变化，请重新打开资料库核对。')
  const accepted = items => items.filter(r => r.checked).map(r => {
    const refs = r.evidence.filter(e => e.keep)
    const unresolved = r.status === 'conflict' && !r.resolved
    if (unresolved || !refs.length) {
      if (!s.visible.includes(r)) s.filter.value = s.query.value = ''
      draw(s,r)
      r.button.scrollIntoView({block:'nearest'})
      if (unresolved) throw Error('请先核对「'+title(s,r)+'」的差异，或取消选取。')
      throw Error('请在右侧为「'+title(s,r)+'」至少勾选一条原句，或取消左侧的勾选。')
    }
    const {id,title:name,kind,attach,text,from,to,label,reason} = r
    const trace = r.status === 'conflict' ? '差异已人工核对，仅保留所选出处' : reason
    return {id,title:name,kind,attach,text,edited:r.edited,from,to,label,reason:trace,evidence:withContext(refs)}
  })
  refreshProfiles(s.nodes,s.links,s.available)
  const plan = planGraph(s.world,accepted(s.nodes),accepted(s.links),s.api.freeSpot())
  previewGraph(s,plan,() => show(s))
}

function show(s) {
  if (s.api.current() !== s.world) return s.back()
  refreshProfiles(s.nodes,s.links,s.available)
  const leave = next => () => {
    if (s.draft) rememberComparison(s)
    next()
  }
  modal('选出要放上画布的卡片和关系',[s.box],[s.summary,button('调整范围',leave(s.restart)),button('返回',leave(s.back)),s.preview])
  draw(s)
}

// Only round-trip one-to-one cards. Split identities and differences stay in the review.
function cardState(r) {
  return JSON.stringify([r.title,r.kind,r.text,r.edited,r.checked,r.attach,r.evidence.map(e => e.keep)])
}

function copyCard(from,to) {
  const {title,kind,text,edited,checked,attach} = from
  Object.assign(to,{title,kind,text,edited,checked,attach})
  const kept = new Set(from.evidence.filter(e => e.keep).map(e => anchorId(e.anchor)))
  for (const e of to.evidence) e.keep = kept.has(anchorId(e.anchor))
}

function rememberComparison(s) {
  const shared = []
  for (const {node,note,before} of s.pairs) {
    if (node.evidence.length !== note.evidence.length) continue
    if (cardState(node) !== before) {
      copyCard(node,note)
      note.changed = true
    }
    shared.push({node,note,prior:cardState(note)})
  }
  for (const pair of s.pairs) pair.before = cardState(pair.node)
  const lines = s.links.filter(r => r.checked).length
  s.draft.message = lines ? '已暂存 '+lines+' 条关系。这里仅添加卡片，要一起连线请点「核对设定与关系」。' :
    '卡片可在这里继续整理。拆分和差异留在「核对设定与关系」中，关闭后不保留。'
  s.draft.resume = () => {
    for (const {node,note,prior} of shared) {
      if (cardState(note) === prior) continue
      if (note.attach && !s.available.has(note.attach)) {
        node.checked = false
        node.reason = '先前选择的卡片在这里不可编辑。请选择其他卡片。'
        invalidate(s,node)
        continue
      }
      const invalidateLinks = !note.checked || node.attach !== note.attach || node.kind !== note.kind
      copyCard(note,node)
      if (invalidateLinks) invalidate(s,node)
    }
    show(s)
  }
}

function applyChoices(s,node) {
  const note = s.draft?.rows.find(r => r.original === node.title && r.originalKind === node.kind)
  if (!note) return
  if (note.checked || note.changed) copyCard(note,node)
  if (note.attach && !s.available.has(note.attach)) {
    node.attach = ''
    node.checked = false
    node.reason = '先前选择的卡片在这里不可编辑。请选择其他卡片。'
    return
  }
  if (note.conflict || node.status === 'conflict' || note.evidence.length !== node.evidence.length) return
  const keys = new Set(note.evidence.map(e => anchorId(e.anchor)))
  if (keys.size === node.evidence.length && node.evidence.every(e => keys.has(anchorId(e.anchor))))
    s.pairs.push({node,note,before:cardState(node)})
}

export function showComparison(session, data) {
  const {stats,nodes,links} = data
  const {world,config} = session
  const box = el('div','','crossPanel')
  const query = el('input')
  query.type = 'search'
  query.placeholder = '查卡片、关系或原句'
  query.setAttribute('aria-label','筛选核对结果')
  const filter = el('select')
  filter.setAttribute('aria-label','核对状态')
  for (const [k,v] of Object.entries({'':'全部线索',...names,links:'仅关系',checked:'已勾选'})) filter.add(new Option(v,k))
  for (const r of [...nodes,...links]) reset(r)
  const existing = layoutFor(world.graph,world.view.canvasId || 'root').filter(n => !n.pinned)
  const s = {...session,nodes,links,box,query,filter,byId:new Map(nodes.map(n => [n.id,n])),
    sources:new Map(session.refs.map(r => [r.id,r])),available:new Map(existing.map(n => [n.id,n])),
    summary:el('small','','crossSummary'),list:el('div','','crossList'),detail:el('div','','crossDetail')}
  s.pairs = []
  for (const n of nodes) applyChoices(s,n)
  const scope = stats.partial ? '仅读到部分内容' : config.extent
  const coverage = stats.blocks+' 段 · '+stats.evidence+' 处线索'
  const issues = [...nodes,...links].filter(r => r.status === 'conflict').length
  const info = [s.sources.get(config.baseline)?.path || '只看正文',scope,coverage,issues+' 项有出入',
    nodes.length+' 张卡片',links.length+' 条关系',stats.duplicates+' 处重复原句']
  const caption = el('small',info.join(' · '),'crossCaption')
  caption.title = caption.textContent
  box.append(caption,el('small','「帮我勾选」只选当前列表里没有出入的直接线索。选中一条关系会同时勾选两张卡片。预览后才会添加。'))
  if (stats.partial) box.append(el('small','未覆盖全部资料 · 跳过 '+stats.skippedDocs+' 份、'+stats.skipped+
    ' 段，长句节选 '+stats.longSentences+' 处。'+(stats.truncated?'已达处理上限，请分批核对。':''),'crossWarn'))
  const bar = el('div','','crossTools')
  bar.append(query,filter,button('帮我勾选',() => suggest(s)),button('清空勾选',() => {
    for (const r of [...nodes,...links]) r.checked = false
    draw(s)
  }))
  query.oninput = () => draw(s)
  filter.onchange = () => draw(s)
  const body = el('div','','crossBody')
  body.append(s.list,s.detail)
  box.append(bar,body)
  s.summary.setAttribute('role','status')
  s.preview = button('预览画布',() => {
    $('formError').textContent = ''
    try { preview(s) } catch (error) { $('formError').textContent = error.message }
  },'primary')
  show(s)
}

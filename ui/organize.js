// The library groups candidate subjects before editing. Only literal search returns individual excerpts.
import { $, el, button, modal, dismiss, notice, uid, dialogSession, dialogError } from './ui.js'
import { outline } from './outline.js'
import { isImage } from './versionReview.js'
import { reader } from './evidence.js'
import { MAX_TITLE } from './replyText.js'
import { anchorId, describeEvidence, profileText, refreshProfiles, withContext } from './prose.js'
import { analyzeSelection, startComparison } from './crossView.js'
import { showComparison } from './crossReview.js'
import { claimNodes } from './claimNodes.js'

const kinds = ['人物','地点','组织','事件','设定']
const origin = (s,e) => {
  const ref = s.sources.get(e.anchor.source)
  const file = ref.path.split('/').at(-1).replace(/\.[^.]+$/,'')
  return [ref.path,ref.edition,e.heading !== file && e.heading,e.at].filter(Boolean).join(' · ')
}

function alreadyUsed(graph) {
  const titles = new Map(graph.nodes.map(n => [n.id,n.title]))
  const used = new Map()
  for (const claim of graph.claims) {
    for (const e of claim.evidence) {
      const key = anchorId(e)
      if (!used.has(key)) used.set(key,new Set())
      for (const id of claimNodes(claim)) used.get(key).add(titles.get(id))
    }
  }
  return used
}

function profile(s,node) {
  const evidence = node.evidence.filter(e => !s.used.get(anchorId(e.anchor))?.has(node.title))
  s.recorded += node.evidence.length - evidence.length
  if (!evidence.length) return
  const direct = evidence.filter(e => e.type === 'direct')
  const descriptive = direct.some(e => !e.relation)
  const conflict = node.status === 'conflict'
  const entries = evidence.map(e => ({
    ...e,keep:!conflict && (direct.length ? e.type === 'direct' && (!descriptive || !e.relation) :
      e.type === 'speech' || e.type === 'mention')
  }))
  return {...node,original:node.title,originalKind:node.kind,evidence:entries,conflict,text:profileText(entries),checked:false,attach:''}
}

async function* excerpts(s,term) {
  for (const ref of s.refs) {
    if (!s.live()) return
    if (isImage(ref)) { s.partial = true; continue }
    const blocks = await s.api.rpc('sourceBlocks',{id:s.world.id,hash:ref.key})
    if (!s.live()) return
    if (blocks.some(b => b.kind === '待提取' || b.kind === '代码')) s.partial = true
    for (const row of outline(ref,blocks,term)) {
      if (s.used.has(anchorId(row.anchor))) { s.recorded++; continue }
      const entry = {...row,type:'excerpt',keep:true}
      yield {...row,evidence:[entry],text:row.anchor.excerpt,attach:'',checked:false}
    }
  }
}

function field(name,control) {
  const label = el('label',name)
  control.setAttribute('aria-label',name)
  label.append(control)
  return label
}

function quote(s,r,e,text) {
  const line = el('section','','profileQuote')
  const keep = el('input')
  keep.type = 'checkbox'
  keep.checked = e.keep
  keep.setAttribute('aria-label','采用 '+origin(s,e))
  const heading = el('label')
  heading.append(keep,el('span',describeEvidence(e)))
  const ref = s.sources.get(e.anchor.source)
  const open = button('核对原文',() => reader('',ref,e.anchor,'',() => show(s),'返回整理'))
  const info = el('div','','outlineOrigin')
  info.append(el('small',origin(s,e)),open)
  line.append(heading)
  if (e.context) line.append(el('small','可能指向上一句中的人物，请先核对。'),
    el('blockquote',e.context.anchor.excerpt))
  if (e.type !== 'excerpt') line.append(el('blockquote',e.anchor.excerpt))
  line.append(info)
  keep.onchange = () => {
    e.keep = keep.checked
    r.changed = true
    if (!r.edited) text.value = r.text = profileText(r.evidence)
    $('formError').textContent = ''
  }
  return line
}

function detail(s,r) {
  const title = el('input')
  title.value = r.title
  title.maxLength = MAX_TITLE
  const kind = el('select')
  for (const name of new Set([...kinds,r.kind])) kind.add(new Option(name,name))
  kind.value = r.kind
  const pair = el('div','','outlinePair')
  pair.append(field('卡片类型',kind),field('卡片名称',title))
  const text = el('textarea')
  text.maxLength = 1000
  text.value = r.text
  text.placeholder = '勾选下方原句，或写下你对这项设定的理解'
  const attach = el('select')
  attach.add(new Option('在画布上新建一张卡',''))
  for (const [i,n] of s.world.graph.nodes.entries()) {
    attach.add(new Option('补充到 '+n.title+' · '+n.kind+' #'+(i+1),n.id))
  }
  attach.value = r.attach
  const warning = el('small','','outlineWarn')
  function sync() {
    $('formError').textContent = ''
    r.title = title.value.trim()
    r.kind = kind.value
    r.attach = attach.value
    title.disabled = kind.disabled = !!r.attach
    const duplicate = s.world.graph.nodes.some(n => n.title === r.title)
    warning.textContent = !r.attach && duplicate ? '已有同名卡片。可改名，也可选一张已有的卡片补充。' :
      r.attach ? '只补充新说法，已有正文保持不变。' : '原文留在资料库，卡片上可以随时查看出处。'
    r.open.textContent = r.title || '未命名'
    r.meta.textContent = brief(r)
    r.pick.setAttribute('aria-label','选取 '+r.title)
    summarize(s)
  }
  title.oninput = kind.onchange = attach.onchange = () => {
    r.changed = true
    sync()
    if (!s.query) {
      refreshProfiles(s.rows,s.data.links,s.existing)
      text.value = r.text
    }
  }
  text.oninput = () => {
    r.edited = r.changed = true
    r.text = text.value
    $('formError').textContent = ''
  }
  const heading = el('div','','profileHead')
  heading.append(el('b',s.query ? '手动摘录' : '整理结果'),el('small',r.evidence.length+' 处原文'))
  s.detail.replaceChildren(heading)
  if (r.conflict) s.detail.append(el('p',r.reason+'。请选要保留的原句。同名不同人可在「核对设定与关系」里拆开。','profileConflict'))
  s.detail.append(pair,field('卡片上写什么',text),field('放到哪里',attach),warning)
  const quotes = el('section','','profileQuotes')
  quotes.append(el('b','要保留哪些原句？'),...r.evidence.map(e => quote(s,r,e,text)))
  s.detail.append(quotes)
  s.detail.scrollTop = 0
  sync()
}

function summarize(s) {
  const picked = s.rows.filter(row => row.checked)
  const count = picked.length
  const outside = s.filter.value ? picked.filter(row => row.kind !== s.filter.value).length : 0
  s.clear.hidden = !count
  s.clear.textContent = '取消全部勾选'
  s.clear.title = picked.map(row => row.title).join('、')
  s.save.textContent = '预览所选 · ' + count
  s.save.disabled = !count || count > 20 || s.busy
  if (s.busy) return
  const total = s.rows.reduce((sum,row) => sum+row.evidence.length,0)
  const state = s.done ? (s.partial ? '部分内容已跳过' : '已读完') : '还有更多原句'
  if (count > 20) s.status.textContent = '一次最多添加 20 项，请分批选择。'
  else if (count) {
    const breakdown = [...new Set(picked.map(r => r.kind))].map(k => k+' '+picked.filter(r=>r.kind===k).length)
    s.status.textContent = '已选 '+breakdown.join('、')+(outside ? '（含其他类别 '+outside+' 项）' : '')
  } else s.status.textContent = [s.rows.length+(s.query?' 条摘录':' 张卡片'),total+' 处原文',s.recorded && s.recorded+' 处已收录',state].filter(Boolean).join(' · ')
}

function brief(r) {
  return [r.kind,r.evidence.length+' 处原文',r.conflict ? '有出入' : ''].filter(Boolean).join(' · ')
}

function draw(s) {
  s.list.replaceChildren()
  const rows = s.rows.filter(r => !s.filter.value || r.kind === s.filter.value)
  function choose(r) {
    s.current?.open?.classList.remove('active')
    s.current = r
    r.open.classList.add('active')
    detail(s,r)
  }
  for (const r of rows) {
    const row = el('div','','outlineRow')
    const pick = r.pick = el('input')
    pick.type = 'checkbox'
    pick.checked = r.checked
    pick.setAttribute('aria-label','选取 ' + r.title)
    pick.onchange = () => { r.checked = pick.checked; choose(r) }
    r.open = button(r.title,() => choose(r))
    r.meta = el('small',brief(r))
    const copy = el('div','','profileEntry')
    r.open.title = r.title
    copy.append(r.open,r.meta)
    row.append(pick,copy)
    s.list.append(row)
  }
  if (rows.length) choose(rows.includes(s.current) ? s.current : rows[0])
  else s.detail.replaceChildren(el('p',s.filter.value ? '这一类还没有内容。试试其他类型。' :
    '没找到能单独成卡的内容。可以输入人名、地名或一小段原文，手动摘录。'))
  summarize(s)
}

async function scan(s,more = false) {
  if (s.busy) return
  if (!more) {
    if (s.query && s.rows.some(r => r.checked || r.changed) && !confirm('离开搜索将放弃还没保存的摘录。继续吗？')) {
      s.term.value = s.query
      s.find.textContent = '回到整理结果'
      s.more.disabled = false
      return
    }
    if (!s.query && s.data) s.notes = {rows:s.rows,current:s.current,recorded:s.recorded,partial:s.partial}
    s.rows = []
    s.recorded = 0
    s.partial = false
    s.filter.value = ''
    s.query = s.term.value.trim()
    s.find.textContent = s.query ? '回到整理结果' : '重新整理'
    s.more.disabled = false
    s.stream = s.query ? excerpts(s,s.query) : null
    s.hint.textContent = s.query ? '手动摘录只在本页添加。核对关系时会保留这里的修改，点「返回」可继续摘录。' : '勾选左侧想保留的内容，右侧可以改写。想自动连线？点「核对设定与关系」。'
  }
  const owner = dialogSession()
  s.busy = s.box.inert = s.save.disabled = true
  $('formError').textContent = ''
  try {
    if (!s.query) {
      if (s.notes) Object.assign(s,s.notes)
      else {
        const data = await analyzeSelection(s,s.task,s.status)
        if (!data || owner !== dialogSession()) return
        s.data = data
        s.rows = data.nodes.map(node => profile(s,node)).filter(Boolean)
        s.partial = data.stats.partial
      }
      s.done = true
      s.hint.textContent = s.data.links.length ?
        '找到 '+s.data.links.length+' 条可能的关系。只做卡片就勾选左侧，需要连线请点「核对设定与关系」。' :
        '暂时没找到明确的关系。选好卡片后，也可以在画布上点「添加关系」。'
      if (s.draft?.message) s.hint.textContent = s.draft.message
      if (s.partial) s.hint.textContent += ' 部分内容已跳过。'
    } else {
      for (let n=0;n<100 && s.live();n++) {
        const next = await s.stream.next()
        if (!s.live() || owner !== dialogSession()) return
        s.done = next.done
        if (s.done) break
        s.rows.push(next.value)
      }
    }
    s.more.hidden = s.done
    if (!s.done && s.rows.length >= 500) {
      s.more.hidden = true
      s.hint.textContent = '已显示前 500 条摘录。请缩小查找范围。'
    }
  } catch (error) {
    s.more.hidden = true
    s.done = false
    if (s.live()) dialogError(owner,error)
  } finally {
    s.busy = s.box.inert = false
    if (s.live() && owner === dialogSession()) draw(s)
  }
}

function write(s, graph, rows) {
  const reserved = []
  for (const r of rows) {
    let node = r.attach
    if (!node) {
      node = uid()
      const point = s.api.freeSpot(null,reserved)
      reserved.push(point)
      s.api.addNode(graph,{id:node,kind:r.kind,title:r.title,body:r.text.trim()},point)
    }
    const kept = r.evidence.filter(e => e.keep)
    const speech = kept.every(e => e.type === 'speech')
    graph.claims.push({
      id:uid(),node,text:r.text.trim(),evidence:withContext(kept).map(e => ({...e.anchor,direction:'相关'})),
      layer:{kind:speech ? '角色发言' : '未分类',recorder:'人工校订',
        review:true,truth:'未知',reasoning:s.query ? '手动摘录' : '本机整理 · '+kept.length+' 处原文'}
    })
  }
}

function review(s) {
  const rows = s.rows.filter(r => r.checked)
  if (!rows.length || rows.length > 20) return
  const list = el('section','','outlineReview')
  const known = new Set(s.world.graph.nodes.map(n => n.title))
  for (const r of rows) {
    const existing = s.world.graph.nodes.find(n => n.id === r.attach)
    const kept = r.evidence.filter(e => e.keep)
    const problem = !kept.length ? '请先为「'+r.title+'」选择要保留的原句。' :
      !r.text.trim() || (!existing && !r.title) ? '请填写所选内容的名称和说法。' :
      !existing && known.has(r.title) ? '「'+r.title+'」重名。请改名或选择已有卡片。' : ''
    if (problem) {
      if (s.filter.value && s.filter.value !== r.kind) s.filter.value = ''
      s.current = r
      draw(s)
      r.open.scrollIntoView({block:'nearest'})
      if (!kept.length) s.detail.querySelector('.profileQuotes').scrollIntoView({block:'nearest'})
      throw Error(problem)
    }
    if (!existing) known.add(r.title)
    list.append(el('b',existing ? '补充到 '+existing.title : '新建'+r.kind+' · '+r.title),el('p',r.text),
      el('small',kept.map(e => origin(s,e)).join('　')))
  }
  const save = button('确认添加',null,'primary')
  save.type = 'submit'
  const back = button('返回整理',() => show(s))
  modal('核对 ' + rows.length + ' 条设定线索',[el('small','只添加所选内容和出处，不自动连线。可以整批撤销。'),list],
    [back,save],async () => {
      if (s.world !== s.api.current()) throw Error('世界已变化，请重新打开资料库。')
      back.disabled = true
      try {
        const ok = await s.api.commit(g => write(s,g,rows))
        if (!ok) return false
        if (rows.some(r => !r.attach)) s.api.fit()
        notice('已添加 '+rows.length+' 项，打开卡片可查看出处。',false,true)
      } finally {
        back.disabled = false
      }
    })
}

function toRelations(s) {
  if (s.api.current() !== s.world) return notice('资料已经更新，请从资料库重新打开。')
  if (s.draft?.resume) return s.draft.resume()
  const draft = s.draft = {rows:(s.query ? s.notes?.rows : s.rows) || []}
  const back = () => {
    if (s.data) refreshProfiles(draft.rows,s.data.links,s.existing)
    if (!s.query && draft.message) s.hint.textContent = draft.message
    show(s)
  }
  const restart = () => startComparison(s.api,s.refs,back,undefined,draft)
  if (s.refs.length !== 1 || !s.data?.nodes.length) return restart()
  // With one file the author already chose the input. Reuse the exact analysis and local edits.
  const config = {baseline:'',extent:'当前文稿'}
  showComparison({api:s.api,refs:s.refs,world:s.world,config,back,restart,draft},structuredClone(s.data))
}

function show(s) {
  modal('整理人物与设定',[s.box],[s.status,s.clear,button('返回资料库',s.back),s.more,s.save],null,() => s.task.cancel?.())
  s.task = {}
  draw(s)
}

export function organizeSources(api, refs, back) {
  const world = api.current()
  const box = el('section','','outlineBox')
  const s = {api,refs,world,box,back,rows:[],recorded:0,skipped:0,done:false,sources:new Map(refs.map(ref => [ref.id,ref]))}
  s.live = () => box.isConnected && $('dialog').open && world === api.current()
  s.used = alreadyUsed(world.graph)
  s.existing = new Map(world.graph.nodes.map(n => [n.id,n]))
  s.list = el('div','','outlineList')
  s.detail = el('div','','outlineDetail')
  s.hint = el('small')
  s.status = el('small','','outlineStatus')
  s.status.setAttribute('role','status')
  s.filter = el('select')
  s.filter.setAttribute('aria-label','筛选线索类型')
  for (const name of ['',...kinds]) s.filter.add(new Option(name || '全部类型',name))
  s.filter.onchange = () => draw(s)
  s.term = el('input')
  s.term.type = 'search'
  s.term.placeholder = '输入人名或词句查找原文，留空自动整理'
  s.term.setAttribute('aria-label','原文关键词')
  s.term.maxLength = 80
  s.term.oninput = () => { s.more.disabled = s.term.value.trim() !== s.query }
  s.term.onkeydown = e => {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return
    e.preventDefault()
    scan(s)
  }
  const tools = el('div','','outlineTools')
  const cross = button('核对设定与关系',() => toRelations(s),'crossEntry')
  s.clear = button('取消全部勾选',() => {
    for (const row of s.rows) row.checked = false
    draw(s)
  })
  const find = button('查找原句',() => {
    if (s.query && s.term.value === s.query) s.term.value = ''
    scan(s)
  })
  s.term.addEventListener('input',() => { find.textContent = s.term.value ? '查找原句' : '重新整理' })
  s.find = find
  tools.append(s.term,find,s.filter,cross)
  const body = el('div','','outlineBody')
  body.append(s.list,s.detail)
  box.append(el('small',refs.map(r => r.path).join('、')),tools,s.hint,body)
  s.more = button('继续读取',() => scan(s,true))
  s.more.hidden = true
  s.save = button('',() => {
    try { review(s) } catch (error) { $('formError').textContent = error.message }
  },'primary')
  show(s)
  scan(s)
}

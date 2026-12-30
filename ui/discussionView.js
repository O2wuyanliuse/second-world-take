// 作者主动复制与粘贴，回传仅生成待确认提案。讨论保存在本机，切换窗口后丢弃迟到的界面更新。
import { live, batchId, guardClose } from './replySession.js'
import { $, el, button, modal, dismiss, notice, uid } from './ui.js'
import { parseProposals, excerptMessage, correct, toNode, toRecord, fromRecord,
  reviewProposal, relatedIds, attachDiscussion } from './discussion.js'
import { readableIds } from './discussionReader.js'
import { scopeOf } from './contextPack.js'
import { pending, badge, snapshot, reviewItem, encode, loadReview, saveReview, drain } from './discussionReview.js'
import { contextPanel } from './contextPanel.js'
import { icon } from './icons.js'
import { messageRow, composeArea, howTo, linkMessages } from './discussionMessages.js'

// 未发送的输入只在当前运行期间按世界保留，关闭软件后丢弃。
const drafts = new Map()

// 只提供本次范围中的活动节点。换包会清除勾选，切换阅读或纠正时保留。
function associationPicker(pack, p, row, adopt, changed) {
  if (!pack?.payload.nodes.length) {
    row.append(el('small','当前只建独立节点。需要关联时，先在右栏选择画布范围。'))
    return
  }
  const { nodes } = pack.payload
  const key = pack.payload.snapshot?.hash
  const suggested = p.hints || new Set(relatedIds(p))
  if (key !== p.pickKey) {
    p.pickKey = key
    p.picks = new Set(nodes.filter(n => !n.pinned && suggested.has(n.id)).map(n => n.id))
  }
  const box = el('div','','dsAssociate')
  const count = el('b')
  const links = el('div','','dsChoices')
  const info = el('small')
  const title = adopt ? '关联节点 · 已选 ' : '已选 '
  const find = el('input')
  find.type = 'search'
  find.placeholder = '按名称、正文或编号找关联节点'
  find.setAttribute('aria-label','筛选关联节点')
  const sorted = [...nodes].sort((a,b) => Number(suggested.has(b.id))-Number(suggested.has(a.id)))
  function update() {
    count.textContent = title + p.picks.size
    if (!adopt) {
      info.textContent = '点「确定」保存勾选。只调整本画布可见项，不改正式关系。'
      p.update(p.picks)
      return
    }
    adopt.textContent = p.picks.size ? '新建并关联 ' + p.picks.size + ' 项' : '采纳为节点'
    info.textContent = p.picks.size ? '紫色虚线表示共同推导，不增加正式关系。' : '未勾选，将新建独立节点。'
  }
  function paint() {
    links.replaceChildren()
    const term = find.value.trim().toLowerCase()
    const list = sorted.filter(n => [pack.names.get(n.id),n.body,n.id].join(' ').toLowerCase().includes(term))
    const page = list.slice(0,60)
    if (!term) page.push(...list.slice(60).filter(n => p.picks.has(n.id)))
    for (const n of page) {
      const label = el('label')
      const check = el('input')
      check.type = 'checkbox'
      check.value = n.id
      check.disabled = n.pinned
      check.checked = p.picks.has(n.id)
      check.onchange = () => { if (check.checked) p.picks.add(n.id); else p.picks.delete(n.id); update(); changed?.() }
      const title = pack.names.get(n.id)
      label.title = [title,n.body,n.id].join('\n')
      const hint = n.pinned ? '固定版本 · 只读' : n.id === p.target ? '讨论对象' : suggested.has(n.id) ? (adopt ? '回复引用' : '来源提及') : n.kind
      label.append(check,el('span',title),el('small',hint),el('small',n.body || n.id.slice(0,8)))
      links.append(label)
    }
    if (!list.length || list.length > 60) links.append(el('small',list.length ? '优先显示前 60 项，请搜索其余节点。' : '没有匹配的节点。'))
  }
  find.oninput = paint
  box.append(count,info)
  if (nodes.length > 8) box.append(find)
  box.append(links)
  row.append(box)
  update()
  paint()
}

// 旧版孤立节点仅展示建议，须在编辑器中手动勾选。保留未在当前画布展示的其他关联。
export function discussionEditor(world,node) {
  const source = node?.details?.['来源']
  if (!source?.startsWith('T18 讨论 ·')) return
  const claimId = node.details['讨论推导']
  const claim = world.graph.claims.find(c => c.id === claimId && c.node === node.id)
  const original = claim?.sharedWith || []
  const nodes = scopeOf(world,'canvas').nodes.filter(n => n.id !== node.id && !n.pinned)
  if (!nodes.length) return
  const names = new Map(nodes.map((n,i) => [n.id,'N'+(i+1)+' '+n.title]))
  const visible = new Set(original.filter(id => names.has(id)))
  const hidden = original.filter(id => !names.has(id))
  const box = el('details','','dsEditLinks')
  const summary = el('summary')
  box.append(summary)
  const state = { hints:new Set(nodes.filter(n => source.includes(n.id)).map(n => n.id)),
    picks:new Set(visible), update:picks => {
      summary.textContent = '讨论关联 · 当前画布 ' + picks.size + ' 项' + (hidden.length ? ' · 其他保留 ' + hidden.length + ' 项' : '')
    } }
  associationPicker({payload:{nodes},names},state,box)
  $('fields').append(box)
  return (graph,target) => {
    const picks = [...state.picks]
    if (picks.length === visible.size && picks.every(id => visible.has(id))) return
    const owners = [...picks,...hidden]
    if (claim) {
      const saved = graph.claims.find(c => c.id === claimId && c.node === node.id)
      if (!saved) throw new Error('推导已变化，请重新打开。')
      saved.sharedWith = owners
    } else if (owners.length) {
      attachDiscussion(graph,target,owners,{origin:'manual'},uid(),batchId('T18'))
    }
  }
}

// 旧记录没有处置状态。只从消息原文恢复一次，已有同向同名关系不再重复写入。
function recoverMessage(s,m) {
  if (s.busy || s.proposals.some(p => p.messageId === m.id && p.origin === 'structured')) return
  const {proposals,problems} = parseProposals(m.text,m.id)
  if (!proposals.length) { s.feedback.textContent = problems[0]; return }
  let kept = 0
  const graph = s.api.current().graph
  for (const p of proposals) {
    p.restored = true
    const parts = p.relation?.split('→').map(v => v.trim())
    const match = p.relation ? parts.length === 3 && graph.links.find(l =>
      l.from === parts[0] && l.label === parts[1] && l.to === parts[2]) :
      graph.nodes.find(n => n.title === p.title && n.body === p.text && n.details?.['来源']?.includes(m.id))
    if (match) { p.state = '画布已有'; p.written = match.id; kept++ }
    s.proposals.push(p)
  }
  saveReview(s)
  s.tab = 'context'
  stepDiscussion(s,'找回 '+proposals.length+' 条，画布已有 '+kept+' 条。请核对剩余提案的范围。')
}

function recheck(s,p) {
  if (s.busy || !s.pack?.payload.nodes.length || s.tab !== 'context') {
    s.switchTab('context')
    s.feedback.textContent = '请在右栏核对包含原节点的范围，确认后再点「按当前范围重新核对」。'
    return
  }
  const next = snapshot(s.pack)
  const candidate = {...p,hash:next.hash}
  const result = reviewProposal(candidate,s.pack,s.api.current())
  if (result.error) {
    s.switchTab('context')
    s.feedback.textContent = result.error + ' 请核对范围与原文。'
    return
  }
  // 仅对点选的一项重新确认，不把同批其他旧回复一并授权。
  p.originalHash ??= p.hash
  p.hash = next.hash
  p.rechecked = true
  p.reviewKey = uid()
  s.batches.set(p.reviewKey,next)
  s.redraw()
  saveReview(s)
  s.feedback.textContent = '已核对这条提案的节点编号。请检查内容与关联，再决定是否采纳。'
}

function historyList(s) {
  const box = el('div','','dsProcessed')
  for (const p of s.proposals.filter(p => !['待确认','已纠正'].includes(p.state)).reverse()) {
    const row = el('div','','dsDone')
    const i = s.messages.findIndex(m => m.id === p.messageId)
    const items = p.relation ? s.world.graph.links : s.world.graph.nodes
    const missing = p.written && !items.some(n => n.id === p.written)
    const label = missing ? '当前画布已无此项' : p.state
    row.append(el('small',label+' · '+(p.relation ? '关系' : '节点')+'　'),el('b',p.title),
      button('原文 #'+(i+1),() => s.read(i)))
    if (p.relation) row.append(el('p',p.relation.split('→').map(id =>
      s.world.graph.nodes.find(n => n.id === id.trim())?.title || id.trim()).join(' → ')))
    box.append(row)
  }
  return box
}

function proposalRow(s, p) {
  const row = el('section', '', 'dsProposal')
  const result = reviewItem(s,p)
  const index = s.messages.findIndex(m => m.id === p.messageId)
  const basis = p.hash && !result.error ? readableIds(p.basis,result.pack.names) : p.basis
  const info = [result.note, basis && '依据 ' + basis, p.note && '注释 ' + p.note].filter(Boolean)
  const head = el('div', '', 'dsRow')
  head.append(el('small', p.state, 'dsState'), button('查看消息 #' + (index+1), () => s.read(index)))
  row.append(head, el('h3', p.title), el('p', p.text), el('small', info.join(' · '), 'dsMeta'))
  if (result.preview) row.append(el('b', result.preview, 'dsLink'))
  if (result.error) row.append(el('small', result.error, 'dsError'))
  if (result.changed) row.append(button('按当前范围重新核对',() => recheck(s,p),'dsReviewNow'))
  const actions = el('div', '', 'dsActions')
  const kind = el('select')
  kind.setAttribute('aria-label', '节点类别')
  for (const name of ['设定','人物','地点','组织','事件','灵感','问题']) kind.append(new Option(name,name))
  kind.value = p.kind || '设定'
  kind.onchange = () => { p.kind = kind.value; saveReview(s) }
  const adopt = button(p.relation ? '采纳为关系' : '采纳为节点', () => adoptProposal(s, p, kind.value), 'primary')
  adopt.disabled = !!result.error
  if (!p.relation) {
    if (s.preparing) adopt.disabled = true
    else if (!result.error) associationPicker(result.pack,p,row,adopt,() => saveReview(s))
    actions.append(kind)
  }
  actions.append(adopt, button('纠正误解', () => askCorrection(s,p)), button('否决', () => {
    p.state = '已否决'
    saveReview(s)
    s.feedback.textContent = '已否决「' + p.title + '」，画布保持不变。'
    s.redraw()
  }))
  row.append(actions)
  return row
}

async function adoptProposal(s, p, kind) {
  if (!live(s) || s.busy || !pending(s).includes(p)) return
  const result = reviewItem(s,p)
  if (result.error) { s.redraw(); return }
  const pack = result.pack
  const ids = pack?.payload.nodes.length && p.picks ? [...p.picks] : []
  if (ids.length && (pack.payload.snapshot.hash !== p.pickKey ||
    ids.some(id => !pack.payload.nodes.some(n => n.id === id && !n.pinned)))) {
    s.feedback.textContent = '关联范围已变，请重新选择。'
    return
  }
  const id = uid()
  s.box.inert = s.busy = true
  try {
    if (!await drain(s) || !live(s)) return
    const review = s.persist ? encode(s,{adopt:p,id}) : undefined
    const batch = s.messages.find(m => m.id === p.messageId)?.batch || s.batch
    await s.api.commit(g => {
      if (result.link) g.links.push({ id, ...result.link })
      else {
        const node = toNode(p,id,kind,{batch})
        attachDiscussion(g,node,ids,p,uid(),batch)
        s.api.addNode(g,node,s.api.discussionSpot(ids))
      }
    },'change',{},{review})
    if (!live(s)) return
    p.state = '已采纳'
    p.written = id
    if (review) s.batches = new Map(JSON.parse(review).batches)
    s.scoped.clear()
    badge(pending(s).length)
    s.world = s.api.current()
    const message = result.link ? '已添加关系「' + result.preview + '」' : '已新建' + kind + '节点「' + p.title + '」'
    s.lastNode = result.link ? {id:result.link.from,ids:[result.link.to],edgeId:id} : {id,ids}
    s.feedback.textContent = message + (ids.length ? '，关联 ' + ids.length + ' 个节点' : '') + '。回到画布可撤销。'
    if (pending(s).length) s.feedback.append('还剩 '+pending(s).length+' 条，可继续处理。')
    s.refreshContext()
  } catch (error) {
    if (live(s)) $('formError').textContent = '未能写入 · ' + error.message
  } finally { s.box.inert = s.busy = false }
}

function askCorrection(s,p) {
  const area = el('textarea')
  area.setAttribute('aria-label','纠正说明')
  area.maxLength = 2000
  area.placeholder = '说明哪里理解错了。提案正文保持原样，采纳为节点时说明会记入来源。'
  modal('纠正误解 · ' + p.title, [el('p', p.text), area],
    [button('取消', () => stepDiscussion(s)), button('记下纠正', () => {
      const result = correct(p, area.value)
      if (!result.ok) { $('formError').textContent = result.problems[0]; return }
      Object.assign(p,result.proposal)
      saveReview(s)
      stepDiscussion(s,'已记录纠正，原文保留。')
    },'primary')])
}

function pick(s,m,area) {
  const result = excerptMessage(m.text,area.selectionStart,area.selectionEnd,m.id)
  if (!result.ok) { s.feedback.textContent = '请先在这条消息中拖选一段文字。' + result.problems[0]; return }
  s.proposals.push(...result.proposals)
  saveReview(s)
  s.redraw()
  s.feedback.textContent = '已从选区生成 1 条提案，等待确认。'
  s.list.lastElementChild.scrollIntoView({ block:'nearest' })
}

async function append(s, role, text, anchor) {
  const message = { id:uid(), role, text, at:new Date().toLocaleString('zh-CN',{hour12:false}),
    batch:s.batch, node:'' }
  s.busy = true
  anchor.inert = true
  try {
    if (!await drain(s)) return
    const parsed = role === '助手' ? parseProposals(text,message.id) : null
    const batch = snapshot(s.pack)
    const incoming = parsed?.proposals || []
    const review = encode(s,{incoming,batch})
    if (s.persist) await s.api.rpc('addDiscussion',{id:s.world.id,revision:s.world.revision,message:toRecord(message),review})
    if (!anchor.isConnected || !$('dialog').open || s.api.current()?.id !== s.world.id) return
    s.messages.push(message)
    if (incoming.length && batch) s.batches.set(message.id,batch)
    s.proposals.push(...incoming)
    badge(pending(s).length)
    return {message,parsed}
  } catch (error) {
    if (anchor.isConnected) $('formError').textContent = '消息未能保存 · ' + error.message
  } finally { s.busy = false; anchor.inert = false }
}

function stepDiscussion(s, feedback = '') {
  if (s.busy || s.api.current()?.id !== s.world.id) return
  s.box = el('div','','dsLayout')
  const main = el('section','','ds')
  const stream = el('div','','dsStream')
  const messages = el('div','','dsMessages')
  s.count = el('small','','dsStatus')
  const peek = button('关闭', () => requestClose(s),'dsPeek')
  s.feedback = el('small',feedback,'dsReceipt')
  s.feedback.setAttribute('role','status')
  const bar = el('div','','dsBar')
  const go = button('查看提案', () => {
    s.showDone = false
    s.redraw()
    s.list.scrollIntoView({block:'start'})
  })
  const done = button('处理记录',() => {
    s.showDone = !s.showDone
    s.redraw()
    stream.scrollTop = s.showDone ? 0 : stream.scrollHeight
  })
  bar.append(icon('chat'),el('h3','讨论记录'),s.count,go,done)
  s.list = el('div','','dsProposals')
  s.redraw = () => {
    const bottom = stream.scrollHeight - stream.scrollTop - stream.clientHeight < 8
    const rows = pending(s)
    done.hidden = rows.length === s.proposals.length
    if (done.hidden) s.showDone = false
    done.textContent = s.showDone ? '返回讨论' : '处理记录'
    done.setAttribute('aria-pressed',!!s.showDone)
    messages.hidden = !!s.showDone
    if (s.showDone) s.list.replaceChildren(historyList(s))
    else s.list.replaceChildren(...rows.map(p => proposalRow(s,p)))
    s.count.textContent = '提案 ' + s.proposals.length + ' 条 · 待处置 ' + rows.length + ' 条'
    go.hidden = !rows.length
    peek.textContent = rows.length ? '暂回画布 · 保留 '+rows.length+' 条' : s.lastNode ? '在画布查看' : '关闭'
    if (bottom && !s.showDone) stream.scrollTop = stream.scrollHeight
  }
  for (const [i,m] of s.messages.entries()) messages.append(messageRow(s,m,i,
    {pick,recover:recoverMessage,stepDiscussion}))
  linkMessages(s,messages)
  stream.append(messages,s.list)
  if (!s.messages.length) stream.append(el('h3','从一个问题开始'),el('p','例如，谁在封港夜点亮了鹤纹灯？'),
    el('p','「记入讨论」只留在本机。「作为提问」会把这句话放入上下文包。SWT 不会自动联系 AI。'))
  const info = s.persist ? '消息与提案随世界保存在侧挂库，不进 .swt 备份。未提交的输入仅保留到退出软件。' : '当前程序不支持保存讨论，关闭后不保留。'
  main.append(bar, stream, s.feedback, composeArea(s,drafts,{append,stepDiscussion}), el('small',info,'dsStorage'))
  s.box.append(howTo(s),main,contextPanel(s))
  modal('AI 讨论 · 提案与节点',[s.box],
    [button('清空讨论', () => clearAll(s),'danger'),peek])
  main.querySelector('.dsCompose textarea').focus({preventScroll:true})
  stream.scrollTop = stream.scrollHeight
  if (pending(s).length) requestAnimationFrame(() => {
    if (live(s) && !s.showDone) s.list.firstElementChild?.scrollIntoView({block:'nearest'})
  })
  guardClose(s,requestClose)
}

function clearAll(s) {
  if (s.busy) return
  modal('清空讨论',[el('p','将清空本世界的讨论记录与本次提案，保留已采纳的节点和关系。')],
    [button('取消', () => stepDiscussion(s)), button('清空', async () => {
      if (s.busy) return
      s.busy = true
      const anchor = $('fields').firstElementChild
      try {
        await s.writes
        if (s.persist) await s.api.rpc('clearDiscussions',{id:s.world.id})
        if (!anchor.isConnected || !$('dialog').open) return
        Object.assign(s,{ messages:[], proposals:[], tab:'context', question:'', busy:false, focusIndex:null })
        s.batches.clear()
        s.scoped.clear()
        s.failed = false
        s.lastNode = null
        s.draft = ''
        drafts.delete(s.world.id)
        badge(0)
        stepDiscussion(s,'已清空讨论。')
      } catch (error) {
        if (anchor.isConnected) $('formError').textContent = '未能清空 · ' + error.message
      } finally { s.busy = false }
    },'danger')])
}

async function requestClose(s) {
  if (s.busy) return
  if (!live(s)) return stepDiscussion(s)
  s.busy = s.box.inert = true
  const ok = await drain(s)
  s.busy = s.box.inert = false
  if (!ok || !live(s)) return
  if (s.draft) drafts.set(s.world.id,s.draft)
  else drafts.delete(s.world.id)
  if (pending(s).length) notice(s.persist ? '已保留 '+pending(s).length+' 条提案，点「AI 助手 → 讨论与提案」继续。' : '未保存的提案已关闭。')
  dismiss()
  if (s.lastNode && s.api.current()?.id === s.world.id) s.api.centerOn(s.lastNode.id,s.lastNode.ids,s.lastNode.edgeId)
}

let latestTicket = ''
export async function openDiscussion(api,ticket) {
  const world = api.current()
  if (!world) return notice('请先打开一个世界。')
  let messages = null
  try { messages = (await api.rpc('discussions',{id:world.id})).map(fromRecord) }
  catch (error) { return notice('不能读取讨论，原记录已保留 · ' + error.message) }
  if (ticket !== latestTicket || api.current()?.id !== world.id || $('dialog').open) return
  const s = { api, world, draft:drafts.get(world.id) || '', persist:messages !== null, batch:batchId('T18'), messages:messages || [], proposals:[],
    focusIndex:messages?.length ? messages.length-1 : null }
  try {
    const state = s.persist ? await api.rpc('discussionReview',{id:world.id}) : null
    if (ticket !== latestTicket || api.current()?.id !== world.id || $('dialog').open) return
    loadReview(s,state)
  } catch (error) { return notice('无法恢复提案，已保留原进度 · '+error.message) }
  stepDiscussion(s,pending(s).length ? '继续处理上次保留的 '+pending(s).length+' 条提案。' : '')
  return s
}

export function initDiscussion(api) {
  $('discussion').onclick = () => {
    latestTicket = uid()
    openDiscussion(api,latestTicket)
  }
}

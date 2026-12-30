// T17 通用往返界面：勾选材料、整理提问、主动复制、粘贴回复、确认候选。
// 候选未经作者确认不写入正式设定。程序支持时随世界保存，重开仍在；
// 不支持时退回窗口内存，关闭前明确告知去向。
// 保存分待处理、已保存、未保存三态，只有收到回执才声称成功。
// 外部回复与材料一律用文本节点渲染，不执行其中的命令、脚本或路径指令。
// 复制只由作者点击触发；界面从不读取剪贴板，也不发起任何网络请求。
// 写入前复核窗口、世界和目标节点，切换世界或标签后不落错项目。
import { live, batchId, guardClose } from './replySession.js'
import { showContext } from './contextPanel.js'
import { $, el, button, modal, dismiss, notice, uid } from './ui.js'
import { isMapDraft, candidateKey, compose, parse, excerpt, toClaim, toRecord, fromRecord, sourceTag, MAX_TEXT,
  PERSIST_FORMAT } from './roundtrip.js'
import { hasManualInput, materialGroups, resolveKey } from './roundtripMaterials.js'
import { showWrittenClaim } from './evidence.js'

const signature = picked => [...picked.values()].map(m => m.key).join('\u0001')

function saveLabel(s) {
  if (!s.persist) return ''
  if (s.save === 'pending') return '候选保存中…'
  if (s.save === 'failed') return '候选未保存 · ' + s.saveError
  if (s.save === 'saved') return '候选已保存'
  return ''
}

function renderSave(s) {
  const node = s.box?.querySelector('.rtSave')
  if (!node) return
  node.textContent = saveLabel(s)
  node.className = 'rtSave' + (s.save === 'failed' ? ' rtSaveBad' : '')
}

// 只让一次写入占用面板。「完成」可以在回执前点击，成功后自动退出。
function busy(s, on) {
  s.busy = on
  s.box.querySelector('.rtCandidates').inert = on
  s.box.querySelectorAll(':scope > .rtActions button').forEach(b => { b.disabled = on })
  s.back.disabled = on
  s.finish.textContent = s.closing ? '保存后返回…' : '完成'
}

function settled(s) {
  if (!live(s)) return
  const closing = s.closing
  s.closing = false
  busy(s, false)
  renderSave(s)
  if (closing) requestClose(s)
}

async function saveCandidates(s) {
  if (!s.persist) return
  busy(s, true)
  $('formError').textContent = ''
  s.save = 'pending'
  renderSave(s)
  try {
    await s.api.commit(g => { g.candidates = s.candidates.map(toRecord) })
    if (!live(s)) return
    s.world = s.api.current()
    s.save = 'saved'
    s.saveError = ''
  } catch (e) {
    if (!live(s)) return
    s.save = 'failed'
    s.saveError = e.message
    $('formError').textContent = '候选未能保存 · ' + e.message
  } finally {
    settled(s)
  }
}


function noMaterials(s) {
  const box = el('div','','rtGroup')
  const open = id => {
    if (!live(s) || s.busy || s.picked.size || s.replyText.trim() || s.edited || s.question.trim()) return
    dismiss()
    $(id).click()
  }
  box.append(el('h3','还没有可选的文字材料'),
    el('p','先添加一个对象，或在资料库导入文字。保存后，从「AI 助手 → 手动往返」回来选择材料。'))
  const actions = el('div','','rtActions')
  actions.append(button('去添加对象',() => open('addNode')),button('去资料库导入',() => open('materials')))
  box.append(actions)
  return box
}

function stepMaterials(s) {
  clearWarn(s)
  s.box = el('div', '', 'rt')
  s.count = el('small', '已选 ' + s.picked.size + ' 段', 'rtStatus')
  s.count.setAttribute('role', 'status')
  const note = el('small', s.persist ? '候选会随世界保存，重开仍在。' : '当前程序不支持保存候选，关闭后不保留。', 'rtNote')
  const save = el('small', '', 'rtSave')
  const available = hasManualInput(s.world.graph)
  const next = button('下一步：整理提问', () => stepCompose(s), 'primary')
  const cancel = button('取消', () => requestClose(s))
  if (available) {
    s.box.append(el('p','只带出你勾选的条目。作者决定、推论过程、本机路径和历史都不会带出。'),
      note, save, materialGroups(s), s.count)
  } else {
    s.box.append(noMaterials(s))
    if (s.candidates.length || s.replyText.trim()) {
      s.box.querySelector('.rtActions').replaceChildren(button('返回待审候选',() => stepReply(s)))
    }
  }
  const actions = available ? [button('AI 上下文包', () => openContext(s,stepMaterials)),cancel,next] : [cancel]
  modal('AI 往返 · 选择材料', [s.box], actions)
  renderSave(s)
  guardClose(s,requestClose)
}

async function writeClipboard(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch { /* 权限或环境不支持时改走手工退路 */ }
  try {
    const area = el('textarea')
    area.value = text
    area.readOnly = true
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.append(area)
    area.select()
    const done = document.execCommand('copy')
    area.remove()
    return done
  } catch { return false }
}

async function doCopy(s, final, status) {
  if (!final.value.trim()) {
    $('formError').textContent = '没有可复制的内容。'
    return
  }
  $('formError').textContent = ''
  const ok = await writeClipboard(final.value)
  if (!live(s)) return
  if (ok) {
    status.textContent = '已复制。请自行前往你常用的 AI 工具粘贴并发送。'
    notice('已复制提问内容')
  } else {
    final.focus()
    final.select()
    status.textContent = '自动复制失败。已全选下方内容，请按 Ctrl+C 手动复制。'
  }
}

// 手动改动最终提问后，材料编号必须仍然对得上，否则要求先核对。
function numberingIntact(text, picked) {
  let at = -1
  for (let i = 0; i < picked.length; i++) {
    const hit = text.indexOf('M' + (i + 1) + ' · ', at + 1)
    if (hit < 0) return false
    at = hit
  }
  return true
}

function stepCompose(s) {
  clearWarn(s)
  const picked = [...s.picked.values()]
  if (!picked.length) {
    $('formError').textContent = '请至少勾选一段材料。'
    return
  }
  const mark = signature(s.picked)
  if (s.signature !== mark) {
    // 换材料后旧回复不再对应当前编号，绝不能静默复用。
    s.signature = mark
    s.handled = ''
    s.latest = new Set()
    s.edited = false
    if (s.replyText.trim()) {
      s.replyText = ''
      notice('材料已变更，旧的回复原文已清空，请重新粘贴。')
    }
  }
  s.box = el('div', '', 'rt')
  const question = el('textarea')
  question.setAttribute('aria-label', '要问的问题')
  question.maxLength = 2000
  question.placeholder = '在这里输入想问 AI 的问题，下方可核对完整提问。'
  question.value = s.question
  const final = el('textarea', undefined, 'rtFinal')
  final.setAttribute('aria-label', '最终发送内容')
  final.value = s.edited ? s.final : compose(picked, s.question)
  const status = el('small', '', 'rtStatus')
  status.setAttribute('role', 'status')
  question.oninput = () => {
    s.question = question.value
    if (!s.edited) final.value = compose(picked, question.value)
  }
  final.oninput = () => { s.edited = true; s.final = final.value }
  const regen = button('按勾选重新整理', () => {
    s.edited = false
    s.final = final.value = compose(picked, question.value)
    status.textContent = '已按当前勾选重新整理，手动改动已丢弃。'
    $('formError').textContent = ''
  })
  const copy = button('复制提问', () => doCopy(s, final, status))
  const next = button('下一步：粘贴回复', () => {
    if (!numberingIntact(final.value, picked)) {
      $('formError').textContent = '最终提问里的材料编号与当前勾选对不上，请先「按勾选重新整理」或核对后再继续。'
      return
    }
    s.question = question.value
    s.final = final.value
    stepReply(s)
  }, 'primary')
  s.box.append(el('p', '先填写问题，再核对自动整理的全文。点「复制提问」后，到自己的 AI 工具粘贴并发送，取得回复后再点下一步。SWT 不会自动发送或读取剪贴板。'),
    question, final, el('div', '', 'rtActions'), status)
  s.box.querySelector('.rtActions').append(regen, copy)
  modal('AI 往返 · 整理提问', [s.box], [button('返回选材料', () => stepMaterials(s)), next])
  guardClose(s,requestClose)
}

function addCandidate(s, c) {
  const mark = candidateKey(c)
  if (s.seen.has(mark)) return null
  s.seen.add(mark)
  const entry = { ...c, id: uid(), batch: s.batch, question: s.question, targets: new Set(), lost: c.lost || [] }
  s.candidates.push(entry)
  return entry
}

function runParse(s, raw, status, problems, list) {
  const result = parse(raw, [...s.picked.values()])
  s.latest = new Set()
  s.handled = result.complete ? raw : ''
  for (const c of result.candidates) {
    const entry = addCandidate(s, c)
    if (entry) s.latest.add(entry.id)
    else result.problems.push('「' + c.title + '」与已有候选重复，未重复添加。')
  }
  // 没有新增就不提交，避免空回复也产生一条历史。
  if (s.latest.size) saveCandidates(s)
  status.textContent = s.latest.size ? '本次新增 ' + s.latest.size + ' 条，排在之前的候选前面。'
    : '没有新增候选。回复原文仅在本页保留，关闭后会丢失。'
  if (result.reason === 'free') {
    const canUseAll = raw.trim().length <= MAX_TEXT
    s.useAll.hidden = !canUseAll
    const help = canUseAll ? '可点「整段转为待审候选」，也可选中一句再点「把选中文字转为候选」。'
      : '请选中一段不超过 '+MAX_TEXT+' 字的原文，再点「把选中文字转为候选」。'
    problems.replaceChildren(el('li','未找到结构化标记。'+help))
  } else problems.replaceChildren(...result.problems.map(p => el('li', p)))
  drawCandidates(s, list)
}

function runManual(s, reply, status, problems, list) {
  const result = excerpt(reply.value, reply.selectionStart, reply.selectionEnd)
  if (!result.ok) {
    problems.replaceChildren(...result.problems.map(p => el('li', p)))
    status.textContent = '未生成候选。'
    return
  }
  const entry = addCandidate(s, result.candidates[0])
  if (!entry) {
    problems.replaceChildren(el('li', '这段文字已在候选中，未重复添加。'))
    return
  }
  s.latest = new Set([entry.id])
  s.handled = reply.value.trim() === entry.text ? reply.value : ''
  s.useAll.hidden = true
  saveCandidates(s)
  problems.replaceChildren()
  status.textContent = '已把选中文字转为 1 条待确认候选。'
  drawCandidates(s, list)
}

function appendInference(g,c,ids,shared) {
  const claim=toClaim(c,uid(),ids[0])
  if (shared) claim.sharedWith=ids.slice(1)
  g.claims.push(claim)
  return claim.id
}

async function confirmWrite(s, c, list) {
  if (!live(s)) {
    $('formError').textContent = '世界或窗口已变化，未写入。请重新打开。'
    return
  }
  const nodes = new Map(s.api.current().graph.nodes.map(n => [n.id,n]))
  const ids = [...c.targets]
  if (s.busy || !ids.length || (!s.shared && ids.length > 1)) return
  if (ids.some(id => !nodes.has(id))) {
    $('formError').textContent = '有目标节点已不存在，本次未写入。请重新选择。'
    c.targets.clear()
    drawCandidates(s, list)
    return
  }
  $('formError').textContent = ''
  const rest = s.candidates.filter(x => x !== c)
  busy(s, true)
  try {
    await s.api.commit(g => {
      appendInference(g,c,ids,s.shared)
      if (s.persist) g.candidates = rest.map(toRecord)
    })
    if (!live(s)) return
    s.world = s.api.current()
    s.candidates = rest
    if (s.persist) { s.save = 'saved'; s.saveError = '' }
    s.written++
    s.lastTarget = ids.slice(0,3).map(id => nodes.get(id).title).join('、') + (ids.length > 3 ? '等 '+ids.length+' 个节点' : '')
    drawCandidates(s, list)
  } catch (e) {
    if (!live(s)) return
    s.closing = false
    $('formError').textContent = '推论未写入，候选已保留。' + e.message
  } finally {
    settled(s)
  }
}

// The author selects recipients explicitly. M references alone never count as consent.
function targetPicker(s, c, write, effect) {
  if (!c.targets) c.targets = new Set()
  const nodes = s.world.graph.nodes
  const options = nodes.map((n,i) => ({ id:n.id, title:n.title, label:n.title+' · '+n.kind+' #'+(i+1) }))
  const byId = new Map(options.map(n => [n.id,n]))
  const refs = new Set(c.refs.map(m => m.key))
  options.sort((a,b) => Number(refs.has('n:'+b.id)) - Number(refs.has('n:'+a.id)))
  const box = el('div', '', 'rtPicker')
  const heading = el('strong',s.shared ? '写到哪些卡片上？可多选' : '选择一张卡片')
  const search = el('input')
  search.placeholder = '搜索节点名称、类型或编号'
  search.setAttribute('aria-label','搜索写入节点')
  const choices = el('div', '', 'rtChoices')
  const picked = el('div', '', 'rtPicked')
  function update() {
    const ids = [...c.targets]
    write.disabled = !ids.length || !!s.invalid
    picked.replaceChildren()
    if (!ids.length) effect.textContent = nodes.length ? '勾选卡片后添加一条待核对的说法，原正文不变。' : '先点「稍后处理」或「完成」，回画布新建卡片。'
    else if (ids.length === 1) effect.textContent = '给「'+byId.get(ids[0]).title+'」添加 1 条推论，不改正文。'
    else effect.textContent = ids.length+' 个节点共享同一条推论，编辑同步。虚线记录共同推导，不建立正式关系。'
    if (search.value || nodes.length > 8) for (const id of ids) {
      const chip = button(byId.get(id).label+' ×', () => { c.targets.delete(id); draw() })
      chip.title = '取消勾选'
      picked.append(chip)
    }
  }
  let limit = 32
  function draw() {
    const query = search.value.trim().toLowerCase()
    choices.replaceChildren()
    const matches = query ? options.filter(n => n.label.toLowerCase().includes(query)) : options
    for (const n of matches.slice(0,limit)) {
      const label = el('label')
      const check = el('input')
      check.type = 'checkbox'
      check.value = n.id
      check.checked = c.targets.has(n.id)
      check.onchange = () => {
        if (!s.shared) c.targets.clear()
        if (check.checked) c.targets.add(n.id)
        else c.targets.delete(n.id)
        if (!s.shared) draw()
        else update()
      }
      label.append(check,el('span',n.label))
      if (n.id===s.focusOrigin) label.append(el('small',s.sourceLabel,'rtOrigin'))
      choices.append(label)
    }
    if (matches.length > limit) choices.append(button('再看更多节点', () => { limit += 32; draw() }))
    if (!choices.childElementCount) choices.append(el('small','没有匹配的节点'))
    update()
  }
  search.oninput = () => { limit = 32; choices.scrollTop = 0; draw() }
  box.append(heading)
  if (nodes.length > 8) box.append(search)
  box.append(picked,choices)
  draw()
  return box
}

function candidateRow(s, c, list) {
  const row = el('section', '', 'rtCandidate')
  const from = c.refs.length
    ? '来源 ' + c.refs.map(m => [m.title, m.at, sourceTag(m.ref)].filter(Boolean).join(' · ')).join('；')
    : isMapDraft(c) ? '本机地图清单' : '未关联带出材料'
  const lost = c.lost?.length ? '；来源已失效 ' + c.lost.join('、') : ''
  const unknown = c.unknown.length ? '；未识别来源 ' + c.unknown.join('、') : ''
  const fresh = s.latest.has(c.id)
  if (c.batch==='DSH') row.append(el('small',c.basis))
  row.append(el('span', fresh ? '本次新增' : '之前待处理', fresh ? 'rtNew' : 'rtEarlier'), el('b', c.title))
  if (isMapDraft(c)) {
    const details = el('details')
    details.append(el('summary',c.text.split('\n')[0].slice(0,86)),el('p',c.text))
    row.append(details)
  } else row.append(el('p',c.text))
  row.append(el('small',from + lost + unknown))
  const write = button('确认写入', () => confirmWrite(s, c, list), 'primary')
  const effect = el('small', '', 'rtEffect')
  const picker = targetPicker(s, c, write, effect)
  const drop = button('丢弃', () => {
    s.candidates = s.candidates.filter(x => x !== c)
    saveCandidates(s)
    drawCandidates(s, list)
  })
  const actions = el('div', '', 'rtActions')
  actions.append(effect, write, drop)
  row.append(picker, actions)
  return row
}

function drawCandidates(s, list) {
  list.replaceChildren()
  const remaining = s.candidates.filter(c => s.latest.has(c.id)).length
  const previous = s.candidates.length - remaining
  s.summary.textContent = '待处理 ' + s.candidates.length
    + (s.latest.size ? '（本次 ' + remaining + ' · 之前 ' + previous + '）' : '')
    + (s.written ? ' · 已写入 ' + s.written + ' 条推论，最近写入「' + s.lastTarget + '」' : '')
  if (!s.candidates.length) {
    list.append(el('small', '还没有待确认候选。候选不会自动写入世界。'))
    return
  }
  const current = s.candidates.filter(c => s.latest.has(c.id))
  const older = s.candidates.filter(c => !s.latest.has(c.id))
  for (const c of [...current, ...older]) list.append(candidateRow(s, c, list))
}

function stepReply(s) {
  clearWarn(s)
  s.box = el('div', '', 'rt')
  const reply = el('textarea', undefined, 'rtReply')
  reply.setAttribute('aria-label', 'AI 回复原文')
  reply.value = s.replyText
  reply.placeholder = '把其他 AI 工具的回复粘贴到这里。内容只当文本处理，不会被执行。'
  reply.oninput = () => {
    s.replyText = reply.value
    s.useAll.hidden = true
    if (!s.latest.size && !status.textContent) return
    s.latest.clear()
    status.textContent = ''
    problems.replaceChildren()
    drawCandidates(s, list)
  }
  const status = el('small', '', 'rtStatus')
  status.setAttribute('role', 'status')
  const save = el('small', '', 'rtSave')
  const problems = el('ul', '', 'rtProblems')
  const list = el('div', '', 'rtCandidates')
  const actions = el('div', '', 'rtActions')
  s.useAll = button('整段转为待审候选',() => {
    if (s.busy || !live(s)) return
    reply.select()
    runManual(s,reply,status,problems,list)
  })
  s.useAll.hidden = true
  actions.append(button('解析回复', () => {
    s.replyText = reply.value
    runParse(s, reply.value, status, problems, list)
  }), button('把选中文字转为候选', () => {
    s.replyText = reply.value
    runManual(s, reply, status, problems, list)
  }),s.useAll)
  s.box.append(el('p', '粘贴后点「解析回复」。也可以选中原文中的一句，单独转为候选。'),
    reply, actions, status, save, problems, list)
  actions.prepend(button('去选材料', () => stepMaterials(s), 'rtChoose'),
    button('AI 上下文包', () => openContext(s,stepReply)))
  const back = button('返回整理提问', () => stepCompose(s))
  back.hidden = !s.picked.size
  s.back = back
  s.summary = el('small', '', 'rtSummary')
  s.summary.setAttribute('role', 'status')
  s.finish = button('完成', () => requestClose(s), 'primary')
  s.box.prepend(el('small', s.persist
    ? '完成后回到画布。待处理候选随世界保存，提问和回复原文不保留。'
    : '当前版本无法保存待处理候选。完成后回到画布。'))
  modal('AI 往返 · 粘贴回复', [s.box], [s.summary, back, s.finish])
  drawCandidates(s, list)
  renderSave(s)
  guardClose(s,requestClose)
}

// 关闭提示出现时锁住底层换页，避免带着未确认状态继续走。
function lockNav(s, on) {
  const buttons = [...$('buttons').querySelectorAll('button')]
  if (on) {
    s.navState = buttons.map(b => b.disabled)
    buttons.forEach(b => { b.disabled = true })
  } else if (s.navState) {
    buttons.forEach((b, i) => { b.disabled = s.navState[i] })
    s.navState = null
  }
}

function clearWarn(s) {
  s.confirming = false
  s.box?.querySelector('.rtWarn')?.remove()
  if (s.box) for (const child of s.box.children) child.inert = false
  if ($('buttons')) lockNav(s, false)
}

function closeText(s) {
  if (s.save === 'failed') return '候选尚未保存成功（' + s.saveError + '）。关闭会丢失未保存的改动和草稿。'
  if (!s.persist && s.candidates.length) return '当前版本无法保存待处理候选，关闭会丢失这些候选和草稿。'
  if (s.replyText.trim() && s.replyText !== s.handled) return '回复中还有未解析、未摘录或跳过的内容，关闭会丢失原文。'
  if (!s.box.querySelector('.rtReply') && (s.picked.size || s.question.trim() || s.edited))
    return '关闭会清除本次勾选和提问草稿。'
  return ''
}

function showWarn(s) {
  s.box.querySelector('.rtWarn')?.remove()
  const bar = el('div', '', 'rtWarn')
  bar.setAttribute('role', 'alert')
  bar.append(el('p', closeText(s)))
  bar.append(button('仍然关闭', dismiss))
  if (s.save === 'failed') {
    bar.append(button('重试保存', () => { clearWarn(s); saveCandidates(s) }))
  }
  bar.append(button('返回继续', () => clearWarn(s)))
  for (const child of s.box.children) child.inert = true
  s.box.append(bar)
  bar.lastElementChild.focus()
  bar.scrollIntoView({ block: 'nearest' })
}

// 临时查看上下文时，叉号和 Esc 与「返回」一致。保留原页的勾选及未解析文本。
function openContext(s, step) {
  s.contextBack = () => {
    s.contextBack = null
    step(s)
  }
  showContext(s.api, s.contextBack)
}

function requestClose(s) {
  if (s.contextBack) return s.contextBack()
  if (s.confirming) return
  if (s.busy) {
    s.closing = true
    s.finish.textContent = '保存后返回…'
    return
  }
  if (!closeText(s)) {
    dismiss()
    if (s.written || s.candidates.length) notice('本轮写入 ' + s.written + ' 条推论'
      + (s.written ? '，最近写入「' + s.lastTarget + '」' : '') + ' · 待处理 ' + s.candidates.length + ' 条')
    return
  }
  s.confirming = true
  lockNav(s, true)
  showWarn(s)
}

export async function openRoundTrip(api, ticket) {
  const world = api.current()
  if (!world) return notice('请先打开一个世界。')
  let format = 0
  try { format = (await api.rpc('catalog')).find(w => w.id === world.id)?.format || 0 }
  catch { format = 0 }
  // 迟到的响应：世界已切换、窗口已被占用或本次请求已作废时整段丢弃，
  // 绝不能把发起时的世界和当前世界的候选混在一起。
  if (ticket !== latestTicket || api.current()?.id !== world.id || $('dialog').open) return
  const persist = format >= PERSIST_FORMAT
  const stored = persist ? (api.current().graph.candidates || []) : []
  const candidates = stored.map(r => fromRecord(r, key => resolveKey(key, api.current())))
  const s = { api, world, persist, shared:format >= 11, batch: batchId('T17'), picked: new Map(), candidates,
    seen: new Set(candidates.map(candidateKey)),
    latest: new Set(), written: 0, handled: '',
    question: '', final: '', replyText: '', edited: false, save: 'idle', saveError: '' }
  // 已有待确认候选时直接进入列表，不必重新勾选材料。
  if (candidates.length) stepReply(s)
  else stepMaterials(s)
}

// A direct reply has already been saved. Open only that exact record, without the paste form.
function reviewAgentCandidate(api,world,record,fresh) {
  const c=fromRecord(record,key=>resolveKey(key,world))
  const source=c.refs.find(m=>m.key.startsWith('n:'))
  const box=el('section','','rtReview')
  const s={api,world,c,shared:true,box,focusOrigin:source?.key.slice(2),saved:record.text}
  const strip=el('div','','rtReviewStrip')
  s.status=el('b',fresh?'已存入待审候选':'待审候选')
  s.status.setAttribute('role','status')
  s.sourceLabel=isMapDraft(c)?'地图关联卡片':c.origin==='tool'?'来源节点':'提问节点'
  const origin=source ? s.sourceLabel+'「'+source.title+'」' :
    c.lost.some(key=>key.startsWith('n:')) ? '原来源卡片已移除' :
    isMapDraft(c) ? '本机地图清单 · 未关联卡片' : '未关联来源卡片'
  strip.append(s.status,el('span',origin))
  const line=el('div','','rtReviewLine')
  const label=el('label','候选内容 · 可直接修改')
  label.htmlFor='reviewCandidateText'
  const count=el('small')
  line.append(label,count)
  s.input=el('textarea')
  s.input.id=label.htmlFor
  s.input.maxLength=MAX_TEXT
  s.input.value=record.text
  s.saved=s.input.value
  const effect=el('small','','rtEffect')
  effect.setAttribute('role','status')
  s.write=button('确认写入',()=>commitReview(s,true),'primary')
  s.save=button('保存修改',()=>commitReview(s,false))
  const later=button('稍后处理',()=>leaveReview(s),'rtLater')
  const picker=targetPicker(s,c,s.write,effect)
  const update=()=>{
    const value=s.input.value
    s.invalid=!value.trim() || value.length>MAX_TEXT
    const dirty=value!==s.saved
    s.status.textContent=dirty ? '修改尚未保存' : fresh ? '已存入待审候选' : '待审候选'
    count.textContent=value.length+' / '+MAX_TEXT
    s.save.disabled=s.invalid || !dirty
    s.write.disabled=s.invalid || !c.targets.size
    $('formError').textContent=s.invalid?'候选内容不能为空。':''
  }
  s.input.oninput=update
  s.savedUpdate=()=>{fresh=false; s.saved=s.input.value; update(); s.status.textContent='修改已保存'}
  const hint='稍后可在右上角「AI 助手 → 手动往返与待审候选」继续处理。'
  box.append(strip,line,s.input,picker,effect,el('small',hint,'rtReturnHint'))
  modal('审核候选',[box],[later,s.save,s.write])
  update()
  s.input.setSelectionRange(0,0)
  s.input.focus({preventScroll:true})
  s.input.scrollTop=0
  guardClose(s,leaveReview)
}

function leaveReview(s) {
  if (s.busy || s.confirming) return
  if (s.input.value===s.saved) return dismiss()
  s.confirming=true
  const warning=el('div','','rtWarn')
  warning.setAttribute('role','alert')
  const resume=button('继续修改',()=>{
    clearWarn(s)
    s.input.focus()
  })
  warning.append(el('p','还有未保存的修改。放弃修改会保留已保存的候选。'),
    button('放弃修改',dismiss,'danger'),resume)
  for (const child of s.box.children) child.inert=true
  lockNav(s,true)
  s.box.append(warning)
  resume.focus()
}

async function commitReview(s,write) {
  const ids=[...s.c.targets], text=s.input.value
  if (!live(s) || s.busy || s.invalid || (write && !ids.length)) return
  if (s.world!==s.api.current()) {
    $('formError').textContent='画布已变化，请保留修改的文字并重新核对。'
    return
  }
  s.busy=s.box.inert=$('buttons').inert=true
  $('formError').textContent=''
  let claimId
  try {
    const owned=await s.api.commit(g=>{
      const index=g.candidates.findIndex(row=>row.id===s.c.id)
      if (index<0) throw Error('这条候选已不在待审列表中。')
      if (write) {
        if (ids.some(id=>!g.nodes.some(n=>n.id===id))) throw Error('写入节点已变化，请重新选择。')
        claimId=appendInference(g,{...s.c,text},ids,true)
        g.candidates.splice(index,1)
      } else g.candidates[index].text=text
    })
    if (!owned || !live(s)) return
    s.world=s.api.current()
    if (write) {
      dismiss()
      showWrittenClaim(ids[0],claimId)
    } else s.savedUpdate()
  } catch(e) {
    if (live(s)) $('formError').textContent='操作未完成，修改已留在这里。'+e.message
    else notice('候选操作未完成 · '+e.message,true)
  } finally {
    s.busy=s.box.inert=false
    $('buttons').inert=false
  }
}

let latestTicket = ''

export function initRoundTrip(api) {
  $('roundtrip').onclick = () => {
    latestTicket = uid()
    const ticket = latestTicket
    const world = api.current()
    if (!world) return notice('请先打开一个世界。')
    openRoundTrip(api, ticket)
  }
  return (worldId,id,fresh) => {
    latestTicket=uid()
    const world=api.current()
    const record=world?.id===worldId && world.graph.candidates.find(row=>row.id===id)
    if (!record) return notice('候选已变化，请从当前世界的「AI 往返」查看。',true)
    reviewAgentCandidate(api,world,record,fresh)
  }
}

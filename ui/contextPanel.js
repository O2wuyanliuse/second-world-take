// 讨论、AI 往返和导出 MD 共用范围、预览和保存操作。
import { $, button, el, modal } from './ui.js'
import { buildContextPack, linesOf, periodText, scopes, scopeOf } from './contextPack.js'
import { conversation, refreshNames } from './discussionReader.js'
import { icon } from './icons.js'

function preview(pack) {
  const body = el('div', '', 'dsSnapshot')
  const { payload:p, names } = pack
  body.append(el('small', p.world.name + '  /  修订 ' + p.world.revision + '  /  ' + p.snapshot.hash))
  if (p.question) body.append(el('blockquote', p.question))
  if (p.links.length) body.append(el('h4','关系方向'))
  for (const link of p.links) {
    const row = el('div', '', 'dsRelation')
    row.append(el('span', names.get(link.from)), el('b', '→ ' + link.label + ' →'),
      el('span', names.get(link.to) + periodText(link)))
    body.append(row)
  }
  body.append(el('h4', '节点资料'))
  for (const n of p.nodes) {
    const row = el('section', '', 'dsNode')
    row.append(el('b', names.get(n.id)), el('small', n.kind + (n.pinned ? ' · 固定版本' : '')))
    for (const text of linesOf(n)) row.append(el('p', text))
    row.append(el('small', 'ID ' + n.id))
    body.append(row)
  }
  if (p.sources.length) body.append(el('h4', '资料目录'))
  for (const r of p.sources) body.append(el('p', Object.values(r).filter(Boolean).join(' · ')))
  return body
}

function packetActions(s, panel, status) {
  const actions = el('div', '', 'dsExports')
  const copy = button('复制上下文包', () => run('copy'), 'primary')
  const md = button('导出 MD', () => run('markdown'))
  const json = button('导出 JSON', () => run('contextJson'))
  copy.prepend(icon('swap'))
  const raw = button('查看复制原文', () => s.showText())
  actions.append(copy, md, json, raw)
  async function run(op) {
    const pack = s.pack
    const world = s.api.current()
    if (!pack || !panel.isConnected || world?.id !== pack.payload.world.id ||
        world.revision !== pack.payload.world.revision) {
      status.textContent = '画布已变化，请重新打开。'
      return
    }
    actions.inert = true
    try {
      if (op === 'copy') {
        await navigator.clipboard.writeText(pack.clipboard)
        if (s.pack === pack) status.textContent = '已复制。请到外部 AI 粘贴并发送，再将回复粘到左下框，点「解析回复」。'
      } else {
        const content = op === 'contextJson' ? pack.json : pack.markdown
        const done = await s.api.rpc(op, { id:world.id, revision:world.revision, content })
        status.textContent = done ? '已保存 ' + (op === 'markdown' ? 'Markdown' : 'JSON') + ' · ' + pack.summary : '已取消导出。'
      }
    } catch (error) {
      if (s.pack !== pack || !panel.isConnected) return
      if (op === 'copy') {
        s.showText(true)
        status.textContent = '自动复制失败，已全选原文。请按 Ctrl+C。'
      } else status.textContent = '导出失败 · ' + error.message
    } finally { actions.inert = false }
  }
  return actions
}

function tabs(s, panel, context) {
  const bar = el('div', '', 'dsTabs')
  const materials = button('画布上下文', () => s.switchTab('context'))
  const chat = button('对话阅读 · ' + s.messages.length, () => s.switchTab('thread'))
  bar.append(materials, chat)
  let thread
  s.switchTab = (tab, index) => {
    const reading = tab === 'thread'
    s.tab = tab
    if (reading && !thread) { thread = conversation(s); panel.append(thread); refreshNames(thread,s.pack) }
    context.hidden = reading
    if (thread) thread.hidden = !reading
    materials.setAttribute('aria-pressed', !reading)
    chat.setAttribute('aria-pressed', reading)
    if (reading && index != null) {
      const row = thread.querySelectorAll('article')[index]
      if (row) {
        thread.querySelector('.current')?.classList.remove('current')
        row.classList.add('current')
        requestAnimationFrame(() => row.scrollIntoView({ block:'nearest' }))
      }
    }
  }
  panel.prepend(bar)
  s.switchTab(s.tab || 'context', s.focusIndex)
}

function configureScope(s, context) {
  const select = el('select')
  select.setAttribute('aria-label','上下文范围')
  const world = s.api.current()
  const count = scopeOf(world,'selection').nodes.length
  select.append(new Option('请选择要提供给 AI 的范围', ''))
  for (const [key, label] of Object.entries(scopes)) {
    const limited = ['selection','nearby'].includes(key)
    const option = new Option(label + (key === 'selection' ? '（' + count + '）' :
      key === 'world' ? '（根画布版本）' : ''), key)
    option.disabled = limited && !count
    select.append(option)
  }
  select.value = s.scope ?? (count ? 'selection' : '')
  const catalog = el('label', '', 'dsCatalog')
  const check = el('input')
  check.type = 'checkbox'
  check.checked = !!s.catalog
  catalog.append(check, '附资料目录与版本键（含文件名）')
  const question = el('div', '', 'dsQuestion')
  if (s.question) question.append(el('span', '附提问 · ' + s.question.slice(0, 28)),
    button('移除提问', () => { s.question = ''; question.replaceChildren(); s.refreshContext() }))
  context.append(select, catalog, question)
  select.onchange = check.onchange = () => s.refreshContext()
  return () => {
    s.scope = select.value
    catalog.hidden = s.scope !== 'world' || !world.graph.sources?.length
    if (catalog.hidden) check.checked = false
    s.catalog = check.checked
  }
}

export function contextPanel(s) {
  const panel = el('section', '', 'dsContext')
  const context = el('div', '', 'dsPackage')
  panel.append(context)
  if (s.messages) tabs(s, panel, context)
  const update = configureScope(s, context)
  const summary = el('b', '', 'dsSize')
  const body = el('div', '', 'dsContextPreview')
  const status = el('small', '', 'dsFeedback')
  status.setAttribute('role','status')
  const actions = packetActions(s, panel, status)
  context.append(summary, body, actions, status)
  s.showText = (force = false) => {
    if (!s.pack) return
    const toggle = actions.lastElementChild
    const raw = el('textarea')
    raw.readOnly = true
    raw.setAttribute('aria-label','复制原文')
    raw.value = s.pack.clipboard
    const show = force || !body.querySelector('textarea')
    body.replaceChildren(show ? raw : preview(s.pack))
    toggle.textContent = show ? '返回预览' : '查看复制原文'
    if (force) { raw.focus(); raw.select() }
  }
  const disable = flag => {
    for (const button of actions.children) button.disabled = flag
  }
  s.refreshContext = async () => {
    const token = s.renderToken = Symbol()
    update()
    disable(true)
    s.pack = null
    s.preparing = !!s.scope
    refreshNames(panel.querySelector('.dsThread'),null)
    s.redraw?.()
    summary.textContent = ''
    status.textContent = '只在你点击时复制或保存。请先检查范围和正文。'
    actions.lastElementChild.textContent = '查看复制原文'
    const world = s.api.current()
    if (!s.scope) {
      body.replaceChildren(el('h4','准备一份画布资料'), el('p','先在上方选范围。只想讨论几个人物？回到画布按住 Shift 点选节点，再打开这里。'),
        el('p','默认不附聊天记录、图片和资料原件。'))
      return
    }
    try {
      const pack = await buildContextPack(world, s.scope, s)
      if (token !== s.renderToken || !panel.isConnected) return
      s.pack = pack
      refreshNames(panel.querySelector('.dsThread'),pack)
      const size = pack.clipboard.length
      summary.textContent = pack.summary + ' · 复制约 ' + size.toLocaleString() + ' 字符'
      disable(!pack.payload.nodes.length)
      if (!pack.payload.nodes.length) body.replaceChildren(el('p','此范围没有节点，请调整范围。'))
      else body.replaceChildren(preview(pack))
      body.scrollTop = 0
      if (size > 16000) status.textContent = '内容较长，建议缩小范围或分次提供。当前内容完整保留。'
      else status.textContent = '仅含所列资料' + (s.question ? '与指定提问' : '与默认提问，未附对话') + '。粘贴前请核对隐私。'
    } catch (error) {
      if (token === s.renderToken) body.replaceChildren(el('p','生成失败 · ' + error.message))
    }
    if (token !== s.renderToken) return
    s.preparing = false
    s.redraw?.()
  }
  s.refreshContext()
  return panel
}

export function showContext(api, back) {
  const panel = contextPanel({api})
  panel.classList.add('dsStandalone')
  modal('AI 上下文包', [el('small','按画布选择生成，独立于已勾选的往返材料。回传请用「AI 讨论」。'),panel],
    [button('返回', back)])
}

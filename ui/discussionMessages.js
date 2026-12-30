// T18 消息面板视图。负责消息列表、输入框和阅读定位，不处理提案写入。
import { live } from './replySession.js'
import { $, el, button } from './ui.js'
import { MAX_MESSAGE } from './discussion.js'

export function messageRow(s,m,i,{pick,recover,stepDiscussion}) {
  const row = el('section','','dsMessage' + (m.role === '作者' ? ' dsAuthor' : ''))
  const head = el('div','','dsRow')
  head.append(el('b',m.role+'  #'+(i+1)),el('small',m.at),button('右栏阅读',() => s.read(i)))
  const area = el('textarea')
  area.value = m.text
  area.readOnly = true
  area.rows = Math.min(6,Math.max(2,m.text.split('\n').length))
  area.setAttribute('aria-label',m.role+'消息')
  area.onfocus = () => { if (s.tab === 'thread') s.read(i) }
  const actions = el('div','','dsActions')
  actions.append(button('把选中文字转为提案',() => pick(s,m,area)))
  if (m.role === '作者') actions.append(button('用这句提问',() => {
    s.question = m.text
    s.tab = 'context'
    stepDiscussion(s,'只附上这条提问。请在画布上下文中核对后复制。')
  }))
  if (m.role === '助手' && /<<<SWT-(ROUNDTRIP|PROPOSAL)>>>/.test(m.text) &&
    !s.proposals.some(p => p.messageId === m.id && p.origin === 'structured'))
    head.append(button('从原文找回提案',() => recover(s,m)))
  const original = el('details','','dsRaw')
  original.open = !/<<<SWT-(ROUNDTRIP|PROPOSAL)>>>/.test(m.text)
  original.append(el('summary','展开或收起原文'),area,actions)
  row.append(head,original)
  return row
}

export function composeArea(s,drafts,{append,stepDiscussion}) {
  const box = el('div','','dsCompose')
  const input = el('textarea')
  input.setAttribute('aria-label','提问或粘贴回复')
  input.rows = 3
  input.placeholder = '在这里写问题，或直接粘贴 AI 回复后点「解析回复」。'
  input.value = s.draft || ''
  const hint = el('small','','dsDraftHint')
  const note = button('记入讨论',() => submit('note'))
  const ask = button('作为提问',() => submit('ask'))
  const parse = button('解析回复',() => submit('reply'))
  function update() {
    s.draft = input.value
    if (s.draft) drafts.set(s.world.id,s.draft)
    else drafts.delete(s.world.id)
    const reply = /<<<SWT-(ROUNDTRIP|PROPOSAL)>>>/.test(input.value)
    const over = input.value.length > MAX_MESSAGE
    hint.textContent = over ? '超过 20000 字符，请分段粘贴。' : reply ? '识别到提案格式，解析后先核对关联，不会自动写入。' : ''
    ask.classList.toggle('primary',!reply)
    parse.classList.toggle('primary',reply)
    parse.disabled = over || !input.value.trim()
    note.disabled = ask.disabled = parse.disabled || reply
  }
  async function submit(action) {
    const text = input.value.trim()
    if (!live(s) || s.busy || !text || input.value.length > MAX_MESSAGE) return
    const reply = action === 'reply'
    const m = await append(s,reply ? '助手' : '作者',text,s.box)
    if (!m) return
    s.draft = ''
    drafts.delete(s.world.id)
    s.showDone = false
    s.focusIndex = s.messages.length-1
    if (reply) {
      const result = m.parsed
      s.tab = 'thread'
      const count = result.proposals.length
      stepDiscussion(s,(count ? '新增 '+count+' 条待确认提案。' : '可在左侧拖选原文转为提案。') +
        (result.problems[0] || '画布尚未改动。'))
    } else {
      if (action === 'ask') { s.tab = 'context'; s.question = text }
      stepDiscussion(s,action === 'ask' ? '已附上本次提问。核对右栏后点「复制上下文包」。' : '已记入本地讨论，未对外发送。')
    }
  }
  const actions = el('div','','dsActions')
  actions.append(note,ask,parse)
  box.append(input,hint,actions)
  input.oninput = update
  update()
  return box
}

export function howTo(s) {
  const how = el('details','','dsHow')
  how.open = s.guide ?? !s.messages.length
  how.ontoggle = () => { s.guide = how.open }
  const title = el('summary','使用步骤　选范围 → 复制提问 → 粘贴回复 → 逐条处理')
  const steps = el('ol')
  for (const text of ['选画布范围','写下问题，点「作为提问」','复制给外部 AI 并发送','左下粘贴，点「解析回复」','逐条采纳，回画布点「AI 讨论」继续'])
    steps.append(el('li',text))
  how.append(title,steps)
  return how
}

export function linkMessages(s,messages) {
  const rows = messages.children
  const mark = i => {
    messages.querySelector('.current')?.classList.remove('current')
    rows[i]?.classList.add('current')
    s.focusIndex = i
  }
  s.read = i => {
    mark(i)
    s.switchTab('thread',i)
    if (innerWidth < 780) s.box.querySelector('.dsThread')?.scrollIntoView({block:'nearest'})
  }
  s.focusMessage = i => {
    if (s.showDone) { s.showDone = false; s.redraw() }
    mark(i)
    rows[i].querySelector('details').open = true
    rows[i].scrollIntoView({block:'nearest'})
    rows[i].querySelector('textarea').focus({preventScroll:true})
  }
  if (s.focusIndex != null) mark(s.focusIndex)
}

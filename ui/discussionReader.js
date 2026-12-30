// 只构建文本与排版元素。链接、图片、HTML 都保留为文字，不加载外部内容。
import { button, el } from './ui.js'

function inline(row, text) {
  for (const part of text.split(/(\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60)/g)) {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4)
      row.append(el('strong', part.slice(2, -2)))
    else if (/^\x60[^\x60]+\x60$/.test(part)) row.append(el('code', part.slice(1, -1)))
    else row.append(part)
  }
}

export function readMarkdown(text) {
  const doc = el('div', '', 'dsMarkdown')
  let code, list
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (/^\x60{3}/.test(line)) {
      list = null
      if (code) code = null
      else { code = el('pre'); doc.append(code) }
      continue
    }
    if (code) { code.append(raw + '\n'); continue }
    const bullet = line.match(/^([-+*]|\d+[.)、])\s+(.+)/)
    if (bullet) {
      const tag = /^\d/.test(bullet[1]) ? 'ol' : 'ul'
      if (list?.localName !== tag) {
        list = el(tag)
        if (tag === 'ol') list.start = parseInt(bullet[1], 10)
        doc.append(list)
      }
      const item = el('li')
      inline(item, bullet[2])
      list.append(item)
      continue
    }
    list = null
    if (!line) continue
    const heading = line.match(/^(#{1,6})\s+(.+)/)
    const quote = line.startsWith('> ')
    const row = el(heading ? (heading[1].length <= 2 ? 'h3' : 'h4') : quote ? 'blockquote' : 'p')
    inline(row, heading ? heading[2] : quote ? line.slice(2) : line)
    doc.append(row)
  }
  return doc
}

// 仅折叠带成对标记的协议元数据，消息原文可随时展开核对。
export function readableIds(text,names) {
  return (text || '').replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi,id => names.get(id) || id)
}

function replyText(text) {
  const body = el('div')
  const pattern = /^(<<<SWT-(?:PROPOSAL|ROUNDTRIP)>>>)\s*?\r?\n([\s\S]*?)^\1[ \t]*\r?$/gm
  let start = 0
  for (const match of text.matchAll(pattern)) {
    const block = match[2].trim()
    if (!/^标题[：:]/m.test(block) || !/^内容[：:]/m.test(block)) continue
    if (match.index > start) body.append(readMarkdown(text.slice(start,match.index)))
    const raw = el('details','','dsOriginal')
    const lines = block.split('\n')
    const visible = lines.filter(t => !/^\s*(上下文指纹|目标节点|关联节点|关系候选)[：:]/.test(t))
    const display = visible.join('\n').replace(/^标题[：:]\s*/m,'### ').replace(/^内容[：:]\s*/m,'')
    raw.append(el('summary','核对编号与回复原文'),el('pre',match[0]))
    const shown = readMarkdown(display)
    const hash = block.match(/^\s*上下文指纹[：:]\s*(\w+)\s*$/m)?.[1]
    if (hash) shown.dataset.snapshot = hash
    body.append(shown,raw)
    start = match.index + match[0].length
  }
  if (start < text.length) body.append(readMarkdown(text.slice(start)))
  return body
}

export function refreshNames(thread,pack) {
  if (!thread) return
  for (const doc of thread.querySelectorAll('[data-snapshot]')) {
    const matches = pack?.payload.snapshot.hash === doc.dataset.snapshot
    const texts = document.createTreeWalker(doc,NodeFilter.SHOW_TEXT)
    while (texts.nextNode()) {
      const part = texts.currentNode
      part.original ??= part.nodeValue
      part.nodeValue = matches ? readableIds(part.original,pack.names) : part.original
    }
  }
}

export function conversation(s) {
  const thread = el('section', '', 'dsThread')
  const intro = el('small', '仅在本机阅读 · 点击消息编号回到左侧原文。讨论记录不会自动放入上下文包。')
  thread.append(intro)
  if (!s.messages.length) thread.append(el('p', '记下想法或粘贴回复后，这里会按时间串起整段对话。'))
  s.messages.forEach((m, i) => {
    const card = el('article', '', 'dsArticle')
    const title = button('#' + (i+1) + '　' + m.role + '　' + m.at, () => s.focusMessage(i))
    title.title = '定位原文'
    card.append(title, m.role === '助手' ? replyText(m.text) : readMarkdown(m.text))
    thread.append(card)
  })
  return thread
}

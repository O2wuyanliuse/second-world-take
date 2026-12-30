import { el, button } from './ui.js'
import { icon } from './icons.js'

async function walk(entry, files, prefix = '') {
  if (entry.isFile) {
    try {
      const file = await new Promise((ok, fail) => entry.file(ok, fail))
      files.push({ file, path:prefix + file.name })
    } catch { files.push({ path:prefix + entry.name, error:'文件不可读' }) }
    return
  }
  const reader = entry.createReader()
  while (true) {
    const batch = await new Promise((ok, fail) => reader.readEntries(ok, fail))
    if (!batch.length) break
    for (const item of batch) await walk(item, files, prefix + entry.name + '/')
  }
}

export async function dropped(data) {
  const entries = Array.from(data.items, i => i.webkitGetAsEntry?.())
  if (!entries.length || entries.some(e => !e)) return Array.from(data.files, file => ({ file, path:file.name }))
  const files = []
  for (const entry of entries) await walk(entry, files)
  return files
}

export function choose(bar, folder, receive) {
  const picker = el('input')
  picker.type = 'file'
  picker.hidden = picker.multiple = true
  picker.webkitdirectory = folder
  if (!folder) picker.accept = '.txt,.md,.markdown,.docx,.pdf,.jpg,.jpeg,.png,.webp'
  picker.onchange = () => {
    const files = Array.from(picker.files, file => ({ file, path:file.webkitRelativePath || file.name }))
    picker.value = ''
    if (files.length) receive(files)
  }
  const pick = button(folder ? '选择文件夹' : '选择文件', () => picker.click())
  if (!folder) pick.prepend(icon('plus'))
  bar.append(picker,pick)
}

function paragraphKey(event, section, moveStop, chooseParagraph) {
  if (event.isComposing || event.keyCode === 229) return
  if (['ArrowUp','ArrowDown'].includes(event.key)) {
    const step = event.key === 'ArrowUp' ? 'previousElementSibling' : 'nextElementSibling'
    let next = section[step]
    while (next && !next.matches('section[tabindex]')) next = next[step]
    if (next) {
      event.preventDefault()
      moveStop(next)
      next.focus()
    }
  } else if (['Enter',' '].includes(event.key)) {
    event.preventDefault()
    chooseParagraph(section)
  }
}

// Paragraph locations belong to the original snapshot, including before and after paging.
export function showBlocks(container, asset, select, initial = -1) {
  if (!asset.blocks.length) {
    const img = el('img')
    img.alt = '资料原图'
    img.src = 'data:image/' + asset.format.toLowerCase() + ';base64,' + asset.content
    container.append(img)
    return
  }
  let cursor = 0
  let current
  let tabStop
  function moveStop(section) {
    if (tabStop) tabStop.tabIndex = -1
    tabStop = section
    section.tabIndex = 0
  }
  function chooseParagraph(section) {
    current?.classList.remove('selectedText')
    current?.removeAttribute('aria-current')
    moveStop(section)
    current = section
    section.classList.add('selectedText')
    section.setAttribute('aria-current','true')
    select(Number(section.dataset.block))
  }
  function more() {
    const end = Math.min(asset.blocks.length,cursor + 80)
    for (;cursor < end;cursor++) {
      const b = asset.blocks[cursor]
      const section = el('section')
      section.dataset.block = cursor
      section.append(el('small',b.at + '  ·  ' + b.kind,'blockLocation'), el('div',b.text))
      if (b.kind === '待提取') section.className = 'sourceWarning'
      else if (/标题|章节/.test(b.kind)) section.className = 'sourceTitle'
      if (select && b.kind !== '待提取' && b.text.trim()) {
        section.tabIndex = -1
        if (!tabStop) moveStop(section)
        section.onclick = () => chooseParagraph(section)
        section.onkeydown = event => paragraphKey(event,section,moveStop,chooseParagraph)
      }
      container.append(section)
    }
    if (cursor < asset.blocks.length) {
      const next = button('继续阅读', () => { next.remove(); more() })
      container.append(next)
    }
  }
  if (initial >= 0 && initial < asset.blocks.length) cursor = Math.floor(initial/80)*80
  const start = cursor
  if (start) {
    const previous = button('从开头阅读',() => {
      container.replaceChildren()
      cursor = 0
      current = tabStop = null
      more()
      container.scrollTop = 0
      select(-1)
    })
    container.append(previous)
  }
  more()
  const restored = container.querySelector('[data-block="' + initial + '"]')
  if (restored && select) {
    chooseParagraph(restored)
    requestAnimationFrame(() => {
      if (container.isConnected) restored.scrollIntoView({block:'center'})
    })
  }
}

// Only imported snapshots cross the bridge. Directory handles never leave this selection.
import { $, el, button, modal, dismiss, notice, uid } from './ui.js'
import { icon } from './icons.js'
import { suggest, extract, status, isText, encodings, categories } from './sourceReader.js'

import { choose, dropped, showBlocks } from './materialFiles.js'
import { organizeSources } from './organize.js'
import { startComparison } from './crossView.js'
import { queueButton } from './importTasks.js'
import { initEvidence, reader, findSimilar } from './evidence.js'
import { reviewVersions, updatePicker, isImage } from './versionReview.js'

function menu(label, options, selected, change) {
  const select = el('select')
  select.setAttribute('aria-label',label)
  select.append(...options.map(v => new Option(v, v)))
  select.value = selected
  select.onchange = () => change(select.value)
  return select
}

function metadata(s,row) {
  const box = el('div','','sourceMeta')
  for (const [key,label] of Object.entries({category:'分类',work:'作品',volume:'卷',chapter:'章节',edition:'版本'})) {
    const field = el('label',label)
    const change = value => {
      row.ref[key] = value
      if (key === 'category') row.changedCategory = true
      row.info.textContent = info(row)
      refresh(s)
    }
    const input = key === 'category' ? menu(label,categories,row.ref[key],change) : el('input')
    if (key !== 'category') {
      input.value = row.ref[key]
      input.maxLength = 160
      input.placeholder = '未填'
      input.oninput = () => change(input.value)
    }
    field.append(input)
    box.append(field)
  }
  return box
}

function updateAction(s,action) {
  if (!action) return
  const n = s.selection.size
  action.textContent = n > 1 ? '对比所选 · '+n : n ? '更新所选…' : '对比版本'
  action.title = n > 1 ? '先勾选的资料为原版，其余按勾选顺序对比' :
    n ? '为勾选的资料选择更新文件' : '更新当前资料或选择库中版本'
  for (const row of s.rows) row.line?.classList.toggle('revBase',n > 1 && row.ref.id===s.selection.values().next().value)
}

function compareSelection(s,row,asset) {
  const ids = [...s.selection]
  const refs = new Map(s.rows.map(r=>[r.ref.id,r.ref]))
  const base = refs.get(ids[0]) || row.ref
  const targets = ids.slice(1).map(id=>refs.get(id))
  if (targets.some(ref=>isImage(ref)!==isImage(base))) {
    $('formError').textContent = '图片与文档不能混合对比。请只勾选图片，或只勾选文档。'
    return
  }
  const back = () => open(s.api,base.id,ids)
  const start = file => reviewVersions(s.api,base,base===row.ref ? asset : null,back,targets,file)
  if (ids.length !== 1) return start()
  const input = updatePicker(base)
  input.onchange = () => {
    const file = input.files[0]
    input.remove()
    if (file && s.box.isConnected && $('dialog').open) start(file)
  }
  input.oncancel = () => input.remove()
  s.box.append(input)
  input.click()
}

function sourceDetails(s,row,asset) {
  const details = el('details','','sourceDetails')
  details.open = !!s.detailsOpen || !!(row.error && isText(row.format))
  details.ontoggle = () => { if (details.isConnected) s.detailsOpen = details.open }
  const title = el('summary','','sourceTop')
  const name = el('b',row.ref.path)
  name.title = row.ref.path
  title.append(name,el('span','资料详情'))
  const note = el('div','','sourceFacts')
  if (asset) {
    const label = status(asset)
    const showEncoding = !s.importing || !isText(row.format)
    const fact = el('small',[asset.format,showEncoding && asset.encoding,label].filter(Boolean).join(' · '))
    if (/待提取|核对/.test(label)) fact.className = 'sourceWarning'
    note.append(fact)
    details.append(title,metadata(s,row))
  } else details.append(title)
  if (s.importing && isText(row.format)) {
    const encoding = el('label','文本编码')
    encoding.append(menu('文本编码',encodings,row.encoding,async value => {
      row.encoding = value
      s.busy = s.box.inert = true
      s.detailsOpen = true
      try { await parse(s,row) }
      finally { s.busy = s.box.inert = false }
      if (s.box.isConnected && $('dialog').open) render(s,row)
    }))
    note.append(encoding)
  }
  if (asset) note.append(el('small','文件指纹 ' + asset.hash.slice(0,10)))
  details.append(note)
  return details
}

function readActions(s,row,asset,body) {
  const back = () => open(s.api,row.ref.id,[...s.selection],s.paragraph)
  const actions = el('div','','sourceActions')
  const entry = button('查看引用',() => reader('',row.ref,null,'',back),'evOpen')
  const compare = button('',() => compareSelection(s,row,asset),'revOpen')
  const sheet = button('放在画布',() => s.api.pin('source',row.ref.id))
  updateAction(s,compare)
  actions.append(entry,sheet,compare)
  for (const item of actions.children) item.disabled = s.bar.inert
  s.pane.append(actions,body)
  if (!asset.blocks.length) return showBlocks(body,asset)
  const strip = el('div','','paragraphTools')
  const note = el('small')
  note.setAttribute('role','status')
  const find = button('查找相似段落',() => {
    if (s.bar.inert || find.disabled) return
    const block = s.paragraph
    const anchor = {source:row.ref.id,key:row.ref.key,block,start:0,excerpt:asset.blocks[block].text}
    findSimilar(row.ref,asset,anchor,back)
  },'simFind')
  function point(index) {
    s.paragraph = index
    const b = asset.blocks[index]
    const long = b && b.text.length > 12000
    find.disabled = !b || long
    if (!b && !asset.blocks.some(block => block.kind !== '待提取')) note.textContent = '这份资料没有可搜索的文字。'
    else if (!b) note.textContent = '点选一段文字，查找其他资料中的相关内容'
    else if (long) note.textContent = '段落较长，请从「查看引用」选取一小段'
    else note.textContent = '已选 · ' + b.at + ' · ' + b.kind
  }
  const initial = s.paragraph
  point(-1)
  strip.append(note,find)
  strip.inert = s.bar.inert
  s.pane.append(strip)
  showBlocks(body,asset,point,initial)
}

function inspect(s,row,asset) {
  s.pane.replaceChildren()
  const body = el('div','','sourceText')
  if (!asset && !row.error) {
    s.pane.append(el('small','正在打开「' + row.ref.path + '」…'))
    return
  }
  s.pane.append(sourceDetails(s,row,asset))
  if (!asset) {
    body.append(el('div',row.error,'sourceWarning'))
    s.pane.append(body)
    return
  }
  if (!s.importing) return readActions(s,row,asset,body)
  if (status(asset).includes('核对')) {
    s.pane.append(el('small','发现乱码，展开「资料详情」可更换文本编码。','sourceWarning'))
  }
  s.pane.append(body)
  showBlocks(body,asset)
}

async function focus(s,row,paragraph = -1) {
  s.active?.line.classList.remove('active')
  s.active?.open.removeAttribute('aria-current')
  s.active = row
  s.paragraph = paragraph
  row.line.classList.add('active')
  row.open.setAttribute('aria-current','true')
  inspect(s,row,row.asset)
  if (s.importing) return
  refresh(s)
  const ticket = ++s.ticket
  const live = () => s.box.isConnected && s.ticket === ticket && s.active === row && !s.importing
  try {
    const asset = await s.api.rpc('source',{ id:s.world.id, hash:row.ref.key })
    if (live()) inspect(s,row,asset)
  } catch (e) {
    if (live()) s.pane.textContent = e.message
  }
}

function info(row) {
  if (row.error) return '未读入 · ' + row.error
  const warning = row.pending ? '部分页面没有文字' : row.asset && status(row.asset).includes('核对') ? '请检查乱码' : ''
  return [row.duplicate,warning,row.changedCategory ? row.ref.category : row.ref.edition].filter(Boolean).join(' · ')
}

function updateScope(s,count) {
  const hidden = s.rows.filter(r => r.checked && r.line?.hidden).length
  const outside = hidden ? '（筛选外 ' + hidden + ' 份）' : ''
  const current = s.active?.line && !s.active.line.hidden ? s.active : null
  const picked = count ? s.rows.filter(r => r.checked) : current ? [current] : []
  const name = picked.length === 1 ? picked[0].ref.path : ''
  s.scope.textContent = count ? '已选 ' + count + ' 份' + outside : current ? '当前 · ' + name : '未选择资料'
  s.scope.title = picked.map(r => r.ref.path).join('\n')
  const enabled = picked.some(r => !isImage(r.ref))
  for (const item of s.actions.children) {
    item.disabled = !enabled
    item.title = enabled ? '范围 · ' + s.scope.title : '请选择有文字的资料'
  }
  if (!s.rows.length) {
    s.summary.textContent = ''
    return
  }
  s.summary.textContent = '共 ' + s.rows.length + ' 份' +
    (count ? ' · 选中 ' + count + outside : ' · 勾选多份可一起整理')
  if (s.search.value) s.summary.textContent += ' · 找到 ' + s.rows.filter(r => !r.line.hidden).length + ' 份'
}

function refresh(s) {
  const count = s.rows.filter(r => r.checked).length
  const dirty = s.rows.some(r => r.original && JSON.stringify(r.ref) !== r.original)
  if (s.importing) {
    const failed = s.rows.filter(r => r.error).length
    const skipped = s.rows.filter(r => r.skip).length
    const pending = s.rows.filter(r => r.pending).length
    s.summary.textContent = ['共 ' + s.rows.length + ' 份','选中 ' + count,
      skipped && '已存在 ' + skipped, pending && '含待提取页 ' + pending, failed && '未读入 ' + failed]
      .filter(Boolean).join('  ·  ')
  } else updateScope(s,count)
  if (dirty) s.summary.textContent = '分类或资料信息已更改 · 请保存或放弃修改'
  s.save.textContent = s.importing ? '导入 ' + count + ' 份' : '保存分类与信息'
  s.save.hidden = !s.importing && !dirty
  s.save.disabled = s.busy || (s.importing ? !count : !dirty)
  s.organize.hidden = !s.importing
  s.organize.disabled = s.save.disabled || !s.rows.some(r => r.checked && r.asset?.blocks.length)
  const visible = s.rows.filter(r => r.check && !r.check.disabled && !r.line.hidden)
  const all = visible.length && visible.every(r => r.checked)
  s.all.textContent = s.search.value ? (all ? '取消选中结果' : '全选结果') : (all ? '取消全选' : '全选')
  s.all.disabled = !visible.length
  s.bulk.hidden = !count
  s.bar.hidden = s.importing
  s.bar.inert = dirty
  for (const entry of s.pane.querySelectorAll('.sourceActions button')) entry.disabled = dirty
  const tools = s.pane.querySelector('.paragraphTools')
  if (tools) tools.inert = dirty
  if (!s.importing) updateAction(s,s.pane.querySelector('.revOpen'))
  s.cancel.textContent = s.importing ? '取消导入' : dirty ? '放弃修改' : '回到画布'
}

function filter(s) {
  const q = s.search.value.trim().toLowerCase()
  for (const row of s.rows) {
    row.line.hidden = !!q && ![row.ref.path,row.ref.work,row.ref.chapter,row.ref.edition]
      .some(text => text?.toLowerCase().includes(q))
  }
  const visible = s.rows.find(row => !row.line.hidden)
  s.noMatch.hidden = !!visible
  if (visible && (!s.active || s.active.line.hidden)) focus(s,visible)
  else if (!visible) {
    s.active?.line.classList.remove('active')
    s.active?.open.removeAttribute('aria-current')
    s.active = null
    s.pane.replaceChildren(el('p','没有找到这份资料。请试试文件名或章节名。','searchEmpty'))
  }
  refresh(s)
}
function render(s,target,paragraph = -1) {
  const seen = new Set(s.world.graph.sources.map(r => r.path.toLowerCase() + '|' + r.key))
  const keys = new Set(s.world.graph.sources.map(r => r.key))
  const scroll = s.list.scrollTop
  s.list.replaceChildren()
  for (const row of s.rows) {
    if (row.asset) {
      const id = row.ref.path.toLowerCase() + '|' + row.asset.key
      row.skip = seen.has(id)
      row.duplicate = row.skip ? '已存在' : keys.has(row.asset.key) ? '同内容 · 另一来源' : ''
      row.pending = status(row.asset).includes('待提取')
      seen.add(id)
      keys.add(row.asset.key)
    }
    const line = row.line = el('div','','sourceRow')
    const check = row.check = el('input')
    check.type = 'checkbox'
    check.setAttribute('aria-label','选择 ' + row.ref.path)
    check.disabled = !!(row.error || row.skip)
    check.checked = row.checked = !check.disabled && (row.checked ?? (s.importing || s.selection.has(row.ref.id)))
    check.onchange = () => {
      row.checked = check.checked
      if (!s.importing) {
        $('formError').textContent = ''
        if (row.checked) s.selection.add(row.ref.id)
        else s.selection.delete(row.ref.id)
      }
      refresh(s)
    }
    const open = row.open = button('',() => focus(s,row))
    open.title = row.ref.path
    row.info = el('small',info(row))
    if (row.error || row.pending || row.info.textContent.includes('核对')) row.info.className = 'sourceWarning'
    open.append(el('span',row.ref.path),row.info)
    line.append(check,open)
    s.list.append(line)
  }
  s.list.scrollTop = scroll
  refresh(s)
  if (s.rows.length) {
    focus(s,target || s.rows[0],paragraph)
    if (s.search.value) filter(s)
  }
}

async function parse(s,row) {
  row.asset = null
  row.skip = row.pending = false
  try {
    if (row.ref.path.length > 1024) throw new Error('来源路径超过 1024 字符。')
    row.asset = await extract(row,s.api.rpc)
    row.ref.key = row.asset.key
    if (row.error || row.duplicate === '已存在') row.checked = true
    row.error = ''
  } catch (e) { row.error = e.message || '文件无法读取' }
}

async function load(s,files) {
  if (s.busy || s.importing || s.bar.inert) return
  s.busy = s.box.inert = true
  s.save.disabled = true
  s.summary.textContent = '正在列出文件…'
  try {
    const items = await files
    if (!items.length) throw new Error('未找到可读文件。')
    if (items.reduce((n,f) => n + (f.file?.size || 0),0) > 32*1024*1024 || items.length > 500)
      throw new Error('每批最多 500 份、合计 32 MiB，请分批选择文件。')
    s.importing = true
    s.detailsOpen = false
    s.search.value = ''
    s.noMatch.hidden = true
    s.active = null
    s.box.classList.add('importPreview')
    s.rows = []
    for (const item of items.sort((a,b) => a.path.localeCompare(b.path,'zh-CN',{numeric:true}))) {
      if (!s.box.isConnected || !$('dialog').open) return
      s.summary.textContent = '正在读取 ' + (s.rows.length+1) + ' / ' + items.length
      const ref = { id:uid(), path:item.path, ...suggest(item.path) }
      const row = { ...item, ref }
      if (!item.error) await parse(s,row)
      s.rows.push(row)
    }
    if (!s.box.isConnected || !$('dialog').open) return
    $('heading').textContent = '核对导入资料'
    $('formError').textContent = ''
    s.split.hidden = s.tools.hidden = false
    s.empty.hidden = true
    render(s)
  } catch (e) {
    if (s.box.isConnected) $('formError').textContent = e.message
  } finally {
    s.busy = s.box.inert = false
    refresh(s)
  }
}

async function save(s, organize = false) {
  if (s.busy || s.save.disabled) return
  const selected = s.rows.filter(r => r.checked)
  const known = new Set(s.world.graph.sources.map(r => r.key))
  const docs = new Map()
  if (s.importing) for (const r of selected) if (!known.has(r.ref.key)) docs.set(r.ref.key,r.asset)
  s.busy = $('form').inert = true
  const lock = e => e.preventDefault()
  $('dialog').addEventListener('cancel',lock)
  try {
    const committed = await s.api.commit(g => {
      if (s.importing) g.sources.push(...selected.map(r => r.ref))
      else g.sources = s.rows.map(r => r.ref)
    },'change',{}, { documents:[...docs.values()] })
    if (!committed) return
    if (organize) {
      const refs = selected.map(r => r.ref)
      organizeSources(s.api, refs, () => open(s.api,refs[0].id,refs.map(r => r.id)))
      return
    }
    dismiss()
    notice(s.importing ? '已导入 ' + selected.length + ' 份资料，可在资料库整理人物与设定。' : '资料信息已更新')
  } catch (e) { $('formError').textContent = e.message }
  finally {
    s.busy = $('form').inert = false
    $('dialog').removeEventListener('cancel',lock)
  }
}

function controls(s) {
  s.search = el('input')
  s.search.type = 'search'
  s.search.placeholder = '搜索文件、作品或章节'
  s.search.setAttribute('aria-label',s.search.placeholder)
  s.search.oninput = () => filter(s)
  s.noMatch = el('small','未找到资料','libraryNoMatch')
  s.noMatch.hidden = true
  s.all = button('全选',() => {
    const checked = s.all.textContent.startsWith('全选')
    for (const r of s.rows) {
      if (r.line.hidden || r.check.disabled) continue
      r.checked = r.check.checked = checked
      if (s.importing) continue
      if (checked) s.selection.add(r.ref.id)
      else s.selection.delete(r.ref.id)
    }
    $('formError').textContent = ''
    refresh(s)
  })
  const hint = '批量修改分类'
  s.bulk = menu(hint,[hint,...categories],hint,value => {
    if (value === hint) return
    for (const r of s.rows) if (r.checked) {
      r.ref.category = value
      r.changedCategory = true
      r.info.textContent = info(r)
    }
    const current = s.pane.querySelector('select[aria-label="分类"]')
    if (current) current.value = s.active.ref.category
    s.bulk.value = hint
    refresh(s)
  })
  s.tools.append(s.search,s.all,s.bulk)
  s.cancel = button('关闭',dismiss)
  s.save = button('',() => save(s),'primary')
  s.organize = button('导入并整理',() => save(s,true))
  s.organize.title = '保存资料快照，再离线整理。勾选确认后才写入对象。'
  s.summary = el('small','','sourceCount')
  s.summary.setAttribute('role','status')
}

function open(api,sourceId,selection=[],paragraph=-1) {
  const world = api.current()
  const s = { api,world,ticket:0,rows:world.graph.sources.map(ref => ({ref:{...ref},original:JSON.stringify(ref)})) }
  s.selection = new Set(selection)
  for (const name of ['box','split','tools','bar','list','pane','empty']) s[name] = el('div','','materials-'+name)
  choose(s.bar,false,files => load(s,files))
  choose(s.bar,true,files => load(s,files))
  function arrange(run) {
    const ids = [...s.selection]
    const refs = ids.length ? s.rows.filter(r => r.checked).map(r => r.ref) : [s.active.ref]
    run(api, refs, () => open(api,s.active?.ref.id || refs[0].id,ids))
  }
  s.box.classList.add('library')
  s.actions = el('div','','libraryActions')
  s.scope = el('span','','libraryScope')
  s.scope.setAttribute('role','status')
  s.actions.append(button('整理人物与设定',() => arrange(organizeSources)),
    button('核对设定与关系',() => arrange(startComparison),'crossEntry'))
  s.actions.hidden = s.scope.hidden = !s.rows.length
  s.bar.append(queueButton(api,() => open(api)),s.scope,s.actions)
  const prompt = el('span','点「选择文件」或拖入文稿，核对后再导入。')
  prompt.setAttribute('role','status')
  s.bar.addEventListener('cancel',() => {
    if (!s.rows.length) prompt.textContent = '已取消选文件。点「选择文件」重试，或下次打开这个世界的资料库。'
  },true)
  s.empty.append(icon('book'),el('b','还没有导入资料'),prompt,
    el('small','支持 TXT、Markdown、DOCX、文字 PDF 和图片。原文件保持不变。'),
    el('small','单份上限 12 MiB，每批最多 500 份、合计 32 MiB。扫描件仅保留原图。'))
  controls(s)
  const left = el('div','','materials-index')
  left.append(s.tools,s.list,s.noMatch)
  s.split.append(left,s.pane)
  s.split.hidden = s.tools.hidden = !s.rows.length
  s.empty.hidden = !!s.rows.length
  s.box.append(s.bar,s.empty,s.split)
  modal('资料库',[s.box],[s.summary,s.cancel,s.organize,s.save])
  render(s,s.rows.find(r => r.ref.id === sourceId),paragraph)
  if (sourceId && s.active) s.active.line.scrollIntoView({block:'nearest'})
  s.box.ondrop = e => {
    if (!s.busy && !s.importing && !s.bar.inert) load(s,dropped(e.dataTransfer))
  }
  return s
}

export function initMaterials(api) {
  initEvidence(api)
  $('materials').onclick = () => open(api)
  api.materials=id=>open(api,id)
  document.addEventListener('drop',e => {
    if ($('dialog').open || !api.current() || !e.target.closest('#stage')) return
    const files = e.dataTransfer.files
    if (!files.length || (files.length === 1 && /^image\//.test(files[0].type))) return
    e.stopImmediatePropagation()
    e.preventDefault()
    load(open(api),dropped(e.dataTransfer))
  },true)
}

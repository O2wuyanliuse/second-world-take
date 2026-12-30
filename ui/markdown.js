// A readable snapshot, scoped before formatting. Never serialize the graph or source bytes.
import { $, el, button, modal, dismiss, notice, dialogTask } from './ui.js'
import { scopeOf, periodText } from './contextPack.js'
import { lifeText } from './removal.js'
import { showContext } from './contextPanel.js'
import { definition } from './nodeTypes.js'
import { share } from './privacy.js'
import { exportExchange } from './exchange.js'

function plain(value) {
  return String(value || '').replace(/\r\n?/g,'\n').replace(/&/g,'&amp;')
    .replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/[\\\x60*_[\]~|]/g,'\\$&')
    .replace(/^(\s*)([#>+=-]|\d+([.)]))/gm,(_,space,prefix,stop) =>
      space + (stop ? prefix.slice(0,-1) + '\\' + stop : '\\' + prefix))
    .replace(/\n/g,'  \n')
}

function line(value) {
  return plain(String(value || '').replace(/\s+/g,' ').trim())
}

function nodeText(node,name,trace) {
  const spec = definition(node.kind)
  const text = ['### ' + name + ' · ' + line(node.kind) + (node.pinned ? '（固定版本）' : '')]
  if (node.life) text.push('**存在期**　' + lifeText(node.life))
  if (trace) text.push('节点 ID ' + node.id)
  const fields = []
  if (node.kind === '人物' && node.traits?.trim()) fields.push(['特征与备注',node.traits])
  for (const [key,label] of spec.fields) {
    const value = node.details?.[key]
    if (value?.trim()) fields.push([label,value])
  }
  for (const [label,value] of fields) text.push('**' + label + '**　' + plain(value))
  if (node.body?.trim()) text.push('**' + spec.body + '**\n\n' + plain(node.body))
  if (node.images?.length) text.push('附图 ' + node.images.length + ' 张（原图保存在 SWT 中）')
  return text.join('\n\n')
}

function relationText(link,names,trace) {
  let text = '- ' + names.get(link.from) + ' → **' + line(link.label) + '** → ' + names.get(link.to)
  text += periodText(link)
  return text + (trace ? '　关系 ID ' + link.id : '')
}

function documentText(world,area,trace,catalog) {
  const { nodes,links,label } = area
  const names = new Map(nodes.map((n,i) => [n.id,'N' + (i+1) + ' ' + line(n.title)]))
  const out = ['# ' + line(world.graph.name),line(label) + ' · ' + nodes.length + ' 个节点 · ' + links.length + ' 条关系']
  if (trace) out.push('SWT 世界 ID ' + world.id + ' · 修订 ' + world.revision)
  if (nodes.length) out.push('## 节点')
  for (const n of nodes) out.push(nodeText(n,names.get(n.id),trace))
  if (links.length) out.push('## 关系',links.map(l => relationText(l,names,trace)).join('\n'))
  if (catalog) {
    const list = world.graph.sources.map(r => {
      const fields = [r.category,r.work,r.volume,r.chapter,r.edition,r.path.split('/').at(-1)]
      return '- ' + fields.filter(Boolean).map(line).join(' · ') + (trace ? '　版本键 ' + r.key : '')
    })
    if (list.length) out.push('## 资料目录',list.join('\n'))
  }
  return out.join('\n\n') + '\n'
}

function option(label) {
  const item = el('label')
  const check = el('input')
  check.type = 'checkbox'
  item.append(check,el('span',label))
  return { item,check }
}

export function exportMarkdown(world,rpc,openReader) {
  const box = el('div','','mdBox')
  const scopes = el('select')
  scopes.setAttribute('aria-label','导出范围')
  const local = world.view.canvasId !== 'root'
  scopes.append(new Option(local ? '当前局部画布（含固定版本）' : '世界画布（全部卡片）','canvas'))
  const selection = scopeOf(world,'selection')
  const only = new Option('仅选中卡片（' + selection.nodes.length + '）','selection')
  only.disabled = !selection.nodes.length
  scopes.append(only)
  if (local) scopes.append(new Option('整个世界（按根画布当前版本）','world'))
  const trace = option('附世界、节点和关系 ID，便于跨文档核对')
  const catalog = option('附资料目录（含文件名和分类，不含原文）')
  const preview = el('pre')
  const total = el('small')
  const work = button('去作品设定',() => { dismiss(); $('workHub').click() })
  const save = button('另存为 .md',null,'primary')
  const cancel = button('取消',dismiss)
  let content = ''
  function update() {
    const scope = scopes.value
    const area = scope === 'selection' ? selection : scopeOf(world,scope)
    const allow = scope === 'world' || (!local && scope === 'canvas')
    catalog.item.hidden = !allow || !world.graph.sources.length
    const include = !catalog.item.hidden && catalog.check.checked
    content = documentText(world,area,trace.check.checked,include)
    total.textContent = area.nodes.length + ' 张卡片 · ' + area.links.length + ' 条关系' +
      (include ? ' · ' + world.graph.sources.length + ' 份资料目录' : '') + '　/　UTF-8'
    if (world.graph.works?.length && area.nodes.length) total.textContent += '　·　作品面板不会导出。要导出某条设定，先在作品里点「添加到画布」。'
    preview.textContent = content.length > 4000 ? content.slice(0,4000) + '\n…（预览已截短，文件保留全文）' : content
    preview.scrollTop = 0
    save.disabled = !(area.nodes.length || include)
    $('formError').textContent = ''
    preview.hidden = save.disabled
    trace.item.hidden = save.disabled
    work.hidden = !world.graph.works?.length
    if (save.disabled) {
      if (!world.graph.nodes.length && world.graph.works?.length)
        total.textContent = '已保存 '+world.graph.works.length+' 部作品。想导出其中的设定？打开作品，选中设定，点「添加到画布」。'
      else total.textContent = '这个范围还没有卡片。先在画布添加卡片，或切换范围。'
      if (!catalog.item.hidden) total.textContent += ' 也可勾选下方的资料目录。'
    }
  }
  box.onchange = update
  const shareButton=button(selection.nodes.length?'分享选中内容':'先选中卡片，再分享',()=>
    share(world,rpc,selection,back))
  shareButton.disabled=!selection.nodes.length
  const options = el('div','','optRow')
  options.append(shareButton)
  if (openReader) {
    const reader = button('读者版预览',() => openReader(back))
    reader.disabled = !world.graph.nodes.length && !world.graph.claims.some(c => c.layer?.reveal > 0)
    reader.title = reader.disabled ? '添加卡片后可选择读者能看到的内容' : '勾选卡片，核对全文后再导出网页或 Markdown'
    options.append(reader)
  }
  box.append(options,el('small','发给朋友？「分享选中内容」只给卡片和关系清单。「读者版预览」可逐条选正文。文字稿含卡片正文，可能包括摘录，请先看预览。'),
    el('strong','导出文字稿（Markdown）'),scopes,total,work,preview,trace.item,catalog.item,
    el('small','文字稿不含原图、草稿或历史。换设备请用「更多 → 备份整个世界」。世界 JSON 用于迁移，可能含原稿。'))
  save.onclick = async () => {
    if (save.disabled) return
    save.disabled = true
    await dialogTask(() => rpc('markdown',{id:world.id,revision:world.revision,content}),saved => {
      if (saved) {
        dismiss()
        notice('已保存 Markdown 文档')
      }
    })
    save.disabled = false
  }
  const context = button('AI 上下文包', () => showContext({ current:() => world, rpc }, back))
  const json=button('世界 JSON',()=>exportExchange(world,rpc,back))
  function back() {
    modal('导出与分享',[box],[json,context,cancel,save])
    update()
    scopes.focus({preventScroll:true})
    // The modal initially focuses a checkbox below the preview. Keep sharing choices in view.
    $('fields').scrollTop = 0
  }
  back()
}

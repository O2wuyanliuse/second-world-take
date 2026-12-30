// A connection records the selected sources as they looked at the time of the gesture.
// Only an explicit writing/creation intent adds live node-to-node links.
import { relationEditor } from './relationEditor.js'
import { periodOf } from './timeModel.js'
import { $, el, uid, edit, modal, button, notice, guardMountedDraft } from './ui.js'
import { nodeEditor, nodeRows, textDetails } from './nodeEditor.js'
import { initialPlan, startBranch, missingInputs, inputKind } from './branches.js'
import { layoutFor } from './local.js'

const roles = ['主对象','前提','限制','灵感','反例']
const blankIntents = ['自己写','留未知','共同推演']
const targetIntents = ['建立关系','探索关联','质疑关联']

export function snapshot(w, nodes, links) {
  const visible = layoutFor(w.graph, w.view.canvasId)
  const names = new Map(visible.map(n => [n.id, n.title]))
  const inputs = nodes.map(({ id, title, kind, body, traits, details, images, pinned }) => ({
    node:{ id, title, kind, body, traits, details, images }, pinned:!!pinned
  }))
  for (const edge of links) {
    inputs.push({ edge, fromTitle:names.get(edge.from), toTitle:names.get(edge.to) })
  }
  return inputs
}

export function sourceName(item) {
  if (item.node) return item.node.title
  return item.fromTitle + ' → ' + item.toTitle + ' · ' + item.edge.label
}

export function roleRow(item, index) {
  const row = el('div', '', 'roleRow')
  const name = sourceName(item)
  const source = el('span', name)
  source.title = name
  const kind = item.node ? item.pinned ? '固定' : item.node.kind : '关系'
  row.append(el('small', kind), source)
  if (index === undefined) row.append(el('b', item.role))
  else {
    const select = el('select')
    select.setAttribute('aria-label', name + ' 的输入角色')
    select.name = 'role' + index
    select.append(...roles.map(r => new Option(r, r)))
    select.value = item.role || (index ? '前提' : '主对象')
    row.append(select)
  }
  return row
}

function inputPanel(inputs, target, batch) {
  const compact = inputs.length === 1 && inputs[0].node
  const box = el(compact ? 'details' : 'section', '', 'inputPanel')
  if (compact) box.append(el('summary', '意图与输入角色 · ' + sourceName(inputs[0])))
  const bar = el('div', '', 'intentBar')
  const intent = el('select')
  intent.name = 'intent'
  intent.setAttribute('aria-label', '拉线意图')
  const choices = target ? targetIntents : blankIntents
  intent.append(...choices.map(name => new Option(name, name)))
  bar.append(el('b', '意图'), intent, el('span', '输入角色 · ' + inputs.length + ' 项'))
  const rows = el('div', '', 'roleRows')
  rows.append(...inputs.map(roleRow))
  const hint = el('small')
  const note = el('textarea')
  note.name = 'note'
  note.placeholder = '补充说明或推演要求（可选）'
  note.setAttribute('aria-label', '补充说明或推演要求')
  note.maxLength = 12000
  const more = button('多候选推演',() => {
    const roles = rows.querySelectorAll('select')
    batch({note:note.value,inputs:inputs.map((item,i) => ({...item,role:roles[i].value}))})
  })
  box.append(bar, rows, hint, note)
  if (!target) box.append(more)
  if (compact) $('fields').append(box)
  else $('fields').prepend(box)
  let autoKind = true
  let switching = false
  if (!target) $('form').elements.kind.addEventListener('change', () => {
    if (!switching) autoKind = false
  })
  intent.onchange = () => {
    more.hidden = intent.value !== '共同推演'
    const manual = intent.selectedIndex === 0
    const count = inputs.filter(item => item.node).length
    const message = manual && count ? '建立 ' + count + ' 条节点连线，已有同名同向关系会复用。' :
      '仅保存本地输入记录，不新增正式关系。'
    hint.textContent = message + (inputs.length > count ? '选中的关系按原线引用。' : '') +
      (intent.value === '共同推演' ? '不会调用助手。' : '')
    if (target) return
    const { title, kind } = $('form').elements
    title.required = manual
    title.placeholder = manual ? '' : '可留空，默认使用「' + fallbackTitle(intent.value) + '」'
    if (autoKind) {
      switching = true
      kind.value = manual ? '设定' : '问题'
      kind.dispatchEvent(new Event('change'))
      switching = false
    }
  }
  intent.onchange()
}

function fallbackTitle(intent) {
  return intent === '留未知' ? '未知' : '共同推演'
}

function addRecord(graph, revision, target, inputs, values) {
  const label = values.label.trim() || '关联'
  const intent = values.intent
  const sources = inputs.map((item, i) => ({ ...item, role:values['role'+i] }))
  graph.records.push({ id:uid(), revision, target, label, intent, inputs:sources, note:values.note.trim() })
  if (intent !== '建立关系' && intent !== '自己写') return
  const period = periodOf(values.edgestart,values.edgeend)
  const linked = new Set(graph.links.filter(l => l.to===target && l.label===label &&
    l.period?.start===period?.start && (l.period?.end??null)===(period?.end??null)).map(l=>l.from))
  for (const item of inputs) {
    if (!item.node || linked.has(item.node.id)) continue
    graph.links.push({ id:uid(), label, from:item.node.id, to:target,period })
  }
}

export function connectInputs(w, nodes, links, target, point, commit, addNode, batch) {
  const inputs = snapshot(w, nodes, links)
  const id = target?.id || uid()
  const rows = target ? [] : nodeRows()
  const label = target ? '与「' + target.title + '」的关系' : '与起点的关系'
  rows.push(['label',label,'关联'])
  const simple = target && nodes.length===1 && !links.length
  const save = async values => {
    if (!target && values.intent === '自己写' && !values.title.trim()) throw new Error('请填写标题，或选择「留未知」。')
    const { uploads, ...attributes } = readEditor?.() || {}
    let created = false
    const owned = await commit(g => {
      if (!target) {
        const title = values.title.trim() || fallbackTitle(values.intent)
        addNode(g, { id, title, kind:values.kind, body:values.body, ...attributes }, point)
      }
      const count = g.links.length
      addRecord(g, w.revision, id, inputs, values)
      created = g.links.length>count
      if (!target && values.intent === '共同推演')
        startBranch(g.records.at(-1),g.nodes.at(-1),initialPlan(w.revision))
    }, 'change', { selected:id }, { uploads })
    if (owned && simple) {
      const verb=values.label.trim() || '关联'
      const action=values.intent!=='建立关系'?'已记录想法':created?'已建立关系':'已沿用关系'
      notice(action+' · '+nodes[0].title+' → '+verb+' → '+target.title,false,true)
    }
    return owned
  }
  edit(simple ? '连接对象' : target ? '连接到「' + target.title + '」' : '拉线新建节点', rows, save)
  const readEditor = target ? null : nodeEditor()
  inputPanel(inputs, target, batch)
  if (simple) relationEditor(w.graph,nodes[0],target)
  else {
    guardMountedDraft('连线内容')
    if (target) $('relationName').select()
  }
}

export function inputHistory(records,graph) {
  const missing = missingInputs(graph)
  const blocks = [...records].reverse().map(record => {
    const box = el('section', '', 'record')
    box.append(el('b', record.intent + ' · ' + record.label),
      el('small', '来源版本 ' + record.revision + ' · ' + record.inputs.length + ' 项输入'))
    if (record.note) box.append(el('p', record.note))
    if (!record.branch) box.append(el('small','普通记录 · 仅保留输入来源，不参与否决传播。'))
    for (const item of record.inputs) {
      const row = roleRow(item)
      const details = el('details')
      const summary = el('summary')
      summary.append(row)
      if (record.branch) summary.append(el('small',inputKind(record,item)))
      if (missing.has(item)) summary.append(el('small','来源已移除','brError'))
      details.append(summary, el('p', sourceName(item)))
      if (item.node) details.append(...textDetails(item.node))
      if (item.node?.images?.length) details.append(el('small', '图片 · ' + item.node.images.length + ' 张'))
      box.append(details)
    }
    return box
  })
  modal('输入记录', [el('small', '保留拉线时的内容。点开一项查看当时的输入。'), ...blocks])
}

// All confirmations commit through the same world writer as ordinary edits.
import { $, ask, button, dismiss, el, modal, notice } from './ui.js'
import { lifeText, lifetime, recycle, removalScope, restoreEdge, restoreNode } from './removal.js'
import { branchOf, lastVersion } from './branches.js'

function save(ws,world,mutate,view) {
  if (ws.active !== world) throw Error('世界已变化，请重新打开核对。')
  return ws.session.commit(mutate,'change',view)
}

function yearField(label,value,hint) {
  const field = el('label',label)
  const input = el('input')
  input.setAttribute('aria-label',label)
  input.placeholder = hint
  input.value = value ?? ''
  field.append(input)
  return {field,input}
}

export function editLifetime(ws,node) {
  const w = ws.active
  const start = yearField('起始年',node.life?.start,'留空表示起年待定')
  const end = yearField('结束年',node.life?.end,'例如 600，可填零或负年')
  const preview = el('p','','lifePreview')
  const apply = el('button',node.life?.end == null ? '确认结束' : '保存存在期','primary')
  apply.type = 'submit'
  const update = () => {
    $('formError').textContent = ''
    try {
      const life = lifetime(start.input.value,end.input.value)
      preview.textContent = lifeText(life)+'。世界历 '+life.end+' 年起不再存在。'
    } catch (e) { preview.textContent = end.input.value ? e.message : '结束年不计入存在期。' }
  }
  start.input.oninput = end.input.oninput = update
  update()
  const commit = life => save(ws,w,g => { g.nodes.find(n => n.id === node.id).life = life })
  const actions = [button('取消',dismiss),apply]
  if (node.life?.end != null) actions.unshift(button('取消止年',() =>
    ask('取消止年','保留原起年，移除「'+node.title+'」的结束年。其他修改保持不变。','确认取消止年',
      () => commit(node.life.start == null ? null : {start:node.life.start,end:null}))))
  const fields = el('div','','lifeFields')
  fields.append(start.field,end.field)
  modal(node.life?.end == null ? '结束存在期' : '调整存在期',[
    el('b',node.title),fields,preview,el('small','仅更新节点的世界时间。保留画布位置、关系时段和推演裁定。')
  ],actions,() => commit(lifetime(start.input.value,end.input.value)))
}

function references(g,ids,edges) {
  const scope = removalScope(g,ids,edges)
  const affected = scope.targets.slice(0,4).map(n => '「'+n.title+'」').join('、')
  const lines = [
    '将移出 '+ids.size+' 个节点、'+scope.links.length+' 条关系和 '+scope.references.length+' 处局部摆放。'
  ]
  if (scope.targets.length) lines.push(affected+(scope.targets.length>4?'等':'')+'的输入将标记来源已移除，原快照保留。')
  if (scope.shared.length) lines.push(scope.shared.length+' 条共享说法仍由其他节点使用。')
  if (scope.candidates.length) lines.push(scope.candidates.length+' 个候选的来源将暂时失效。')
  lines.push('请核对其他作品或导出文件中的引用。SWT 不会改写外部副本。')
  lines.push('可在左侧回收站恢复，无需撤销后来的编辑。')
  return lines.join('\n')
}

export function confirmRecycle(ws,ids,edges) {
  const w = ws.active
  const single = ids.size === 1 && !edges.size && w.graph.nodes.find(n => ids.has(n.id))
  const title = single ? '将「'+single.title+'」移入回收站' : '移入回收站'
  ask(title,references(w.graph,ids,edges),'确认移入',
    () => save(ws,w,g => recycle(g,ids,edges),{selected:''}))
}

function describeNode(bin,node) {
  const r = branchOf(bin,node.id)
  const links = bin.links.filter(l => l.from === node.id || l.to === node.id)
  const placements = bin.placements.filter(p => p.nodeId === node.id && !p.hidden)
  return [node.kind,lifeText(node.life),r && lastVersion(r).status,
    placements.length+' 处摆放',links.length+' 条关联'].filter(Boolean).join(' · ')
}

function restoreRow(title,description,action,blocked) {
  const row = el('div','','binRow')
  const info = el('div')
  info.append(el('b',title),el('small',description))
  const restore = button('恢复',action)
  restore.disabled = blocked
  restore.setAttribute('aria-label','恢复「'+title+'」')
  row.append(info,restore)
  return row
}

export function showBin(ws) {
  if (ws.session.writing) return notice('请等待上一次保存。')
  const w = ws.active, {bin,nodes} = w.graph
  const names = new Map([...nodes,...bin.nodes].map(n => [n.id,n.title]))
  const absent = new Set(bin.nodes.map(n => n.id))
  const box = el('div','','binList')
  const confirm = (title,action) => ask('恢复「'+title+'」',
    '恢复到当前世界并保留之后的编辑。关联两端都在画布时才恢复连线。外部副本保持不变。',
    '确认恢复',() => save(ws,w,action))
  for (const node of [...bin.nodes].reverse()) {
    box.append(restoreRow(node.title,describeNode(bin,node),
      () => confirm(node.title,g => restoreNode(g,node.id)),false))
  }
  for (const edge of [...bin.separate].reverse()) {
    const blocked = absent.has(edge.from) || absent.has(edge.to)
    const title = names.get(edge.from)+' → '+edge.label+' → '+names.get(edge.to)
    box.append(restoreRow(title,blocked ? '请先恢复两端节点' : '单独移除的关系',
      () => confirm(title,g => restoreEdge(g,edge.id)),blocked))
  }
  if (!box.childElementCount) box.append(el('p','回收站是空的。'))
  modal('回收站',[
    el('small','仅显示当前世界。恢复会新增一步编辑，可以撤销。随节点移出的连线会跟随两端恢复。'),box
  ],[button('关闭',dismiss)])
}

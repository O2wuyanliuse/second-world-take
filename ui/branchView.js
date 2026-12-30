// T19: all actions are manual. Review the inputs and candidates before a single graph commit.
import { $, button, el, modal, dismiss, uid, notice, types, ask, dialogTask, guardDraft } from './ui.js'
import { layoutFor } from './local.js'
import { branchOf, lastVersion, nextPlan, initialPlan, insertBatch, batchPoints,
  impacts, revise, shortBatch, rejectionView, rejectionImpacts, missingInputs } from './branches.js'
import { snapshot, sourceName, roleRow, inputHistory } from './connections.js'
import { textDetails } from './nodeEditor.js'

const available = types.filter(t => t !== '图片')
function field(parent,label,value,limit,area = false) {
  const box = el('label',label)
  const input = el(area ? 'textarea' : 'input')
  input.maxLength = limit
  input.value = value || ''
  input.setAttribute('aria-label',label)
  box.append(input)
  parent.append(box)
  return input
}

function entry(list) {
  const row = el('section','','brEntry')
  const line = el('div','','brRow')
  const kind = el('select')
  kind.setAttribute('aria-label','候选类型')
  kind.append(...available.map(k => new Option(k,k)))
  const title = field(line,'候选标题','',100)
  title.placeholder = '一个可独立保留的方向'
  const remove = button('移除',() => {
    if (list.childElementCount === 1) return
    if ([...row.querySelectorAll('input,textarea')].some(f => f.value.trim()) &&
      !confirm('移除「'+(title.value.trim() || '未命名方向')+'」和已填写的内容？点「取消」可保留。')) return
    row.remove()
    numberRows(list)
  })
  line.prepend(el('b'),kind)
  line.append(remove)
  row.append(line)
  const body = field(row,'内容','',12000,true)
  const extras = el('details')
  extras.append(el('summary','依据、留白与注释'))
  const basis = field(extras,'依据','',2000,true)
  const open = field(extras,'留白 · 尚未确定','',2000,true)
  const comment = field(extras,'注释','',2000,true)
  row.append(extras)
  row.read = () => ({ id:uid(), title:title.value, kind:kind.value, body:body.value,
    basis:basis.value, open:open.value, comment:comment.value })
  list.append(row)
  numberRows(list)
  return title
}

function numberRows(list) {
  for (const [i,row] of [...list.children].entries()) {
    row.querySelector('b').textContent = (i+1).toString().padStart(2,'0')
    row.querySelector('button').disabled = list.childElementCount === 1
  }
  list.closest('.brOutput').querySelector('h3').textContent = '备选方向 · '+list.childElementCount
}

function planFields(w,source,plan,panel) {
  const retry = plan.action === '重新推演'
  const options = el('select')
  options.setAttribute('aria-label','输入条件')
  if (retry) {
    options.append(new Option('原条件 · 使用当时快照','原条件'),new Option('最新条件 · 重新读取原对象','最新条件'))
    panel.append(options)
  }
  const inputs = el('div','','brInputs')
  panel.append(inputs)
  const author = field(panel,'记录者或助手名称',plan.author,100)
  const note = field(panel,'推演要求',plan.note,12000,true)
  note.placeholder = '例如，假设港口封闭三十天'
  if (retry) {
    note.readOnly = true
    note.title = '保留原始要求，如需补充请在下方追加'
  }
  const extra = retry ? field(panel,'追加要求（可选）','',12000,true) : null
  let error = ''
  function show() {
    inputs.replaceChildren()
    error = ''
    try {
      if (retry) Object.assign(plan,nextPlan(w,source,options.value))
      for (const [i,item] of plan.inputs.entries()) {
        const box = el('details')
        const head = el('summary')
        const row = roleRow(item,source ? undefined : i)
        head.append(row)
        box.append(head)
        if (item.node) box.append(...textDetails(item.node))
        else box.append(el('p',sourceName(item)))
        inputs.append(box)
      }
    } catch (e) {
      error = e.message
      inputs.append(el('p',error,'brError'))
    }
  }
  options.onchange = show
  show()
  return () => {
    if (error) throw Error(error)
    if (!author.value.trim()) throw Error('请填写记录者或助手名称。')
    const request = [note.value.trim(),extra?.value.trim()].filter(Boolean).join('\n')
    if (request.length > 12000) throw Error('要求和追加内容合计最多 12000 字。')
    const roles = inputs.querySelectorAll('select')
    return {...plan,note:request,author:author.value.trim(),
      inputs:plan.inputs.map((i,k) => ({...i,role:roles[k]?.value || i.role}))}
  }
}

function batchDialog(api,w,source,plan,anchor) {
  const box = el('div','','brBatch')
  const left = el('section','','brBase')
  const right = el('section','','brOutput')
  const list = el('div','','brList')
  const add = button('＋ 添加方向',() => {
    const input = entry(list)
    input.focus()
    input.scrollIntoView({block:'nearest'})
  })
  const bar = el('div','','brRow')
  bar.append(el('h3'),add)
  right.append(bar,list)
  left.append(el('h3',plan.action === '继续推演' ? '当前结果作为新输入' : '输入与条件'))
  const read = planFields(w,source,plan,left)
  left.append(el('small','在右侧写下可能的结果。只想留一个就移除空白方向。这里不会自动生成内容。'))
  box.append(left,right)
  entry(list)
  if (plan.action !== '继续推演') entry(list)
  const save = el('button','作为临时项放到画布','primary')
  save.type = 'submit'
  const heading = plan.action === '初次推演' ? '推演 · 多个方向' : plan.action
  const back = () => source ? openBranch(api,source.target) : dismiss()
  const actions = [button('取消',back),save]
  modal(heading,[box],actions,async () => {
    if (api.current() !== w) throw Error('画布已变化，请重新选择输入。')
    const rows = [...list.children].map(r => r.read())
    const missing = [...list.children].find(row => !row.querySelector('input').value.trim())
    if (missing) {
      const title = missing.querySelector('input')
      title.focus()
      title.scrollIntoView({block:'nearest'})
    }
    const actual = read()
    const points = batchPoints(layoutFor(w.graph,w.view.canvasId),rows.length,anchor,!!source && plan.action === '重新推演')
    const owned = await api.commit(g => insertBatch(g,actual,rows,points,api.addNode),'change',{ selected:rows[0].id })
    if (!owned) return
    api.centerOn(rows[0].id,rows.slice(1).map(r => r.id))
    notice('已保留 '+rows.length+' 个临时方向。点卡片可单独处理。',false,true)
  },guardDraft(box,'推演内容',actions))
}

export function startBatch(api,nodes,links,point,prepared) {
  const w = api.current()
  const inputs = prepared?.inputs || snapshot(w,nodes,links).map((i,k) => ({...i,role:k ? '前提' : '主对象'}))
  if (!inputs.length) return notice('请先选择输入。')
  const plan = {...initialPlan(w.revision),inputs,note:prepared?.note || ''}
  const center = key => nodes.length ? nodes.reduce((v,n) => v+n[key],0)/nodes.length : 0
  const anchor = point ? {x:point.x,y:point.y-276} : {x:center('x'),y:center('y')}
  batchDialog(api,w,null,plan,anchor)
}

function impactBlock(g,id) {
  const entries = impacts(g,id)
  const section = el('div','','brImpact')
  const count = entries.filter(i => !i.soft).length
  const normal = entries.filter(i => i.kind === '普通记录').length
  section.append(el('b','直接下游 '+count+' 项 · 参考或独立 '+(entries.length-count-normal)+' 项 · 普通记录 '+normal+' 项'),
    el('small','否决只影响推演强依赖。普通输入、灵感、反例和固定引用保留来源，不传递否决。'))
  if (entries.length) section.append(el('p',entries.map(i => i.title+'（'+i.role+'）').join('、')))
  return section
}

// Keep the normal type editor, image controls and discussion associations for branch nodes.
export function revisionFields(w,node) {
  const r = branchOf(w.graph,node?.id)
  if (!r) return
  const before = lastVersion(r)
  const box = el('section','','brChange')
  const details = el('details')
  details.append(el('summary','修改前 · '+node.title+' · 第 '+r.branch.versions.length+' 版'),...textDetails(node))
  const after = el('p')
  const fields = $('fields')
  const render = () => {
    const f = $('form').elements
    after.textContent = '将保存为新修订 · '+f.title.value+'（'+f.kind.value+'）'
  }
  fields.querySelector('[name=title]').addEventListener('input',render)
  fields.querySelector('[name=kind]').addEventListener('change',render)
  box.append(details,after,impactBlock(w.graph,node.id))
  const info = el('details')
  info.append(el('summary','修订说明、依据与留白'))
  const note = field(info,'修订说明','',2000,true)
  const basis = field(info,'依据',before.basis,2000,true)
  const open = field(info,'留白 · 尚未确定',before.open,2000,true)
  box.append(info)
  fields.append(box)
  render()
  $('buttons').querySelector('.primary').textContent = '保存为新修订'
  return (g,target) => {
    if (!note.value.trim() && basis.value === before.basis && open.value === before.open &&
      JSON.stringify(target) === JSON.stringify(w.graph.nodes.find(n => n.id === node.id)))
      throw Error('尚未修改内容。可以取消返回。')
    revise(branchOf(g,node.id),target,w.revision,'修改当前设定',
      {basis:basis.value,open:open.value,note:note.value.trim()})
  }
}

function replay(r) {
  const box = el('div','','brHistory')
  box.append(el('h3','修订记录 · '+r.branch.versions.length))
  for (const [i,v] of [...r.branch.versions.entries()].reverse()) {
    const d = el('details')
    d.append(el('summary','第 '+(i+1)+' 版 · '+v.action+' · '+v.content.title+' · '+v.status+' · '+v.mode))
    d.append(...textDetails(v.content))
    for (const [name,value] of [['依据',v.basis],['留白',v.open],['注释',v.note]])
      if (value) d.append(el('p',name+'　'+value))
    box.append(d)
  }
  return box
}

function priorStatus(r) {
  return [...r.branch.versions].reverse().find(v => v.status !== '已否决')?.status || '临时'
}

function saveDecision(api,w,id,action,changes) {
  if (api.current() !== w) throw Error('画布已变化，请重新选择方向。')
  return api.commit(g => {
    const node = g.nodes.find(n => n.id === id)
    revise(branchOf(g,id),node,w.revision,action,changes)
  })
}

function impactList(g,id) {
  const entries = rejectionImpacts(g,id,true)
  const hard = entries.filter(i => !i.soft)
  const direct = hard.filter(i => i.from === id).length
  const adopted = new Set(g.records.filter(r => r.branch && lastVersion(r).status === '已采纳').map(r => r.target))
  const count = hard.filter(i => adopted.has(i.id)).length
  const box = el('details','','brConsequences')
  box.append(el('summary','直接下游 '+direct+' · 间接 '+(hard.length-direct)+' · 其中已采纳 '+count+
    ' · 参考或独立 '+(entries.length-hard.length)))
  for (const row of entries) {
    const label = row.soft ? row.state : adopted.has(row.id) ? '已采纳' : '依赖'
    box.append(el('div',row.title+' · '+label+(row.cycle ? ' · 循环依赖' : '')))
  }
  return box
}

export function rejectBranch(api,id) {
  const w = api.current(), r = branchOf(w.graph,id)
  if (!r || lastVersion(r).status === '已否决') return
  const panel = el('div','','brDecision')
  panel.append(el('b',lastVersion(r).content.title),impactList(w.graph,id),
    el('p','保留下游的原文和采纳状态。失去全部依据的方向标为失效，仍有其他依据的标为待核。'))
  const note = field(panel,'否决说明','',1000,true)
  note.placeholder = '选填，保存在本次修订中'
  const save = el('button','确认否决','primary')
  save.type = 'submit'
  const actions = [button('取消',dismiss),save]
  modal('否决当前方向',[panel],actions,async () => {
    if (!await saveDecision(api,w,id,'否决当前方向',{status:'已否决',note:note.value.trim()})) return
    api.focusImpact(id,true)
    notice('已否决当前方向，所有下游均保留')
  },guardDraft(panel,'否决说明',actions))
}

export function restoreBranch(api,id) {
  const w = api.current(), r = branchOf(w.graph,id)
  if (!r || lastVersion(r).status !== '已否决') return
  const status = priorStatus(r)
  ask('撤回否决','「'+lastVersion(r).content.title+'」将恢复为「'+status+'」，下游影响会重新计算。','撤回',async () => {
    if (!await saveDecision(api,w,id,'撤回否决',{status})) return
    notice('已撤回否决，下游影响已重新计算')
  })
}

export function retainBranch(api,id) {
  const w = api.current(), r = branchOf(w.graph,id)
  if (!r || lastVersion(r).mode === '独立保留') return
  ask('独立保留下游','「'+lastVersion(r).content.title+'」将结束对所有输入的强依赖。原文、裁定和输入快照仍保留。',
    '独立保留',async () => {
      if (!await saveDecision(api,w,id,'独立保留',{mode:'独立保留'})) return
      notice('已独立保留，原始输入仍可回看')
    })
}

function impactDetails(api,w,r,summary) {
  const id = r.target
  const missing = missingInputs(w.graph)
  if (r.inputs.some(i => missing.has(i)))
    summary.append(el('small','来源已移除 · 可在输入快照中查看当时内容','brError'))
  const state = lastVersion(r)
  if (state.mode === '独立保留') summary.append(el('small','独立保留 · 可从输入快照追溯原始依据'))
  const item = rejectionView(w.graph).get(id)
  if (item && !item.independent) {
    const names = new Map(w.graph.nodes.map(n => [n.id,n.title]))
    const path = item.path.map(key => names.get(key)).join(' → ')
    const box = el('div','',item.soft ? 'brImpact' : 'brReason')
    box.append(el('strong',item.state+' · '+item.role+(item.cycle ? ' · 循环依赖' : '')),
      el('p',path))
    summary.append(box)
  }
  if (state.status === '已否决') {
    const decision = r.branch.versions.findLast(v => v.action === '否决当前方向')
    if (decision?.note) summary.append(el('p','否决说明　'+decision.note))
    summary.append(impactList(w.graph,id),button('查看影响范围',() => {
      dismiss()
      api.focusImpact(id)
    }))
  }
  return item
}

export function openBranch(api,id) {
  const w = api.current()
  const r = branchOf(w.graph,id)
  const node = layoutFor(w.graph,w.view.canvasId).find(n => n.id === id)
  if (!r || !node || node.pinned) return notice('请回到活动节点查看推演。')
  const state = lastVersion(r)
  const summary = el('section','','brDetails')
  const lineage = w.graph.records.filter(x => x.branch?.family === r.branch.family)
  const count = new Set(lineage.map(x => x.branch.batch)).size
  summary.append(el('small',state.status+' · '+r.branch.action+' · '+r.branch.conditions+' · 批次 '+shortBatch(r)+' · '+r.branch.author),
    el('p',node.body || '暂无正文'), el('b','推演要求'),el('p',r.note || '未填写要求'))
  if (state.basis) summary.append(el('p','依据　'+state.basis))
  if (state.open) summary.append(el('p','留白　'+state.open))
  const impact = impactDetails(api,w,r,summary)
  const peers = el('details')
  const scope = new Set(layoutFor(w.graph,w.view.canvasId).map(n => n.id))
  peers.append(el('summary','同级方向 · '+count+' 批 / '+lineage.length+' 项'))
  for (const x of lineage) {
    const peer = w.graph.nodes.find(n => n.id === x.target)
    const jump = button(shortBatch(x)+' · '+peer.title+' · '+lastVersion(x).status,() => {
      dismiss()
      api.centerOn(peer.id)
    })
    jump.disabled = !scope.has(peer.id)
    peers.append(jump)
  }
  const actions = el('div','','brActions')
  const run = mode => batchDialog(api,w,r,nextPlan(w,r,mode),node)
  actions.append(button('重新推演',() => run('原条件')),button('继续推演',() => run('继续推演')),
    button('修改当前设定',() => api.editNode(node)))
  if (state.status === '已否决') actions.append(button('撤回否决',() => restoreBranch(api,id)))
  else actions.append(button('否决当前方向',() => rejectBranch(api,id),'brReject'))
  if (impact && !impact.soft && !impact.independent)
    actions.append(button('独立保留',() => retainBranch(api,id)))
  const title = state.status === '临时' ? '采纳当前方向' : '转回临时'
  const toggle = button(title,async () => {
    if (state.status === '已否决') return
    if (api.current() !== w) return
    toggle.disabled = true
    await dialogTask(() => api.commit(g => revise(branchOf(g,id),node,w.revision,title,
      {status:state.status === '临时' ? '已采纳' : '临时'})),() => {
        dismiss()
        notice(title+' · 其他方向仍保留')
      })
    toggle.disabled = false
  },'primary')
  const hint = el('small','重新推演另开同级批次，继续推演从此项生成下游。金色虚线表示输入，灰色点线表示参考，红线标出受否决影响的依赖。')
  summary.append(actions,hint)
  if (state.status !== '已否决') summary.append(impactBlock(w.graph,id))
  summary.append(peers,replay(r))
  toggle.hidden = state.status === '已否决'
  modal('推演与修订 · '+node.title,[summary],[button('回到画布',dismiss),
    button('输入快照',() => inputHistory([r],w.graph)),toggle])
}

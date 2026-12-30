// Editor mutations share the workspace writer. Layout-only actions never edit the source node.
import { $, el, button, edit, ask, modal, dismiss, dialogTask, notice, uid } from './ui.js'
import { confirmRecycle, showBin } from './removalView.js'
import { ungroupSingles } from './groups.js'
import { placeHere, navigate, chooseReference, sharedNote } from './local.js'
import { relationEditor } from './relationEditor.js'
import { periodOf, updateLink } from './timeModel.js'
import { previewTarget } from './inspector.js'
import { historyAction } from './historyFeedback.js'
import { mentions } from './study.js'
import { guardObjectForm, nodeEditor, nodeRows, textDetails } from './nodeEditor.js'
import { discussionEditor } from './discussionView.js'
import { revisionFields } from './branchView.js'
import { freeSpot, fit, showObject, markChanges, sizeOf, centerOn } from './canvas.js'

export class EditorCommands {
  constructor(ws) {
    this.ws = ws
  }

  bind() {
    $('recycleBin').onclick = () => showBin(this.ws)
    $('back').onclick = () => this.enter()
    $('levelPath').onchange=()=>{
      if(!$('levelPath').value||this.ws.session.writing)return
      const depth=Number($('levelPath').value)
      this.ws.active.view.trail.splice(depth+1)
      this.enter()
    }
    $('reference').onclick = () => chooseReference(this.ws.active,freeSpot,this.ws.session.commit,centerOn)
    $('addNode').onclick = () => this.editNode(null)
    for (const op of ['undo','redo'])
      $(op).onclick = () => this.history(op).catch(this.ws.warn)
    $('draft').onkeydown = e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault()
        this.quickAdd()
      }
    }
    $('submit').onclick = () => this.quickAdd()
  }

  async history(op) {
    const before = this.ws.active
    const inspected = previewTarget()
    const expanded = $('inspector').classList.contains('expanded')
    if (!await this.ws.session.commit(null,op)) return
    const after = this.ws.active
    const undo = op === 'undo'
    const effect = undo ? historyAction(after.graph,before.graph) : historyAction(before.graph,after.graph)
    if (inspected) showObject(inspected,expanded)
    markChanges(effect)
    notice((undo ? '已撤销 · ' : '已重做 · ') + effect.label,false,true)
  }

  removeLocalReferences(ids, edges) {
    const {graph,view:{canvasId}} = this.ws.active
    if (edges.size) return notice('请单独选择引用，或在根画布将关系移入回收站。')
    if (ids.has(canvasId)) return notice('局部主体不能移除。请在根画布管理节点。')
    const owner = graph.nodes.find(n => n.id === canvasId)
    const target = ids.size === 1 && graph.nodes.find(n => ids.has(n.id))
    const what = target ? '「' + target.title + '」的引用' : ids.size + ' 个引用'
    const pinned = graph.placements.some(p => p.canvasId === canvasId && ids.has(p.nodeId) && p.pinned)
    const message = '从「' + owner.title + '」的局部画布移除' + what +
      '。原节点、关系、推演裁定和其他画布保持不变。' +
      (pinned ? '本处的固定版本会一并移除，可撤销找回。' : '可撤销。')
    ask('移除此处引用', message, '移除引用', () => this.ws.session.commit(g => {
      for (const p of placeHere(g, canvasId, ids).values())
        Object.assign(p, { hidden:true, pinned:null, groupId:null, collapsed:false })
      ungroupSingles(g)
    }, 'change', { selected:'' }))
  }

  removeNodes(ids, edges = new Set()) {
    if (this.ws.active.view.canvasId !== 'root') return this.removeLocalReferences(ids, edges)
    confirmRecycle(this.ws,ids,edges)
  }

  addNode(graph, node, point) {
    graph.nodes.push(node)
    const canvasId = this.ws.active.view.canvasId
    graph.placements.push({ nodeId:node.id, canvasId, ...point })
    if (canvasId !== 'root') {
      const nodes = new Map(graph.nodes.map(n => [n.id,n]))
      let right = 0
      for (const p of graph.placements) {
        if (p.canvasId === 'root') right = Math.max(right,p.x+sizeOf(nodes.get(p.nodeId)).w/2)
      }
      graph.placements.push({nodeId:node.id,canvasId:'root',x:Math.ceil(right+sizeOf(node).w/2)+64,y:0})
    }
  }

  editNode(node, position, draft) {
    if (node?.pinned) return modal('固定版本 · ' + node.title, [
      ...textDetails(node), button('恢复同步', () => { dismiss(); this.pin(node, false) })
    ])
    const initial = node || draft || {kind:'通用对象'}
    const rows = nodeRows(initial)
    const id = node?.id || uid()
    const save = async ({ title, kind, body }) => {
      if (!title.trim()) throw Error('请填写卡片名称。')
      const { uploads, ...attributes } = readEditor()
      const data = { title:title.trim(), kind, body, ...attributes }
      const point = !node && (!position || draft) ? freeSpot(null,[],data) : position
      const owned = await this.ws.session.commit(g => {
        if (node) {
          const target = Object.assign(g.nodes.find(n => n.id === id), data)
          updateDiscussion?.(g,target)
          updateRevision?.(g,target)
        }
        else this.addNode(g, { ...data, id }, point)
        writeMentions(g)
      }, 'change', draft ? { selected:id, draft:'' } : { selected:id }, { uploads })
      if (!owned) return false
      if (!node && (!position || draft)) this.revealQuickNode(point,data)
      this.savedObject(id,data.title,!!node)
    }
    const {canvasId} = this.ws.active.view
    const remove = node && id !== canvasId && (() => this.removeNodes(new Set([id])))
    edit(node ? '编辑卡片' : '创建卡片', rows, save, remove, canvasId === 'root' ? '移入回收站' : '移除此处引用')
    const readEditor = nodeEditor(initial,true)
    const writeMentions=mentions(this.ws.active,id)
    $('buttons').querySelector('.primary').textContent = node ? '保存修改' : '创建卡片'
    const updateDiscussion = discussionEditor(this.ws.active,node)
    const updateRevision = revisionFields(this.ws.active,node)
    if (node) {
      const note = el('small',sharedNote(this.ws.active.graph,id))
      const multiple = this.ws.active.graph.placements.some(p => p.nodeId===id && p.canvasId!=='root') ||
        this.ws.active.graph.links.some(l => l.to===id || l.from===id)
      const where = multiple ? $('fields') : $('fields').querySelector('.objectMore')
      where.append(note)
    }
    guardObjectForm(initial,readEditor)
  }

  savedObject(id,title,editing) {
    const w = this.ws.active
    if (!editing) this.ws.onboarding?.created()
    const label = [...title].length>26 ? [...title].slice(0,25).join('')+'…' : title
    const local = !editing && w.view.canvasId !== 'root'
    notice((editing ? '已保存修改' : '已创建卡片')+'「'+label+'」'+(local?'，主画布也能看到。':''),false,true)
    // Let the dialog restore focus before attaching the read-only inspector.
    requestAnimationFrame(() => {
      if (this.ws.active !== w || $('dialog').open || w.view.selected !== id) return
      showObject(id)
      this.ws.onboarding?.align()
    })
  }

  editEdge(edge) {
    const {graph} = this.ws.active
    const nodes = graph.nodes
    const from = nodes.find(n => n.id === edge.from)
    const to = nodes.find(n => n.id === edge.to)
    edit('编辑关系', [['label',from.title + ' → ' + to.title,edge.label]], ({ label,edgestart,edgeend,prior }) => this.ws.session.commit(g => {
      updateLink(g,edge.id,label.trim(),periodOf(edgestart,edgeend),prior)
    }), this.ws.active.view.canvasId === 'root' && (() => this.removeNodes(new Set(),new Set([edge.id]))), '移入回收站')
    relationEditor(graph,from,to,edge)
  }

  quickAdd() {
    const content = $('draft').value.trim()
    const kind = $('quickType').value
    const showEditor = !content || kind === '图片' || kind === '人物'
    if (this.ws.session.writing) return
    const point = freeSpot()
    const title = [...content.split(/\r?\n/)[0]].slice(0, 45).join('')
    const data = { kind, title, body:content === title ? '' : content }
    if (showEditor) return this.editNode(null, point, data)
    const id = uid()
    this.ws.session.commit(g => this.addNode(g, { id, ...data }, point), 'change', { selected:id, draft:'' })
      .then(owned => { if (owned) { this.revealQuickNode(point); this.savedObject(id,title,false) } }).catch(this.ws.warn)
  }

  revealQuickNode(point,card) {
    const {x,y,zoom} = this.ws.active.view
    const {w,h} = sizeOf(card || {})
    const stage = $('stage')
    const floor = $('timeDock').hidden ? $('compose') : $('timeDock')
    const bottom = floor.getBoundingClientRect().top - stage.getBoundingClientRect().top
    const cy = stage.clientHeight/2 + point.y*zoom + y
    if (Math.abs(point.x*zoom+x)+w*zoom/2+24 > stage.clientWidth/2 ||
        cy-h*zoom/2 < 30 || cy+h*zoom/2 > bottom-14) fit()
  }

  fold(groupId, collapsed) {
    this.ws.session.commit(g => {
      for (const p of g.placements) if (p.groupId === groupId) p.collapsed = collapsed
    }, 'change', { selected:collapsed ? 'group:' + groupId : '' }).catch(this.ws.warn)
  }

  summary(links) {
    const names = new Map(this.ws.active.graph.nodes.map(n => [n.id, n.title]))
    modal('组外关系', links.map(l => button(names.get(l.from) + ' → ' + names.get(l.to) + ' · ' + l.label,
      () => this.editEdge(l))))
  }

  enter(target) {
    if (this.ws.session.writing) return
    navigate(this.ws.active, target)
    $('search').value = ''
    this.ws.openWorld(this.ws.active)
    this.ws.session.dirty()
  }

  pin(node, fixed) {
    this.ws.session.commit(g => {
      const p = placeHere(g, this.ws.active.view.canvasId, new Set([node.id])).get(node.id)
      p.pinned = fixed ? structuredClone(g.nodes.find(n => n.id === node.id)) : null
    }).catch(this.ws.warn)
  }

  promote(ids) {
    const choices = this.ws.active.graph.nodes.filter(n => ids.includes(n.id)).map(n => button(n.title, () =>
      dialogTask(() => this.ws.session.commit(g => {
        const entries = g.placements.filter(p => p.canvasId === 'root' && ids.includes(p.nodeId))
        const owner = entries.find(p => p.nodeId === n.id)
        for (const p of entries) {
          const prior = g.placements.find(q => q.canvasId === n.id && q.nodeId === p.nodeId)
          if (prior) prior.hidden = false
          else g.placements.push({ canvasId:n.id, nodeId:p.nodeId, x:p.x-owner.x, y:p.y-owner.y })
        }
      }), () => {
        dismiss()
        this.enter(n.id)
        fit()
      })))
    modal('选择局部画布主体', [el('p','把组成员放到该节点的局部画布，保留根画布编组和已有摆放。'), ...choices])
  }

  move(positions, detach) {
    const w=this.ws.active
    if (!detach && w.view.canvasId==='root' && w.graph.nodes.length>=300 &&
        !w.graph.records.some(r=>r.branch) && !w.graph.placements.some(p=>p.groupId)) {
      const moves=Array.from(positions,([nodeId,{x,y}])=>({nodeId,x,y}))
      return this.ws.session.commit(null,'moveRoot',{},{moves}).catch(this.ws.warn)
    }
    return this.ws.session.commit(g => {
      const ids = new Set(positions.keys())
      for (const p of placeHere(g, this.ws.active.view.canvasId, ids).values()) {
        Object.assign(p, positions.get(p.nodeId))
        if (p.nodeId === detach) p.groupId = null
      }
      ungroupSingles(g)
    }).catch(this.ws.warn)
  }

  group(ids, mode) {
    return this.ws.session.commit(g => {
      const groupId = mode === '编组' ? uid() : null
      for (const p of placeHere(g, this.ws.active.view.canvasId, ids).values()) p.groupId = groupId
    }).catch(this.ws.warn)
  }
}

// One gesture owns a pointer until commit or cancellation. Frame lookups follow the active canvas.
import { $, notice, el, button, modal, dismiss } from './ui.js'
import { movedItems } from './groups.js'
import { curve } from './canvasGeometry.js'
import { stopMotion } from './overview.js'
import { initPreview, inspect, dismissPreview } from './inspector.js'
import { viewer } from './images.js'

const stage = $('stage')

export class CanvasGestures {
  constructor(camera,actions,api) {
    this.camera = camera
    this.actions = actions
    this.api = api
    this.spaceHeld = false
    this.linking = false
    this.blockClick = false
  }

  reset() {
    this.clearGesture()
    this.blockClick = false
    this.linkMode(false)
  }

  bind() {
    this.initPan()
    initPreview(() => this.spaceHeld, {
      time:this.actions.time,
      work:this.actions.work,archiveCard:this.actions.studio.card,
      graph:() => this.api.frame().world.graph,
      connect:node => this.linkMode(true,node),
      isBranch:this.api.isBranch,branch:this.actions.branch,
      more:(e,node) => this.actions.context(e,node)
    })
    for (const pin of document.querySelectorAll('.sharedPin')) {
      pin.onpointerdown = e => this.startShared(e)
      pin.onclick = e => {
        if (!e.detail && this.api.selection().length) this.combineSelection(null,this.api.freeSpot())
      }
    }
    stage.onpointerdown = e => this.startDrag(e)
    stage.onpointermove = e => this.moveDrag(e)
    stage.onpointerup = e => this.endDrag(e)
    stage.onpointercancel = stage.onlostpointercapture = e => {
      if (this.drag?.pointer === e.pointerId) this.api.cancel()
    }
    stage.onclick = e => {
      const {items,chosen,picked} = this.api.frame()
      if (e.detail !== 1 || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || this.linking) return
      if (e.target.closest('button,.detach')) return
      const card = e.target.closest('.node')
      const node = items.get(card?.dataset.id)
      if (!node || node.members || !chosen.has(node.id) || picked.size) return
      if (chosen.size > 1 && (!node.groupId ||
          [...chosen].some(id => items.get(id).groupId !== node.groupId))) return
      inspect(node,card,this.actions.node)
    }
    stage.ondblclick = e => {
      dismissPreview()
      if (e.target.closest('.tag,.edge,.edgeHit,.pin,.foldButton,.detach,.preview,.attachmentToggle,.enterLocal')) return
      const {items} = this.api.frame()
      const node = items.get(e.target.closest('.node')?.dataset.id)
      const p = this.camera.offset(e)
      if (node?.images?.length && node.kind === '图片') return viewer(node)
      if (node?.members) return this.actions.fold(node.groupId,false)
      this.actions.node(node,this.camera.coords(p.x,p.y))
    }
    stage.oncontextmenu = e => {
      e.preventDefault()
      this.actions.context(e,this.api.frame().items.get(e.target.closest('.node')?.dataset.id))
    }
    $('linkMode').onclick = () => this.linkMode(!this.linking)
    $('cancelLink').onclick = () => this.linkMode(false)
  }

  linkMode(active,source=null) {
    if (active) {
      dismissPreview()
      const {items,world} = this.api.frame()
      const targets = [...items.values()].filter(n => !n.pinned && !n.members)
      if (targets.length < 2) {
        const choices = [button('回到画布',dismiss)]
        if (world.view.canvasId !== 'root') choices.push(button('引用已有卡片',() => $('reference').click()))
        choices.push(button('新建卡片',() => $('addNode').click(),'primary'))
        const tip = items.size > targets.length ? '固定版本要先恢复同步，折叠的编组要先展开。' : ''
        return modal('连线需要两张卡片',[el('p',tip+'在同一张画布放好两张卡，点第一张的「添加关系」，再点第二张。')],choices)
      }
      if (source) this.api.select(source.id)
    }
    this.linking = active
    this.source = source
    $('linkMode').classList.toggle('active',active)
    $('linkMode').setAttribute('aria-pressed',active)
    $('linkHelp').hidden = !active
    $('linkStep').textContent = source ? '从「'+source.title+'」出发，请点另一张卡片' : '请点第一张卡片，再点第二张'
  }

  clearGesture() {
    this.drag = null
    $('marquee').hidden = true
    stage.classList.remove('panning', 'boxing', 'wiring', 'moving')
    stage.querySelector('.dropTarget')?.classList.remove('dropTarget')
    $('dragLabel').hidden = true
    $('wire').removeAttribute('d')
  }

  startPan(e) {
    const {world} = this.api.frame()
    e.preventDefault()
    this.blockClick = true
    this.drag = { pointer:e.pointerId, x:world.view.x, y:world.view.y, downX:e.clientX, downY:e.clientY }
    stage.classList.add('panning')
    stage.setPointerCapture(e.pointerId)
  }

  startShared(e) {
    if (this.drag || e.button !== 0 || !this.api.selection().length) return
    e.preventDefault()
    this.linkMode(false)
    this.blockClick = true
    const rect = e.target.closest('button').getBoundingClientRect()
    const start = this.camera.offset({ clientX:rect.left + rect.width/2, clientY:rect.top + rect.height/2 })
    this.drag = { shared:true, pointer:e.pointerId, downX:e.clientX, downY:e.clientY, ...this.camera.coords(start.x, start.y) }
    stage.classList.add('wiring')
    stage.setPointerCapture(e.pointerId)
  }

  finishShared(e, moved) {
    const {items} = this.api.frame()
    if (!moved) return this.combineSelection(null, this.api.freeSpot())
    const hit = document.elementFromPoint(e.clientX, e.clientY)
    if (!hit?.closest('#stage')) return
    const target = items.get(hit.closest('.node')?.dataset.id)
    const p = this.camera.offset(e)
    this.combineSelection(target, this.camera.coords(p.x, p.y))
  }

  combineSelection(target, point) {
    const {chosen,picked,items,linkIndex} = this.api.frame()
    if (target?.members) return notice('请先展开目标编组')
    if (target?.pinned) return notice('目标为固定版本，请先恢复同步。')
    const nodes = [...chosen].flatMap(id => items.get(id).members || [items.get(id)])
    if (nodes.some(n => n.id === target?.id)) return notice('目标已在输入中，请先用 Shift 移出目标')
    const links = [...picked].map(id => linkIndex.get(id))
    this.actions.combine(nodes, links, target, point)
  }

  startDrag(e) {
    const {items,chosen,world} = this.api.frame()
    stopMotion()
    if (this.drag) return
    this.blockClick = false
    if (e.button === 1 || (e.button === 0 && this.spaceHeld)) return this.startPan(e)
    if (e.button !== 0 || e.target.closest('.tag,.edge,.edgeHit,.foldButton,.attachmentToggle,.enterLocal')) return
    const card = e.target.closest('.node')
    const node = items.get(card?.dataset.id)
    this.blockClick = !!node && (this.linking || e.shiftKey || e.altKey)
    if (this.linking && node?.members) return notice('请先展开编组再连线')
    if (this.linking && node) {
      if (node.pinned) return notice('这张卡是固定版本。请先恢复同步或选择其他卡片。')
      if (!this.source) return this.linkMode(true,node)
      if (this.source === node) return notice('这是起点。请点另一张卡片，或点「取消连线」。')
      this.api.select(node.id)
      this.actions.combine([this.source], [], node)
      this.linkMode(false)
      return
    }
    const pin = e.target.closest('.pin')
    if (pin && chosen.has(node.id) && this.api.selection().length > 1) return this.startShared(e)
    const base = node || world.view
    const detach = node?.groupId && !node.members && !pin && (e.altKey || e.target.closest('.detach'))
    if (node && !pin && e.shiftKey && !detach) {
      return this.api.toggle([node.id])
    }
    const box = !node
    if (detach) this.api.select(node.id)
    else if (node && (pin || !chosen.has(node.id) || (node.groupId && !node.members && this.api.selection().length === 1))) {
      if (node.groupId && !pin)
        this.api.setSelection([...items.values()].filter(n => n.groupId === node.groupId).map(n => n.id))
      else this.api.select(node.id)
    }
    if (box) this.linkMode(false)
    const origins = new Map()
    // Selecting a group above may replace the selection set.
    if (node) for (const id of this.api.frame().chosen) origins.set(id, { x:items.get(id).x, y:items.get(id).y })
    this.drag = { node, pin, box, origins, detach, additive:e.shiftKey, downX:e.clientX, downY:e.clientY,
      x:base.x, y:base.y, pointer:e.pointerId }
    // Maintain the original target for double-clicks while capturing the whole gesture.
    e.target.setPointerCapture(e.pointerId)
  }

  moveDrag(e) {
    if (this.drag?.pointer !== e.pointerId) return
    const {items,chosen,world} = this.api.frame()
    const { node, pin, x, y } = this.drag
    const dx = e.clientX - this.drag.downX, dy = e.clientY - this.drag.downY
    if (!this.drag.moved && Math.hypot(dx, dy) < 3) return
    this.drag.moved = true
    this.blockClick = true
    if (this.drag.shared) {
      const p = this.camera.offset(e)
      const end = this.camera.coords(p.x, p.y)
      $('wire').setAttribute('d', curve(x, y, end.x, end.y))
      stage.querySelector('.dropTarget')?.classList.remove('dropTarget')
      const card = document.elementFromPoint(e.clientX, e.clientY)?.closest('.node')
      if (card && !chosen.has(card.dataset.id)) card.classList.add('dropTarget')
    } else if (this.drag.box) {
      stage.classList.add('boxing')
      const rect = stage.getBoundingClientRect()
      Object.assign($('marquee').style, {
        left:Math.min(e.clientX, this.drag.downX)-rect.left+'px', top:Math.min(e.clientY, this.drag.downY)-rect.top+'px',
        width:Math.abs(dx)+'px', height:Math.abs(dy)+'px'
      })
      $('marquee').hidden = false
    } else if (pin) {
      stage.classList.add('wiring')
      const p = this.camera.offset(e)
      const end = this.camera.coords(p.x, p.y)
      const card = document.elementFromPoint(e.clientX,e.clientY)?.closest('.node')
      stage.querySelector('.dropTarget')?.classList.remove('dropTarget')
      const target = items.get(card?.dataset.id)
      const tip = $('dragLabel')
      tip.hidden = !target || target===node
      if (!tip.hidden) {
        card.classList.add('dropTarget')
        tip.textContent = node.title+' → '+target.title
        tip.style.left = Math.min(innerWidth-tip.offsetWidth-10,e.clientX+14)+'px'
        tip.style.top = Math.max(8,e.clientY-49)+'px'
      }
      const start = x + (pin.classList.contains('left') ? -1 : 1) * node.w/2
      $('wire').setAttribute('d', curve(start, y, end.x, end.y))
    } else if (node) {
      stage.classList.add('moving')
      for (const [id, origin] of this.drag.origins) {
        const item = items.get(id)
        item.x = origin.x + dx / world.view.zoom
        item.y = origin.y + dy / world.view.zoom
        this.api.place(item)
      }
      this.api.redrawMoving(chosen)
    } else {
      world.view.x = x + dx
      world.view.y = y + dy
      this.camera.transform()
    }
  }

  endDrag(e) {
    const {items,cards,edges,visibleLinks} = this.api.frame()
    if (this.drag?.pointer !== e.pointerId) return
    const { node, pin, x, y, box, downX, downY, origins, detach, moved, additive } = this.drag
    const shared = this.drag.shared
    this.clearGesture()
    if (shared) return this.finishShared(e, moved)
    if (box) {
      if (!moved) return this.api.setSelection(additive ? this.api.selection() : [])
      const overlaps = element => {
        const r = element.getBoundingClientRect()
        return r.width && r.right >= Math.min(downX, e.clientX) && r.left <= Math.max(downX, e.clientX) &&
          r.bottom >= Math.min(downY, e.clientY) && r.top <= Math.max(downY, e.clientY)
      }
      const ids = [...cards].filter(([, card]) => overlaps(card)).map(([id]) => id)
      for (const edge of visibleLinks) {
        if (overlaps(edges.get(edge.id).tag)) ids.push(...(edge.originals || [edge]).map(l => l.id))
      }
      return this.api.setSelection(additive ? [...this.api.selection(), ...ids] : ids)
    }
    $('wire').removeAttribute('d')
    if (!node) {
      this.camera.rememberCloseView(true)
      return this.actions.dirty()
    }
    if (pin) {
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.node')
      const other = items.get(target?.dataset.id)
      if (other?.members) return notice('请先展开编组再连线')
      if (other?.pinned) return notice('目标为固定版本，请先恢复同步。')
      if (other === node || !document.elementFromPoint(e.clientX, e.clientY)?.closest('#stage')) return
      const p = this.camera.offset(e)
      this.actions.combine([node], [], other, this.camera.coords(p.x, p.y))
    } else if (x !== node.x || y !== node.y) {
      this.api.commitMove(movedItems(items, origins), detach ? node.id : null)
    }
  }

  spaceMode(active) {
    this.spaceHeld = active
    stage.classList.toggle('grab', active)
  }

  initPan() {
    document.addEventListener('keydown', e => {
      if (e.code !== 'Space' || $('editor').hidden || $('dialog').open || e.isComposing ||
          e.ctrlKey || e.altKey || e.metaKey || e.target.closest('input,textarea,select,summary,[popover],[contenteditable]')) return
      if (e.target.closest('button') && !stage.matches(':hover')) return
      e.preventDefault()
      this.spaceMode(true)
    })
    document.addEventListener('keyup', e => {
      if (e.code === 'Space') this.spaceMode(false)
    })
    window.addEventListener('blur', () => {
      this.spaceMode(false)
      if (this.drag) this.api.cancel()
    })
    stage.addEventListener('mousedown', e => {
      if (e.button === 1) e.preventDefault()
    })
    stage.addEventListener('auxclick', e => {
      if (e.button === 1) e.preventDefault()
    })
    // A pointer release over an image or relationship must not also open its editor.
    for (const name of ['click','dblclick']) stage.addEventListener(name, e => {
      if (!this.blockClick || !e.detail) return
      e.preventDefault()
      e.stopImmediatePropagation()
    }, true)
  }
}

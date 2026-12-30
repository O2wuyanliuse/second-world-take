// Camera state is bound to a freshly rendered scene. Only the view changes.
import { $, notice } from './ui.js'
import { backbone, initMotion, moveCamera, stopMotion } from './overview.js'
import { dismissPreview, positionPreview } from './inspector.js'
import { showDirectory } from './directory.js'
import { rejectionImpacts } from './branches.js'
import { bounds, canvasPoint, limit, standardSize, zoomAround } from './canvasGeometry.js'

const stage = $('stage')
const plane = $('plane')

export class CanvasCamera {
  constructor(dirty) {
    this.dirty = dirty
    this.closeViews = new Map()
    this.impactReturn = null
  }

  bind(dragging) {
    initMotion()
    $('near').onclick = () => this.returnNear()
    $('impactReturn').onclick = () => this.returnImpact()
    stage.onwheel = e => {
      e.preventDefault()
      if (!dragging()) this.zoomAt(this.world.view.zoom * Math.exp(-e.deltaY * 0.0012), this.offset(e))
    }
    $('plus').onclick = () => this.zoomAt(this.world.view.zoom * 1.2)
    $('minus').onclick = () => this.zoomAt(this.world.view.zoom / 1.2)
    $('scale').onclick = () => this.zoomAt(1)
    $('focus').onclick = () => this.fit()
  }

  attach(world,items,visibleLinks,edges) {
    this.world = world
    this.items = items
    this.visibleLinks = visibleLinks
    this.edges = edges
    this.skeleton = null
    if (this.impactReturn?.key !== this.cameraKey()) this.impactReturn = null
    $('impactReturn').hidden = !this.impactReturn
  }

  cameraKey(world = this.world) {
    return [world.id, world.view.canvasId, world.view.trail?.length].join('/')
  }

  rememberCloseView(reset = false) {
    const { x, y, zoom } = this.world.view
    const key = this.cameraKey()
    if (zoom < 0.35 || (!reset && zoom < 1 && this.closeViews.has(key))) return
    const scale = Math.max(1, zoom)
    this.closeViews.set(key, { x:x*scale/zoom, y:y*scale/zoom, zoom:scale })
  }

  returnNear() {
    const previous = plane.style.transform
    const last = this.closeViews.get(this.cameraKey())
    if (last) {
      Object.assign(this.world.view, last)
      this.transform()
      this.dirty()
    } else this.zoomAt(1)
    moveCamera(previous)
  }

  transform() {
    stopMotion()
    const { x, y, zoom } = this.world.view
    plane.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + zoom + ')'
    plane.classList.toggle('far', zoom < 0.58)
    plane.classList.toggle('compact', zoom < 0.75)
    const distant = zoom < 0.35
    plane.classList.toggle('overview', distant)
    if (distant) $('lines').style.setProperty('--unit', 1.25/zoom + 'px')
    $('near').hidden = !distant
    if (distant && !this.skeleton) {
      this.skeleton = backbone(this.items, this.visibleLinks)
      for (const edge of this.visibleLinks) {
        if (this.skeleton.has(edge.id)) continue
        const pair = this.edges.get(edge.id)
        pair.path.classList.add('secondary')
        pair.hit.classList.add('secondary')
      }
    }
    stage.style.backgroundPosition = 'calc(50% + ' + x + 'px) calc(50% + ' + y + 'px)'
    stage.style.backgroundSize = Math.max(13, 24 * zoom) + 'px ' + Math.max(13, 24 * zoom) + 'px'
    $('scale').textContent = Math.round(zoom * 100) + '%'
    positionPreview()
  }

  offset(e) {
    const r = stage.getBoundingClientRect()
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 }
  }

  coords(x=0,y=0) {
    return canvasPoint(this.world.view,x,y)
  }

  zoomAt(next,point) {
    this.rememberCloseView()
    Object.assign(this.world.view,zoomAround(this.world.view,next,point))
    this.transform()
    this.dirty()
  }

  fit() {
    this.rememberCloseView()
    const v = this.world.view
    const points = [...this.items.values()]
    for (const sheet of this.world.graph.studio?.sheets||[])
      if(sheet.canvas===this.world.view.canvasId)points.push({...sheet,w:416,h:266})
    const { left, right, top, bottom } = bounds(points.length ? points : [{ x:0, y:0, ...standardSize }])
    v.zoom = limit(Math.min(1, (stage.clientWidth-170)/(right-left),
      (stage.clientHeight-190)/(bottom-top)))
    v.x = -(left+right) / 2 * v.zoom
    v.y = -(top+bottom) / 2 * v.zoom - 30
    this.transform()
    this.dirty()
  }

  center(node,related) {
    const v = this.world.view
    const previous = plane.style.transform
    v.zoom = Math.max(1, v.zoom)
    v.x = -node.x * v.zoom
    v.y = -node.y * v.zoom
    if (related.length) {
      const ids = new Set(related)
      const nearby = [...this.items.values()].filter(n => (n.members || [n]).some(m => ids.has(m.id)))
      const {left,right,top,bottom} = bounds([node,...nearby])
      const zoom = Math.min(1,(stage.clientWidth-170)/(right-left),(stage.clientHeight-240)/(bottom-top))
      // 极远的端点不应迫使用户进入隐藏推导的远景。
      if (zoom >= 0.6) {
        v.zoom = zoom
        v.x = -(left+right)/2*zoom
        v.y = -(top+bottom)/2*zoom-20
      }
    }
    showDirectory(this.world, false)
    this.transform()
    moveCamera(previous)
  }

  focusImpact(id,automatic = false) {
    const ids = new Set(rejectionImpacts(this.world.graph,id).filter(i => !i.soft).map(i => i.id))
    if (!ids.size) return notice('当前方向没有受影响的强依赖下游')
    ids.add(id)
    const visible = [...this.items.values()].filter(n => (n.members || [n]).some(m => !m.pinned && ids.has(m.id)))
    if (!visible.length) return
    const v = this.world.view
    const previous = plane.style.transform
    if (!this.impactReturn) this.impactReturn = {key:this.cameraKey(),x:v.x,y:v.y,zoom:v.zoom}
    dismissPreview()
    showDirectory(this.world,false)
    const {left,right,top,bottom} = bounds(visible)
    const insetTop = $('selection').hidden ? 54 : $('selection').offsetHeight + 50
    const insetBottom = $('compose').offsetHeight + 54
    const height = stage.clientHeight-insetTop-insetBottom
    const ceiling = automatic ? v.zoom * .9 : 1
    v.zoom = limit(Math.min(ceiling,(stage.clientWidth-200)/(right-left),height/(bottom-top)))
    v.x = -(left+right)/2*v.zoom
    v.y = -(top+bottom)/2*v.zoom+(insetTop-insetBottom)/2
    $('impactReturn').hidden = false
    this.transform()
    moveCamera(previous)
    this.dirty()
  }

  returnImpact() {
    if (this.impactReturn?.key !== this.cameraKey()) return
    const previous = plane.style.transform
    const {x,y,zoom} = this.impactReturn
    Object.assign(this.world.view,{x,y,zoom})
    this.impactReturn = null
    $('impactReturn').hidden = true
    dismissPreview()
    this.transform()
    moveCamera(previous)
    this.dirty()
  }
}

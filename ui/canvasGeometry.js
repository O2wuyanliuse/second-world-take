// Canvas coordinates and path construction, independent of the active world.
export const standardSize = { w:216, h:116 }

export function bounds(nodes) {
  const left = Math.min(...nodes.map(n => n.x-n.w/2))
  const top = Math.min(...nodes.map(n => n.y-n.h/2))
  const right = Math.max(...nodes.map(n => n.x+n.w/2))
  const bottom = Math.max(...nodes.map(n => n.y+n.h/2))
  return { left, top, right, bottom }
}

export function limit(z) {
  return Math.min(3, Math.max(0.1, z))
}

export function curve(x, y, endX, endY, bend = 0) {
  const dx = (endX-x) * 0.52
  return 'M ' + x + ' ' + y + ' C ' + [x+dx, y+bend, endX-dx, endY+bend, endX, endY].join(' ')
}

export function svg(tag, attrs) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value)
  return element
}

export function canvasPoint(view,x=0,y=0) {
  return {x:Math.round((x-view.x)/view.zoom),y:Math.round((y-view.y)/view.zoom)}
}

export function zoomAround(view,next,point={x:0,y:0}) {
  const zoom = limit(next)
  const ratio = zoom/view.zoom
  return {zoom,x:point.x+(view.x-point.x)*ratio,y:point.y+(view.y-point.y)*ratio}
}

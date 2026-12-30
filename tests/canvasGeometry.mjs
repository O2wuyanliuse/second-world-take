import assert from 'node:assert/strict'
import { bounds, curve, canvasPoint, zoomAround } from '../ui/canvasGeometry.js'

const view = Object.freeze({x:64,y:-32,zoom:2})
const point = Object.freeze({x:100,y:20})
const anchor = canvasPoint(view,point.x,point.y)
assert.deepEqual(anchor,{x:18,y:26})
for (const z of [0.01,0.1,0.5,1,2.5,3,4]) {
  const next = zoomAround(view,z,point)
  assert.equal(next.zoom,Math.min(3,Math.max(0.1,z)))
  assert.deepEqual(canvasPoint(next,point.x,point.y),anchor)
}
assert.deepEqual(zoomAround(view,1),{x:32,y:-16,zoom:1})
assert.deepEqual(bounds([{x:-120,y:30,w:216,h:116},{x:100,y:-60,w:280,h:168}]),
  {left:-228,right:240,top:-144,bottom:88})
assert.equal(curve(0,0,100,40,10),'M 0 0 C 52 10 48 50 100 40')
console.log('PASS camera bounds, anchors, zoom limits and curved paths')

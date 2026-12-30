// Layout is computed once for review. The writer checks the same plan against the current revision.
import { $, el, button, modal, notice } from './ui.js'
import { svg, bounds, standardSize } from './canvasGeometry.js'
import { clip } from './replyText.js'
import { writePlan } from './graphPlan.js'

function caption(parent,x,y,value,size,fill) {
  const line = svg('text',{x,y,'text-anchor':'middle','font-size':size,fill})
  line.textContent = value
  parent.append(line)
}

function sketch(plan) {
  const cards = plan.nodes.map(n => ({...n,...standardSize}))
  const {left,right,top,bottom} = bounds(cards)
  const width = Math.max(right-left,550)
  const height = Math.max(bottom-top,340)
  const start = [(right+left-width)/2-24,(bottom+top-height)/2-24]
  const image = svg('svg',{viewBox:[...start,width+48,height+48].join(' '),
    role:'img','aria-label':'所选对象的预计位置与关系'})
  const defs = svg('defs',{})
  const arrow = svg('marker',{id:'planArrow',refX:9,refY:5,markerWidth:10,markerHeight:10,orient:'auto'})
  arrow.append(svg('path',{d:'M0 0 L10 5 L0 10 Z',fill:'var(--accent)'}))
  defs.append(arrow)
  image.append(defs)
  const byId = new Map(cards.map(n => [n.id,n]))
  for (const edge of plan.links) {
    const a = byId.get(edge.from)
    const b = byId.get(edge.to)
    const dx = b.x-a.x, dy = b.y-a.y
    const scale = 1/Math.max(Math.abs(dx)/(b.w/2+5),Math.abs(dy)/(b.h/2+5))
    if (scale >= .5) continue
    image.append(svg('line',{x1:a.x,y1:a.y,x2:b.x-dx*scale,y2:b.y-dy*scale,stroke:'var(--link)',
      'stroke-width':2.3,'marker-end':'url(#planArrow)'}))
    caption(image,(a.x+b.x)/2+(!dx?30:0),(a.y+b.y)/2-9,clip(edge.label,5),15,'var(--accent)')
  }
  for (const n of cards) {
    const tile = svg('g',{})
    const text = svg('title',{})
    text.textContent = n.title
    tile.append(text,svg('rect',{x:n.x-n.w/2,y:n.y-n.h/2,width:n.w,height:n.h,rx:14,
      fill:'var(--raised)',stroke:n.attach ? 'var(--link)' : 'var(--accent)','stroke-width':2}))
    caption(tile,n.x,n.y-20,n.kind+(n.attach?' · 已有':''),16,'var(--accent)')
    caption(tile,n.x,n.y+10,clip(n.title,8)+(n.title.length>8?'…':''),21,'var(--ink)')
    caption(tile,n.x,n.y+37,n.evidence.length+' 处依据',15,'var(--dim)')
    image.append(tile)
  }
  return image
}

function changes(plan) {
  const list = el('div','','crossDetail')
  const names = new Map(plan.nodes.map(n => [n.id,n.title]))
  for (const link of plan.links) {
    const row = el('section')
    row.append(el('small',link.existing?'已有关系 · 不重复连线':'添加连线'),
      el('b',[names.get(link.from),link.label,names.get(link.to)].join(' → ')))
    list.append(row)
  }
  for (const n of plan.nodes) {
    const c = plan.changes.find(change => !change.edge && change.owner === n.id)
    const action = !n.attach ? '新建' : !c ? '复用' : c.append ? '补出处' : '追加说法'
    const row = el('section')
    row.append(el('small',action+' · '+n.kind),el('b',n.title),el('p',n.text))
    list.append(row)
  }
  return list
}

export function previewGraph(s,plan,back) {
  const {newNodes,attached,newLinks,newClaims,addedEvidence,skippedClaims} = plan.stats
  const box = el('section','','crossPanel')
  const layout = el('div','','crossPlan')
  layout.append(sketch(plan),changes(plan))
  const summary = ['新增 '+newNodes+' 张卡片',attached && '复用 '+attached+' 个',newLinks && '新建 '+newLinks+' 条关系',
    newClaims && newClaims+' 条说法待核对',addedEvidence && '补充 '+addedEvidence+' 处出处',
    skippedClaims && '跳过 '+skippedClaims+' 条已有说法'].filter(Boolean).join(' · ')
  const change = el('b',plan.changed ? summary : '这些卡片、连线和出处都已经保存，无需重复添加。')
  const where = plan.canvasId === 'root' ? '放到当前画布。' : '新对象同时放在当前局部和根画布。'
  box.append(change,layout,el('small',where+'预览只显示这次选中的卡片。添加后可以点卡片看原文，也可以一次撤销。'))
  const save = button('添加到画布',null,'primary')
  save.type = 'submit'
  save.disabled = !plan.changed
  const revise = button('返回调整',back)
  modal('预览画布',[box],[revise,save],async () => {
    if (s.api.current() !== s.world || s.world.view.canvasId !== plan.canvasId)
      throw Error('世界或画布已变化，请重新核对。')
    revise.disabled = true
    try {
      const owned = await s.api.commit(g => {
        if (!writePlan(g,plan,s.api.addNode)) throw Error('资料已更新，请重新预览。')
      })
      if (!owned) return false
      if (newNodes) s.api.fit()
      notice('已添加 '+newNodes+' 张卡片、'+newLinks+' 条关系 · 可点上方撤销',false,true)
    } finally {
      revise.disabled = false
    }
  })
}

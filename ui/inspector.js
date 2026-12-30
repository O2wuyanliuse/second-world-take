// A read-only single-click surface. Only explicit edit and image actions open modal dialogs.
import { $, button, el, tool, typeLabel } from './ui.js'
import { textDetails } from './nodeEditor.js'
import { during, activeNode, stateAt } from './timeModel.js'
import { lifeText } from './removal.js'
import { previewImage, viewer } from './images.js'
import { citationButton } from './evidence.js'

const panel = $('inspector')
let anchor, actions, updateOverview
const observer = new ResizeObserver(positionPreview)

export function previewTarget() {
  return anchor?.dataset.id
}

function availableArea() {
  const stage = $('stage').getBoundingClientRect()
  const top = $('selection').hidden ? stage.top : $('selection').getBoundingClientRect().bottom
  const left = $('sidebar').hidden ? document.querySelector('.rail').getBoundingClientRect().right :
    $('sidebar').getBoundingClientRect().right
  return { left:left+10, right:stage.right-12, top:top+10, bottom:($('timeDock').hidden ? $('compose') : $('timeDock')).getBoundingClientRect().top-12 }
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value))
}

// Try the free end of the same row/column before allowing an adjacent card to be covered.
function avoidCards(x,y,w,h,area,r) {
  const nodes = $('nodes').children
  if (nodes.length>60 || nodes.length<2) return [x,y]
  const others = Array.from(nodes).filter(n=>n!==anchor).map(n=>n.getBoundingClientRect())
  const overlap = ([a,b]) => others.reduce((total,o) => {
    const dx = Math.min(a+w,o.right+6)-Math.max(a,o.left-6)
    const dy = Math.min(b+h,o.bottom+6)-Math.max(b,o.top-6)
    return total+Math.max(0,dx)*Math.max(0,dy)
  },0)
  const positions = [[x,y]]
  if (!overlap(positions[0])) return positions[0]
  const xs = [x,r.right-w,r.left,r.left+32-w,r.right-32]
  const ys = [y,r.top,r.bottom-h,r.top+32-h,r.bottom-32]
  const vertical = [r.top-h-14,r.bottom+14]
  const horizontal = [r.left-w-20,r.right+20]
  for (const a of xs) for (const b of vertical)
    if (b>=area.top && b+h<=area.bottom) positions.push([clamp(a,area.left,area.right-w),b])
  for (const a of horizontal) for (const b of ys)
    if (a>=area.left && a+w<=area.right) positions.push([a,clamp(b,area.top,area.bottom-h)])
  const cost = p=>overlap(p)+Math.hypot(p[0]-x,p[1]-y)
  return positions.reduce((best,p)=>cost(p)<cost(best)?p:best)
}

// The selected title must remain clickable even when a picture was dropped at the top.
export function positionSelection() {
  const bar = $('selection')
  if (bar.hidden || !bar.offsetParent) return
  const title = $('nodes').querySelector('.chosen b')
  const r = title?.getBoundingClientRect()
  const box = bar.getBoundingClientRect()
  const left = (bar.offsetParent.clientWidth-box.width)/2
  const top = bar.offsetParent.getBoundingClientRect().top + bar.offsetTop
  let dx = 0, dy = 0
  if (r && r.bottom > top && r.top < top+box.height &&
      r.left < left+box.width && r.right > left) {
    const right = r.right+12-left
    const away = r.left-12-box.width-left
    if (right <= left-12) dx = right
    else if (away >= 12-left) dx = away
    else dy = r.bottom-top+10
  }
  bar.style.translate = dx || dy ? dx+'px '+dy+'px' : ''
}

// Work in screen pixels. Keep the panel readable at every canvas zoom.
export function positionPreview() {
  positionSelection()
  if (!anchor || panel.hidden) return
  const r = anchor.getBoundingClientRect()
  const stage = $('stage').getBoundingClientRect()
  if (!anchor.isConnected || r.right < stage.left || r.left > stage.right ||
      r.bottom < stage.top || r.top > stage.bottom) return dismissPreview()
  const area = availableArea()
  const height = area.bottom-area.top
  const width = area.right-area.left
  if (height < 90 || width < 260) return dismissPreview()
  const expanded = panel.classList.contains('expanded')
  const left = r.left - area.left - 20
  const right = area.right - r.right - 20
  const above = r.top - area.top - 14
  const below = area.bottom - r.bottom - 14
  const side = Math.max(left,right)
  const vertical = Math.max(above,below)
  // Prefer the vertical gap for brief cards so horizontal connections stay reachable.
  const brief = !anchor.classList.contains('illustrated') && !anchor.classList.contains('pictureCard')
  const stack = brief && vertical >= 215 && !anchor.classList.contains('groupColumn')
  const protectTitle=!expanded&&!brief&&vertical<185
  const beside = !expanded && !stack && (side >= 370 || (side >= 280 && vertical < 185)||protectTitle)
  const space = beside ? Math.min(width,Math.max(240,side)) : width
  const w = Math.min(space, expanded ? 820 : 460)
  const room = expanded || beside || vertical < 165 ? height : vertical
  panel.style.width = w + 'px'
  panel.style.maxHeight = Math.min(room, expanded ? height : 490) + 'px'
  panel.classList.toggle('narrow', w < 375)
  const h = panel.offsetHeight
  let x = (r.left+r.right-w)/2
  let y = (r.top+r.bottom-h)/2
  if (beside) x = right >= left ? r.right + 20 : r.left - 20 - w
  else if (!expanded) y = below >= above ? r.bottom + 14 : r.top - 14 - h
  x = clamp(x, area.left, area.right-w)
  y = clamp(y, area.top, area.bottom-h)
  if (!expanded && !anchor.classList.contains('groupColumn')) [x,y] = avoidCards(x,y,w,h,area,r)
  if(protectTitle){
    const title=anchor.querySelector('b').getBoundingClientRect()
    if(x<title.right&&x+w>title.left&&y<title.bottom&&y+h>title.top)
      x=title.right+10+w<=area.right?title.right+10:Math.max(area.left,title.left-w-10)
  }
  panel.style.left = x + 'px'
  panel.style.top = y + 'px'
}

export function dismissPreview() {
  if (panel.hidden) return
  panel.hidden = true
  observer.disconnect()
  anchor?.classList.remove('inspected')
  anchor = null
  updateOverview = null
  panel.classList.remove('expanded','narrow')
  panel.replaceChildren()
}

export function initPreview(panning,api) {
  actions = api
  const keep = '#compose,.zoom,#focus,#near,#undo,#redo,#firstUseGuide,#firstUseGuideButton,#timeline,#timeDock'
  document.addEventListener('pointerdown', e => {
    if (!anchor || panel.contains(e.target) || e.target.closest(keep)) return
    if (e.target.closest('#stage') && (e.button === 1 || panning())) return
    if (anchor.contains(e.target) && e.button === 0 && !e.shiftKey && !e.altKey &&
        !e.target.closest('button,.detach')) return
    dismissPreview()
  }, true)
  document.addEventListener('focusin', e => {
    if (!panel.contains(e.target) && !e.target.closest(keep)) dismissPreview()
  })
  window.addEventListener('resize', positionPreview)
  document.addEventListener('keydown', e => {
    if (panel.hidden || e.isComposing) return
    if (e.key === 'Shift' && !e.target.closest('input,textarea,select')) dismissPreview()
    if (e.key === 'Escape') {
      dismissPreview()
      e.stopImmediatePropagation()
    } else if (e.key === 'Delete' && panel.contains(e.target)) e.stopImmediatePropagation()
  })
}

function gallery(node) {
  const strip = el('div', undefined, 'inspectorGallery')
  node.images.forEach((hash,i) => {
    const label = '查看原图 ' + (i+1)
    const open = button('', () => {
      dismissPreview()
      viewer(node, i)
    })
    open.title = label
    open.append(previewImage(hash, label, true))
    strip.append(open)
  })
  return strip
}

export function refreshPreviewYear() {
  updateOverview?.()
  positionPreview()
}

function overview(node,body) {
  if (node.pinned) return
  const summary = el('div','','yearOverview')
  body.append(summary)
  let shown
  updateOverview = () => {
    const year = actions.time.year()
    if (shown === year) return
    shown = year
    summary.replaceChildren()
    renderOverview(node,summary,year)
  }
  updateOverview()
}

function renderOverview(node,body,year) {
  const graph = actions.graph()
  const nodes=new Map(graph.nodes.map(n=>[n.id,n]))
  const links = graph.links.filter(l => (l.from===node.id||l.to===node.id) && during(l.period,year) &&
    activeNode(nodes.get(l.to),year) && activeNode(nodes.get(l.from),year))
  const places = graph.maps.flatMap(m => m.features.filter(f=>f.node===node.id && during(f.period,year) &&
    activeNode(node,year)).map(f=>m.name+' · '+f.name))
  const meta = el('div','','objectMeta')
  const where = places.length ? places.join('、') : node.details?.where || node.details?.region || '尚未定位'
  const when = stateAt(node,year) || (node.life ? lifeText(node.life) : node.details?.when || '未设时间')
  const time = year==null ? when : year+' 年'+(when==='未设时间' ? '' : ' · '+when)
  for (const value of ['关系 '+links.length,where,time]) {
    const item = el('span',value)
    item.title = value
    meta.append(item)
  }
  body.append(meta)
  for (const work of graph.works||[]) for (const link of work.canvas||[]) {
    if (link.node!==node.id) continue
    body.append(button('查看作品设定 · '+work.name+' · 第 '+link.version+' 版',()=>{
      dismissPreview()
      actions.work(work.id,link.setting)
    },'workJump'))
  }

  if(node.kind==='事件') body.append(button('编辑事件时间与位置',()=>{dismissPreview();actions.time.edit(node)},'whenAction'))
  if (!links.length) return
  const list = el('div','','objectLinks')
  for (const link of links) {
    const text = nodes.get(link.from).title+' → '+link.label+' → '+nodes.get(link.to).title
    const row = el('div',text)
    row.title = text
    list.append(row)
  }
  body.append(list)
}

function objectActions(node) {
  const bar = el('div','','objectActions')
  if (!node.pinned) {
    bar.append(button('添加关系',() => {
      dismissPreview()
      actions.connect(node)
    }))
    bar.append(button('添加事件',()=>{ dismissPreview(); actions.time.add(node.id) }),
      button('地图',()=>{ dismissPreview(); actions.time.map(node.id) }))
    const source = citationButton(node)
    if (source) {
      if (source.classList.contains('compact')) source.textContent = '说法与出处'
      bar.append(source)
    }
  }
  const more = button('更多 ⋯',() => {
    const {left,bottom} = more.getBoundingClientRect()
    dismissPreview()
    actions.more({clientX:left,clientY:bottom},node)
  })
  more.title = '查看这张卡片的其他操作'
  bar.append(more)
  return bar
}

function heading(node, edit) {
  const header = el('div', undefined, 'inspectorHeading')
  const title = el('h2', node.title)
  title.title = node.title
  const expand = button('展开阅读', () => {
    const expanded = panel.classList.toggle('expanded')
    expand.textContent = expanded ? '收起阅读' : '展开阅读'
    expand.setAttribute('aria-expanded', String(expanded))
    positionPreview()
  })
  expand.setAttribute('aria-expanded','false')
  const label = typeLabel(node.kind)
  const kind=node.pinned?el('span',label):button(label,()=>{
    dismissPreview()
    actions.archiveCard(node.id)
  },'kindFolder')
  if(!node.pinned){kind.title='展开档案与对照';kind.setAttribute('aria-label','展开档案与对照')}
  header.append(kind,title)
  if (node.pinned) header.append(el('small','固定版本 · 只读'))
  else header.append(button('编辑卡片', () => {
    dismissPreview()
    edit(node)
  }, 'inspectEdit'))
  header.append(expand, tool('close','关闭详情',dismissPreview))
  return header
}

export function inspect(node, card, edit, expanded=false) {
  dismissPreview()
  anchor = card
  anchor.classList.add('inspected')
  panel.style.setProperty('--tone',card.style.getPropertyValue('--tone'))
  const body = el('div', undefined, 'inspectorBody')
  body.tabIndex = 0
  overview(node,body)
  const fields = textDetails(node)
  const rows = []
  for (let i=0; i<fields.length; i+=2) {
    const row = el('div', undefined, 'inspectorField')
    row.append(fields[i],fields[i+1])
    rows.push(row)
  }
  if (node.body) {
    const summary = rows.pop()
    summary.classList.add('objectSummary')
    body.prepend(summary)
  } else if (!fields.length && !node.images?.length) body.prepend(el('small','暂无内容'))
  if (!node.pinned && actions.isBranch(node.id)) {
    const choice = el('div','','branchChoice')
    choice.append(button('处理这个方向',() => {
      dismissPreview()
      actions.branch(node.id)
    },'primary'),el('small','采纳、继续推演或否决这一项。其他方向仍保留。'))
    body.prepend(choice)
  }
  if (node.images?.length) body.append(gallery(node))
  if (node.pinned && node.life) body.append(el('small','存在期 · '+lifeText(node.life)))
  body.append(...rows)
  const header = heading(node,edit)
  panel.replaceChildren(header,body,objectActions(node))
  if (expanded) header.querySelector('[aria-expanded]').click()
  panel.hidden = false
  for (const target of [anchor, panel, $('compose'), $('selection'), $('timeDock')]) observer.observe(target)
  positionPreview()
}

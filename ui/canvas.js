// Canvas entry point. Owns selection and the current render frame; layers never import this file.
import { eventYear } from './timeModel.js'
import { queueThreads } from './timeThreads.js'
import { lastVersion, shortBatch } from './branches.js'
import { derivationView } from './claimNodes.js'
import { $, el, button, tool, types, typeLabel, notice } from './ui.js'
import { projectGroups } from './groups.js'
import { arrangeLabels } from './labels.js'
import { inspect, dismissPreview, positionPreview, positionSelection, previewTarget } from './inspector.js'
import { layoutFor } from './local.js'
import { initDirectory, showDirectory } from './directory.js'
import { cardSummary } from './nodeTypes.js'
import { decorate, resetPreviews, imageSize } from './images.js'
import { bounds, standardSize } from './canvasGeometry.js'
import { CanvasCamera } from './canvasCamera.js'
import { CanvasGestures } from './canvasGestures.js'
import { paintEdges, markEdge, drawEdge } from './canvasEdges.js'
import { indexInputs, markImpact, paintInputs } from './canvasInputs.js'

let inputs
let visibleLinks = []
let derivations = {counts:new Map(), lines:[]}
const drawnLinks = () => visibleLinks.concat(derivations.lines)

export function sizeOf(node) {
  if (!node.images?.length) return standardSize
  if (node.kind === '图片') {
    const { w, h } = imageSize(node.images[0])
    return { w, h:h + (node.images.length > 1 ? 34 : 0) }
  }
  const ratio=imageSize(node.images[0]).ratio||1
  const extra=node.images.length>1?24:0
  if(ratio<.78||ratio>1.72){
    const height=Math.min(302+extra,(338+extra)/ratio)
    const width=Math.ceil(height*ratio)
    return {w:Math.max(200,width+24),h:Math.ceil(height)+105+(extra?34:0),photo:width,photoHeight:Math.ceil(height),poster:true}
  }
  const width=Math.min(246+extra,(224+extra)*ratio)
  const height=width/ratio
  return {w:Math.ceil(width)+168,h:Math.max(146,Math.ceil(height)+28)+(extra?34:0),
    photo:Math.ceil(width),photoHeight:Math.ceil(height)}
}

const colors = ['#b0c9fa','#d3b3f4','#85ddc4','#efb877','#e79590','#e3d582','#94cde3']
const stage = $('stage')
const sidebar = $('sidebar')
let world, actions, camera, gestures
let chosen = new Set()
let picked = new Set()
let linkIndex = new Map()
let cards = new Map()
let items = new Map()
let edges = new Map()
let movingPreview
let childCounts=new Map()
const previews = new WeakMap()

function frame() {
  return {world,items,cards,edges,visibleLinks,chosen,picked,linkIndex}
}

function drawInputs() {
  paintInputs({...frame(),...inputs})
}

function redrawMoving(ids) {
  queueThreads()
  positionPreview()
  for (const edge of drawnLinks())
    if (ids.has(edge.from) || ids.has(edge.to)) drawEdge(edge,items,edges)
  drawGroups()
  drawInputs()
}

export function showObject(id,expanded=false) {
  const item = items.get(id)
  if (!item || item.members || !chosen.has(id)) return
  inspect(item,cards.get(id),actions.node,expanded)
}

export function markChanges({ids,links}) {
  const targets = new Set(ids.map(id=>cards.get(id)).filter(Boolean))
  for (const edge of visibleLinks) {
    if ((edge.originals || [edge]).some(l => links.includes(l.id))) {
      const pair = edges.get(edge.id)
      targets.add(pair.path)
      targets.add(pair.tag)
    }
  }
  for (const card of cards.values()) {
    if (card.classList.contains('folded') && items.get(card.dataset.id).members.some(n=>ids.includes(n.id)))
      targets.add(card)
  }
  for (const target of targets) target.classList.add('historyMark')
  setTimeout(()=>{ for (const target of targets) target.classList.remove('historyMark') },1350)
}

export function onlyRelated(id){
  const focus=items.get(id)
  if(!focus&&!$('plane').classList.contains('isFocused')){
    $('returnRelated').hidden=true
    return
  }
  const visible=new Set([id])
  if(focus)for(const link of visibleLinks){
    if(link.from===id)visible.add(link.to)
    if(link.to===id)visible.add(link.from)
  }
  for(const [key,card] of cards)card.classList.toggle('outOfFocus',!!focus&&!visible.has(key))
  for(const edge of drawnLinks()){
    const pair=edges.get(edge.id)
    if(pair)for(const n of [pair.path,pair.tag,pair.hit])n.classList.toggle('outOfFocus',!!focus&&edge.from!==id&&edge.to!==id)
  }
  $('plane').classList.toggle('isFocused',!!focus)
  $('returnRelated').hidden=!focus
}

export function beginLink(node) {
  gestures.linkMode(true,node)
}

export function fit() { camera.fit() }
export function focusImpact(id,automatic) { camera.focusImpact(id,automatic) }

export function dropTarget(e) {
  const p = camera.offset(e)
  return { node:items.get(e.target.closest('.node')?.dataset.id), point:camera.coords(p.x, p.y) }
}

// 以相关节点的可见位置为中心找近处空位，折叠组按一张卡计算。
export function discussionSpot(ids) {
  if (!ids.length) return freeSpot()
  const all = [...items.values()]
  const anchors = all.filter(n => (n.members || [n]).some(m => ids.includes(m.id)))
  if (!anchors.length) return freeSpot()
  const mean = key => anchors.reduce((sum,n) => sum + n[key],0) / anchors.length
  const cx = mean('x'), cy = mean('y')
  const { w, h } = standardSize
  const spots = []
  for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
    const x = cx+i*(w+72), y = cy+j*(h+66)
    if (all.some(n => Math.abs(n.x-x) < (w+n.w)/2+28 && Math.abs(n.y-y) < (h+n.h)/2+28)) continue
    spots.push({x,y})
  }
  return spots.sort((a,b) => Math.hypot(a.x-cx,a.y-cy)-Math.hypot(b.x-cx,b.y-cy))[0] || freeSpot()
}

export function freeSpot(hash, reserved = [], card = null,room = false) {
  const p = camera.coords()
  const { w,h } = card ? sizeOf(card) : hash ? imageSize(hash) : standardSize
  const panels=(world.graph.studio?.sheets||[]).filter(s=>s.canvas===world.view.canvasId)
  for (let i = 0; i < 500; i++) {
    const a = i % 3
    const step=room?Math.max(394,w+96):panels.length?Math.max(368,w+82):w+82
    const x = p.x + [0, step, -step][a]
    const b = Math.floor(i / 3)
    const y = p.y + (b % 2 ? 1 : -1) * Math.ceil(b / 2) * (room?Math.max(240,h+60):h+49)
    if(panels.some(s=>Math.abs(x-s.x)<(w+416)/2+20&&Math.abs(y-s.y)<(h+266)/2+20))continue
    if (reserved.some(point => Math.abs(point.x-x) < (w+(point.w||w))/2+14 && Math.abs(point.y-y) < (h+(point.h||h))/2+14)) continue
    if (![...items.values()].some(n => Math.abs(n.x-x) < (w+n.w)/2+14 && Math.abs(n.y-y) < (h+n.h)/2+14))
      return { x, y }
  }
  return p
}

function place(node) {
  const card = cards.get(node.id)
  card.style.left = node.x - node.w/2 + 'px'
  card.style.top = node.y - node.h/2 + 'px'
}

function resize(node) {
  const size = sizeOf(node)
  const card = cards.get(node.id)
  if (size.w === node.w && size.h === node.h && card.style.width) return
  Object.assign(node, size)
  card.classList.toggle('poster',!!size.poster)
  if(size.photo){
    card.style.setProperty('--photo',size.photo+'px')
    card.style.setProperty('--photoHeight',size.photoHeight+'px')
  }
  card.style.width = node.w + 'px'
  card.style.height = node.h + 'px'
  place(node)
  if (!card.isConnected) return
  positionPreview()
  if (node.groupId) drawGroups()
  for (const edge of drawnLinks())
    if (edge.from === node.id || edge.to === node.id) drawEdge(edge,items,edges)
  arrangeLabels(items, edges)
  drawInputs()
}

export function select(id) {
  setSelection([id])
}

function groupMode() {
  if (chosen.size < 2 || [...chosen].some(id => items.get(id).members)) return ''
  const groups = new Set([...chosen].map(id => items.get(id).groupId))
  if (groups.size !== 1) return ''
  const [group] = groups
  if (!group) return '编组'
  return [...items.values()].some(n => n.groupId === group && !chosen.has(n.id)) ? '' : '解组'
}

function selection() {
  return [...chosen, ...picked]
}

function toggle(ids) {
  const current = new Set(selection())
  const remove = ids.every(id => current.has(id))
  for (const id of ids) {
    if (remove) current.delete(id)
    else current.add(id)
  }
  setSelection([...current])
}

function setSelection(ids, dirty = true) {
  const next = new Set(ids.filter(id => items.has(id)))
  for (const id of chosen) if (!next.has(id)) cards.get(id)?.classList.remove('chosen')
  chosen = next
  for (const id of chosen) cards.get(id)?.classList.add('chosen')
  picked = new Set(ids.filter(id => linkIndex.has(id)))
  for (const edge of visibleLinks) if (edges.has(edge.id)) markEdge(edge,edges,picked)
  const [first, ...others] = selection()
  world.view.selected = first || ''
  world.view.others = others
  const one = !others.length && items.get(first)
  $('roadSelected').hidden=chosen.size<2||chosen.size>12||!world.graph.maps?.length||
    [...chosen].some(id=>items.get(id).members||items.get(id).pinned)
  $('eraSelected').hidden=chosen.size!==2||![...chosen].every(id=>items.get(id).kind==='事件'&&!items.get(id).pinned)
  $('relateOnly').hidden=$('placeCard').hidden=!one||!!one.members||!!one.pinned
  $('shareCards').hidden = !chosen.size
  const singleEdge = !others.length && linkIndex.get(first)
  const count = one ? inputs.recordsFor(one).length : 0
  $('inputHistory').hidden = !count || !!one.pinned
  $('inputHistory').textContent = '来源记录 · ' + count
  $('editSelectedEdge').hidden = !singleEdge
  $('inside').hidden = !one || !!one.members || one.id === world.view.canvasId
  const shared = !!picked.size || chosen.size > 1
  $('branchAction').hidden = !chosen.size && !picked.size
  $('branchAction').textContent = one && inputs.branchIndex.has(one.id) && !one.pinned ? '推演与修订' : shared ? '一起推演' : '推演'
  $('branchAction').title = shared ? '把全部选中内容作为一组输入。只看某个方向，请点那张卡。' : '从这张卡片试写或查看不同的发展方向'
  $('selection').hidden = !shared && $('inside').hidden && $('inputHistory').hidden && $('branchAction').hidden
  for (const b of document.querySelectorAll('.sharedPin')) b.hidden = !shared
  $('count').textContent = [chosen.size && chosen.size + ' 张卡片', picked.size && picked.size + ' 条关系']
    .filter(Boolean).join(' · ')
  drawInputs()
  const mode = groupMode()
  $('promote').hidden = mode !== '解组' || world.view.canvasId !== 'root'
  $('fold').hidden = mode !== '解组'
  $('groupAction').hidden = !mode
  $('groupAction').textContent = mode
  if(dirty){
    positionSelection()
    actions.dirty()
    if(one?.kind==='事件'&&!one.pinned&&document.querySelector('.timeSheet'))actions.time.open(eventYear(one))
    else actions.time?.update()
    queueThreads()
  }
}

function drawGroups() {
  const groups = new Map()
  for (const node of items.values()) {
    if (!node.groupId || node.members) continue
    if (!groups.has(node.groupId)) groups.set(node.groupId, [])
    groups.get(node.groupId).push(node)
  }
  $('groups').replaceChildren(...Array.from(groups.values(), members => {
    const seed = inputs.branchIndex.get(members[0].id)
    const batch = seed && members.every(m => inputs.branchIndex.get(m.id)?.branch.batch === seed.branch.batch)
    const label = batch ? '推演组 '+shortBatch(seed) : '编组'
    const frame = el('div', label+' · '+members.length, 'group')
    const first = members[0]
    if (first.previewGroup) {
      frame.append(button('收起预览', () => {
        previews.get(world.view)?.delete(camera.cameraKey())
        world.view.selected = 'group:' + first.groupId
        world.view.others = []
        render(world)
        centerOn(world.view.selected)
      }, 'foldButton'))
    } else frame.append(button('折叠', () => actions.fold(first.groupId, true), 'foldButton'))
    const { left, top, right, bottom } = bounds(members)
    for (const member of members) cards.get(member.id).classList.toggle('groupColumn', bottom-top > right-left)
    Object.assign(frame.style, {
      left:left-20+'px', top:top-32+'px',
      width:right-left+40+'px', height:bottom-top+52+'px'
    })
    return frame
  }))
}

function makeNode(node) {
  const card = el('div', undefined, 'node')
  card.dataset.id = node.id
  card.dataset.kind=node.kind
  card.classList.toggle('chosen', chosen.has(node.id))
  card.style.setProperty('--tone', colors[types.indexOf(node.kind)] || colors[0])
  let kind = typeLabel(node.kind)
  if (!node.members && world.view.canvasId !== 'root') {
    const role = node.id === world.view.canvasId ? '主体' : node.pinned ? '固定版本' : '引用'
    kind = role + ' ' + (node.direction || '') + ' · ' + kind
    card.classList.toggle('fixed', !!node.pinned)
  }
  const count = derivations.counts.get(node.id)
  if (node.members) {
    const first = inputs.branchIndex.get(node.members[0].id)
    if (first && node.members.every(n => inputs.branchIndex.get(n.id)?.branch.batch === first.branch.batch))
      kind = '推演组 · '+node.members.length+' 项'
  }
  const record = !node.pinned && inputs.branchIndex.get(node.id)
  if (record) {
    const state = lastVersion(record)
    kind += ' · '+state.status+' · v'+record.branch.versions.length
    card.classList.add('brCard')
    card.classList.toggle('brAdopted',state.status === '已采纳')
  }
  markImpact(card,node,inputs)
  const label = el('small', kind)
  if (node.life?.end != null) {
    label.append(el('span','止于 '+node.life.end+' 年','lifeEnd'))
    label.title = '世界历 '+node.life.end+' 年起不再存在'
  }
  card.append(label, el('b', node.title))
  if (count) card.append(el('span', '共 '+count+' 条推导', 'derivedCount'))
  if (node.members) {
    card.classList.add('folded')
    card.title = node.title
    card.append(button('展开', () => actions.fold(node.groupId, false), 'foldButton'))
  } else {
    const person = node.kind === '人物'
    card.classList.toggle('character', person)
    const summary = cardSummary(node)
    card.append(el('p', summary))
    if (summary) card.title = summary.slice(0, 300)
    if (node.groupId) {
      const handle = el('span', '拖出', 'detach')
      handle.title = '拖动此处移出编组，也可以按住 Alt 拖动卡片'
      card.append(handle)
    }
  }
  if (!node.members) for (const side of ['left', 'right']) {
    card.append(tool('plus', '拖向节点或空白处，多选时使用全部输入', null, 'pin ' + side))
  }
  decorate(card, node, resize)
  if(!node.members&&!node.pinned&&node.id!==world.view.canvasId){
    const children=childCounts.get(node.id)||0
    const go=button(children?'局部 · '+children+' ›':'局部 ›',()=>actions.enter(node.id),'enterLocal')
    go.title='进入局部画布 · '+node.title+(children?' · '+children+' 个子项':'')
    go.setAttribute('aria-label',go.title)
    go.classList.toggle('populated',children>0)
    card.append(go)
  }
  cards.set(node.id, card)
  resize(node)
  return card
}

export function centerOn(id, related = [], edgeId = null) {
  const v = world.view
  const folded = !items.has(id) && [...items.values()].find(n => n.members?.some(m => m.id === id))
  if (folded) {
    if (!previews.has(v)) previews.set(v, new Map())
    previews.get(v).set(camera.cameraKey(), folded.groupId)
    v.selected = id
    v.others = []
    render(world)
  }
  const node = items.get(id)
  if (!node) return
  select(edgeId && linkIndex.has(edgeId) ? edgeId : node.id)
  camera.center(node,related)
}

export function followEvent(id,sheet,recenter=false){
  if(!items.has(id))return locateWorkNode(id)
  const node=items.get(id),v=world.view
  select(id)
  markChanges({ids:[id],links:[]})
  const r=cards.get(id).getBoundingClientRect()
  if(!recenter&&r.right>65&&r.left<innerWidth-14&&r.bottom>110&&r.top<innerHeight){
    // A nearby event only needs enough pan to clear the controls. Keep the rest of the workspace in sight.
    const floor=$('timeDock').hidden?$('compose').getBoundingClientRect().top:$('timeDock').getBoundingClientRect().top
    v.x+=Math.max(0,80-r.left)-Math.max(0,r.right-innerWidth+18)
    v.y+=Math.max(0,168-r.top)-Math.max(0,r.bottom-floor+12)
    camera.transform()
    actions.dirty()
    return queueThreads()
  }
  const dx=Math.abs(node.x-sheet.x)+330,dy=Math.abs(node.y-sheet.y)+232
  const z=Math.min(1,(stage.clientWidth-175)/dx,(stage.clientHeight-262)/dy)
  if(z<.52)return centerOn(id)
  v.x=-(sheet.x+node.x)/2*z
  v.y=-(sheet.y+node.y)/2*z-48
  v.zoom=z
  camera.transform();actions.dirty();queueThreads()
}

export function locateWorkNode(id) {
  const p=world.graph.placements.find(item=>item.nodeId===id && item.canvasId===world.view.canvasId)
  jump(p && !p.hidden && !p.pinned ? p.canvasId : 'root',id)
  const owner=world,flight=$('plane').getAnimations()[0]
  if(!flight)return showObject(id)
  flight.finished.then(()=>{
    if(world===owner&&chosen.has(id)&&!$('dialog').open)showObject(id)
  }).catch(()=>{}) // Another gesture deliberately cancelled this camera move.
}

function jump(canvasId, id) {
  if (stage.inert) return
  if (canvasId !== world.view.canvasId) {
    showDirectory(world, false)
    actions.enter(canvasId)
  }
  if (world.view.canvasId === canvasId) centerOn(id)
}

export function panel(open) {
  showDirectory(world, open)
  if (open) {
    $('search').focus()
    $('search').select()
  }
  actions.dirty()
}

// Preview a folded member without changing the graph or consuming redo.
function displayLayout(w) {
  const layout = layoutFor(w.graph, w.view.canvasId || 'root')
  const preview = previews.get(w.view)?.get(camera.cameraKey(w))
  if (!preview) return layout
  for (const n of layout) {
    if (preview === n.groupId) Object.assign(n, { collapsed:false, previewGroup:true })
  }
  return layout
}

function paintYear(result,year) {
  const active = new Set(result?.links.map(l=>l.id))
  for (const [id,card] of cards) {
    const node=items.get(id)
    const included=!result || (node.members||[node]).some(n=>result.ids.has(n.id))
    card.classList.toggle('outOfYear',!included)
    card.classList.toggle('eventNow',year!=null && included && node.kind==='事件')
  }
  for (const l of visibleLinks) {
    const parts=edges.get(l.id)
    if (!parts) continue
    const excluded=!!result && !(l.originals||[l]).some(edge=>active.has(edge.id))
    for(const n of [parts.tag,parts.path,parts.hit]) n.classList.toggle('outOfYear',excluded)
  }
  $('plane').classList.toggle('viewYear',year!=null)
}

function emptyCanvas(w) {
  const hint = $('hint')
  hint.hidden = Boolean(items.size || w.graph.studio?.sheets.some(s=>s.canvas===w.view.canvasId))
  if (hint.hidden) return
  const home = w.view.canvasId === 'root'
  const works = home && w.graph.works?.length
  const files = home && w.graph.sources?.length
  const eras = home && w.graph.studio?.eras?.length
  hint.hidden = Boolean(eras && !works && !files)
  $('emptyWork').hidden = !works
  $('emptyLibrary').hidden = !files
  if (!home) {
    $('hintTitle').textContent = '这里是局部画布'
    $('hintHelp').textContent = '双击空白处添加卡片，点左上角返回上层。'
    return
  }
  const saved = [works && works+' 部作品',files && files+' 份资料'].filter(Boolean)
  $('hintTitle').textContent = saved.length ? '已保存 '+saved.join('、') : '双击空白处，写下第一张卡片'
  $('hintHelp').textContent = saved.length
    ? '画布还是空的。可以把已有内容放上来，也可以双击新建卡片。'
    : '可以先写一个人名，也可以导入已写好的故事。'
}

export function render(w) {
  const follow = movingPreview && movingPreview === previewTarget() && world?.id === w.id &&
    world.view.canvasId === w.view.canvasId ? movingPreview : null
  movingPreview = null
  dismissPreview()
  world = w
  gestures.reset()
  resetPreviews()
  cards = new Map()
  edges = new Map()
  childCounts=new Map()
  for(const p of [...w.graph.placements,...(w.graph.studio?.sheets||[])]){
    const key=p.canvasId||p.canvas
    if(key!=='root'&&key!==p.nodeId&&!p.hidden)childCounts.set(key,(childCounts.get(key)||0)+1)
  }
  inputs = indexInputs(w.graph)
  const projected = projectGroups(displayLayout(w), w.graph.links)
  items = projected.items
  visibleLinks = projected.links
  derivations = derivationView(items,w.graph.claims || [],w.graph.nodes)
  linkIndex = new Map(visibleLinks.flatMap(l => (l.originals || [l]).map(item => [item.id, item])))
  camera.attach(w,items,visibleLinks,edges)
  setSelection([w.view.selected, ...(w.view.others || [])], false)
  $('nodes').replaceChildren(...Array.from(items.values(), makeNode))
  drawGroups()
  paintEdges(frame(),drawnLinks(),{toggle,setSelection,summary:actions.summary,edge:actions.edge})
  drawInputs()
  const count = (w.graph.bin?.nodes.length || 0) + (w.graph.bin?.separate.length || 0)
  $('recycleBin').classList.toggle('occupied',count > 0)
  $('recycleBin').title = '回收站 · '+count+' 项'
  emptyCanvas(w)
  showDirectory(w, !!w.view.panel)
  camera.transform()
  actions.time?.refresh(w,paintYear)
  actions.studio?.refresh(w)
  queueThreads()
  if (follow && chosen.has(follow)) inspect(items.get(follow), cards.get(follow), actions.node)
}

export function initCanvas(callbacks) {
  actions = callbacks
  camera = new CanvasCamera(actions.dirty)
  gestures = new CanvasGestures(camera,actions,{
    frame,selection,setSelection,select,toggle,place,freeSpot,redrawMoving,
    isBranch:id => inputs.branchIndex.has(id),
    cancel:() => render(world),
    commitMove(positions,detach) {
      movingPreview = previewTarget()
      actions.move(positions,detach)
    }
  })
  gestures.bind()
  camera.bind(() => !!gestures.drag)
  initDirectory(jump)
  $('editSelectedEdge').onclick = () => actions.edge(linkIndex.get([...picked][0]))
  $('branchAction').onclick = () => {
    dismissPreview()
    const one = chosen.size === 1 && !picked.size && items.get([...chosen][0])
    if (one && !one.pinned && inputs.branchIndex.has(one.id)) return actions.branch(one.id)
    const nodes = [...chosen].flatMap(id => items.get(id).members || [items.get(id)])
    actions.batch(nodes,[...picked].map(id => linkIndex.get(id)))
  }
  $('inputHistory').onclick = () => actions.history(inputs.recordsFor(items.get([...chosen][0])))
  $('inside').onclick = () => actions.enter([...chosen][0])
  $('promote').onclick = () => actions.promote([...chosen])
  $('clearSelection').onclick = () => setSelection([])
  $('fold').onclick = () => actions.fold(items.get([...chosen][0]).groupId, true)
  $('groupAction').onclick = () => actions.group(chosen, groupMode())
  $('drawer').onclick = () => panel(sidebar.hidden)
  $('closePanel').onclick = () => panel(false)
  $('locate').onclick = () => panel(true)
}

// Short, optional cues. Only the preference lives in the local browser profile.
import { $, el, button } from './ui.js'
import { readPref, remember } from './preferences.js'

const key = 'swt:first-use-guide:v1'
const steps = [
  ['object','在卡片上操作','点卡片查看，点「编辑卡片」修改。底部再添一张，就能点「添加关系」把两张卡连起来。','.node.chosen'],
  ['tools','常用工具','左侧可以添卡片、放图片、连线。卡片跑出屏幕时，点「适应画布」找回来。','.rail'],
  ['input','随手记下想法','按 Enter 添加到画布，Shift + Enter 换行。这里的内容不会发给 AI。','#compose'],
  ['view','查看和回退','顶部可查找对象、撤销和重做。点时间轴即可拖动年份、添加事件。','#locate,#undo,#redo'],
  ['ai','需要 AI 时再连接','可以自己复制问题到常用的 AI，再把回复贴回来。本版直接提问只返回模拟内容。','#assistHub']
]

function clear(panel) {
  document.querySelectorAll('.guideTarget').forEach(node=>node.classList.remove('guideTarget'))
  panel.hidden = true
  panel.replaceChildren()
  $('hint').classList.remove('guiding')
}

function position(panel) {
  if (panel.hidden || $('editor').hidden) return
  if (['timeDock','studioPanel','sidebar','context'].some(id => !$(id).hidden)) return
  const phase = panel.dataset.step
  const rect = id => $(id).getBoundingClientRect()
  const target = document.querySelector('.guideTarget')?.getBoundingClientRect()
  const floor = rect($('timeDock').hidden?'compose':'timeDock').top-10
  const rail = document.querySelector('.rail').getBoundingClientRect()
  const start = rail.right+12
  const obstacles = [rect('inspector'),rect('selection'),rect('sidebar'),rect('toast'),
    ...Array.from(document.querySelectorAll('.node.inspected,.node.chosen,.node.illustrated,.worldSheet')).slice(0,16).map(n=>n.getBoundingClientRect())]
    .filter(r=>r.width && r.height)
  panel.classList.remove('tight')
  if (phase==='start') {
    panel.style.left = (innerWidth-panel.offsetWidth)/2+'px'
    panel.style.top = Math.min(floor-panel.offsetHeight,rect('hint').bottom+14)+'px'
    return
  }
  let best = {score:Infinity}
  for (const compact of [false,true]) {
    panel.classList.toggle('tight',compact)
    const w = panel.offsetWidth, h = panel.offsetHeight
    const end = innerWidth-w-12, low = Math.max(106,floor-h)
    const x0 = phase==='tools' ? start : target ? target.left+(target.width-w)/2 : end
    const y0 = phase==='tools' ? rail.top+(rail.height-h)/2 : ['view','ai'].includes(phase) ? 110 : low
    const xs = [x0,start,end,...obstacles.flatMap(r=>[r.left-w-18,r.right+18])]
    const ys = [y0,low,110,...obstacles.flatMap(r=>[r.top-h-10,r.bottom+10])]
    for (const a of xs) for (const b of ys) {
      const x = Math.max(start,Math.min(a,end)), y = Math.max(106,Math.min(b,low))
      let score = Math.hypot(x-x0,y-y0) + (compact ? 2000 : 0)
      for (const r of obstacles) {
        const dx = Math.min(x+w,r.right+8)-Math.max(x,r.left-8)
        const dy = Math.min(y+h,r.bottom+8)-Math.max(y,r.top-8)
        if (dx>0 && dy>0) score += 10000+dx*dy
      }
      if (score<best.score) best = {x,y,score,compact}
    }
    if (best.score<10000) break
  }
  panel.classList.toggle('tight',best.compact)
  panel.style.left = best.x+'px'
  panel.style.top = best.y+'px'
}

function renderStep(panel,current,finish) {
  panel.dataset.step = current
  const actions = el('div','','guideButtons')
  actions.append(button('稍后再看',()=>finish('later')),button('跳过引导',()=>{ remember(key+':skip','yes'); finish('done') }))
  if (current==='start') {
    $('hint').classList.add('guiding')
    actions.append(button('填写第一张卡片',()=>$('addNode').click(),'primary'),
      button('导入文稿',()=>$('materials').click()),
      button('从时间线开始',()=>{$('timeline').click();$('timeDock').querySelector('.bookTime').click()},'clockStart'))
  } else {
    const i = steps.findIndex(([step])=>step===current)
    if (i<0) return
    const [,title,desc,selector] = steps[i]
    if (current==='object' && !document.querySelector(selector)) document.querySelector('.node')?.classList.add('guideTarget')
    document.querySelectorAll(selector).forEach(n=>n.classList.add('guideTarget'))
    const tip = current==='view' && !$('timeline').offsetWidth ? '顶部可以搜索对象、撤销和重做。' : desc
    panel.append(el('strong',title),el('small',(i+1)+' / '+steps.length),el('p',tip))
    const next = steps[i+1]?.[0]
    actions.append(button(next ? '下一步' : '完成引导',()=>finish(next || 'done'),'primary'))
  }
  panel.append(actions)
  panel.hidden = false
  position(panel)
}

export function initOnboarding() {
  const panel = $('firstUseGuide')
  const help = $('firstUseGuideButton')
  let phase = readPref(key) || 'start'
  let world, guidingWorld, paused = false, menuSeen = !!readPref(key+':menu')
  function finish(next) {
    paused = next==='later'
    if (!paused) { phase = next; remember(key,phase) }
    draw()
  }
  function draw() {
    clear(panel)
    if (!world || paused || phase==='done') return
    if(world.graph.studio?.sheets.some(s=>s.canvas===world.view.canvasId)||world.graph.studio?.eras.length)return
    if (guidingWorld && guidingWorld!==world.id) return
    if (!guidingWorld && world.graph.nodes.length>1) return
    const empty = !world.graph.nodes.length
    if (empty && (world.graph.works?.length || world.graph.sources?.length)) return
    const current = empty ? 'start' : phase
    if (current==='start' && !empty) return
    guidingWorld = world.id
    renderStep(panel,current,finish)
  }
  help.onclick = () => {
    paused = false
    guidingWorld = world.id
    menuSeen = false
    remember(key+':skip','no')
    if(world.graph.studio?.sheets.length||world.graph.studio?.eras.length)return $('guide').click()
    finish(!world.graph.nodes.length ? 'start' : 'object')
  }
  function advance() {
    if (!panel.hidden && panel.dataset.step==='object') finish('tools')
  }
  $('stage').addEventListener('click',e => {
    if (e.target.closest('.node')) advance()
    requestAnimationFrame(()=>position(panel))
  })
  $('inspector').addEventListener('click',e => { if (e.target.closest('.inspectEdit')) advance() })
  window.addEventListener('resize',()=>position(panel))
  const panels = new MutationObserver(() => position(panel))
  for (const id of ['timeDock','studioPanel','sidebar','context']) {
    panels.observe($(id), {attributes:true,attributeFilter:['hidden']})
  }
  const observer = new ResizeObserver(()=>position(panel))
  for (const id of ['compose','inspector','selection','timeDock','studioPanel','sidebar']) observer.observe($(id))
  help.hidden = true
  return {
    openWorld(next) {
      if (world?.id!==next.id && $('toast').classList.contains('objectReceipt')) $('toast').hidden = true
      world = next
      help.hidden = false
      draw()
    },
    align() { position(panel) },
    created() {
      if (guidingWorld!==world.id) return
      if (!paused && panel.dataset.step==='start' && phase!=='done') finish('object')
      else if (!paused && phase!=='done' && world.graph.nodes.length>1) finish('done')
      else position(panel)
    },
    home() {
      if ($('toast').classList.contains('objectReceipt')) $('toast').hidden = true
      world = null
      help.hidden = true
      clear(panel)
    },
    menu(menu) {
      if (phase==='object' && !paused) advance()
      if (paused || menuSeen || readPref(key+':skip')==='yes') return
      menuSeen = true
      remember(key+':menu','seen')
      menu.prepend(el('small','常用操作在上，时间、助手与历史在下。','contextCue'))
    }
  }
}

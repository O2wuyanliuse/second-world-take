// Coordinates are resolved against the saved source. Text blocks are paged independently of the canvas.
import { el, button, $ } from './ui.js'

// Disambiguate identical titles without turning a content hash into an author-facing name.
export function versionLabels(sources) {
  const title = ref => [ref.path,ref.edition].filter(Boolean).join(' · ')
  const groups = new Map()
  for (const ref of sources) {
    const key = title(ref).toLowerCase()
    if (!groups.has(key)) groups.set(key,new Map())
    const group = groups.get(key)
    group.set(ref.id,group.size + 1)
  }
  return ref => {
    const name = title(ref)
    const group = groups.get(name.toLowerCase())
    if (!group?.has(ref.id) || group.size < 2) return name
    return name + ' · 第 ' + group.get(ref.id) + ' 份'
  }
}

export function versionRecord(ref,name) {
  const [digest,format,encoding] = ref.key.split('/')
  const box = el('div','','versionRecord')
  const fields = [ref.work,ref.volume,ref.chapter,ref.category,format]
  if (encoding && encoding !== '原件') fields.push('编码 ' + encoding)
  box.append(el('b',name),el('div',fields.filter(Boolean).join(' · ')),el('code','文件指纹 ' + digest))
  return box
}

export function versionDetails(...items) {
  const details = el('details','','versionDetails')
  const body = el('div','','versionInfo')
  body.append(...items)
  details.append(el('summary','资料详情'),body)
  return details
}

// Reopening a reused dialog body can reset nested scroll positions on reattachment.
export function returnTo(show,...panes) {
  const saved = panes.map(pane => [pane,pane.scrollLeft,pane.scrollTop])
  return () => {
    show()
    for (const [pane,left,top] of saved) if (pane.isConnected) pane.scrollTo(left,top)
  }
}

export function intersects(a,b) {
  if (a.source !== b.source || a.key !== b.key || a.block !== b.block) return false
  if (a.block < 0) return a.x < b.x+b.w && b.x < a.x+a.w && a.y < b.y+b.h && b.y < a.y+a.h
  return a.start < b.start+b.excerpt.length && b.start < a.start+a.excerpt.length
}

export function locationText(a, asset) {
  if (a.block >= 0) return asset.blocks[a.block].at
  const pct = v => +(v/100).toFixed(2) + '%'
  return '选区 ' + pct(a.x) + '，' + pct(a.y) + ' · ' + pct(a.w) + ' × ' + pct(a.h)
}

function markBlock(row,a) {
  const text = row.textContent
  row.closest('.evBlock').classList.toggle('whole',a.excerpt===text)
  row.replaceChildren(document.createTextNode(text.slice(0,a.start)),el('mark',a.excerpt),
    document.createTextNode(text.slice(a.start+a.excerpt.length)))
}

function selectedText(row,text) {
  const s = getSelection()
  if (!s.rangeCount || s.isCollapsed) return {start:0,excerpt:text}
  const range = s.getRangeAt(0)
  if (!row.contains(range.startContainer) || !row.contains(range.endContainer)) return null
  const prefix = document.createRange()
  prefix.selectNodeContents(row)
  prefix.setEnd(range.startContainer,range.startOffset)
  const excerpt = range.toString()
  return {start:prefix.toString().length,excerpt}
}

function paragraph(r,b,i) {
  const part = el('section','','evBlock')
  const line = el('div',b.text,'evLine')
  const label = el('small',b.kind === '正文' ? b.at : b.at + ' · ' + b.kind)
  if (b.kind === '待提取') part.classList.add('noText')
  if (/标题|章节/.test(b.kind)) part.classList.add('evHeading')
  const top = el('div','','evBar')
  top.append(label)
  part.append(top,line)
  if (r.range && i >= r.range[0] && i < r.range[1]) part.classList.add('revChanged')
  if (r.readOnly) {
    if (r.active?.block === i) {
      markBlock(line,r.active)
      part.classList.add('evActive')
    }
    return part
  }
  if (b.kind === '待提取') return part
  const n = r.counts.get(i)
  const select = span => {
    if (!span?.excerpt.trim() || span.excerpt.length > 12000) {
      $('formError').textContent = '请在同一段内选择 1 到 12000 个字符。'
      return
    }
    r.body.querySelector('.evActive .evLine')?.replaceChildren(
      document.createTextNode(r.asset.blocks[r.active.block].text))
    r.body.querySelector('.evActive')?.classList.remove('evActive','whole')
    part.classList.add('evActive')
    markBlock(line,span)
    r.choose({block:i,...span})
  }
  if (n) {
    label.textContent += ' · 引用 '+n
    part.classList.add('hasCitations')
  }
  const pick = button('',() => select({start:0,excerpt:b.text}))
  pick.append(el('span',r.compare ? '选作新出处' : '选作引文'),el('span','✓ 已选整段'))
  top.append(pick)
  line.onmouseup = event => { if (event.button === 0) select(selectedText(line,b.text)) }
  if (r.active?.block === i) {
    markBlock(line,r.active)
    part.classList.add('evActive')
  }
  return part
}

function page(r,at) {
  const blocks = r.asset.blocks
  const from = Math.max(0,at-2), end = Math.min(blocks.length,from+80)
  r.body.replaceChildren()
  if (from) r.body.append(button('↑ 前文',() => page(r,Math.max(0,from-76))))
  for (let i=from; i<end; i++) r.body.append(paragraph(r,blocks[i],i))
  if (end < blocks.length) r.body.append(button('继续阅读 ↓',() => page(r,end)))
  r.body.scrollTop = 0
  const active = r.body.querySelector('.evActive mark,.revChanged')
  if (active && (r.active?.block === at || r.range)) requestAnimationFrame(() => {
    if (!active.isConnected) return
    r.body.scrollTop += active.getBoundingClientRect().top-r.body.getBoundingClientRect().top-r.body.clientHeight*.39
  })
}

function draw(rect,a) {
  for (const [key,name] of [['x','left'],['y','top'],['w','width'],['h','height']])
    rect.style[name] = a[key]/100 + '%'
}

function picture(r) {
  const board = el('div','','evBoard')
  const img = el('img')
  img.src = 'data:image/' + r.asset.format.toLowerCase() + ';base64,' + r.asset.content
  img.alt = '原图 · 拖动选择区域'
  img.draggable = false
  const rect = el('div','','evRect')
  board.append(img,rect)
  r.body.append(board)
  for (const a of r.links.map(v => v.a)) {
    const spot = button('',() => pick(a),'evSpot')
    spot.setAttribute('aria-label',locationText(a))
    draw(spot,a)
    board.append(spot)
  }
  function pick(a) {
    const {x,y,w,h} = a
    draw(rect,a)
    r.choose({block:-1,x,y,w,h,excerpt:''})
  }
  if (r.active) {
    draw(rect,r.active)
    img.addEventListener('load',() => {
      if (r.body.isConnected) rect.scrollIntoView({block:'nearest'})
    })
  }
  if (r.readOnly) return
  const point = e => {
    const b = board.getBoundingClientRect()
    const unit = n => Math.max(0,Math.min(10000,Math.round(n*10000)))
    return [unit((e.clientX-b.left)/b.width),unit((e.clientY-b.top)/b.height)]
  }
  board.onpointerdown = e => {
    if (e.button || !e.isPrimary || !img.naturalWidth) return
    const [x,y] = point(e)
    const area = ev => {
      const [u,v] = point(ev)
      return {x:Math.min(u,x),y:Math.min(v,y),w:Math.abs(u-x),h:Math.abs(v-y)}
    }
    const old = r.active
    const end = () => { board.onpointermove = board.onpointerup = board.onpointercancel = null }
    const cancel = () => { end(); draw(rect,old || {x:0,y:0,w:0,h:0}) }
    board.setPointerCapture(e.pointerId)
    board.onpointermove = ev => draw(rect,area(ev))
    board.onpointercancel = cancel
    board.onpointerup = ev => {
      const a = area(ev)
      end()
      if (a.w && a.h) return pick(a)
      cancel()
      const hit = r.links.find(({a}) => x>=a.x && x<a.x+a.w && y>=a.y && y<a.y+a.h)
      if (hit) pick(hit.a)
    }
  }
  r.body.prepend(button('选择整张图',() => pick({x:0,y:0,w:10000,h:10000})))
}

export function readSource(r) {
  const image = ['PNG','JPEG','WEBP'].includes(r.asset.format)
  if (image) return picture(r)
  r.counts = new Map()
  for (const {a} of r.links) r.counts.set(a.block,(r.counts.get(a.block)||0)+1)
  page(r,r.active?.block ?? r.range?.[0] ?? 0)
}

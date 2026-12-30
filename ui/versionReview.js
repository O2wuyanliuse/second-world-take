// Explicit version review. Only the two save actions write to the world, always by appending.
import { el, button, $, modal, dismiss, uid } from './ui.js'
import { extract, status, isText, encodings } from './sourceReader.js'
import { readSource, locationText, versionLabels, versionRecord, versionDetails } from './evidenceReader.js'
import { changes, headings, locate } from './relocation.js'

export const isImage = ref => ['JPEG','PNG','WEBP'].includes(ref.key.split('/')[1])
const graph = s => s.api.current().graph

function panel(title,ref,labelFor) {
  const box = el('div','','revPanel')
  const header = el('div','','revHeader')
  const label = el('span',labelFor(ref))
  label.title = label.textContent
  header.append(el('strong',title),label)
  const body = el('div','','evPages')
  box.append(header,body)
  return {box,body,header}
}

function preview(s,left,right,ranges=[]) {
  const before = panel('原版',s.base,s.labelFor)
  const after = panel(s.fresh ? '未保存' : '对照版',s.target,s.labelFor)
  s.columns.replaceChildren(before.box,after.box)
  for (const [i,p] of [before,after].entries()) {
    const asset = i ? s.next : s.old
    const readOnly = !i || !s.item || s.mode === 'diff'
    const r = {body:p.body,active:i ? right : left,links:[],asset,readOnly,range:ranges[i],compare:true}
    r.choose = a => {
      r.active = a
      s.options.value = ''
      choose(s,a)
    }
    readSource(r)
    if (s.image) {
      if (!readOnly) p.body.append(p.body.firstElementChild)
      const img = p.body.querySelector('img')
      img.addEventListener('load',() => p.header.append(el('small',img.naturalWidth+' × '+img.naturalHeight)))
    }
  }
}

function exists(s,a) {
  const fields = a.block < 0 ? ['x','y','w','h'] : ['start','excerpt']
  return s.item.c.evidence.some(e => e.source === s.target.id && e.key === s.target.key &&
    e.direction === s.direction.value && e.block === a.block && fields.every(k => a[k] === e[k]))
}

function choose(s,a) {
  s.chosen = a
  const duplicate = a && exists(s,a)
  const changed = a?.excerpt && a.excerpt!==s.item.a.excerpt
  const state = duplicate ? '已有引用' : changed ? '与原摘录不同 · 未保存' : '待确认'
  s.decision.hidden = !a
  s.decision.classList.toggle('different',!!changed && !duplicate)
  if (a) {
    const note = el('span',state+'　'+locationText(a,s.next)+' → '+s.direction.value+'「'+s.item.c.text+'」')
    note.title = note.textContent
    s.decision.replaceChildren(note,button('取消选择',() => {
      s.options.value = ''
      choose(s,null)
      preview(s,s.item.a)
    }))
  }
  s.badge.textContent = a ? s.options.value ? s.hitCount+' 处命中 · 已选' : '手动选取' : s.note
  s.accept.disabled = !a || duplicate
  s.accept.textContent = duplicate ? '此处已有引用' : s.fresh ? '保存新版并追加引用' : '确认追加引用'
  const where = a ? locationText(a,s.next)+(a.excerpt ? ' · '+a.excerpt : '') : ''
  s.hint.textContent = where || (s.image ? '在右图重新框选，旧选区不会自动迁移。' : '从右侧原文选取新位置。')
  s.hint.title = s.hint.textContent
  $('formError').textContent = ''
}

function options(s) {
  const {a} = s.item
  const {hits,truncated} = locate(s.old,{blocks:s.next.blocks,titles:s.titles},a)
  const n = hits.length
  const note = s.image ? '换图 · 重新框选' : !n ? '未找到原句 · 可重选' :
    n === 1 ? '唯一命中 · 待确认' : (truncated ? '超过 100 处 · 仅列前 100 处' : n+' 处命中')+' · 待选择'
  const input = s.options = el('select')
  input.setAttribute('aria-label','新版候选')
  input.append(new Option('选择新版中的原句…',''))
  hits.forEach((h,i) => {
    const pos = locationText(h,s.next)+' · 第 '+(h.start+1)+' 位'
    input.append(new Option(pos+(h.reasons.length ? ' · '+h.reasons.join(' / ') : ''),String(i)))
  })
  input.hidden = !n
  input.onchange = () => {
    const hit = hits[input.value]
    const pick = hit && {block:hit.block,start:hit.start,excerpt:a.excerpt}
    choose(s,pick)
    preview(s,a,pick)
  }
  if (n === 1) input.value = '0'
  s.direction = el('select')
  s.direction.setAttribute('aria-label','新版引用方向')
  s.direction.append(...['支持','反驳','相关'].map(v=>new Option(v,v)))
  s.direction.value = a.direction
  s.direction.onchange = () => choose(s,s.chosen)
  s.badge = el('b',note)
  s.note = note
  s.hitCount = truncated ? '100+' : n
  s.tools.append(s.badge,input,s.direction)
  input.onchange()
}

function diffView(s) {
  s.decision.hidden = true
  s.item = null
  s.accept.hidden = true
  const {hunks} = s.delta
  s.tools.replaceChildren()
  if (s.image || !hunks.length) {
    s.tools.append(el('span',s.image ? '对照原图与尺寸，切换到受影响说法可重新框选。' : '两版文字相同。排版、行号和图片可能有变化。'))
    preview(s)
    return
  }
  let i = 0
  const prev = button('上一处',() => show(i-1))
  const next = button('下一处',() => show(i+1))
  const index = el('span')
  s.tools.append(prev,index,next)
  function show(n) {
    i = n
    const h = hunks[i]
    index.textContent = '变化 '+(i+1)+' / '+hunks.length+'　原版 '+h.removed+' 段 → 对照版 '+h.added+' 段'
    prev.disabled = !i
    next.disabled = i === hunks.length-1
    preview(s,null,null,[[h.old,h.old+h.removed],[h.next,h.next+h.added]])
  }
  show(0)
}

function focus(s,i) {
  s.mode = i<0 ? 'diff' : 'claim'
  for (const [j,b] of [...s.list.children].entries()) b.classList.toggle('active',j===i+1)
  s.chosen = null
  s.hint.textContent = '原稿和已有引用保持不变。'
  $('formError').textContent = ''
  if (i<0) return diffView(s)
  s.item = s.items[i]
  s.accept.hidden = false
  s.tools.replaceChildren()
  options(s)
}

function showImpact(s,index=0) {
  updateDetails(s)
  s.delta = changes(s.old.blocks,s.next.blocks)
  const {same,removed,added} = s.delta
  const g = graph(s)
  const names = new Map(g.nodes.map(n=>[n.id,n.title]))
  s.items = g.claims.flatMap(c => c.evidence.filter(a => a.source===s.base.id).map(a => ({c,a})))
  const count = new Set(s.items.map(v => v.c.id)).size
  s.summary.textContent = count ? count + ' 条说法引用了原版，共 ' + s.items.length + ' 处' : '原版尚未被引用'
  const stats = s.image ? '查看两版图片' : '删去 '+removed+' 段 · 新增 '+added+' 段 · '+same+' 段相同'
  s.list.replaceChildren(button(stats,() => focus(s,-1)))
  s.items.forEach(({c,a},i) => {
    const line = button('',() => focus(s,i))
    const n = c.evidence.filter(e => e.source === s.target.id).length
    line.append(el('small',names.get(c.node)+' · '+c.layer.kind+' · '+a.direction),el('strong',c.text),
      el('small',locationText(a,s.old)+(n ? ' · 对照版已引 '+n+' 处' : '')))
    line.title = c.text
    s.list.append(line)
  })
  s.save.hidden = !s.fresh
  s.compare.hidden = false
  s.empty.hidden = true
  focus(s,s.items.length ? index : -1)
}

function updateDetails(s) {
  const base = s.labelFor(s.base)
  s.title.textContent = '原版 · ' + base
  s.title.title = s.title.textContent
  const body = s.details.querySelector('.versionInfo')
  body.replaceChildren(versionRecord(s.base,s.title.textContent))
  if (s.target) body.append(versionRecord(s.target,'对照版 · ' + s.labelFor(s.target)))
  body.append(s.encodingRow)
}

function fillTargets(s) {
  s.labelFor = versionLabels(graph(s).sources)
  if (s.targets.length) {
    s.picker.replaceChildren(...s.targets.map(ref=>new Option(s.labelFor(ref),ref.id)))
    s.picker.value = s.target?.id || s.targets[0].id
    return
  }
  const refs = graph(s).sources.filter(r => r.key!==s.base.key && isImage(r)===s.image)
  const same = r => r.path.toLowerCase()===s.base.path.toLowerCase()
  s.picker.replaceChildren(new Option('从资料库选择版本…',''))
  for (const ref of refs.reverse().sort((a,b)=>Number(same(b))-Number(same(a)))) {
    s.picker.append(new Option((same(ref) ? '同名 · ' : '')+s.labelFor(ref),ref.id))
  }
  s.picker.disabled = !refs.length
}

async function save(s,bind) {
  if (s.busy || (bind && !s.chosen)) return
  const index = s.items.indexOf(s.item)
  const cancel = e => e.preventDefault()
  $('dialog').addEventListener('cancel',cancel)
  s.busy = $('form').inert = true
  try {
    const payload = s.fresh && !graph(s).sources.some(ref=>ref.key===s.target.key) ? {documents:[s.next]} : {}
    const saved = await s.api.commit(g => {
      if (s.fresh) g.sources.push(s.target)
      if (bind) {
        const c = g.claims.find(c=>c.id===s.item.c.id)
        c.evidence.push({...s.chosen,source:s.target.id,key:s.target.key,direction:s.direction.value})
      }
    },'change',{},payload)
    if (!saved) return
    s.fresh = false
    fillTargets(s)
    s.picker.value = s.target.id
    showImpact(s,index)
    s.hint.textContent = bind ? '已追加新版引用，原引用保留。' : '已保存新版，原引用未改动。'
    s.encodingRow.hidden = true
  } catch (err) { $('formError').textContent = err.message }
  finally {
    s.busy = $('form').inert = false
    $('dialog').removeEventListener('cancel',cancel)
  }
}

function reset(s,message) {
  s.compare.hidden = s.save.hidden = s.accept.hidden = s.encodingRow.hidden = true
  s.empty.hidden = false
  s.empty.textContent = message
  s.hint.textContent = '保留原版，确认保存后才添加新版。'
  s.columns.replaceChildren()
  s.target = s.next = s.chosen = null
  updateDetails(s)
  $('formError').textContent = ''
}

async function load(s,file,encoding) {
  const ticket = ++s.ticket
  reset(s,'正在读取对照版本…')
  const input = file && {file,encoding}
  if (file) {
    s.picker.value = ''
    s.encoding.value = encoding || 'utf-8'
    s.encoding.onchange = () => load(s,file,s.encoding.value)
  }
  const ref = graph(s).sources.find(r=>r.id===s.picker.value)
  if (!file && !ref) return reset(s,'请选择更新文件或已入库的版本。')
  try {
    if (!s.old) {
      const old = await s.api.rpc('source',{id:s.api.current().id,hash:s.base.key})
      if (ticket!==s.ticket || !s.box.isConnected || !$('dialog').open) return
      s.old = {...old,titles:headings(old.blocks)}
    }
    const asset = file ? await extract(input,s.api.rpc) :
      await s.api.rpc('source',{id:s.api.current().id,hash:ref.key})
    if (ticket!==s.ticket || !s.box.isConnected || !$('dialog').open) return
    const sameName = file && file.name.toLowerCase()===s.base.path.split('/').pop().toLowerCase()
    const path = ref?.path || (sameName ? s.base.path : file.name)
    const found = ref || graph(s).sources.find(r=>r.key===asset.key && r.path.toLowerCase()===path.toLowerCase())
    if (s.image!==isImage(asset)) throw new Error('请用图片对比图片，文档对比文档。')
    if (!ref && asset.key===s.base.key) throw new Error('与原版内容和读取方式相同，无需重复保存。')
    s.fresh = !found
    s.target = found || {...s.base,id:uid(),path,key:asset.key,edition:'修订版'}
    if (found) s.picker.value = found.id
    s.next = asset
    s.titles = headings(asset.blocks)
    showImpact(s)
    if (file && isText(asset.format)) {
      s.encodingRow.hidden = false
      s.encoding.value = asset.encoding
    }
    if (status(asset).includes('编码')) {
      s.details.open = true
      $('formError').textContent = '发现乱码，请在资料详情里调整新版编码。'
    }
  } catch (e) {
    if (ticket !== s.ticket || !s.box.isConnected) return
    const retry = isText(input?.format) && /编码/.test(e.message)
    reset(s,e.message)
    if (retry) {
      s.encodingRow.hidden = false
      s.details.open = true
    }
  }
}

export function updatePicker(base) {
  const input = el('input')
  input.type = 'file'
  input.hidden = true
  input.accept = isImage(base) ? '.png,.jpg,.jpeg,.webp' : '.txt,.md,.markdown,.docx,.pdf'
  return input
}

export function reviewVersions(api,base,old,back,targets=[],file=null) {
  const s = {api,base,targets,old:old && {...old,titles:headings(old.blocks)},image:isImage(base),ticket:0}
  for (const n of ['box','bar','empty','compare','left','list','summary','main','columns','tools','hint'])
    s[n] = el('div','','rev'+n[0].toUpperCase()+n.slice(1))
  const input = updatePicker(base)
  input.onchange = () => {
    if (input.files.length) load(s,input.files[0])
    input.value = ''
  }
  s.picker = el('select')
  s.picker.setAttribute('aria-label','选择对照版本')
  s.picker.onchange = () => load(s)
  s.encoding = el('select')
  s.encoding.setAttribute('aria-label','新版编码')
  s.encoding.append(...encodings.map(c=>new Option(c,c)))
  s.title = el('span')
  s.details = versionDetails()
  s.encodingRow = el('label','新版编码')
  s.encodingRow.append(s.encoding)
  s.bar.append(s.title,s.details)
  if (!targets.length) s.bar.append(input,button('选择更新文件',()=>input.click()))
  else s.bar.append(el('small','对照版'))
  s.bar.append(s.picker)
  s.save = button('仅保存新版',()=>save(s,false))
  s.accept = button('确认追加引用',()=>save(s,true),'primary')
  s.decision = el('div','','revDecision')
  s.decision.setAttribute('role','status')
  s.main.append(s.tools,s.decision,s.columns)
  s.left.append(s.summary,s.list)
  s.compare.append(s.left,s.main)
  s.box.append(s.bar,s.empty,s.compare)
  fillTargets(s)
  reset(s,'选择电脑上的修订稿，或从资料库挑一个版本，左右对照阅读。原稿保持不变。')
  modal('对比版本',[s.box],[s.hint,button('返回资料库',back),s.save,s.accept])
  if (targets.length || file) load(s,file)
}

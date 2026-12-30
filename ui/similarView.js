// One search belongs to the open dialog. Only explicit actions can change a world.
import { $, el, button, modal, dismiss, notice, uid } from './ui.js'
import { versionLabels, versionRecord, versionDetails, returnTo } from './evidenceReader.js'
import { suggestions, words, buildIndex, annotations, search, matchRanges } from './similarity.js'

const dims=['谁获益','谁承担','自愿吗','实际失去什么']
const fields={work:'作品',volume:'卷',chapter:'章节',edition:'版本',category:'分类',format:'格式',id:'文件'}
const live=s=>s.box.isConnected && $('dialog').open && s.api.current()?.id===s.world.id

function input(label,placeholder) {
  const f=el('input')
  f.setAttribute('aria-label',label)
  f.placeholder=placeholder || label
  f.maxLength=160
  return f
}

function refresh(s) {
  if (!s.index || !live(s)) return
  const scope=Object.fromEntries(Object.entries(s.filters).map(([k,f])=>[k,f.value]))
  const terms=[...s.selected,...words(s.more.value)]
  s.list=search(s.index,s.anchor,s.notes,{scope,terms,exclude:s.exclude.value,near:s.near.checked,relations:s.rel.checked})
  s.offset=0
  drawList(s)
}

function toggle(s,label,on) {
  const box=el('label'), f=input(label)
  f.type='checkbox'
  f.checked=on
  f.onchange=()=>refresh(s)
  box.append(f,label)
  s.options.append(box)
  return f
}

function chips(s) {
  const bar=el('div','','simTerms')
  bar.append(el('small','选词查找'))
  for (const term of s.terms) {
    const b=button(term,()=>{
      if (s.selected.has(term)) s.selected.delete(term)
      else s.selected.add(term)
      b.setAttribute('aria-pressed',s.selected.has(term))
      refresh(s)
    })
    b.setAttribute('aria-pressed',s.selected.has(term))
    bar.append(b)
  }
  const reset=button('清空选词',()=>{
    s.selected.clear()
    for (const b of bar.querySelectorAll('[aria-pressed]')) b.setAttribute('aria-pressed','false')
    s.more.value=''
    refresh(s)
  })
  bar.prepend(reset)
  return bar
}

function controls(s) {
  const top=el('div','','simQuery')
  s.more=input('补充关键词','添加关键词，用空格隔开')
  s.exclude=input('排除词','排除含这些词的段落')
  for (const f of [s.more,s.exclude]) {
    f.oninput=()=>{ clearTimeout(s.delay); s.delay=setTimeout(()=>refresh(s),180) }
    f.onkeydown=e=>{ if (e.key==='Enter' && !e.isComposing) { e.preventDefault();refresh(s) } }
  }
  s.near=toggle(s,'前后段',true)
  s.rel=toggle(s,'已有关系',true)
  const scope=el('div','','simScope')
  scope.hidden=true
  const expand=button('限定范围',()=>{scope.hidden=!scope.hidden})
  for (const [key,label] of Object.entries(fields)) {
    const f=s.filters[key]=el('select')
    f.setAttribute('aria-label',label+'范围')
    f.append(new Option('全部'+label,''))
    const seen=new Set()
    for (const ref of s.refs) {
      const v=ref[key]
      if (v && !seen.has(v)) f.append(new Option(key==='id'?s.labelFor(ref):v,v))
      seen.add(v)
    }
    f.onchange=()=>{
      const n=Object.values(s.filters).filter(v=>v.value).length
      expand.textContent='限定范围'+(n?' · '+n:'')
      refresh(s)
    }
    scope.append(f)
  }
  s.rebuild=button('重建索引',()=>load(s,true))
  s.rebuild.title='重新读取本机保存的资料，更新可查找的段落'
  top.append(s.more,s.exclude,s.options,expand,s.rebuild)
  scope.append(presets(s))
  s.box.append(chips(s),top,scope)
}

function presets(s) {
  const key='swt.query.v1.'+s.world.id
  const group=el('div','','simOptions')
  const save=button('保存本机查询',()=>{
    try {
      const scope=Object.fromEntries(Object.entries(s.filters).map(([k,f])=>[k,f.value]))
      localStorage.setItem(key,JSON.stringify({terms:[...s.selected],more:s.more.value,exclude:s.exclude.value,
        near:s.near.checked,rel:s.rel.checked,scope}))
      notice('已记住本世界的查询条件，仅在本机保留。')
    } catch { $('formError').textContent='本机未能保存查询。' }
  })
  const restore=button('套用',()=>{
    try {
      const q=JSON.parse(localStorage.getItem(key))
      if (!q) { $('formError').textContent='本世界还没有保存查询。';return }
      for (const [k,f] of Object.entries(s.filters))
        if (![...f.options].some(o=>o.value===q.scope[k])) throw new Error()
      s.more.value=q.more
      s.exclude.value=q.exclude
      s.near.checked=q.near
      s.rel.checked=q.rel
      for (const [k,f] of Object.entries(s.filters)) f.value=q.scope[k]
      s.selected=new Set(q.terms)
      s.terms=[...new Set([...q.terms,...s.terms])]
      s.box.firstChild.replaceWith(chips(s))
      $('formError').textContent=''
      s.filters.id.onchange()
    } catch { $('formError').textContent='条件已失效，请重新选择范围。' }
  })
  const clear=button('忘记',()=>{
    try { localStorage.removeItem(key);notice('已删除本机保存的查询。') }
    catch { $('formError').textContent='无法访问本机查询。' }
  })
  group.append(save,restore,clear)
  return group
}

async function load(s,rebuild=false) {
  s.rebuild.disabled=true
  const assets=new Map()
  try {
    for (const [i,ref] of s.refs.entries()) {
      if (!live(s)) return
      s.info.textContent='读取本地文本 '+(i+1)+' / '+s.refs.length
      if (assets.has(ref.key) || ['PNG','JPEG','WEBP'].includes(ref.format)) continue
      const blocks=!rebuild && ref.key===s.anchor.key ? s.asset.blocks :
        await s.api.rpc('sourceBlocks',{id:s.world.id,hash:ref.key})
      assets.set(ref.key,blocks)
    }
    if (!live(s)) return
    s.index=buildIndex(s.refs,assets)
    s.notes=annotations(s.world.graph,s.anchor)
    refresh(s)
    if (rebuild) notice('已重新整理本机资料，原文保持不变。')
  } catch (e) {
    if (live(s)) s.info.textContent='读取未完成 · '+e.message
  } finally { s.rebuild.disabled=false }
}

function drawList(s) {
  const {list,results,index}=s
  const count=index.skipped?' · '+index.skipped+' 份资料含无法检索的图片或页面':''
  s.info.textContent='找到 '+list.length+' 段 · 已搜索 '+index.rows.length+' 段'+count
  results.replaceChildren()
  if (!list.length) {
    results.append(el('p','在已检索的范围内没有找到相关材料。'+(index.skipped?'部分资料尚未整理，可调整关键词或扩大范围。':'')))
    s.right.replaceChildren(el('small','也可补充关键词，或打开「前后段」。'))
    s.hit=null
    s.add.disabled=s.save.disabled=true
    return
  }
  const page=list.slice(s.offset,s.offset+40)
  for (const hit of page) {
    const {row,reasons}=hit
    const b=button('',()=>choose(s,hit,b),'simItem')
    b.draggable=true
    b.ondragstart=e=>{
      choose(s,hit,b)
      e.dataTransfer.setData('application/x-swt-hit','selected')
    }
    b.append(el('b',s.labelFor(row.ref)),el('small',row.at),el('span',reasons[0].slice(0,90)))
    results.append(b)
  }
  for (const [name,n] of [['上一页',-40],['下一页',40]]) {
    if (s.offset+n>=0 && s.offset+n<list.length) results.append(button(name,()=>{s.offset+=n;drawList(s)}))
  }
  results.scrollTop=0
  choose(s,page[0],results.firstChild)
}

function original(s,box,row,spans,notes,isTarget) {
  const header=el('div','','simHeader')
  const title = s.labelFor(row.ref)
  const name = el('b',title)
  name.title = title
  const source = el('div','','simOrigin')
  source.append(el('small',(isTarget ? '相似段落' : '原文')+' · '+row.at),versionDetails(versionRecord(row.ref,title)))
  header.append(name,source)
  const copy=el('div','','simCopy')
  let end=0
  for (const [a,b] of spans.slice(0,300)) {
    copy.append(row.text.slice(end,a),el('mark',row.text.slice(a,b)))
    end=b
  }
  copy.append(row.text.slice(end))
  const extra=el('div','','simFacts')
  for (const {n,claim,a} of notes) {
    extra.append(el('div',n.title+' · '+claim.layer.kind+' · '+a.direction+'　'+claim.text))
  }
  if (!notes.length) extra.textContent='尚无说法标注'
  box.replaceChildren(header,copy,extra)
  const mark=copy.querySelector('mark')
  if (mark) requestAnimationFrame(()=>{
    if (mark.isConnected) copy.scrollTop+=mark.getBoundingClientRect().top-copy.getBoundingClientRect().top-24
  })
  if (isTarget) {
    const open=button('定位原文',()=>s.locate(row.ref,s.target,returnTo(() => show(s),s.results,copy)))
    header.prepend(open)
  }
}

function choose(s,hit,b) {
  s.results.querySelector('.active')?.classList.remove('active')
  b.classList.add('active')
  s.hit=hit
  s.add.disabled=s.save.disabled=false
  const {row,marks,reasons,links,same}=hit
  const ranges=matchRanges(row.text,marks,same?s.anchor:null)
  const [start,end]=ranges[0] || [0,row.text.length]
  s.target={source:row.ref.id,key:row.ref.key,block:row.block,start,excerpt:row.text.slice(start,Math.min(end,start+12000))}
  original(s,s.right,row,ranges,links,true)
  const changed=Object.entries(fields).filter(([k])=>k!=='id' && s.ref[k]!==row.ref[k]).map(([,name])=>name)
  if (row.ref.key!==s.ref.key) changed.push('来源版本')
  const why=el('div','','simWhy')
  why.append(el('b',reasons.join('　·　')),el('small',changed.length ? changed.join('、')+'不同' : '同一版本信息'))
  s.right.insertBefore(why,s.right.children[1])
}

function saveTopic(s) {
  const box=el('div','','simTopic')
  const topic=input('对照主题','例如，代人守夜')
  topic.maxLength=90
  const node=el('select')
  node.setAttribute('aria-label','主题归属')
  node.append(new Option('在当前画布新建灵感节点',''))
  for (const [i,n] of s.world.graph.nodes.entries()) node.append(new Option('仅关联到 '+n.title+' #'+(i+1),n.id))
  const left=input('原段对照','原段 · 留空待核对')
  const right=input('命中段对照','命中段 · 留空待核对')
  const notes=el('textarea')
  notes.maxLength=1300
  notes.placeholder='写下关键差异（可留空）'
  const dim=el('select')
  dim.setAttribute('aria-label','比较维度')
  dim.append(new Option('自定主题',''))
  for (const d of dims) dim.append(new Option(d,d))
  dim.onchange=()=>{if (!topic.value || dims.includes(topic.value)) topic.value=dim.value}
  box.append(el('small','保存两处「相关」引用，不判定真伪。'),dim,topic,el('b',s.anchor.excerpt.slice(0,140)),
    left,el('b',s.target.excerpt.slice(0,140)),right,node,notes)
  const back=returnTo(() => show(s),s.results,s.right)
  const submit=async()=>{
    const title=topic.value.trim()
    if (!title) throw new Error('请填写一个对照主题。')
    const id=node.value || uid()
    const comparison=[dim.value,left.value && '原段 · '+left.value,right.value && '命中段 · '+right.value,notes.value].filter(Boolean).join('\n')
    const saved=await s.api.commit(g=>{
      if (!node.value) s.api.addNode(g,{id,kind:'灵感',title,body:comparison,details:{keywords:title}},s.api.freeSpot())
      g.claims.push({id:uid(),node:id,text:'主题 · '+title,
        layer:{kind:'未分类',recorder:'作者填写',reasoning:comparison},
        evidence:[s.anchor,s.target].map(a=>({...a,direction:'相关'}))})
    },'change',node.value?{}:{selected:id})
    if (!saved) return false
    notice('已保存到「说法与出处」 · '+title)
  }
  modal('保存主题关联',[box],[button('返回对照',back),button('保存主题',null,'primary')],submit)
  $('buttons').lastChild.type='submit'
}

function show(s) {
  const add=button('加入画布',async()=>{
    if (!s.hit || !live(s)) return
    const id=uid(), a=s.target, title=s.hit.row.ref.path.slice(0,78)+' · 摘录'
    add.disabled=true
    try {
      const saved=await s.api.commit(g=>{
        s.api.addNode(g,{id,kind:'灵感',title,body:a.excerpt},s.api.freeSpot())
        g.claims.push({id:uid(),node:id,text:'摘录 · '+title,evidence:[{...a,direction:'相关'}]})
      },'change',{selected:id})
      if (!saved) return
      if (live(s)) dismiss()
      notice('已将摘录加入当前画布。')
    } catch(e) { $('formError').textContent=e.message }
    finally { add.disabled=false }
  })
  add.title='点击或把结果拖到这里，创建带出处的灵感节点'
  add.ondragover=e=>{ if (e.dataTransfer.types.includes('application/x-swt-hit')) e.preventDefault() }
  add.ondrop=e=>{
    e.preventDefault()
    if (e.dataTransfer.getData('application/x-swt-hit')==='selected') add.click()
  }
  s.add=add
  add.disabled=!s.hit
  modal('查找相似段落',[s.box],[button('返回选段',s.back),el('small','请对照原文判断，没找到也可能有遗漏。'),add,s.save])
}

export function similar(api,ref,asset,anchor,back,locate) {
  const world=api.current()
  const refs=world.graph.sources.map(r=>({...r,format:r.key.split('/')[1]}))
  const terms=suggestions(world.graph,anchor.excerpt)
  const s={api,world,anchor,asset,labelFor:versionLabels(refs),ref:refs.find(r=>r.id===ref.id),refs,back,locate,terms,filters:{},
    selected:new Set(terms.filter(t=>t.length>1).slice(0,7)),box:el('div','','sim'),
    info:el('small'),options:el('div','','simOptions'),results:el('div','','simResults'),
    right:el('section','','simSide'),save:button('保存主题关联',()=>saveTopic(s),'primary')}
  if (!s.selected.size && terms.length) s.selected.add(terms[0])
  s.save.disabled=true
  controls(s)
  const area=el('div','','simArea'),left=el('section','','simSide')
  const origin=asset.blocks[anchor.block]
  const {seed}=annotations(world.graph,anchor)
  original(s,left,{...origin,ref:s.ref},[[anchor.start,anchor.start+anchor.excerpt.length]],seed,false)
  area.append(s.results,left,s.right)
  s.box.append(s.info,area)
  show(s)
  load(s)
}

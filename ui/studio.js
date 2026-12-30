// The right-hand shelf never owns graph data. All placed views live on the canvas.
import { $,el,button,tool,notice,typeLabel } from './ui.js'
import { sheets } from './sheets.js'
import { archiveCard,editFields,register } from './study.js'
import { readerEdition } from './edition.js'
import { openWorks } from './works.js'
import { dismissPreview } from './inspector.js'

import { recall, keep } from './preferences.js'
import { preferences, applyAppearance, coverHue } from './appearance.js'

function row(title,action,place){
  const line=el('div','','studioRow')
  line.append(button(title,action))
  if(place){
    const pin=button('放置',place,'sheetPin')
    pin.setAttribute('aria-label','放置'+title)
    line.append(pin)
  }
  return line
}

function catalogue(a,panel,w){
  const g=w.graph,search=el('input'),list=el('div','','studioList')
  search.type='search';search.placeholder='搜索卡片、正文、作品或地图'
  search.setAttribute('aria-label','查找世界内容')
  const quick=el('div','','studioActions')
  quick.append(button('历史年表',()=>a.time.book()),button('树形表格',a.table),
    button('读者版',()=>a.edition()),button('作品设定',()=>openWorks(a.workspace)),
    button('导出与分享',()=>$('markdown').click()),button('外观与工具',()=>preferences(a)))
  panel.append(search,quick,list)
  const actions=[
    ['时间面板',()=>a.time.book(),()=>a.pin('time')],
    ['对象表',a.table,()=>a.pin('register')],
    ...g.maps.map(m=>['地图 · '+m.name,()=>a.time.map(null,m.id),()=>a.pin('atlas',m.id)]),
    ...g.works.map(k=>['作品 · '+k.name,()=>openWorks(a.workspace,null,{work:k.id}),()=>a.pin('work',k.id),
      k.settings.map(x=>x.versions.at(-1).title).join(' ')]),
    ...g.sources.map(r=>['原文 · '+r.path.split('/').at(-1),()=>a.source(r.id),()=>a.pin('source',r.id),r.work]),
    ...g.nodes.map(n=>[typeLabel(n.kind)+' · '+n.title,()=>a.card(n.id),()=>a.pin('card',n.id),n.body,n.traits,
      ...Object.entries(n.details).filter(([k])=>k.startsWith('自定·')).map(([,v])=>v)]),
    ...g.claims.map(c=>['说法 · '+c.text,()=>a.card(c.node),null])
  ]
  let limit=50
  function draw(){
    const q=search.value.trim().toLowerCase()
    const hits=q?actions.filter(entry=>[entry[0],...entry.slice(3)].some(x=>x?.toLowerCase().includes(q))):actions
    list.replaceChildren(el('small',q?hits.length+' 个结果':'点名称查看，点「放置」把它放上画布'))
    for(const [title,open,pin] of hits.slice(0,limit))list.append(row(title,open,pin))
    if(hits.length>limit)list.append(button('显示更多',()=>{limit+=50;draw()}))
    if(!hits.length)list.append(el('p','没有匹配内容。'))
  }
  search.oninput=()=>{limit=50;draw()}
  search.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229)list.querySelector('button')?.click()}
  draw()
  search.focus()
}

function bind(a){
  applyAppearance()
  $('appearance').onclick = () => preferences(a)
  const panel=$('studioPanel')
  $('studioHub').onclick=()=>panel.hidden?a.homePanel():a.close()
  $('placeCard').onclick=()=>a.pin('card',a.current().view.selected)
  $('relateOnly').onclick=()=>a.focus(a.current().view.selected)
  $('returnRelated').onclick=a.unfocus
  $('studioFav').onclick=()=>{
    const k=recall('fav')||'table'
    if(k==='time')a.time.book()
    else if(k==='edition')a.edition()
    else a.table()
  }
  document.addEventListener('keydown',e=>{
    if(!a.current()||$('dialog').open||e.isComposing||e.keyCode===229||a.workspace.session.writing||document.querySelector('[popover=auto]:popover-open'))return
    if(e.ctrlKey&&e.key.toLowerCase()==='k'){e.preventDefault();a.homePanel()}
    if(e.key==='Escape'&&!panel.hidden){
      e.stopImmediatePropagation()
      a.close()
      $('studioHub').focus()
    }
  },true)
}

function bindTrail(a, locate) {
  const trail=new Map()
  a.remember=()=>{
    const w=a.current(),{x,y,zoom,canvasId,selected,others,trail:history}=w.view
    const path=trail.get(w.id)||[]
    path.push({view:structuredClone({x,y,zoom,canvasId,selected,others,trail:history}),year:a.time.year(),open:!$('timeDock').hidden})
    trail.set(w.id,path.slice(-12))
    $('backToSheet').hidden=false
  }
  a.locate=id=>{a.remember();locate(id)}
  $('backToSheet').onclick=()=>{
    if(a.workspace.session.writing)return
    const w=a.current(),prev=trail.get(w.id)?.pop()
    $('backToSheet').hidden = !trail.get(w.id)?.length
    if(!prev)return
    if(prev.view.canvasId!=='root'&&!w.graph.nodes.some(n=>n.id===prev.view.canvasId))
      return notice('原画布已移除。')
    a.close();a.unfocus()
    Object.assign(w.view,prev.view)
    a.workspace.render(w)
    if(prev.open)a.time.open(prev.year)
    else if(!$('timeDock').hidden)$('timeline').click()
    a.workspace.session.dirty()
    notice('已返回 · ' + (prev.open && prev.year != null ? prev.year + ' 年' : '原画面'), false, true)
  }
  return trail
}

export function initStudio(core){
  const a={...core,favs:{table:'树形表格',time:'历史年表',edition:'读者版'}}
  const panel=$('studioPanel'),{pin,paint}=sheets(a)
  let focus=null,worldId=null,mode=null
  a.paintSheets=paint
  const trail = bindTrail(a, core.locate)
  a.close = () => {
    a.anchor = null
    panel.hidden = true
    panel.replaceChildren()
    mode = null
    $('studioHub').setAttribute('aria-expanded','false')
  }
  function start(title){
    dismissPreview()
    const head=el('div','','studioHead')
    head.append(el('strong',title),tool('close','关闭创作台',a.close))
    panel.replaceChildren(head);panel.hidden=false
    $('studioHub').setAttribute('aria-expanded','true')
  }
  a.homePanel=point=>{
    a.anchor=Number.isFinite(point?.x)&&Number.isFinite(point?.y)?point:null
    start(a.anchor ? '选择面板 · 放在指定位置' : '创作台')
    mode = 'home'
    catalogue(a, panel, a.current())
  }
  a.card=id=>{
    const w=a.current(),n=w.graph.nodes.find(n=>n.id===id)
    if(!n)return notice('此对象已移除，请先到回收站恢复。')
    start('对象档案')
    mode = id
    archiveCard(a,n,panel)
  }
  a.pin=async(kind,target,point)=>{await pin(kind,target,point||a.anchor);if(!$('dialog').open)a.close()}
  a.work=(work,setting)=>openWorks(a.workspace,null,{work,setting})
  a.table=()=>register(a)
  a.edition=back=>readerEdition(a,back)
  a.unfocus=()=>{focus=null;a.onlyRelated(null)}
  a.focus=id=>{focus=id;a.close();dismissPreview();a.onlyRelated(id)}
  a.leave=()=>{a.close();a.unfocus();worldId=null;applyAppearance()}
  a.refresh=w=>{
    if (worldId !== w.id) {
      a.close()
      focus = null
      keep('last',w.id)
      worldId = w.id
    }
    $('backToSheet').hidden=!trail.get(w.id)?.length
    applyAppearance(w)
    $('studioFav').title=a.favs[recall('fav')]||'树形表格'
    $('studioFav').setAttribute('aria-label','常用工具 · '+$('studioFav').title)
    a.onlyRelated(focus)
    if(mode==='home')a.homePanel(a.anchor)
    else if(mode&&w.graph.nodes.some(n=>n.id===mode))a.card(mode)
    else if(mode)a.close()
  }
  a.home=rows=>{
    const id = recall('last')
    const last = rows.find(r => r.id === id && !r.archived)
    const resume = $('resumeWorld')
    resume.hidden=!last
    if(last){
      resume.title='继续创作 · '+last.name
      resume.onclick=()=>$('cards').children[rows.indexOf(last)]?.querySelector('.open')?.click()
    }
  }
  a.cover=(r,c)=>{
    const hue = coverHue(r.theme)
    if (r.theme) c.style.filter = hue ? 'hue-rotate(' + hue + 'deg)' : 'none'
    if(r.cover)a.rpc('thumb',{id:r.id,hash:r.cover}).then(url=>{
      if(c.isConnected&&/^data:image\//.test(url)){c.style.backgroundImage='url("'+url+'")';c.style.filter='none'}
    }).catch(()=>{c.title='封面暂不可用，显示默认插画。'})
  }
  bind(a)
  return a
}

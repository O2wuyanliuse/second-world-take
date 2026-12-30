// Work settings are local to one world. Search, adoption and editing have separate commands.
import { $, el, button, modal, dismiss, dialogSession, notice, types, typeLabel } from './ui.js'
import { guardClose } from './replySession.js'
import { independence } from './independent.js'
import { scopeEditor,scopeSummary,reviewButton,scopeReport } from './scope.js'

const last = new Map()
const live = s => s.owner===dialogSession() && s.ws.active?.id===s.world.id && s.box.isConnected
const stack = (css,...items) => {
  const box=el('div','',css)
  box.append(...items)
  return box
}
const primary = (text,fn) => button(text,fn,'primary')
const label = v => '第 '+v+' 版'
const title = w => '《'+w.name+'》'
const error = e => { $('formError').textContent=e.message }

function page(s,content,buttons=[],close=dismiss) {
  s.leave=close
  s.dirty=false
  s.ticket++
  s.box.replaceChildren(content)
  $('buttons').replaceChildren(...buttons)
  $('formError').textContent=''
  $('fields').scrollTop=0
  s.box.oninput=null
}

function leave(s,fn) {
  if (s.busy || !live(s)) return
  if (s.resume) return s.resume()
  if (!s.dirty) return fn()
  const previous=[...$('buttons').children]
  const resume=()=>{
    s.resume=null
    s.box.inert=false
    $('buttons').replaceChildren(...previous)
    s.box.querySelector('input,textarea')?.focus()
  }
  s.resume=resume
  s.box.inert=true
  const stay=primary('继续编辑',resume)
  $('buttons').replaceChildren(el('span','还有未保存的修改。'),button('放弃修改',()=>{
    resume()
    fn()
  },'danger'),stay)
  stay.focus()
}

async function save(s,command,message) {
  if (!live(s) || s.busy) return
  if (s.ws.active!==s.world) return error(Error('世界已更新，请关闭后重新打开作品设定。'))
  s.busy=true
  s.box.inert=$('buttons').inert=true
  $('formError').textContent=''
  try {
    const work={work:s.work?.id,...command}
    const owned=await s.ws.session.commit(null,'work',{},{work})
    if (!owned || !live(s)) return
    s.world=s.ws.active
    const all=s.world.graph.works
    s.work=command.action==='create'?all.at(-1):all.find(w=>w.id===work.work)
    last.set(s.world.id,s.work.id)
    if (command.action==='toCanvas' || command.action==='linkNode') {
      const id=s.work.canvas.find(link=>link.setting===command.setting).node
      return locate(s,id,message)
    }
    s.query=''
    s.discover=command.mode==='inspiration'?'ideas':false
    if (s.node && command.action==='create') return editSetting(s)
    s.node=null
    dashboard(s,message)
  } catch(e) {
    if (live(s)) error(e)
    else notice('作品修改未完成 · '+e.message,true)
  } finally {
    s.busy=false
    if (live(s)) s.box.inert=$('buttons').inert=false
  }
}

function field(caption,value='',hint='',area=false) {
  const control=el(area?'textarea':'input')
  control.maxLength=area?12000:100
  control.value=value
  control.placeholder=hint
  control.autocomplete='off'
  const row=el('label',caption)
  row.append(control)
  return {control,row}
}

function editor(s,box,submitText,submit,cancel) {
  const back=()=>leave(s,cancel)
  const confirm=primary(submitText,()=>{try {submit()} catch(e) {error(e)}})
  page(s,box,[button('取消',back),confirm],cancel)
  const hint=box.querySelector('.scopeHint')
  if (hint) $('buttons').prepend(hint)
  const state=()=>JSON.stringify([...box.querySelectorAll('input,textarea,select')].map(
    item=>item.type==='checkbox'?item.checked:item.value))
  const initial=state()
  s.box.oninput=()=>{s.dirty=state()!==initial}
  box.onkeydown=e=>{
    if (e.key==='Enter' && !e.isComposing && e.target.matches('input:not([type=checkbox])')) {
      e.preventDefault()
      confirm.click()
    }
  }
  box.querySelector('input,textarea')?.focus()
}

function create(s) {
  const name=field('作品名称','','例如，北岸手记')
  const box=stack('workEdit',el('h3',s.work?'新建作品':'在这个世界里创建第一部作品'),
    el('p','同一个世界可以写好几本书。这里保存这部作品自己的设定，之后可以选择放到画布上。'),name.row)
  const submit=()=>{
    if (!name.control.value.trim()) return error(Error('请填写作品名称。'))
    save(s,{action:'create',name:name.control.value},'作品已保存。点「＋ 添加设定」写第一条，或点「放置作品面板」查看整部作品。')
  }
  editor(s,box,'创建作品',submit,s.work?()=>dashboard(s):dismiss)
}

function editSetting(s,row,inspect=false,draft=null) {
  const initial=draft || row?.content || {title:s.node?.title,text:s.node?.body}
  const name=field('设定名称',initial.title,'例如，入港灯号')
  const text=field('设定内容',initial.text,'写下在这部作品中成立的规则或事实',true)
  const when=field('适用时间（选填）',initial.when,'例如，世界历 300 年后')
  const reveal=field('首次披露（选填）',initial.reveal,'例如，第三章')
  const more=el('details')
  more.open=!!(initial.when || initial.reveal)
  more.append(el('summary','时间与披露位置'),stack('workPair',when.row,reveal.row))
  const box=stack('workEdit',el('h3',(row?'修订':'添加设定 · ')+title(s.work)),name.row,text.row,more)
  const readScope=scopeEditor(s,box,initial.scope,row?.setting)
  const note=row?'保存后，跟随引用会同步更新。固定版本、演绎和副本保持原样。':
    s.node?'保存并关联这个画布对象。两边可分别修改，原对象的内容保持不变。':'保存后可以添加到画布，也可以关联已有对象。'
  box.append(el('small',note))
  if (row) {
    const readers=s.world.graph.works.filter(w=>row.readers.includes(w.id)).map(title)
    box.append(el('small',readers.length?'新版可供查阅 · '+readers.join('、'):'新版仅本作可见'))
    for (const work of s.world.graph.works) {
      const pin=work.pins.find(p=>p.setting===row.setting)
      if (pin) box.append(el('small',title(work)+(pin.follow?'将同步更新':(work.locked?'已定稿，':'')+'继续使用'+label(pin.version))))
      if (row.readers.includes(work.id) && work.uses.some(u=>u.mode==='derivation' && u.setting===row.setting))
        box.append(el('small',title(work)+'可对照新版，本作演绎保留'))
    }
  }
  const submit=()=>{
    const content={title:name.control.value.trim(),text:text.control.value.trim(),
      when:when.control.value.trim(),reveal:reveal.control.value.trim(),scope:readScope()}
    if (!content.title || !content.text) return error(Error('请填写设定名称和内容。'))
    save(s,{action:row?'revise':'add',setting:row?.setting,version:row?.version,content,
      node:row?undefined:s.node?.id,confirmed:!row && !!s.node},
      row?'新版已保存，跟随引用已同步。':'已保存到'+title(s.work)+'，仅本作生效。要做成卡片，点「添加到画布」。')
  }
  editor(s,box,row?'保存新版':'保存设定',submit,()=>{s.node=null;dashboard(s)})
  if (draft) s.dirty=true
  if (inspect) showConditions(box)
}

function permissions(s,row) {
  const choices=s.world.graph.works.filter(w=>w.id!==s.work.id)
  const box=stack('workEdit',el('h3','哪些作品可以查阅「'+row.content.title+'」？'),
    el('p','勾选后可查这一条设定及后续新版。取消勾选时，跟随引用将固定在当前版本。再次授权不会自动恢复跟随。'))
  if (!choices.length) {
    box.append(el('small','当前世界只有一部作品。先创建另一部作品，再回来选择。'))
    return page(s,box,[button('返回',()=>dashboard(s)),primary('新建作品',()=>create(s))],()=>dashboard(s))
  }
  const checks=choices.map(w=>{
    const check=el('input')
    check.type='checkbox'
    check.value=w.id
    check.checked=row.readers.includes(w.id)
    const line=el('label','','workGrant')
    line.append(check,w.name)
    if (w.pins.some(p=>p.setting===row.setting && p.follow)) {
      line.setAttribute('aria-label',w.name)
      check.setAttribute('aria-label',w.name)
      line.append(el('small','正在跟随'))
    }
    box.append(line)
    return check
  })
  box.append(el('small','仅限本世界内查阅，不会自动生效或发送给 AI。'))
  editor(s,box,'保存查阅范围',()=>{
    const readers=checks.filter(c=>c.checked).map(c=>c.value)
    save(s,{action:'share',setting:row.setting,readers,confirmed:true},'已更新查阅范围。其他作品的有效设定未变。')
  },()=>dashboard(s))
}

function versionBlock(content,tag) {
  const box=stack('workVersion',el('small',tag),el('strong',content.title),el('p',content.text))
  const info=[content.when && '适用时间 · '+content.when,content.reveal && '首次披露 · '+content.reveal]
  if (info.some(Boolean)) box.append(el('small',info.filter(Boolean).join('　')))
  return box
}

function decide(s,action,row) {
  const name=title(s.work)
  const locked=action==='lock', removing=action==='remove'
  const verb=locked?'确认定稿':removing?'确认移除':row.active?'确认采用新版':'确认采用'
  const back=()=>dashboard(s)
  const box=stack('workEdit',el('h3',locked?'定稿'+name+'？':removing?'从'+name+'移除这条设定？':'在'+name+'中使用这条设定？'))
  if (locked) {
    box.append(el('p','定稿后固定本作的 '+s.rows.filter(r=>r.active).length+' 条有效设定，跟随引用将停止更新。灵感仅保留为笔记。可从画布撤销本次定稿。'))
    for (const r of s.rows.filter(r=>r.active)) box.append(el('div',r.content.title+'　·　'+r.source+'　'+label(r.version)))
  } else {
    box.append(versionBlock(row.content,row.source+' · '+label(row.version)))
    if (row.update && !removing) box.append(versionBlock(row.update,'改用 · '+label(row.latest)))
    box.append(el('p',removing?'仅移除这条本作记录。来源内容不变，可从画布撤销。':'固定使用所选版本。来源作品、其他作品和画布都不会改变。'))
  }
  const run=()=>save(s,{action,setting:row?.setting,localId:row?.localId,version:removing?row.version:row?.latest,confirmed:true},
    locked?'本作已定稿，当前使用的版本已固定。':removing?'已从本作移除，来源保持不变。':'设定已在本作生效，版本已固定。')
  page(s,box,[button('取消',back),primary(verb,run)],back)
}

function card(s,row) {
  const author=row.own?'本作原创':row.source
  const badge=row.own?'本作生效':row.mode?modeNames[row.mode]:'可查阅 · 未生效'
  const box=stack('workCard',versionBlock(row.content,author+'　·　'+label(row.version)+'　·　'+badge))
  if (row.content.scope) box.firstChild.append(el('small',scopeSummary(row.content,s.world.graph),'scopeSummary'))
  const actions=stack('workActions')
  box.dataset.setting=row.setting
  if (row.active) canvasActions(s,row,box,actions)
  if (row.own) {
    if (row.version>1) actions.append(button('版本记录',()=>versions(s,row)))
    actions.append(button(row.readers.length?'查阅范围 · '+row.readers.length+' 部作品':'设置查阅范围',()=>permissions(s,row)))
    if (!s.work.locked) actions.append(button('修订',()=>editSetting(s,row)))
  } else if (row.localId) {
    localCard(s,row,box,actions)
  } else if (row.active) {
    if (row.mode==='follow') {
      if (row.baseline) {
        const old=el('details')
        old.append(el('summary','已同步 · 查看引入时的版本'),versionBlock(row.baseline,label(row.since)))
        box.append(old)
      }
      actions.append(button('停止跟随并固定',()=>freeze(s,row)))
    }
    if (!row.readable) box.append(el('small','来源已停止共享，保留已采用版本。'))
    if (row.update) {
      const diff=el('details')
      diff.append(el('summary','来源已有'+label(row.latest)+' · 对照版本'),versionBlock(row.update,'来源新版 · 未采用'))
      box.append(diff)
      if (!s.work.locked) actions.append(button('采用新版',()=>decide(s,'apply',row)))
    }
    if (!s.work.locked) actions.append(button('从本作移除',()=>decide(s,'remove',row)))
  } else if (!s.work.locked) actions.append(primary('用于本作',()=>reuse(s,row)))
  if (actions.childElementCount) box.append(actions)
  return box
}

function emptyList(s,query,available) {
  if (query) return '没有匹配的设定。'
  if (s.work.locked) return s.discover ? '作品已定稿，不能再采用新设定。' : '本作定稿时没有设定。'
  if (s.discover==='ideas') return '在「可查阅」里选择「用于本作 → 作为灵感」，只保留摘录和评论。'
  if (available.length) return '点「＋ 添加设定」新写一条，或从「可查阅」中选用。'
  if (s.world.graph.works.length===1)
    return s.discover ? '先在左侧新建另一部作品，才能在作品间复用设定。' : '点「＋ 添加设定」写下第一条设定。'
  return '要用其他作品的设定？先在左侧打开原作，点设定的「设置查阅范围」，勾选本作并保存。再回到这里，点「可查阅 → 用于本作」。'
}

function collection(s,body) {
  const search=el('input')
  search.type='search'
  search.placeholder='搜索名称、内容、来源作品或时间'
  search.setAttribute('aria-label','搜索设定')
  search.value=s.query
  const list=stack('workList')
  const tabs=stack('workTabs')
  const draw=()=>{
    s.query=search.value
    const q=s.query.trim().toLowerCase()
    const matches=row=>!q || [row.source,row.note,row.original,row.content.title,row.content.text,row.content.when,
      row.content.reveal,scopeSummary(row.content,s.world.graph)].some(v=>v?.toLowerCase().includes(q))
    const active=s.rows.filter(r=>r.active && matches(r))
    const available=s.rows.filter(r=>!r.active && !r.localId && matches(r))
    const ideas=s.rows.filter(r=>r.mode==='inspiration' && matches(r))
    const rows=s.discover==='ideas'?ideas:s.discover?available:active
    tabs.replaceChildren(...[active,available,ideas].map((items,i)=>{
      const tab=[false,true,'ideas'][i]
      const b=button(['本作生效','可查阅','灵感'][i]+' · '+items.length,()=>{s.discover=tab;draw()})
      b.setAttribute('aria-pressed',String(s.discover===tab))
      return b
    }))
    list.replaceChildren(...rows.map(r=>card(s,r)))
    if (!rows.length) list.append(el('p',emptyList(s,q,available)))
    if (!s.discover && available.length) list.append(button('查看其他作品的 '+available.length+' 条可查设定',()=>{s.discover=true;draw()}))
    list.scrollTop=0
    if (s.focus) {
      const target=s.focus.setting&&[...list.children].find(c=>c.dataset.setting===s.focus.setting)
      if (target) {
        target.classList.add('workFocus')
        requestAnimationFrame(()=>target.scrollIntoView({block:'nearest'}))
      }
      s.focus=null
    }
  }
  search.oninput=draw
  body.append(search,tabs,list)
  draw()
}

async function dashboard(s,message='') {
  s.rows=[]
  const nav=stack('workNav',el('small','本世界的作品'))
  const body=stack('workMain')
  for (const w of s.world.graph.works) {
    const item=button(w.name,()=>{
      last.set(s.world.id,w.id)
      Object.assign(s,{work:w,query:'',discover:false})
      dashboard(s)
    })
    item.setAttribute('aria-pressed',String(w.id===s.work.id))
    item.title=w.name
    nav.append(item)
  }
  nav.append(button('＋ 新建作品',()=>create(s)),button('转为独立世界',()=>independence(s.ws),'detachWorld'))
  const head=stack('workHead',el('h3',s.work.name),el('small',s.work.locked?'已定稿 · 版本固定':'创作中'))
  if(!s.node)head.append(button('放置作品面板',()=>s.ws.studio.pin('work',s.work.id)))
  if (!s.work.locked && !s.node) head.append(primary('＋ 添加设定',()=>editSetting(s)))
  body.append(head)
  if (s.node) {
    const use=primary('将「'+s.node.title+'」写入本作',()=>editSetting(s))
    body.append(s.work.locked?el('small','请选择未定稿的作品，或新建作品。'):use)
  }
  const foot=[el('small',message || '面板用于查看作品。要生成可导出的卡片，点设定下方的「添加到画布」。')]
  const lock=button('定稿',()=>decide(s,'lock'))
  lock.disabled=true
  if (!s.work.locked && !s.node) foot.push(lock)
  foot.push(button('返回画布',dismiss))
  page(s,stack('workLayout',nav,body),foot)
  const ticket=s.ticket
  try {
    const rows=await s.ws.rpc('work',{id:s.world.id,revision:s.world.revision,work:{action:'read',work:s.work.id}})
    if (!live(s) || ticket!==s.ticket) return
    s.rows=rows
    if (!s.node) head.append(reviewButton(s,report=>{
      const back=()=>dashboard(s)
      const edit=row=>row.own?editSetting(s,row,true):editLocal(s,row,true)
      page(s,scopeReport(s,report,edit),[button('返回作品',back)],back)
    }))
    lock.disabled=false
    collection(s,body)
  } catch(e) { if (live(s) && ticket===s.ticket) error(e) }
}

export function openWorks(ws,node=null,focus=null) {
  if (!ws.active || ws.session.writing) return
  const world=ws.active, works=world.graph.works
  const work=works.find(w=>w.id===(focus?.work||last.get(world.id))) || works[0]
  const s={ws,world,work,node,focus,box:stack('workPanel'),ticket:0,query:'',discover:false}
  if (focus && work) last.set(world.id,work.id)
  modal('作品设定',[s.box])
  s.owner=dialogSession()
  guardClose(s,()=>leave(s,s.leave))
  if (!work) create(s)
  else dashboard(s)
}

const modeNames={fixed:'已固定',follow:'跟随引用',derivation:'本作演绎',inspiration:'灵感 · 不生效',copy:'独立副本'}
const policies=[
  ['fixed','固定版本','只用这一版，有新版时提醒我。'],
  ['follow','跟随引用','来源保存新版时同步更新。定稿或撤权后固定。'],
  ['derivation','创建演绎','保留原文，另写本作版本。有更新时可对照。'],
  ['inspiration','作为灵感','只存摘录和评论，不成为本作的设定。'],
  ['copy','独立复制','复制到本作，独立改写，不再接收更新。']
]

function reuse(s,row) {
  const box=stack('workEdit',el('h3','如何在'+title(s.work)+'中使用？'),
    versionBlock(row.content,'来自《'+row.source+'》 · '+label(row.version)))
  const choices=stack('reuseOptions')
  const own=field('本作内容',row.content.text,'写出这部作品的不同之处',true)
  const reason=field('演绎理由','','为什么在本作中改变？')
  const quote=field('原文摘录',row.content.text,'保留原文中的一段',true)
  const note=field('灵感评论（选填）','','记下启发你的地方')
  reason.control.maxLength=note.control.maxLength=2000
  const draft=stack('reuseFields',own.row,reason.row)
  const ideas=stack('reuseFields',quote.row,note.row)
  const select=mode=>{
    box.dataset.mode=mode
    for (const b of choices.children) b.setAttribute('aria-pressed',String(b.dataset.mode===mode))
    draft.hidden=mode!=='derivation'
    ideas.hidden=mode!=='inspiration'
    $('formError').textContent=''
    $('buttons').querySelector('.primary').textContent=mode==='inspiration'?'保存灵感':'确认采用'
  }
  for (const [key,name,help] of policies) {
    const b=button('',()=>select(key))
    b.setAttribute('aria-label',name)
    b.dataset.mode=key
    b.append(el('strong',name),el('small',help))
    choices.append(b)
  }
  box.append(choices,draft,ideas)
  const submit=()=>{
    const mode=box.dataset.mode
    const command={action:'reuse',mode,setting:row.setting,version:row.version,confirmed:true}
    if (mode==='derivation') {
      command.content={...row.content,text:own.control.value.trim()}
      command.note=reason.control.value.trim()
      if (!command.note || !command.content.text || command.content.text===row.content.text)
        return error(Error('请改写本作内容，并填写演绎理由。'))
    }
    if (mode==='inspiration') {
      command.content={text:quote.control.value.trim()}
      command.note=note.control.value.trim()
      if (!command.content.text || !row.content.text.includes(command.content.text))
        return error(Error('请保留来源原文中的连续片段。'))
    }
    save(s,command,mode==='inspiration'?'已存入灵感，不影响本作设定。':'已用于'+title(s.work)+' · '+modeNames[mode])
  }
  draft.hidden=ideas.hidden=true
  editor(s,box,'确认采用',submit,()=>dashboard(s))
  select('fixed')
  choices.firstChild.focus({preventScroll:true})
}

function freeze(s,row) {
  const back=()=>dashboard(s)
  const box=stack('workEdit',el('h3','停止跟随并固定当前版本？'),
    versionBlock(row.content,row.source+' · '+label(row.version)),el('p','后续只提示新版，不再自动替换本作内容。'))
  page(s,box,[button('取消',back),primary('确认固定',()=>save(s,{
    action:'freeze',setting:row.setting,version:row.version,confirmed:true
  },'已固定当前版本。'))],back)
}

function localCard(s,row,box,actions) {
  const idea=row.mode==='inspiration'
  if (row.original!==row.content.title) box.append(el('small','原设定 · '+row.original))
  if (row.note) box.append(el('p',(idea?'评论':'演绎理由')+' · '+row.note))
  if (row.baseline) {
    const compare=el('details')
    compare.append(el('summary',row.update?'来源已有'+label(row.latest)+' · 对照三版':'查看引入时的原文'),
      versionBlock(row.baseline,'引入时 · '+label(row.version)))
    if (row.update) compare.append(versionBlock(row.update,'来源新版 · '+label(row.latest)))
    if (row.mode==='copy') box.append(el('small','已独立保存演绎和引入时的原文。'))
    else if (!row.readable) box.append(el('small','来源已停止共享，保留本作演绎和原始版本。'))
    box.append(compare)
  }
  if (s.work.locked) return
  actions.append(button(idea?'编辑评论':'编辑本作内容',()=>editLocal(s,row)),
    button(idea?'移除灵感':'从本作移除',()=>decide(s,'remove',row)))
}

function showConditions(box) {
  const panel=box.querySelector('.scopeEditor')
  panel.open=true
  panel.querySelector('select').focus()
  panel.scrollIntoView({block:'nearest'})
}

function editLocal(s,row,inspect=false) {
  const idea=row.mode==='inspiration'
  const box=stack('workEdit',el('h3',title(s.work)+' · '+modeNames[row.mode]),
    el('small','来源 · '+row.source+' / '+row.original+' / '+label(row.version)+'　仅修改本作。'))
  const name=field('本作名称',row.content.title)
  const text=field('本作内容',row.content.text,'',true)
  const note=field(idea?'灵感评论（选填）':'演绎理由',row.note)
  note.control.maxLength=2000
  if (idea) box.append(versionBlock(row.content,'原文摘录'))
  else box.append(name.row,text.row)
  if (row.mode!=='copy') box.append(note.row)
  const readScope=idea?null:scopeEditor(s,box,row.content.scope,row.setting)
  editor(s,box,'保存本作修改',()=>{
    const content={...row.content,title:name.control.value.trim(),text:text.control.value.trim()}
    if (readScope) content.scope=readScope()
    save(s,{action:idea?'comment':'editLocal',localId:row.localId,version:row.version,setting:row.setting,
      content:idea?undefined:content,note:note.control.value.trim(),mode:row.mode,confirmed:true},'本作修改已保存，来源保持不变。')
  },()=>dashboard(s))
  if (inspect) showConditions(box)
}

function locate(s,id,message) {
  if (!live(s)) return
  $('buttons').inert=false
  dismiss()
  s.ws.workCanvas.locate(id)
  if (message) notice(message,false,true)
}

function canvasCommand(s,row,action,extra={}) {
  const verb=action==='toCanvas'?'已创建并关联画布对象':action==='linkNode'?'已关联已有对象':'已解除关联，保留画布对象'
  save(s,{work:s.work.id,action,setting:row.setting,version:row.version,localId:row.localId,confirmed:true,...extra},verb)
}

function canvasActions(s,row,box,actions) {
  const link=s.work.canvas.find(l=>l.setting===row.setting)
  if (!link) {
    if (s.work.locked) return
    actions.append(primary('添加到画布',()=>attachSetting(s,row)))
    if (s.world.graph.nodes.length) actions.append(button('关联已有对象',()=>attachSetting(s,row,true)))
    return
  }
  const node=s.world.graph.nodes.find(n=>n.id===link.node)
  if (!node) box.append(el('small','关联对象已移除，可从回收站恢复。'))
  else {
    const differs=node.title!==row.content.title || node.body!==row.content.text
    box.append(el('small','画布 · '+node.title+' · '+node.kind+(differs?' · 内容有差异':' · 名称与正文一致'),'canvasSource'))
    actions.append(primary('在画布定位',()=>locate(s,node.id)))
  }
  actions.append(button(node?'对照与关联':'解除关联',()=>compareBinding(s,row,link,node)))
}

function attachSetting(s,row,existing=false) {
  const back=()=>dashboard(s)
  const box=stack('workEdit',el('h3',existing?'关联已有对象':'将设定添加到画布'),
    versionBlock(row.content,title(s.work)+' · '+label(row.version)))
  const select=el('select')
  const field=el('label',existing?'选择已有对象':'新对象类型')
  select.setAttribute('aria-label',field.textContent)
  field.append(select)
  const nodes=s.world.graph.nodes
  if (existing) {
    select.append(new Option('请选择对象',''))
    for (const [i,n] of nodes.entries()) select.append(new Option(
      n.title+' · '+n.kind+' · '+(n.body.slice(0,26)||'无正文')+' · 第 '+(i+1)+' 项',n.id))
  } else {
    for (const kind of new Set(['通用对象',...types.filter(t=>t!=='图片')])) select.append(new Option(typeLabel(kind),kind))
  }
  const matches=nodes.filter(n=>n.title===row.content.title)
  if (!existing && matches.length) box.append(button('已有 '+matches.length+' 个同名对象，改为关联',()=>attachSetting(s,row,true)))
  box.append(field,el('p',existing?'只建立双向入口，已有对象的名称、类型和正文保持原样。':
    '将名称和正文带入当前画布。之后可分别修改，点「对照与关联」核对差异。'))
  const run=()=>{
    if (existing) {
      if (!select.value) return error(Error('请选择一个已有对象。'))
      canvasCommand(s,row,'linkNode',{node:select.value})
    } else canvasCommand(s,row,'toCanvas',{kind:select.value,...s.ws.workCanvas.freeSpot()})
  }
  page(s,box,[button('取消',back),primary(existing?'确认关联':'创建并定位',run)],back)
  select.focus()
}

function compareBinding(s,row,link,node) {
  const back=()=>dashboard(s)
  const box=stack('workEdit',el('h3','作品设定与画布对象'))
  const pair=stack('workPair',versionBlock(row.content,title(s.work)+' · '+label(row.version)))
  if (node) pair.append(versionBlock({title:node.title,text:node.body},'画布 · '+node.kind))
  box.append(pair,el('small','关联时为'+label(link.version)+'。解除关联会保留两边的内容。'))
  const actions=[button('返回',back)]
  if (!s.work.locked) {
    const unlink=()=>canvasCommand(s,row,'unlinkNode',{node:link.node})
    actions.unshift(button('解除关联',()=>page(s,stack('workEdit',el('p','保留设定和对象，只解除两边的关联？')),
      [button('取消',back),button('确认解除',unlink,'danger')],back),'danger'))
    if (node && (node.title!==row.content.title || node.body!==row.content.text)) {
      if (row.own) actions.push(button('用对象修订设定',()=>editSetting(s,row,false,
        {...row.content,title:node.title,text:node.body})))
      actions.push(primary('用设定编辑对象',()=>{
        if (s.ws.active!==s.world) return error(Error('世界已变化，请重新打开。'))
        dismiss()
        s.ws.workCanvas.edit(node)
        $('form').elements.title.value=row.content.title
        $('form').elements.body.value=row.content.text
      }))
    }
  }
  page(s,box,actions,back)
}

function versions(s,row) {
  const history=s.work.settings.find(v=>v.id===row.setting).versions
  const select=el('select')
  select.setAttribute('aria-label','对照版本')
  for (let i=history.length-1;i>0;i--) select.append(new Option(label(i),String(i)))
  const pair=stack('workPair')
  const show=()=>{
    const prior=history[+select.value-1]
    pair.replaceChildren(versionBlock(prior,label(select.value)),versionBlock(row.content,'当前 · '+label(row.version)))
    for (const [i,v] of [prior,row.content].entries())
      if (v.scope) pair.children[i].append(el('small',scopeSummary(v,s.world.graph)))
  }
  select.onchange=show
  show()
  const back=()=>dashboard(s)
  const actions=[button('返回',back)]
  if (!s.work.locked) actions.push(primary('以此版修订',()=>editSetting(s,row,false,history[+select.value-1])))
  page(s,stack('workEdit',el('h3','版本记录 · '+row.content.title),select,pair,
    el('small','旧版本会保留，确认保存时才生成新版。')),actions,back)
}

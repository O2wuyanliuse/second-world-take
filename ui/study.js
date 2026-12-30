// The catalogue, table, annotations and floating cards all read the active world.
import { $,el,button,modal,dismiss,notice,dialogTask,typeLabel,guardDraft,guardExit } from './ui.js'
import { previewImage } from './images.js'
import { textDetails } from './nodeEditor.js'
import { citationButton } from './evidence.js'
import { branchOf,lastVersion } from './branches.js'
import { eventYear,during } from './timeModel.js'

const collection=(label,items)=>{
  const group=el('details','','studySection')
  group.open=true
  group.append(el('summary',label+' · '+items.length),...items)
  return group
}
const label=(name,control)=>{
  const item=el('label',name)
  control.setAttribute('aria-label',name)
  item.append(control)
  return item
}
const custom=n=>Object.keys(n.details||{}).filter(k=>k.startsWith('自定·')).map(k=>k.slice(3))

export function archiveCard(a,n,panel){
  const g=a.current().graph,body=el('div','','studyCard'),year=a.time.year()
  const nav=el('div','','optRow')
  nav.append(button('‹ 创作台',a.homePanel),button('放在画布',()=>a.pin('card',n.id),'primary'))
  panel.append(nav,body)
  const titles=new Map(g.nodes.map(x=>[x.id,x.title]))
  const header=el('div','','studyCover')
  if(n.images?.length)header.append(previewImage(n.images[0],n.title,true))
  header.append(el('small',n.kind+' · '+(year==null?'全部年份':year+' 年')),el('h2',n.title))
  body.append(header)
  const tools=el('div','','optRow')
  tools.append(button('编辑',()=>a.editNode(n)),button('定位',()=>{a.close();a.locate(n.id)}),
    button('扩展字段',()=>editFields(a,n)),button('只看相关',()=>{a.locate(n.id);a.focus(n.id)}),
    button('地图',()=>a.time.map(n.id)),button('对照',()=>compare(a,n)))
  const ev=citationButton(n)
  if(ev)tools.append(ev)
  body.append(tools,...textDetails(n))
  if(n.images?.length>1){
    const gallery=el('div','','studyGallery')
    for(const hash of n.images.slice(1))gallery.append(previewImage(hash,n.title,true))
    body.append(gallery)
  }
  const refs=g.studio.mentions.filter(m=>m.from===n.id||m.to===n.id).map(m=>{
    const id=m.from===n.id?m.to:m.from
    return button((m.from===n.id?'引用 · ':'被引用 · ')+(titles.get(id)||'来源已移除'),()=>a.card(id))
  })
  if(refs.length)body.append(collection('文字关联',refs))
  const links=g.links.filter(l=>(l.from===n.id||l.to===n.id)&&during(l.period,year)).map(l=>
    button(titles.get(l.from)+' → '+l.label+' → '+titles.get(l.to),()=>a.card(l.from===n.id?l.to:l.from)))
  if(links.length)body.append(collection('关联对象',links))
  const claims=g.claims.filter(c=>c.node===n.id||c.sharedWith.includes(n.id)).map(c=>{
    const line=el('section')
    line.append(el('small',c.layer.kind+' · '+c.evidence.length+' 处证据 · '+(c.layer.reveal?'第 '+c.layer.reveal+' 章':'呈现待定')),el('p',c.text))
    return line
  })
  if(claims.length)body.append(collection('说法与呈现',claims))
  const record=branchOf(g,n.id)
  if(record){
    body.append(el('b','推演 · '+lastVersion(record).status),collection('修订记录',record.branch.versions.map(v=>
      el('p',v.action+' · '+v.content.title+'　'+v.content.body))))
  }
  if(n.kind==='事件')body.append(button('从这里建年代',()=>a.time.era([n.id])))
  for(const work of g.works)if(work.canvas.some(x=>x.node===n.id))
    body.append(button('作品设定 · '+work.name,()=>a.work(work.id,work.canvas.find(x=>x.node===n.id).setting)))
}

function compare(a,n){
  const box=el('div','','compareFiles'),pick=el('select'),pair=el('div','','optPair')
  const others=a.current().graph.nodes.filter(v=>v.id!==n.id)
  if(!others.length)return notice('先添加另一个对象即可对照。')
  for(const [i,v] of others.entries())pick.add(new Option(v.title+' · '+v.kind+' #'+(i+1),v.id))
  function update(){
    const other=others.find(v=>v.id===pick.value)
    pair.replaceChildren(...[n,other].map(v=>{
      const card=el('section','','studyCard')
      card.append(el('h2',v.title),el('small',v.kind),...textDetails(v))
      return card
    }))
  }
  pick.onchange=update;update()
  box.append(label('对照对象',pick),pair)
  modal('并排对照',[box],[button('返回档案',dismiss),button('放置对照对象',()=>a.pin('card',pick.value),'primary')])
}

export function editFields(a,n){
  const w=a.current(),box=el('section','','studioPrefs'),list=el('div','','optPair')
  const inputs=new Map()
  function add(key){
    const k=key.trim()
    if(!k||k.length>30||inputs.has(k))return $('formError').textContent='请输入不同的字段名，最多 30 字。'
    const field=el('input')
    field.maxLength=12000;field.value=n.details['自定·'+k]||''
    inputs.set(k,field)
    list.append(label(k,field))
    $('formError').textContent=''
  }
  for(const key of new Set([...custom(n),...w.graph.studio.template]))add(key)
  const name=el('input'),row=el('div','','optRow')
  name.placeholder='例如，家徽或禁忌';name.maxLength=30
  row.append(label('新增字段名称',name),button('添加字段',()=>{add(name.value);name.value=''}))
  const apply=el('input'),check=el('label','','optCheck')
  apply.type='checkbox';check.append(apply,'将以上字段名设为本世界模板，替换原模板。只复用名称。')
  box.append(el('p','清空内容即可移除当前对象的对应字段。'),row,list,check)
  const save=button('保存字段',null,'primary');save.type='submit'
  const actions=[button('取消',dismiss),save]
  modal('扩展字段 · '+n.title,[box],actions,async()=>{
    if(a.current()!==w)throw Error('世界已变化。')
    if(name.value.trim())throw Error('请先添加或清空新字段名称。')
    if(apply.checked&&inputs.size>32)throw Error('模板最多 32 项。')
    return a.commit(g=>{
      const node=g.nodes.find(x=>x.id===n.id)
      for(const [k,i] of inputs){
        if(i.value.trim())node.details['自定·'+k]=i.value
        else delete node.details['自定·'+k]
      }
      if(apply.checked)g.studio.template=[...inputs.keys()]
    })
  },guardDraft(box,'扩展字段',actions))
}

export function mentions(w,id){
  const area=$('form').elements.body,box=el('div','','inlineMention'),list=el('div','','optRow')
  const refs=new Map(w.graph.studio.mentions.filter(m=>m.from===id).map(m=>[m.to,m]))
  const targets=w.graph.nodes.filter(n=>n.id!==id)
  const saved=el('input')
  saved.type='hidden';saved.name='mentions';box.append(saved)
  const chips=el('div','','optRow')
  function draw(){
    chips.replaceChildren(...[...refs.keys()].map(k=>{
      const n=targets.find(n=>n.id===k)
      return button('@'+(n?.title||'已移除')+' ×',()=>{refs.delete(k);draw()})
    }))
    box.hidden=!chips.childElementCount&&!list.childElementCount
    saved.value=JSON.stringify([...refs.keys()])
  }
  function suggest(){
    list.replaceChildren()
    const end=area.selectionStart,raw=area.value.slice(0,end)
    const match=/([@＠])([^\s@＠]{0,30})$/.exec(raw)
    const slash=/(?:^|\n)\/$/.test(raw)
    function insert(text,size){
      area.setRangeText(text,end-size,end,'end')
      area.focus();list.replaceChildren();draw()
    }
    if(match)for(const n of targets.filter(n=>n.title.includes(match[2])).slice(0,8))
      list.append(button(n.title+' · '+n.kind+' · '+n.id.slice(0,4),()=>{
        refs.set(n.id,{from:id,to:n.id});insert('@'+n.title+' ',match[0].length)
      }))
    if(slash)for(const title of ['说法','引文','待定问题'])list.append(button(title,()=>insert('〔'+title+'〕 ',1)))
    draw()
  }
  box.append(list,chips)
  area.closest('label').after(box)
  area.addEventListener('input',e=>{if(!e.isComposing)suggest()})
  area.addEventListener('compositionend',suggest)
  area.placeholder+='　@ 引用对象，行首 / 插入标记'
  draw()
  return g=>{
    g.studio.mentions=[...g.studio.mentions.filter(m=>m.from!==id),...refs.values()]
  }
}

function tableResults(nodes,edits,query,column,pending) {
  const q=query.trim().toLowerCase()
  const visible=[]
  let hidden=0
  for(const n of nodes){
    const entry=edits.get(n.id)||n
    if(pending&&!edits.has(n.id))continue
    const values=[entry.title,entry.body,typeLabel(entry.kind),entry.details[column],n.title,n.body,n.details[column]]
    if(!q||values.some(v=>v?.toLowerCase().includes(q)))visible.push(entry)
    else if(edits.has(n.id))hidden++
  }
  return {visible,hidden}
}

function renderTableRows(list,found,expanded,focusId,makeRow){
  const groups=Map.groupBy(found,n=>typeLabel(n.kind))
  for(const [kind,items] of groups){
    const group=collection(kind,[])
    group.firstChild.textContent=kind+' · '+items.length
    const target=items.findIndex(n=>n.id===focusId)
    group.open=target>=0||expanded
    let offset=0
    const more=button('再显示 50 项',()=>fill())
    function fill(){
      more.remove()
      for(const n of items.slice(offset,offset+50)){
        const fields=makeRow(n)
        group.append(fields)
        if(n.id===focusId)requestAnimationFrame(()=>fields.querySelector('input').focus())
      }
      offset+=50
      if(offset<items.length)group.append(more)
    }
    if(group.open)do { fill() } while(offset<=target)
    group.ontoggle=()=>{if(!offset&&group.open)fill()}
    list.append(group)
  }
}

export function register(a){
  const w=a.current(),box=el('section','','register'),list=el('div','','regList')
  const search=el('input'),stats=el('small'),edits=new Map(),keys=w.graph.studio.template
  const originals=new Map(w.graph.nodes.map(n=>[n.id,n]))
  search.type='search';search.placeholder='筛选名称、正文、类型';search.setAttribute('aria-label','筛选对象表')
  const col=el('select');col.setAttribute('aria-label','编辑列')
  col.add(new Option('正文','body'))
  for(const k of keys)col.add(new Option(k,'自定·'+k))
  const row=el('div','','optRow')
  let pending=false,hidden=0
  const review=button('查看修改',()=>{
    pending=!pending
    search.value=''
    draw()
  })
  row.append(search,col,stats,review)
  box.append(row,list)
  const save=button('保存表格',async()=>{
    if(!edits.size||save.disabled)return
    const invalid=[...edits.values()].find(n=>!n.title.trim())
    if(invalid){
      search.value=''
      pending=true
      draw(invalid.id)
      const original=originals.get(invalid.id)
      $('formError').textContent='请补全「'+original.title+'」的名称。原内容仍在，尚未保存。'
      return
    }
    const note=hidden?'其中 '+hidden+' 张被筛选隐藏。':''
    if(!confirm('本次修改 '+edits.size+' 张卡片。'+note+'所有列的修改会一起保存，可一次撤销。确认写入？'))return
    save.disabled=box.inert=true
    await dialogTask(async()=>{
      if(w!==a.current())throw Error('世界已变化，请重新打开。')
      return a.commit(g=>{
        for(const node of g.nodes){
          const entry=edits.get(node.id)
          if(!entry)continue
          if(!entry.title.trim())throw Error('请补全名称。')
          node.title=entry.title.trim();node.body=entry.body;node.details=entry.details
        }
      })
    },()=>{dismiss();notice('已保存 '+edits.size+' 个对象。')})
    save.disabled=box.inert=false
  },'primary')
  const status=()=>{
    stats.textContent=edits.size+' 张待保存'+(hidden?'，筛选隐藏 '+hidden+' 张':'')
    review.hidden=!pending&&!edits.size
    review.textContent=pending?'显示全部':'查看修改'
    save.disabled=!edits.size
  }
  function change(n,k,value){
    $('formError').textContent=''
    const entry=edits.get(n.id)||structuredClone(n)
    if(k==='title'||k==='body')entry[k]=value
    else if(value)entry.details[k]=value
    else delete entry.details[k]
    if(JSON.stringify(entry)===JSON.stringify(n))edits.delete(n.id)
    else edits.set(n.id,entry)
    status()
  }
  function draw(focusId){
    list.replaceChildren()
    const result=tableResults(w.graph.nodes,edits,search.value,col.value,pending)
    const found=result.visible
    hidden=result.hidden
    status()
    renderTableRows(list,found,found.length<80||!!search.value||pending,focusId,n=>{
      const original=originals.get(n.id)
      return registerRow(edits.get(n.id)||original,col.value,(key,value)=>change(original,key,value),()=>save.click())
    })
    if(!found.length)list.append(el('p',pending?'没有匹配的修改。点「显示全部」回到所有卡片。':'没有匹配的卡片。'))
  }
  col.onchange=search.oninput=()=>draw()
  draw()
  const cancel=button('取消',dismiss)
  const leave=()=>!box.inert && (!edits.size||confirm('放弃表格中未提交的修改？'))
  const pin=button('放在画布',()=>edits.size?notice('请先保存表格。'):a.pin('register'))
  modal('树形表格',[box],[pin,cancel,save],null,guardExit(leave,[cancel]))
}

function registerRow(n,key,update,save){
  const line=el('div','','registerRow')
  for(const prop of ['title',key]){
    const input=el(prop==='title'?'input':'textarea')
    const old=prop==='title'?n.title:prop==='body'?n.body:n.details[prop]||''
    input.value=old;input.maxLength=prop==='title'?100:12000
    input.setAttribute('aria-label',n.title+' · '+(prop==='title'?'名称':prop==='body'?'正文':key.slice(3)))
    let before=old
    input.onfocus=()=>{before=input.value}
    input.oninput=()=>update(prop,input.value)
    input.onkeydown=e=>{
      if(e.isComposing||e.keyCode===229)return
      if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();save()}
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();input.value=before;update(prop,before);input.blur()}
    }
    line.append(input)
  }
  return line
}

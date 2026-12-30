// Untrusted replies contain per-round aliases only, never database or filesystem commands.
import {parseYear} from './timeModel.js'
import {uid} from './ui.js'

function object(value,keys) {
  if (!value || Array.isArray(value) || typeof value!=='object' ||
      Object.keys(value).some(key=>!keys.includes(key))) throw Error('回复含未支持的字段。请只返回约定的修改清单。')
}
function text(value,max,what) {
  if(typeof value!=='string'||!value.trim()||value.trim().length>max||!value.isWellFormed()||value.includes('\0'))
    throw Error(what+'需要 1 到 '+max+' 个有效字符。')
  return value.trim()
}
function rows(list,max,name) {
  if(list==null)return []
  if(!Array.isArray(list)||list.length>max)throw Error(name+'每批最多 '+max+' 项。')
  return list
}
function decode(raw,ticket) {
  if(typeof raw!=='string'||raw.length>262144)throw Error('回复过长，请分批处理。')
  const value=raw.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,'')
  let parsed
  try { parsed=JSON.parse(value) } catch { throw Error('没有读到完整的 JSON 清单。可重新粘贴，不会修改画布。') }
  object(parsed,['ticket','cards','revise','append','links','images'])
  if(!ticket||parsed.ticket!==ticket)throw Error('这不是本轮回复，请核对本次任务编号。')
  return parsed
}

function newCard(card,names) {
  object(card,['id','kind','title','body','year'])
  if(typeof card.id!=='string'||!/^C[1-9]\d{0,2}$/.test(card.id)||names.has(card.id))
    throw Error('新卡片请使用不重复的 C1、C2 等编号。')
  if(!['人物','地点','组织','设定','事件','灵感','问题'].includes(card.kind))throw Error('新卡片的类型不在允许范围内。')
  const title=text(card.title,100,'卡片名称')
  const body=card.body==null||card.body===''?'':text(card.body,12000,'卡片正文')
  const node={title,kind:card.kind,body,details:{},images:[]}
  let when=''
  if(card.year!=null){
    if(card.kind!=='事件'||!Number.isInteger(card.year))throw Error('年份只能用于事件卡，且须为整数。')
    when=node.details.when='世界历 '+parseYear(card.year)+' 年'
  }
  names.set(card.id,title)
  return {type:'new',id:card.id,node,label:card.id+' · 新建'+card.kind+'「'+title+'」'+when,body}
}

function revisions(items,allowed) {
  const used=new Set()
  return rows(items,12,'调整卡片').map(r=>{
    object(r,['target','title','year'])
    const target=r.target
    const old=typeof target==='string'&&/^N[1-9]\d*$/.test(target)&&allowed[Number(target.slice(1))-1]
    if(!old||used.has(target))throw Error('调整卡片需要本轮授权的编号，每张卡只能列一次。')
    used.add(target)
    const edits=[]
    let title,when
    if('title' in r){
      title=text(r.title,100,'卡片名称')
      if(title!==old.title)edits.push('改名为「'+title+'」')
    }
    if('year' in r){
      if(old.kind!=='事件'||!Number.isInteger(r.year))throw Error('只有已有事件可调整为整数年份。')
      when='世界历 '+parseYear(r.year)+' 年'
      if(when!==old.details?.when)edits.push('时间从「'+(old.details?.when||'未设定')+'」改为「'+when+'」')
    }
    if(!edits.length)throw Error('调整卡片需要新的卡名或事件年份。')
    return {type:'revise',target,title,when,label:target+' · 「'+old.title+'」'+edits.join('，')}
  })
}

export function suggestions(raw,ticket,allowed,sync=false) {
  const data=decode(raw,ticket)
  const names=new Map(allowed.map((n,i)=>['N'+(i+1),n.title]))
  const known=id=>{
    if(!names.has(id))throw Error('目标不在本轮授权或新建清单中，请核对卡片编号。')
    return id+' · '+names.get(id)
  }
  const result=rows(data.cards,20,'新卡片').map(c=>newCard(c,names))
  if('revise' in data){
    if(!sync)throw Error('调整已有卡片需要使用对话同步。')
    result.push(...revisions(data.revise,allowed))
  }
  for(const a of rows(data.append,20,'追加正文')){
    object(a,['target','text'])
    if(!/^N[1-9]\d*$/.test(a.target))throw Error('追加正文需要已有卡片编号。')
    result.push({type:'append',target:a.target,label:'追加正文 · '+known(a.target),body:text(a.text,12000,'追加文字')})
  }
  for(const l of rows(data.links,40,'建立关系')){
    object(l,['from','to','label'])
    if(l.from===l.to)throw Error('关系需要两张不同卡片。')
    const verb=text(l.label,100,'关系名称')
    result.push({type:'link',from:l.from,to:l.to,verb,label:'连线 · '+known(l.from)+' → '+verb+' → '+known(l.to)})
  }
  for(const a of rows(data.images,12,'图片')){
    object(a,['target','file'])
    const file=text(a.file,110,'图片名')
    if(!/^[\p{L}\p{N}_-][\p{L}\p{N}_. -]{0,103}\.(png|jpg|jpeg|webp)$/iu.test(file)||
       /^(con|aux|nul|prn|com[0-9]|lpt[0-9]) *\./i.test(file))throw Error('图片只接受单个文件名，不能包含路径。')
    result.push({type:'image',target:a.target,file,label:'添加图片 · '+known(a.target)+' ← '+file})
  }
  if(!result.length)throw Error('没有可应用的修改。原画布保持不变。')
  const keys={new:'cards',revise:'revise',append:'append',link:'links',image:'images'}
  const offsets={}
  for(const row of result){
    const key=keys[row.type]
    const pos=offsets[key]??0
    row.ref=key+'['+pos+']'
    offsets[key]=pos+1
  }
  return result
}

export function writeSuggestions(api,graph,allowed,rows,uploads) {
  const ids=new Map(allowed.map((n,i)=>['N'+(i+1),n.id]))
  const nodes=new Map(graph.nodes.map(n=>[n.id,n]))
  const resolve=key=>{
    const n=nodes.get(ids.get(key))
    if(!n)throw Error('请同时勾选 '+key+'，或取消依赖它的连线和图片。')
    return n
  }
  const reserved=[],added=[]
  for(const item of rows.filter(x=>x.type==='new')){
    const n={...item.node,id:uid(),images:[]}
    ids.set(item.id,n.id)
    nodes.set(n.id,n)
    added.push(n)
  }
  for(const item of rows){
    if(item.type==='revise'){
      const node=resolve(item.target)
      if(item.title)node.title=item.title
      if(item.when)node.details.when=item.when
    }
    if(item.type==='append'){
      const n=resolve(item.target)
      n.body=[n.body,item.body].filter(Boolean).join('\n')
      if(n.body.length>12000)throw Error('「'+n.title+'」追加后超出正文长度，请缩短。')
    }
    if(item.type==='link'){
      const from=resolve(item.from).id,to=resolve(item.to).id,label=item.verb
      if(graph.links.some(l=>l.from===from&&l.to===to&&l.label===label))
        throw Error('关系「'+label+'」已存在，请取消重复的连线。')
      graph.links.push({id:uid(),from,to,label})
    }
    if(item.type==='image'){
      const hash=uploads.get(item.file)?.asset.hash,n=resolve(item.target)
      if(!hash)throw Error('请先补选图片「'+item.file+'」。')
      if(n.images.includes(hash))throw Error('这张图片已在「'+n.title+'」，请取消重复项。')
      n.images.push(hash)
    }
  }
  for(const n of added){
    const point=api.freeSpot(null,reserved,n,true)
    reserved.push({...point,...api.sizeOf(n)})
    api.addNode(graph,n,point)
  }
}

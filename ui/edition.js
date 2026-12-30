// A reader edition starts empty. Only explicitly selected, visible text may reach the export.
import { $,el,button,modal,dismiss,notice,dialogTask } from './ui.js'
import { key } from './worldSession.js'

const line=text=>String(text).replace(/[\r\n\t]/g,' ').trim()
const plain=text=>line(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replace(/[\\`*_[\]()~|#]/g,'\\$&')

export function readerEdition(a,back){
  const w=a.current(),g=w.graph
  const box=el('section','','edition'),tools=el('div','','optRow'),layout=el('div','','editionLayout')
  const chapter=el('input'),theme=el('select'),search=el('input'),title=el('input')
  title.placeholder='读者版标题';title.value='世界见闻';title.maxLength=80
  chapter.type='number';chapter.min=1;chapter.max=999999;chapter.placeholder='截至章次'
  search.type='search';search.placeholder='查找要收入的卡片'
  for(const [i,t] of [[title,'读者版标题'],[chapter,'截至章次'],[search,'筛选读者卡片'],[theme,'阅读主题']])i.setAttribute('aria-label',t)
  for(const [value,label] of [['paper','暖纸'],['night','夜读'],['mist','薄雾']])theme.add(new Option(label,value))
  tools.append(title,chapter,theme)
  const list=el('div','','editionList'),left=el('div','','editionPick'),preview=el('article','','readerPage')
  const verify=el('input'),choice=el('label','','optCheck')
  verify.type='checkbox';choice.append(verify,'已核对全文')
  const selected=new Map()
  const fmt=el('select')
  fmt.setAttribute('aria-label','阅读文件格式')
  fmt.add(new Option('离线网页','readerPage'))
  fmt.add(new Option('Markdown','share'))
  const save=button('导出读者稿',async()=>{
    if(!verify.checked||!selected.size||w!==a.current()||save.disabled)return
    save.disabled=box.inert=verify.disabled=true
    const content=fmt.value==='share'?preview.dataset.markdown:preview.dataset.book
    await dialogTask(()=>a.rpc(fmt.value,{...key(w),content}),()=>{
      dismiss();notice('已保存读者稿。')
    })
    save.disabled=box.inert=verify.disabled=false
  },'primary')
  function render(){
    preview.dataset.theme=theme.value
    verify.checked=false;save.disabled=true
    const chapters=[],parts=['# '+plain(title.value||'世界见闻')]
    preview.replaceChildren(el('h2',title.value||'世界见闻'))
    if(!selected.size)preview.append(el('p','在左侧勾选要带给读者的内容。未勾选的条目不会导出。'))
    for(const [id,c] of selected){
      let text=c.text
      for(const ref of g.studio.mentions){
        if(ref.from!==id||selected.has(ref.to))continue
        const target=g.nodes.find(n=>n.id===ref.to)||g.bin.nodes.find(n=>n.id===ref.to)
        if(target)text=text.replaceAll('@'+target.title,'〔未选引用〕')
      }
      chapters.push({name:c.name,text})
      preview.append(el('h3',c.name),el('p',text),button('移出',()=>{selected.delete(id);refresh()}))
      parts.push('## '+plain(c.name),...text.split(/\r?\n/).map(v=>'> '+plain(v)))
    }
    preview.dataset.book=JSON.stringify({title:title.value||'世界见闻',theme:theme.value,chapters})
    preview.dataset.markdown=parts.join('\n\n')+'\n'
  }
  function refresh(){
    list.replaceChildren()
    const max=chapter.valueAsNumber
    const items=chapter.value?g.claims.filter(c=>c.layer.reveal>0&&c.layer.reveal<=max).map(c=>({
      name:'第 '+c.layer.reveal+' 章 · '+c.layer.kind,id:c.id,text:c.text})):
      g.nodes.map(n=>({id:n.id,name:n.title,text:n.body}))
    for(const c of items.filter(c=>(c.name+c.text).includes(search.value.trim()))){
      const item=el('label','','optCheck'),input=el('input')
      input.type='checkbox';input.checked=selected.has(c.id)
      input.onchange=()=>{if(input.checked)selected.set(c.id,c);else selected.delete(c.id);render()}
      item.append(input,el('span',c.name+(chapter.value?'　'+c.text.slice(0,35):'')))
      list.append(item)
    }
    if(!list.childElementCount)list.append(el('p','当前范围内没有条目。'))
    render()
  }
  left.append(search,list);layout.append(left,preview)
  box.append(tools,el('small','留空可选卡片正文，填写章次后只列已揭示的说法。改章次会清空选择。正文可能提到未勾选的人名，请核对剧透和隐私。'),layout)
  chapter.oninput=()=>{selected.clear();refresh()}
  verify.onchange=()=>{save.disabled=!verify.checked||!selected.size}
  search.oninput=refresh;title.oninput=theme.onchange=render
  refresh()
  fmt.onchange=render
  modal('读者版预览',[box],[fmt,choice,button(back?'返回导出':'返回',back||dismiss),save])
}

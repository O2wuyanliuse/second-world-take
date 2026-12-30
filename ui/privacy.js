// Only selection labels and internal edges may enter the review sheet. Never serialize records.
import { el,button,modal,dismiss,notice,dialogTask } from './ui.js'
import { key } from './worldSession.js'

function label(text) {
  const value=String(text).normalize('NFKC').replace(/[\p{C}\s]+/gu,' ').trim()
  if (/[/\\:@=]|(?:api[ _-]?key|bearer|token|secret|password|密钥|密码|口令|sk-|[a-z0-9_-]{24,})/i.test(value))
    return '〔已隐藏〕'
  return value.replace(/[^\p{L}\p{N} ，。！？·、（）-]/gu,' ')
}

export function sharingText(area,named) {
  if (!area.nodes.length) throw Error('请先在画布选中要分享的对象。')
  const ids=new Map(area.nodes.map((n,i)=>[n.id,'N'+(i+1)]))
  const lines=['# 画布选段','']
  for (const n of area.nodes) lines.push('- '+ids.get(n.id)+(named?'　'+label(n.title):''))
  if (area.links.length) lines.push('','## 关系','')
  for (const r of area.links) {
    if (!ids.has(r.from) || !ids.has(r.to)) throw Error('请重新选择关系的两个端点。')
    lines.push('- '+ids.get(r.from)+' → '+ids.get(r.to)+(named?'　'+label(r.label):''))
  }
  return lines.join('\n')+'\n'
}

function confirmation(text) {
  const line=el('label'), input=el('input')
  input.type='checkbox'
  line.append(input,text)
  return {line,input}
}

export function share(world,rpc,area,back) {
  const box=el('div','','mdBox')
  const names=confirmation('附上名称和关系文字（请自行检查隐私）')
  const accept=confirmation('已核对以下全文，允许保存')
  const preview=el('pre')
  preview.tabIndex=0
  const save=button('保存分享稿',null,'primary')
  function update() {
    preview.textContent=sharingText(area,names.input.checked)
    preview.scrollTop=0
    accept.input.checked=false
    save.disabled=true
  }
  names.input.onchange=update
  accept.input.onchange=()=>{save.disabled=!accept.input.checked}
  save.onclick=async()=>{
    if (save.disabled || !accept.input.checked) return
    save.disabled=names.input.disabled=accept.input.disabled=true
    await dialogTask(()=>rpc('share',{...key(world),content:preview.textContent}),saved=>{
      if (!saved) return
      dismiss()
      notice('已保存分享稿，未向外发送。')
    })
    save.disabled=names.input.disabled=accept.input.disabled=false
  }
  box.append(el('p','只保存选中卡片的编号和彼此的连线，不附正文、原稿或图片。编组会列出成员。如果勾选名称，请核对下面的全部文字。'),
    names.line,accept.line,preview)
  update()
  modal('分享选中内容',[box],[button(back ? '返回导出' : '返回画布',back || dismiss),save])
}

export function diagnostics(rpc) {
  const box=el('div','','mdBox')
  const stage=el('select')
  stage.setAttribute('aria-label','遇到问题的步骤')
  for (const name of ['环境检查','打开','编辑','导入','备份','导出','地图','助手']) stage.add(new Option(name,name))
  const preview=el('pre')
  const save=button('保存诊断 JSON',null,'primary')
  stage.onchange=async()=>{
    const seq=stage.value
    save.disabled=true
    preview.textContent=''
    await dialogTask(()=>rpc('diagnostics',{seq}),text=>{
      if (stage.value!==seq) return
      preview.textContent=text
      save.disabled=false
    })
  }
  save.onclick=async()=>{
    if (save.disabled) return
    stage.disabled=save.disabled=true
    await dialogTask(()=>rpc('saveDiagnostics',{seq:stage.value,content:preview.textContent}),()=>{
      dismiss()
      notice('诊断文件已保存到本机。')
    })
    stage.disabled=save.disabled=false
  }
  box.append(el('p','请选择遇到问题的步骤。下方是完整文件内容。不会收集原始日志、路径、画布、对话或账号，也不会自动上传。'),stage,preview)
  modal('本机诊断',[box],[button('取消',dismiss),save])
  stage.onchange()
}

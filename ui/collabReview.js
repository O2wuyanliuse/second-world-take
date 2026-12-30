// Review individual changes before a single undoable write. Only explicitly referenced images are read.
import {$,el,button,dismiss,notice,dialogError} from './ui.js'
import {readImage} from './images.js'
import {suggestions,writeSuggestions} from './agentPlan.js'

async function loadImage(s,row,file) {
  if(!file){
    const data=await s.transfer('image',{file:row.file})
    file=new File([Uint8Array.from(atob(data),ch=>ch.charCodeAt(0))],row.file)
  }
  const image=await readImage(file)
  return image
}

function checkSize(assets){
  if(assets.reduce((sum,a)=>sum+a.asset.content.length+a.thumb.length,0)>46000000)
    throw Error('图片总量过大，请分批选择。')
}

export async function collectAttachments(rows,transfer,active){
  const uploads=new Map(),assets=[]
  for(const row of rows){
    if(!row.file||uploads.has(row.file))continue
    if(!active())throw Error('同步状态已变化。')
    const data=await loadImage({transfer},row)
    assets.push(data)
    checkSize(assets)
    uploads.set(row.file,data)
  }
  return {uploads,assets}
}

function attachment(s,box,row,uploads,render){
  const preview=el('img')
  preview.hidden=true
  preview.alt='待导入图片 · '+row.file
  const pick=el('input')
  pick.type='file'
  pick.accept='.png,.jpg,.jpeg,.webp'
  pick.hidden=true
  const status=el('small','等待图片')
  let seq=0
  async function resolve(file){
    const ticket=++seq
    status.textContent='正在读取…'
    uploads.delete(row.file)
    preview.hidden=true
    render()
    try {
      const data=await loadImage(s,row,file)
      if(!s.live()||ticket!==seq||!box.isConnected)return
      uploads.set(row.file,data)
      status.textContent=(file?.name||row.file)+' · 原图随卡保存'
      preview.src=data.thumb
      preview.hidden=false
    } catch {status.textContent='暂未找到可读的图片，请补选或取消该项。'}
    render()
  }
  pick.onchange=()=>{if(pick.files.length)resolve(pick.files[0])}
  box.append(status,pick,button('选择图片',()=>pick.click()),preview)
  if(s.mode==='folder'||s.mode==='sync'){
    box.append(button('重新读取',()=>resolve()))
    return ()=>resolve()
  }
}

export function reviewPlan(s,raw){
  const rows=suggestions(raw,s.plan.ticket,s.allowed,s.mode==='sync')
  const uploads=new Map(),selected=new Set(),pending=[],files=new Set()
  const list=el('div','','collabList')
  const summary=el('small')
  summary.setAttribute('role','status')
  const save=button('应用所选修改',null,'primary')
  const selectedRows=()=>rows.filter(r=>selected.has(r))
  function render(){
    const missing=selectedRows().filter(r=>r.file&&!uploads.has(r.file))
    summary.textContent='已选 '+selected.size+' / '+rows.length+' 项'+(missing.length?' · '+missing.length+' 张图片待补选':'')
    save.disabled=!selected.size||!!missing.length
  }
  const checks=[]
  const all=button('全部勾选',()=>{
    const on=selected.size!==rows.length
    for(const [i,row] of rows.entries()){
      checks[i].checked=on
      if(on)selected.add(row)
      else selected.delete(row)
    }
    all.textContent=on?'清空勾选':'全部勾选'
    render()
  })
  for(const row of rows){
    const item=el('section'),check=el('input'),label=el('label','','setupCheck')
    check.type='checkbox'
    checks.push(check)
    check.onchange=()=>{
      check.checked?selected.add(row):selected.delete(row)
      all.textContent=selected.size===rows.length?'清空勾选':'全部勾选'
      $('formError').textContent=''
      render()
    }
    label.append(check,el('b',row.label))
    item.append(label)
    if(row.body)item.append(el('p',row.body))
    if(row.file&&!files.has(row.file)){
      files.add(row.file)
      pending.push(attachment(s,item,row,uploads,render))
    }
    list.append(item)
  }
  save.onclick=async()=>{
    if(!s.live()||save.disabled)return
    save.disabled=true
    s.box.inert=true
    try{
      const chosen=selectedRows()
      const assets=[...new Set(chosen.filter(r=>r.file).map(r=>uploads.get(r.file)))]
      checkSize(assets)
      if(s.apply)return await s.apply(chosen,uploads,assets,rows.length)
      const ok=await s.api.session.commit(g=>writeSuggestions(s.api,g,s.allowed,chosen,uploads),'change',{},{uploads:assets})
      if(!ok)return
      dismiss()
      if(chosen.some(r=>r.type==='new'))s.api.fit()
      notice('已应用 '+chosen.length+' 项。可点「撤销」整批撤回。',false,true)
    }catch(e){dialogError(s.owner,e)}
    finally{if(s.live()){s.box.inert=false;render()}}
  }
  s.show('核对助手的修改',[el('small','只写入勾选项。事件会进入时间轴，追加保留原文，图片按目标卡片归位。可整批撤销。'),list],
    [summary,all,button(s.apply?'拒绝此轮':'返回回复',s.restore),save])
  render()
  for(const start of pending)if(start)start()
}

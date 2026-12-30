// Only explicitly approved prompts leave the editor. Responses are inert data until
// checked against the original revision and accepted through a single graph command.
import { $,el,button,modal,dismiss,dialogSession,notice } from './ui.js'
import { modelPicker,selectedModel,resources,routeText } from './agentModels.js'
import { assistantNotice } from './setupView.js'
import { action,field,row } from './mapView.js'
import { validateDraft,applySelection } from './mapGeometry.js'

const tasks=[['terrain','地形分析'],['city','生成城市'],['vector','文字生成地图'],['scenario','气候与贸易推演'],['image','生成图片底图']]
const key=s=>'swt.geo.'+s.world.id+'.'+s.map.id
const guard=s=>{
  if(s.api.current()!==s.world||s.closed) throw Error('已切换世界，请回到原地图。')
  if(s.changed()||s.edit) throw Error('请先保存地图，再打开这一版。')
}
const request=(s,action,data={})=>s.api.rpc('geography',{id:s.world.id,revision:s.world.revision,
  geo:{map:s.map.id,action,...data}})
const remember=(s,raw)=>{
  s.raw=raw
  try {localStorage.setItem(key(s),raw)}
  catch {notice('本机存储空间不足，草案仅保留在当前窗口。',true)}
}
function discard(s) {
  localStorage.removeItem(key(s))
  s.raw=null
}
function parse(raw) {
  try {return JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''))}
  catch {throw Error('回复不是有效的 JSON，请检查括号、引号和逗号。')}
}

export function assistant(s) {
  guard(s)
  s.anchorMode()
  s.dock.append(el('b','地图助手'),el('small','自动地理功能需要连接助手。手工绘制、测量、导出和审核已有结果可离线使用。'),
    ...tasks.map(([,name])=>el('small',name+' · 需要连接助手')),
    action('连接地理助手',()=>assistantNotice(async()=>{
      try {
        const host=await s.api.rpc('dshDetect')
        if(!host.found) {
          const choose=action('选择 DSH 程序',async()=>{
            const info=await s.api.rpc('dshChoose')
            if(info.found) connect(s,info)
          })
          modal('需要连接助手',[el('p','请先在 DeepSeek Harness 选择模型或使用隔离演练。')],[button('返回地图',s.reset),choose])
        } else connect(s,host)
      } catch(e) { $('formError').textContent=e.message }
    }),'primary'),button('返回地图',s.reset))
}

function connect(s,host) {
  guard(s)
  s.host=host;s.override=''
  if(!$('dialog').querySelector('.mapPanel')) s.render()
  s.task=s.task||'terrain'
  const f=s.map.features.find(x=>x.id===s.focus)
  s.anchor=f?.points[0]||[.62,.55]
  setup(s)
}

function setup(s) {
  guard(s)
  s.anchorMode()
  const plan=action('核对发送内容',()=>prepare(s),'primary')
  const mode=field('地理任务',s.task,v=>{s.task=v;setup(s)},tasks)
  const picker=modelPicker(s,plan,()=>setup(s))
  s.position.textContent='选址 '+s.anchor.join('，')+' · 可点图更换'
  const tip=s.host.simulated?'离线模拟助手 · 固定示例，不联网。':'DSH 文字连接 · 一轮提问可能消耗额度。'
  s.dock.append(el('b',tip),mode,picker,s.position,
    el('small','当前连接不能读图。请写出地形，或引用选中地物。图片、其他节点和历史均不发送。'))
  if(s.task==='city') s.dock.append(
    field('城市规模',s.size||'小型港城',v=>s.size=v),field('技术水平',s.tech||'木帆船时代',v=>s.tech=v))
  const text=field('地理描述',s.description||'',v=>s.description=v,null,true)
  text.lastChild.placeholder='例如，西部高地有一条河流向东海，河口两侧多浅滩。'
  s.dock.append(text)
  const f=s.map.features.find(x=>x.id===s.focus)
  if(f) s.dock.append(button('引用选中地物',()=>{
    text.lastChild.value=[text.lastChild.value,f.name+' '+f.layer+' '+JSON.stringify(f.points)+' '+(f.note||'')].join('\n').trim()
    s.description=text.lastChild.value
  }))
  if(s.task==='image') s.dock.append(el('small',s.host.simulated?
    '模拟助手可返回一张示例图片，3B 练习模型不支持出图。':'此 DSH 连接不支持出图。可改选文字生成地图或导入图片。'))
  s.dock.append(row(button('断开助手',()=>{s.host=null;s.reset()}),plan))
  s.draw()
}

async function prepare(s) {
  guard(s)
  if(!s.description?.trim()) throw Error('无法从纯图片判断地形，请填写文字依据。')
  const old=s.raw||localStorage.getItem(key(s))
  if(old&&!window.confirm('这里已有待审草案。收到新回复时替换它？')) return
  const model=selectedModel(s)
  if(s.task==='image'&&(!s.host.simulated||model.place!=='test')) throw Error('此模型不支持出图。可改用文字生成地图。')
  const text=(s.task==='city'?'规模 '+(s.size||'小型港城')+'，技术 '+(s.tech||'木帆船时代')+'。\n':'')+s.description
  const data=await request(s,'plan',{mode:s.task,x:s.anchor[0],y:s.anchor[1],modelKey:model.key,follow:!s.override,text})
  const ticket=data.ticket
  let released=false
  s.release=async()=>{
    if(released) return
    released=true
    try {await request(s,'end',{ticket})} catch {notice('未收到断开回执，请核对任务状态。')}
  }
  if(s.closed||s.api.current()!==s.world) return s.release()
  const box=el('section','','geoConfirm')
  const check=el('input')
  check.type='checkbox'
  const line=el('label','','dshCheck')
  line.append(check,el('span','已核对发送范围、额度'+(data.large?'及较大用量':'')+(data.memory?'、本机接口去向和显存余量':'')))
  box.append(el('b',data.route.label+' · '+routeText(data.route)),
    el('p','本轮 1 次提问，'+data.prompt.length+' 字符，0 张图片。结果仅供虚构创作参考，请核对空间关系与数值。'),
    el('details'))
  box.lastChild.append(el('summary','查看发送原文'),el('pre',data.prompt))
  if(data.memory) box.append(resources(data.memory))
  box.append(line)
  const start=action('确认生成草案',async()=>{
    if(!check.checked) throw Error('请核对本次范围。')
    try {
      await request(s,'start',{ticket,confirmed:true,resources:!!data.memory,large:data.large})
      if(!s.closed) monitor(s,ticket)
    } catch(e) {await s.release();throw e}
  },'primary')
  start.disabled=true
  check.onchange=()=>start.disabled=!check.checked
  modal('地理任务确认',[box],[action('返回修改',async()=>{await s.release();s.render();setup(s)}),start])
}

function monitor(s,ticket) {
  let cancel=false
  const line=el('p','等待助手返回地图草案…')
  const stop=button('取消任务',()=>{cancel=true;stop.disabled=true;line.textContent='已申请取消，等待确认…'})
  modal('地理任务',[line,el('small','取消不保证退费。SWT 不会自动重试。')],[stop])
  const owner=dialogSession()
  async function poll() {
    try {
      if(s.closed||owner!==dialogSession()) return s.release()
      const {status,answer}=await request(s,cancel?'cancel':'status',{ticket})
      if(s.closed||owner!==dialogSession()) return
      if(!['failed','unknown','cancelled','done'].includes(status.state)) return setTimeout(poll,200)
      await s.release()
      if(cancel||!answer) throw Error(status.confirmed?'已确认取消。':'没有取得有效结果，请先核对助手状态和用量。未自动重试。')
      guard(s)
      remember(s,answer)
      s.render()
      reviewDraft(s)
    } catch(e) {
      await s.release()
      if(s.closed) return
      line.textContent=e.message
      $('buttons').replaceChildren(button('返回地图',s.reset))
    }
  }
  poll()
}

function correction(s,raw,issues) {
  const input=field('修正草案',raw,()=>{},null,true)
  input.lastChild.className='geoRaw'
  const box=el('section','','geoConfirm')
  box.append(el('b','正式地图尚未改变。可直接修正，不会再次调用助手。'),
    el('small','底图 '+s.map.id+' · 修订 '+s.world.revision),el('p',issues.join('\n')),input)
  modal('核对地理草案',[box],[button('返回地图',s.reset),button('舍弃草案',()=>{discard(s);s.reset()}),
    action('重新校验',()=>{
      if(input.lastChild.value.length>60000) throw Error('草案过长，请精简。')
      remember(s,input.lastChild.value)
      s.render();reviewDraft(s)
    },'primary')])
}

function imageReview(s,d) {
  if(d.map!==s.map.id||d.revision!==s.world.revision||typeof d.png!=='string'||
    !d.png.startsWith('iVBORw0KGgo')||d.png.length>60000) throw Error('图片格式或底图版本不匹配。')
  const img=el('img','','geoImage')
  img.src='data:image/png;base64,'+d.png
  modal('候选图片底图',[img,el('p','仅作为新版底图，旧地物不自动迁移。')],[
    button('稍后处理',s.reset),button('舍弃草案',()=>{discard(s);s.reset()}),
    action('用作新底图',async()=>{
      await img.decode()
      const data=Uint8Array.from(atob(d.png),c=>c.charCodeAt(0))
      await s.importBase(new File([data],'候选海岸.png',{type:'image/png'}))
    },'primary')])
}

function editCandidate(s,d,f,selection) {
  const fields=[
    field('候选名称',f.name,()=>{}),field('候选图层',f.layer,()=>{}),
    field('候选坐标 · 每行一组 x,y',f.points.map(p=>p.join(', ')).join('\n'),()=>{},null,true),
    field('依据',f.why,()=>{},null,true),field('风险',f.risk,()=>{},null,true)]
  const back=()=>{s.render();reviewDraft(s,selection)}
  const save=action('保存候选修改',()=>{
    const copy=structuredClone(d)
    const item=copy.items.find(x=>x.id===f.id)
    const [name,layer,coords,why,risk]=fields.map(label=>label.lastChild.value.trim())
    const points=coords.split(/\n/).map(line=>line.trim().split(/[,，\s]+/).map(Number))
    Object.assign(item,{name,layer,points,why,risk})
    const issues=validateDraft(copy,s.map,s.world.revision)
    if(issues.length) throw Error(issues.join('，'))
    remember(s,JSON.stringify(copy))
    back()
  },'primary')
  modal('编辑待审地物',fields,[button('取消',back),save])
}

export function reviewDraft(s,selection=null) {
  guard(s)
  const raw=s.raw||localStorage.getItem(key(s))
  if(!raw) throw Error('这版底图尚无待审草案。')
  let d
  try {
    d=parse(raw)
    if(d?.png) return imageReview(s,d)
    const errors=validateDraft(d,s.map,s.world.revision)
    if(errors.length) return correction(s,raw,errors)
  } catch(e) {return correction(s,raw,[e.message])}
  s.mode='preview';s.anchor=null;s.side()
  for(const toolbar of document.querySelectorAll('.mapPanel > .mapRow')) toolbar.inert=true
  const chosen=selection||new Set(d.items.map(f=>f.id))
  const paint=()=>{s.overlay=d.items.filter(f=>chosen.has(f.id));s.draw()}
  paint()
  s.dock.append(el('b','候选预览 · 尚未写入'),el('small','亮黄色为待审地物。仅保留勾选项，采纳后结束本批。'))
  for(const f of d.items) {
    const check=el('input')
    check.type='checkbox';check.checked=chosen.has(f.id)
    const label=el('label','','geoChoice')
    label.append(check,el('b',f.name))
    check.onchange=()=>{check.checked?chosen.add(f.id):chosen.delete(f.id);paint()}
    const parent=d.items.find(x=>x.id===f.parent)
    s.dock.append(label,el('small',(parent?'上层 '+parent.name+' · ':'')+f.layer+' · '+f.points[0].map(n=>+n.toFixed(4)).join('，')),
      el('small','依据 · '+f.why+'\n风险 · '+f.risk),button('编辑「'+f.name+'」',()=>editCandidate(s,d,f,chosen)))
  }
  const accept=action('采纳所选',async()=>{
    guard(s)
    const owned=await s.api.commit(g=>applySelection(g,s.map.id,d.items,chosen))
    if(owned) {discard(s);dismiss();notice('已采纳 '+chosen.size+' 项，可撤销本次操作。')}
  },'primary')
  $('buttons').replaceChildren(button('稍后处理',s.reset),button('修改草案',()=>correction(s,JSON.stringify(d,null,2),[])),
    button('舍弃草案',()=>{discard(s);s.reset()}),accept)
}

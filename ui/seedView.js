// Preview-only session. Only explicit acceptance appends a version to the world.
import { $,button,el,modal,uid,notice,guardExit } from './ui.js'
import { readImage } from './images.js'
import { canvasOptions,dimensions,scopes } from './seedOptions.js'
import { names,initial,limits,patterns,targets,check,generate,sameGrid } from './worldSeed.js'
import { clamp,validFrame } from './terrain.js'
import { symbols,compass } from './mapSymbols.js'

const fresh=()=>String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000)
const stack=(css,...children)=>{const d=el('div','',css);d.append(...children);return d}
const fail=e=>{$('formError').textContent=e.message}
const sliders={sea:'海洋占比',peaks:'山地强度',rain:'湿润程度'}
function raster(pixels,W,H) {
  const c=el('canvas')
  c.width=W;c.height=H
  c.getContext('2d').putImageData(new ImageData(pixels,W,H),0,0)
  return c
}
function picture(s) {
  const frame=s.comparing?s.base:s.current
  const [W,H]=dimensions(frame?.recipe.config||initial)
  if(s.canvas.width!==W||s.canvas.height!==H){s.canvas.width=W;s.canvas.height=H}
  s.canvas.style.setProperty('--frame-ratio',String(W/H))
  const ctx=s.canvas.getContext('2d')
  ctx.fillStyle='#091b2a';ctx.fillRect(0,0,W,H)
  if(!frame) return
  ctx.drawImage(frame.image,0,0,W,H)
  if(!s.bare.checked) {
    symbols(ctx,frame.features,W,H)
    compass(ctx,W,H)
  }
  if(s.comparing) return
  function box(b,locked) {
    const x=b[0]*W,y=b[1]*H,w=(b[2]-b[0])*W,h=(b[3]-b[1])*H
    ctx.fillStyle=locked?'#eacf7526':'#57edda20'
    ctx.strokeStyle=locked?'#ffdb88':'#9fffee'
    ctx.setLineDash(locked?[]:[10,6]);ctx.lineWidth=3
    ctx.fillRect(x,y,w,h);ctx.strokeRect(x,y,w,h)
    ctx.setLineDash([])
    ctx.fillStyle=ctx.strokeStyle;ctx.fillRect(x,y,82,32)
    ctx.fillStyle='#10212a';ctx.font='bold 20px "Microsoft YaHei"'
    ctx.fillText(locked?'已锁定':'选区',x+9,y+24)
  }
  for(const b of s.locks) box(b,true)
  if(s.rect) box(s.rect,false)
}

function selectRegion(s) {
  const c=s.canvas
  const norm=e=>[clamp(e.offsetX/c.clientWidth),clamp(e.offsetY/c.clientHeight)]
  let a
  c.onpointerdown=e=>{
    if(!s.current||s.busy||s.comparing||e.button!==0) return
    c.setPointerCapture(e.pointerId);a=norm(e)
  }
  c.onpointermove=e=>{
    if(!a) return
    const b=norm(e)
    s.rect=[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])]
    picture(s)
  }
  c.onpointerup=e=>{
    if(!a) return
    c.onpointermove(e);a=null
    if(!s.rect||s.rect[2]-s.rect[0]<.04||s.rect[3]-s.rect[1]<.06) s.rect=null
    sync(s)
  }
  c.onpointercancel=()=>{a=null;s.rect=null;sync(s)}
}

function regionTools(s) {
  s.protect=button('锁住选区',()=>{
    if(s.locks.length===12) return fail(Error('已锁定 12 处，请先解锁。'))
    s.locks.push([...s.rect]);s.rect=null;sync(s)
  })
  s.clear=button('清除选区',()=>{s.rect=null;sync(s)})
  s.unlock=button('解锁上一处',()=>{s.locks.pop();sync(s)})
  s.regionText=el('span')
  return stack('seedRegion',s.regionText,s.protect,s.clear,s.unlock)
}

function settings(s) {
  const pattern=el('select')
  pattern.setAttribute('aria-label','大陆布局')
  for(const [key,title] of Object.entries(patterns)) pattern.add(new Option(title,key))
  pattern.onchange=()=>{s.config.pattern=pattern.value;queuePreview(s)}
  s.refresh=()=>{pattern.value=s.config.pattern;pattern.disabled=s.held.has('land')}
  const d=stack('seedParams',el('small','大陆布局'),pattern)
  const controls=[]
  for(const [k,[min,max]] of Object.entries(limits)) {
    if (min===max) continue
    const label=el('label'),value=el('b')
    const input=el('input')
    input.type='range';input.min=min;input.max=max
    input.setAttribute('aria-label',sliders[k])
    const show=()=>{
      input.disabled=s.held.has(({sea:'land',peaks:'ridge'})[k]||k)
      input.value=s.config[k];value.textContent=input.value+(k==='sea'?'%':'')
    }
    input.oninput=()=>{s.config[k]=Number(input.value);show();queuePreview(s)}
    label.append(el('span',sliders[k]),input,value)
    d.append(label);controls.push(show)
  }
  s.controls=()=>{s.refresh();controls.forEach(f=>f());s.seed.value=s.config.seed}
  return d
}
function layerRows(s) {
  const list=stack('seedLayers')
  s.rows={}
  for(const [key,title] of Object.entries(names)) {
    const check=el('input')
    check.type='checkbox'
    check.setAttribute('aria-label','锁定'+title)
    check.onchange=()=>{check.checked?s.held.add(key):s.held.delete(key);sync(s)}
    const label=el('label')
    label.append(check,el('span',title))
    const source=el('small')
    const roll=button('重掷',()=>rollWorld(s,key,true))
    roll.setAttribute('aria-label','重掷'+title)
    s.rows[key]={check,source,roll}
    list.append(stack('seedLayer',label,source,roll))
  }
  return list
}
function sync(s,draw=true) {
  const frame=s.current
  s.controls()
  s.drawOptions()
  const pending=frame&&(!sameGrid(s.config,frame.recipe.config)||Object.keys(initial).some(k=>s.config[k]!==frame.recipe.config[k]))
  s.undo.disabled=!s.previous||s.busy
  s.compare.disabled=!s.base||s.busy
  s.compare.textContent=s.comparing?'返回新方案':'对照初稿'
  s.save.disabled=!frame||s.busy||s.comparing||!!pending
  s.protect.disabled=s.clear.disabled=!s.rect
  s.unlock.disabled=!s.locks.length
  s.regionText.textContent=(s.rect?'已框选，只改框内':'在图上拖框可只改一处')+(s.locks.length?' · 已锁 '+s.locks.length+' 处':'')
  s.roll.textContent=s.rect?'重掷选区':'换个种子'
  s.roll.disabled=s.apply.disabled=s.held.size===Object.keys(names).length
  s.sidebar.inert=s.header.inert=s.comparing||!!s.saving
  s.region.inert=s.comparing||s.busy
  for(const [k,{check,source,roll}] of Object.entries(s.rows)) {
    check.checked=s.held.has(k);check.disabled=!frame||s.busy
    roll.disabled=!frame||s.busy||check.checked
    roll.title=check.checked?'先取消锁定':'更新 '+targets(k,[...s.held]).map(t=>names[t]).join('、')
    source.textContent=frame?.recipe.sources?.[k]||''
  }
  const cfg=frame?.recipe.config
  s.info.textContent=s.comparing?'正在对照刚打开时的版本':s.saving?'正在保存地图…':s.busy?'自动更新中 · 仍可调整':pending?'当前预览未更新，请核对参数':
    frame?scopes[cfg.scale||'classic']+' · '+dimensions(cfg).join(' × ')+' · '+frame.features.filter(f=>f.type==='point').length+' 处点位':'准备生成'
  s.info.setAttribute('role','status')
  s.canvas.setAttribute('aria-busy', s.busy || !!s.saving)
  s.wait.hidden=!s.busy
  if(draw) picture(s)
}

function compute(s,payload) {
  return new Promise((resolve,reject)=>{
    function local() {
      s.worker?.terminate();s.worker=null
      setTimeout(()=>{
        if(s.closed) return
        try {resolve(generate(payload))} catch(e) {reject(e)}
      },20)
    }
    try {
      if(!s.worker) s.worker=new Worker(new URL('./worldSeed.js',import.meta.url),{type:'module'})
      s.worker.onmessage=e=>e.data.error?reject(Error(e.data.error)):resolve(e.data)
      s.worker.onerror=e=>{e.preventDefault();local()}
      s.worker.postMessage(payload)
    } catch {local()}
  })
}

function frameSettings(s) {
  if(!s.current) return
  s.current.recipe.held=[...s.held]
  s.current.recipe.locks=structuredClone(s.locks)
}

function queuePreview(s){
  if(s.closed||s.saving)return
  clearTimeout(s.timer)
  s.ticket++
  s.busy=true
  sync(s,false)
  s.timer=setTimeout(()=>rollWorld(s,'all',false,true),155)
}

async function rollWorld(s,key,reroll,auto=false) {
  if(s.saving||s.closed||s.comparing)return
  clearTimeout(s.timer)
  const ticket=++s.ticket
  if(s.computing){s.worker?.terminate();s.worker=null}
  const refuse=msg=>{s.computing=false;s.busy=false;sync(s,false);fail(Error(msg))}
  if(!validFrame(s.config))return refuse('请检查宽高。每边 256–2048，4 的倍数，比例 1:2 到 3:1，最多 240 万像素。')
  const held=[...s.held],layers=targets(key,held)
  if(!layers.length)return refuse('请先解除要更换的图层。')
  const config={...s.config,seed:reroll?fresh():s.seed.value.trim()}
  if(!config.seed||config.seed.length>48)return refuse('种子可用数字或文字，限 1 到 48 个字符。')
  const rect=s.rect,locks=structuredClone(s.locks)
  const previous=s.current,old=previous?.recipe.config
  const reset=old&&!sameGrid(config,old)
  if(reset&&(held.length||rect||locks.length||s.original))return refuse('请先解除选区和锁定，或从空白地图开始。')
  const op={config,layers,rect,locks}
  if(auto&&old&&!reset&&old.seed===config.seed){
    const keys=[]
    if(old.pattern!==config.pattern||old.sea!==config.sea)keys.push('land')
    if(old.peaks!==config.peaks)keys.push('ridge')
    if(old.rain!==config.rain)keys.push('rain')
    if(!keys.length){s.busy=s.computing=false;sync(s);return}
    op.layers=[...new Set(keys.flatMap(k=>targets(k,held)))]
  }
  frameSettings(s)
  s.busy=s.computing=true;sync(s,false)
  $('formError').textContent=''
  try {
    const next=await compute(s,{before:reset?null:previous?.recipe,op,held,prior:reset?[]:previous?.features||[]})
    if(s.closed||ticket!==s.ticket)return
    s.current={image:next.pixels?raster(next.pixels,next.width,next.height):previous.image,features:next.features,recipe:next.recipe,
      conflicts:next.conflicts}
    s.previous=previous
    if(!s.base) s.base=s.current
    s.config={...config}
    s.message.textContent=previous ? '已自动预览 · '+op.layers.map(k=>names[k]).join('、')+'。' :
      '种子决定地形。可换种子试画，点「保存为新版」才会保留。'
    if(next.conflicts.length) s.message.textContent+=' 保留点位落在水面，请核对：'+next.conflicts.slice(0,4).join('、')
    if(previous&&rect&&!next.pixels&&JSON.stringify(previous.features)===JSON.stringify(next.features))
      s.message.textContent='选区内没有可更换的完整地物，试试扩大选区。'
  }catch(e){if(ticket===s.ticket&&!s.closed)fail(e)}
  finally{if(ticket===s.ticket&&!s.closed){s.busy=s.computing=false;sync(s)}}
}
function restore(s) {
  const prior=s.previous
  s.previous=s.current;s.current=prior
  s.config={...prior.recipe.config};s.held=new Set(prior.recipe.held);s.locks=structuredClone(prior.recipe.locks)
  s.rect=null;s.comparing=false
  s.message.textContent='已切换到上一个方案，再点一次可切回。'
  sync(s)
}

async function save(s) {
  if(s.busy||!s.current||s.comparing) return
  const {world,api}=s.parent
  if(s.closed||api.current()!==world) return fail(Error('当前世界已变化。'))
  const {recipe,image,features}=s.current
  if(s.save.disabled)return
  const km=s.km.value===''?null:s.km.valueAsNumber
  if(km!=null&&(!(km>0)||km>100000000))return fail(Error('请填写有效的正数图宽，或留空。'))
  const [W,H]=dimensions(recipe.config)
  frameSettings(s)
  s.saving=s.busy=true;sync(s,false)
  try {
    let hash=s.original?.hash,uploads=[]
    if(image!==s.original?.image) {
      const blob=await new Promise(ok=>image.toBlob(ok,'image/png'))
      if(!blob) throw Error('生成图片失败，请确认可用内存。')
      const upload=await readImage(new File([blob],'地貌.png',{type:'image/png'}))
      hash=upload.asset.hash;uploads=[upload]
    }
    if(s.closed||api.current()!==world) return
    const layers=[...new Set([...(s.original?.layers||['基础']),...features.map(f=>f.layer)])]
    const map={id:uid(),name:s.title.value.trim()||'新世界',width:W,height:H,hash,km,
      recipe:JSON.stringify(recipe),layers,features:features.map(f=>({...f,id:uid()}))}
    const owned=await api.commit(null,'map',{}, {mapAction:'save',map,uploads})
    if(owned) {
      s.close()
      await s.parent.reopen(map.id)
      notice('已另存为地图新版。原版保留，可在底图版本中切换。')
    }
  } catch(e) {fail(e)}
  finally {s.saving=s.busy=false;if(!s.closed) sync(s,false)}
}

function layout(s) {
  s.canvas=el('canvas')
  s.canvas.className='seedCanvas'
  selectRegion(s)
  s.seed=el('input');s.seed.maxLength=48;s.seed.setAttribute('aria-label','世界种子')
  s.seed.oninput=()=>{s.config.seed=s.seed.value;queuePreview(s)}
  s.apply=button('立即预览',()=>rollWorld(s,'all',false))
  s.apply.title='默认自动预览，也可按 Enter 立即更新'
  s.seed.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();s.apply.click()}}
  s.roll=button('换个种子',()=>rollWorld(s,'all',true),'primary')
  s.title=el('input')
  s.title.maxLength=100;s.title.setAttribute('aria-label','新版本名称')
  s.title.value=s.original?(s.original.name.slice(0,75)+' · 新版'):'世界地图 '+(s.parent.world.graph.maps.length+1)
  s.header=stack('seedHeader',el('b','世界种子'),s.seed,s.apply,s.roll,el('span','版本名称'),s.title)
  s.bare=el('input');s.bare.type='checkbox';s.bare.onchange=()=>picture(s)
  const label=el('label');label.append(s.bare,el('span','仅看地形'))
  s.info=el('small','','seedInfo');s.message=el('small','','seedMessage')
  s.wait=el('span','正在绘制…','seedWait')
  s.region=regionTools(s)
  s.sidebar=stack('seedSide',canvasOptions(s,()=>queuePreview(s)),settings(s),el('b','勾选锁定 · 单层重掷'),layerRows(s),
    el('small','地形改变时联动未锁定的水系。聚落与道路可在地图上另行添加。跨框线条、手改地物和已绑定点位保留。'))
  const preview=stack('seedPreview',stack('seedMeta',el('span','自动预览','liveLabel'),s.info,label),stack('seedPaper',s.canvas,s.wait),s.region,s.message)
  s.undo=button('上一步 / 切回',()=>restore(s))
  s.compare=button('对照初稿',()=>{s.comparing=!s.comparing;sync(s)})
  s.save=button('保存为新版',()=>save(s),'primary')
  const back=button('返回地图',()=>{s.close();s.parent.reset()})
  const read=()=>JSON.stringify([s.title.value,s.km.value,s.config,s.locks,[...s.held].sort(),s.rect])
  const initial=read()
  const leave=()=>!s.saving && ((initial===read() && (!s.current || s.current===s.base)) ||
    window.confirm('放弃本次地图方案和选区？点「取消」可以继续调整。已保存的地图保留。'))
  modal('生成世界地图 · 本机离线',[stack('seedPanel',s.header,stack('seedBody',preview,s.sidebar))],
    [back,s.compare,s.undo,s.save],null,guardExit(leave,[back]))
}

export function openGenerator(parent) {
  const s={parent,ticket:0,locks:[],held:new Set(),config:{...initial,width:960,height:480,scale:'planet'}}
  if(parent.map.recipe) {
    const recipe=JSON.parse(parent.map.recipe)
    check(recipe)
    s.config={...recipe.config};s.locks=structuredClone(recipe.locks);s.held=new Set(recipe.held)
    s.original={...parent.map,image:parent.image}
    s.current=s.base={recipe,image:parent.image,features:parent.map.features}
  }
  s.close=()=>{s.closed=true;clearTimeout(s.timer);s.ticket++;s.worker?.terminate();s.worker=null;parent.closeGenerator=null}
  parent.closeGenerator=s.close
  layout(s)
  sync(s)
  s.message.textContent=s.original?'已载入此版本，重掷后另存新图。':'所有方案先预览，确认保存后才会写入世界。'
  if(!s.current) rollWorld(s,'all',false)
}

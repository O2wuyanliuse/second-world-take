// Proposals remain in the editor until the user explicitly selects and accepts individual roads.
import { $,el,button,uid,notice } from './ui.js'
import { visible } from './mapBoard.js'
import { W,H,setFrame } from './terrain.js'
import { network,profile,rebuild } from './roadEngine.js'
import { parseYear } from './timeModel.js'

function metric(s,line){
  const {width,height,km}=s.map
  const total=line.points.reduce((sum,p,i,v)=>i?sum+Math.hypot(p[0]-v[i-1][0],(p[1]-v[i-1][1])*height/width):0,0)
  return km>0?'约 '+(total*km).toFixed(1)+' 公里':'图宽的 '+(total*100).toFixed(1)+'%'
}

function chart(s,host,line,h){
  host.replaceChildren(el('b',line.name),el('small',metric(s,line)))
  if(!h)return
  const samples=profile(h,line.points),c=el('canvas','','routeChart')
  c.width=540;c.height=146
  const ctx=c.getContext('2d')
  const max=samples.reduce((m,v)=>Math.max(m,v[1]),.001)
  ctx.beginPath();ctx.moveTo(0,140)
  for(const [x,y] of samples)ctx.lineTo(x/samples.at(-1)[0]*540,140-125*y/max)
  ctx.lineTo(540,140);ctx.strokeStyle='#9ce4ce';ctx.lineWidth=3;ctx.stroke()
  ctx.fillStyle='#28584d';ctx.fill()
  host.append(c,el('small','沿途相对高度 · 左起右止，未标定海拔'))
}

function getHeight(s,sequence,done){
  s.routeWorker?.terminate()
  if(!s.map.recipe){setFrame({});return done(null)}
  try{setFrame(JSON.parse(s.map.recipe).config)}
  catch{sequence.textContent='无法识别地形尺寸，请核对版本。';return}
  if(s.cache?.key===s.map.recipe)return done(s.cache.heights)
  const raw=s.map.recipe
  const complete=data=>{
    if(!sequence.isConnected||s.map.recipe!==raw)return
    if(data.error){sequence.textContent=data.error;return}
    s.cache={key:raw,heights:data.heights}
    done(data.heights)
  }
  const fallback=()=>{
    if(!sequence.isConnected)return
    try{complete({heights:rebuild(JSON.parse(raw))})}catch(e){complete({error:e.message})}
  }
  try{
    const worker=new Worker(new URL('./roadEngine.js',import.meta.url),{type:'module'})
    s.routeWorker=worker
    worker.onmessage=e=>{worker.terminate();complete(e.data)}
    worker.onerror=e=>{e.preventDefault();worker.terminate();fallback()}
    worker.postMessage(JSON.parse(raw))
  }catch{fallback()}
}

function mask(s,settings){
  const c=el('canvas')
  c.width=W;c.height=H
  const ctx=c.getContext('2d',{willReadFrequently:true})
  ctx.drawImage(s.image,0,0,W,H)
  const bytes=ctx.getImageData(0,0,W,H).data
  const result=new Float32Array(W*H)
  for(let i=0;i<result.length;i++){
    const distance=Math.hypot(...settings.color.map((v,j)=>v-bytes[i*4+j]))
    result[i]=bytes[4*i+3]&&distance>settings.tolerance.valueAsNumber ? 0.02 : -1
  }
  return result
}

function calibration(s,box,reset){
  if(!s.image){box.append(el('small','空白地图请先绘制折线，或新建种子地图。'));return null}
  const tolerance=el('input'),status=el('small','点击海面取色')
  Object.assign(tolerance,{type:'range',min:0,max:220,value:48})
  tolerance.setAttribute('aria-label','水域颜色容差')
  const settings={color:null,tolerance}
  const c=el('canvas')
  c.width=320;c.height=160
  const ctx=c.getContext('2d',{willReadFrequently:true})
  ctx.drawImage(s.image,0,0,c.width,c.height)
  function preview(){
    reset()
    const h=mask(s,settings)
    const data=ctx.createImageData(c.width,c.height)
    let sea=0
    for(let i=0;i<data.width*data.height;i++){
      const wet=h[Math.floor(i/data.width)*3*W+(i%data.width)*3]<=0
      if(wet)sea++
      data.data.set(wet?[38,94,143,255]:[122,175,128,255],i*4)
    }
    ctx.putImageData(data,0,0)
    status.textContent='蓝色禁行 '+Math.round(100*sea/(data.width*data.height))+'% · 绿色暂按陆地，核对后试算'
  }
  s.routePick=([x,y])=>{
    ctx.drawImage(s.image,0,0,c.width,c.height)
    settings.color=Array.from(ctx.getImageData(Math.min(319,Math.floor(x*320)),Math.min(159,Math.floor(y*160)),1,1).data.slice(0,3))
    preview()
  }
  tolerance.oninput=()=>{if(settings.color)preview()}
  box.append(el('small','平涂图可在左侧原图点击一种海色，再调容差。仅本次使用，不反推海拔。'),c,tolerance,status)
  return settings
}

function preview(s,box,points,h,mode){
  const {lines,failed}=network(h,points,mode)
  const header=el('small',lines.length+' 段可选，未选路段不会写入。')
  const list=el('div','','roadOptions'),detail=el('div','','roadChart')
  const controls=lines.map(line=>{
    const label=el('label','','optCheck'),check=el('input')
    check.type='checkbox'
    label.append(check,el('span',line.name+' · '+metric(s,line)))
    list.append(label)
    check.onchange=()=>{
      chart(s,detail,line,s.map.recipe?h:null)
      s.overlay=lines.filter((_,i)=>controls[i].checked)
      s.draw()
    }
    return check
  })
  box.replaceChildren(header,list,detail)
  if(failed.length)box.append(el('small','未能连接　'+failed.join('、')+'。请核对时段、海岸或改画渡线。'))
  if(!lines.length)return
  s.overlay=lines;s.draw()
  chart(s,detail,lines[0],s.map.recipe?h:null)
  const start=el('input')
  start.placeholder='通车年份（可留空）'
  start.setAttribute('aria-label','通车年份')
  const use=button('采用勾选路段',()=>{
    try{
      const selected=lines.filter((_,i)=>controls[i].checked)
      if(!selected.length)throw Error('请勾选需要的路段。')
      const year=parseYear(start.value)
      const next=selected.map(r=>{
        if(year!=null&&(r.period?.end!=null&&year>=r.period.end||r.period?.start!=null&&year<r.period.start))
          throw Error('通车年份不在端点共同生效的时段内。')
        const period=year==null?r.period:{start:year,end:r.period?.end??null}
        return {...r,id:uid(),period}
      })
      if(!s.map.layers.includes('道路'))s.map.layers.push('道路')
      s.map.features.push(...next)
      s.hidden.delete('道路')
      s.focus=next[0].id;s.reset()
      notice('已加入地图草稿，请保存地图。')
    }catch(e){$('formError').textContent=e.message}
  },'primary')
  box.append(start,use)
  requestAnimationFrame(()=>{if(use.isConnected)use.scrollIntoView({block:'nearest'})})
}

function options(s,host,h,ids){
  const stops=s.map.features.filter(f=>f.type==='point'&&visible(s,f))
  host.replaceChildren()
  const results=el('section','','roadResult'),order=el('small'),list=el('div','','roadOptions')
  const chosen=new Set()
  if(ids)for(const id of ids){
    const matches=stops.filter(f=>f.node===id)
    if(matches.length===1)chosen.add(matches[0])
  }
  if(ids&&chosen.size!==ids.length)host.append(el('small','部分点位当前不可见或存在多个版本，请手动核对。'))
  order.textContent=[...chosen].map(f=>f.name).join(' → ')
  const reset=()=>{s.overlay=[];s.draw();results.replaceChildren();$('formError').textContent=''}
  const manual=h?null:calibration(s,host,reset)
  if(!h&&!manual)return
  const mode=el('select')
  mode.add(new Option('按勾选顺序串联','order'));mode.add(new Option('优先就近连通','tree'))
  mode.setAttribute('aria-label','连接方式');mode.onchange=reset
  for(const f of stops){
    const label=el('label','','optCheck'),check=el('input')
    check.type='checkbox';check.checked=chosen.has(f);label.append(check,f.name)
    check.onchange=()=>{
      if(check.checked&&chosen.size>=12){check.checked=false;return notice('一次最多选择 12 个地点。')}
      if(check.checked)chosen.add(f)
      else chosen.delete(f)
      reset()
      order.textContent=[...chosen].map(f=>f.name).join(' → ')
    }
    list.append(label)
  }
  const run=button('预览路网',()=>{
    try{
      reset()
      if(!h&&!manual?.color)throw Error('请先在图上选择海色并核对禁行区域。')
      preview(s,results,[...chosen],h||mask(s,manual),mode.value)
    }catch(e){$('formError').textContent=e.message}
  })
  host.append(mode,el('small','选择 2–12 个点位。只试算陆路，桥梁和通行权另行核对。'),list,order,run,results)
}

export function routePanel(s,ids=null){
  if(s.edit||s.overlay.length||s.mode!=='select')throw Error('请先结束当前地图操作。')
  const host=el('section','正在读取地形…','routePanel')
  s.mode='roads'
  s.syncMode()
  s.dock.replaceChildren(button('返回地图工具',s.reset),host)
  s.dock.scrollTop=0
  getHeight(s,host,h=>options(s,host,h,ids))
}

export function showProfile(s,line){
  const host=el('section','正在读取路线…','roadChart')
  s.dock.append(host)
  getHeight(s,host,h=>chart(s,host,line,h))
}

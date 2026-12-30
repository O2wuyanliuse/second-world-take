// World extent, raster frame, and distance calibration are independent controls.
import { el } from './ui.js'
import { validFrame } from './terrain.js'

export const dimensions=c=>[c.width??960,c.height??480]
export const scopes={planet:'世界 · 全球远景',continent:'大陆 · 中尺度',region:'区域 · 近景',classic:'旧版地貌'}
const frames=[['960×480','2:1 · 960 × 480'],['1440×720','2:1 · 1440 × 720'],
  ['1920×960','2:1 · 1920 × 960'],['1280×720','16:9 · 1280 × 720'],
  ['1024×768','4:3 · 1024 × 768'],['960×960','正方形 · 960 × 960'],['768×1024','竖幅 · 768 × 1024'],['custom','自定义画幅']]

function field(box,name,kind){
  const label=el('label',name),control=el(kind)
  control.setAttribute('aria-label',name)
  label.append(control);box.append(label)
  return control
}

export function canvasOptions(s,update){
  const box=el('section','','seedFrame')
  const scope=field(box,'地貌尺度','select'),frame=field(box,'画幅与分辨率','select')
  for(const [key,title] of Object.entries(scopes))if(key!=='classic'||!s.config.scale)scope.add(new Option(title,key))
  for(const [key,title] of frames)frame.add(new Option(title,key))
  const pair=el('div','','optPair')
  box.append(pair)
  const w=field(pair,'宽度（像素）','input'),h=field(pair,'高度（像素）','input')
  for(const c of [w,h])Object.assign(c,{type:'number',min:256,max:2048,step:4})
  const km=field(box,'全图宽度（公里，可选）','input')
  km.type='number';km.placeholder='不填只显示相对距离';km.min=.001;km.step='any'
  km.value=s.original?.km??''
  s.km=km
  const tip=el('small')
  box.append(tip)
  const change=()=>{
    Object.assign(s.config,{width:w.valueAsNumber,height:h.valueAsNumber,scale:scope.value})
    if(scope.value==='classic'&&(s.config.width!==960||s.config.height!==480))s.config.scale='planet'
    update()
  }
  frame.onchange=()=>{
    pair.hidden=frame.value!=='custom'
    if(pair.hidden){[w.value,h.value]=frame.value.split('×');s.custom=false;change()}
    else{s.custom=true;w.focus()}
  }
  w.oninput=h.oninput=scope.onchange=change
  s.drawOptions=()=>{
    const [width,height]=dimensions(s.config)
    const key=width+'×'+height
    const locked=!!(s.original||s.locks.length||s.rect||s.held.size)
    for(const c of [scope,frame,w,h])c.disabled=locked
    if(document.activeElement!==w)w.value=Number.isFinite(width)?width:''
    if(document.activeElement!==h)h.value=Number.isFinite(height)?height:''
    frame.value=!s.custom&&frames.some(x=>x[0]===key)?key:'custom'
    scope.value=s.config.scale??'classic'
    pair.hidden=frame.value!=='custom'
    tip.textContent=locked?(s.original?'重掷保留原图画幅。其他画幅请从新建空图开始。':'解除选区和图层锁定后可调整画幅。'):
      !validFrame(s.config)?'宽高为 256–2048 的 4 倍数，最多 240 万像素。':
      s.config.scale==='planet'?'多纬度大陆、海盆和岛链。公里只用于测量。':'改变地貌颗粒与气候跨度，公里只用于测量。'
  }
  return box
}

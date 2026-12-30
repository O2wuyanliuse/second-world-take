// Deterministic fields in normalized world space. No canvas, IO or device-dependent randomness.
export let W=960,H=480
let N=W*H
export function validFrame(c){
  const {width=960,height=480,scale='classic'}=c||{}
  return [width,height].every(x=>Number.isInteger(x)&&x>=256&&x<=2048&&x%4===0)&&
    width*height<=2400000&&width/height>=.5&&width/height<=3&&
    ['classic','planet','continent','region'].includes(scale)
}
export function setFrame(config){
  if(!validFrame(config))throw Error('宽高需为 256–2048 内的 4 的倍数，比例 1:2 到 3:1，总计不超过 240 万像素。')
  W=config.width??960
  H=config.height??480
  N=W*H
}
export const clamp=x=>Math.max(0,Math.min(1,x))
const smooth=x=>x*x*(3-2*x)
const fade=(a,b,x)=>smooth(clamp((x-a)/(b-a)))
const mix=(a,b,t)=>a+(b-a)*t
export function random(seed) {
  let state=2166136261
  for(let i=0;i<seed.length;i++) state=Math.imul(state^seed.charCodeAt(i),16777619)
  return ()=>{
    state=(state+0x6d2b79f5)|0
    let n=Math.imul(state^state>>>15,1|state)
    n^=n+Math.imul(n^n>>>7,61|n)
    return ((n^n>>>14)>>>0)/4294967296
  }
}

export function noise(seed) {
  const rng=random(seed),gx=new Float32Array(65536),gy=new Float32Array(65536)
  for(let i=0;i<gx.length;i++) {
    const angle=rng()*Math.PI*2
    gx[i]=Math.cos(angle);gy[i]=Math.sin(angle)
  }
  return (x,y)=>{
    const i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j
    const l=i&255,r=(i+1)&255,t=(j&255)<<8,u=((j+1)&255)<<8
    const p=t+l,q=t+r,m=u+l,n=u+r
    const sx=smooth(a),sy=smooth(b)
    return 1.65*mix(mix(gx[p]*a+gy[p]*b,gx[q]*(a-1)+gy[q]*b,sx),
      mix(gx[m]*a+gy[m]*(b-1),gx[n]*(a-1)+gy[n]*(b-1),sx),sy)
  }
}
function fractal(f,x,y,octaves,decay=.53) {
  let z=0,amp=1
  for(let i=0;i<octaves;i++) {
    z+=f(x,y)*amp
    const tx=x*1.63+y*1.21+13.67
    y=y*1.63-x*1.21-7.41;x=tx
    amp*=decay
  }
  return z
}

function continents(c) {
  const rng=random(c.seed+'lobes')
  const arc=c.pattern==='isles',n=arc?16:c.pattern==='single'?1:c.pattern==='split'?2:3
  const cores=[]
  for(let i=0;i<n;i++) {
    const x=(i+.5)*2/n+(rng()-.5)*.32/n
    const y=arc?.48+Math.sin(x*5)*.17+(rng()-.5)*.37:.5+(rng()-.5)*.27
    const w=(arc?.21:1.35/(n+.6))*(.85+.28*rng()),h=(arc?.17:.43)*(.78+.35*rng())
    cores.push({x,y,xx:1/(w*w),yy:1/(h*h),tilt:rng()-.5})
  }
  return cores
}

// Irregular continental cores, satellite islands and broad ocean basins in map coordinates.
// Historical v1 recipes stay on their original field equations.
function masses(c){
  const rng=random(c.seed+'continents-v2'),ratio=W/H,unit=Math.min(1,ratio)
  const planet=c.scale==='planet',regional=c.scale==='region',arch=c.pattern==='isles'
  const count=arch?24:c.pattern==='single'?1:c.pattern==='split'?2:planet?6:3
  const core=[],out=[]
  for(let i=0;i<count;i++){
    let best=-1,x=ratio/2,y=.5
    for(let t=0;t<(count===1?0:26);t++){
      const u=ratio*(.13+rng()*.74),v=.14+rng()*.72
      const score=core.reduce((d,a)=>Math.min(d,(u-a.x)**2+(v-a.y)**2),20)
      if(score>best){best=score;x=u;y=v}
    }
    if(count===1){x+=ratio*(rng()-.5)*.12;y+=(rng()-.5)*.13}
    const radius=Math.sqrt(ratio/count)*(.32+.20*rng())*(regional?1.16:1)
    const size=radius*(arch?.74:planet?1-i/count*.45:1)
    const width=Math.min(ratio*.44,size*(.76+.44*rng()))
    const height=Math.min(.43,size*(.55+.47*rng()))
    const angle=(rng()-.5)*2.55
    const lobe=(a,b,w,h,r)=>out.push({x:a,y:b,cos:Math.cos(r),sin:Math.sin(r),xx:1/w**2,yy:1/h**2})
    core.push({x,y})
    lobe(x,y,width,height,angle)
    if(!arch)for(let j=0;j<3;j++){
      const r=angle+j*2.1+rng(),gap=j===2?1.06:.66
      lobe(x+width*gap*Math.cos(r),y+height*gap*Math.sin(r),
        Math.max(.035*unit,width*(.19+.29*rng())),height*(.25+.22*rng()),r)
    }
  }
  return out
}

function worldCoast(c){
  const f=noise(c.seed+'shelf'),cores=masses(c),ratio=W/H
  const values=new Float32Array(N),hist=new Int32Array(8192)
  const planet=c.scale==='planet',regional=c.scale==='region'
  const freq=c.pattern==='isles'?6.8:planet?4.7:regional?1.85:3.2
  const amp=Math.min(1,ratio)*(planet?.063:.085)
  for(let j=0,i=0;j<H;j++)for(let k=0;k<W;k++,i++){
    const u=k/H,v=j/H
    const x=u+amp*fractal(f,u*4+12,v*4,5,.54)
    const y=v+amp*fractal(f,u*4,v*4+32,5,.54)
    let dist=24
    for(const a of cores){
      const dx=x-a.x,dy=y-a.y
      const ax=dx*a.cos+dy*a.sin,ay=dy*a.cos-dx*a.sin
      dist=Math.min(dist,ax*ax*a.xx+ay*ay*a.yy)
    }
    const edge=Math.min(u,v,ratio-u,1-v)
    const margin=regional?0:1.9*(1-fade(0,planet?.078:.05,edge))
    const z=Math.max(-1.12,1-Math.sqrt(dist))+.52*fractal(f,x*freq+4,y*freq,8,.58)
      +.104*fractal(f,u*37,v*37,5,.59)-margin
    values[i]=z
    hist[Math.min(8191,Math.max(0,Math.floor(4096+z*1200)))]++
  }
  let cutoff=0,total=0
  while(cutoff<8191&&total<N*c.sea/100)total+=hist[cutoff++]
  for(let i=0;i<N;i++)values[i]-=(cutoff-4096)/1200
  return values
}

function coast(c) {
  if(c.scale&&c.scale!=='classic')return worldCoast(c)
  const f=noise(c.seed+'land'),centres=continents(c)
  const values=new Float32Array(N),hist=new Int32Array(4096)
  const density=c.pattern==='isles'?2.3:1
  for(let j=0,i=0;j<H;j++) for(let k=0;k<W;k++,i++) {
    const u=k/H,v=j/H
    const x=u+.092*fractal(f,3*u+8,3*v,5,.48)
    const y=v+.092*fractal(f,3*u,3*v+22,5,.48)
    let dist=30
    for(const a of centres) {
      const dx=x-a.x,dy=y-a.y+dx*a.tilt
      dist=Math.min(dist,dx*dx*a.xx+dy*dy*a.yy)
    }
    const border=Math.min(u,v,2-u,1-v)
    const bias=.90-1.33*Math.sqrt(dist)
    const z=fractal(f,x*3.3*density+43.1,y*3.3*density+3.2,9,.61)*.67+
      Math.max(-.98,bias)+fractal(f,u*32.5,v*32.5,6,.61)*.152-1.8*(1-fade(0,.103,border))
    values[i]=z
    hist[Math.min(4095,Math.max(0,Math.floor(2048+z*580)))]++
  }
  let threshold=0,total=0
  while(threshold<4095&&total<N*c.sea/100) total+=hist[threshold++]
  for(let i=0;i<N;i++) values[i]-=(threshold-2048)/580
  return values
}

function mountains(c) {
  const f=noise(c.seed+'ridge'),out=new Float32Array(N)
  for(let j=0,i=0;j<H;j++) for(let k=0;k<W;k++,i++) {
    const factor=c.scale==='planet'?1.85:c.scale==='region'?.66:1
    const u=k/H*factor,v=j/H*factor
    let x=u*4.1+.47*fractal(f,4.7*u,4.7*v,5)+14.83
    let y=v*4.1+.47*fractal(f,4.7*u-25,4.7*v+21,5)+31.08
    const belt=fade(.57,.03,Math.abs(f(x,y)))*.76+.24
    const zone=fade(-.46,.41,fractal(f,u*2.35+38,v*2.35+3.3,3)+(c.peaks-50)*.012)
    let amp=.49,h=0,weight=1
    for(let a=0;a<8;a++) {
      const ridge=1-Math.abs(f(x,y))
      const power=ridge*ridge*weight
      h+=power*amp
      weight=clamp(power*2.1)
      const tx=x*1.75-y*1.11+7.1
      y=y*1.75+x*1.11+2.5;x=tx
      amp*=.555
    }
    const detail=c.scale==='planet'?.71:1
    out[i]=((.14+zone*.89)*belt*h*(.34+c.peaks*.011)+.028*fractal(f,u*82,v*82,4,.54))*detail
  }
  return out
}

function latitude(c,y){
  if(c?.scale==='region')return .46+(y-.5)*.12
  if(c?.scale==='continent')return .38+(y-.5)*.70
  return Math.abs(y-.5)*2
}

function climate(c) {
  const f=noise(c.seed+'rain'),out=new Float32Array(N)
  for(let j=0,i=0;j<H;j++) for(let k=0;k<W;k++,i++) {
    const x=k/H,y=j/H
    const band=latitude(c,y)
    const wind=fractal(f,x*2.7+7.2,y*4.6+11.3,7,.57)
    const dry=Math.exp(-Math.pow((band-.36)/.164,2))
    out[i]=.61+wind*.49-dry*.33+(c.rain-50)*.009
  }
  return out
}

export function edgeDistance(x,y,box) {
  return Math.min(x-box[0]*W,y-box[1]*H,box[2]*W-x,box[3]*H-y)
}
export function margin(x,y,op) {
  let d=op.rect?edgeDistance(x,y,op.rect):9999
  for(const box of op.locks) {
    const dx=Math.max(0,box[0]*W-x,x-box[2]*W),dy=Math.max(0,box[1]*H-y,y-box[3]*H)
    d=Math.min(d,Math.sqrt(dx*dx+dy*dy))
  }
  return d
}

export function fields(old,op) {
  setFrame(op.config)
  const out={...old}
  let mask=null
  for(const [name,make] of [['land',coast],['ridge',mountains],['rain',climate]]) {
    if(!op.layers.includes(name)) continue
    const data=make(op.config)
    if(old[name]&&(op.rect||op.locks.length)) {
      if(!mask) {
        mask=new Float32Array(N)
        for(let i=0;i<N;i++) mask[i]=fade(8,32,margin(i%W,Math.floor(i/W),op))
      }
      for(let i=0;i<N;i++) data[i]=mix(old[name][i],data[i],mask[i])
    }
    out[name]=data
  }
  return out
}

export function surface({land,ridge}) {
  const heights=new Float32Array(N)
  for(let i=0;i<N;i++) {
    const z=land[i]
    heights[i]=z<=0?z*.08:z*.12+fade(0,.26,z)*Math.max(.005,ridge[i])
  }
  return heights
}

const sea=[[4,22,43],[8,43,73],[13,69,98],[18,99,122],[50,150,156],[121,195,186],[218,237,208]]
const dry=[[201,160,93],[219,182,113],[231,205,149]]
const grass=[[153,157,72],[123,144,69],[111,143,84]]
const forest=[[25,81,49],[36,90,56],[53,99,79]]
function landColor(h,water,t,channel) {
  const a=channel
  const d=mix(dry[0][a],dry[2][a],t)
  const g=mix(grass[0][a],grass[2][a],t)
  const trees=mix(forest[0][a],forest[2][a],t)
  return mix(mix(d,g,fade(.21,.5,water)),trees,fade(.43,.82,water))
}
function shaded(data,o,h,water,lat,slope,coastal,grain) {
  const t=clamp(lat*1.15)
  const alpine=fade(.22,.45,h+lat*.08)
  const snow=fade(.65,.84,h+lat*lat*.42+grain*.042)
  const cold=fade(.74,.95,lat+h*.33)
  const beach=fade(.038,0,coastal)
  for(let a=0;a<3;a++) {
    const base=landColor(h,water,t,a)
    const rock=mix([139,108,76][a],[169,163,154][a],fade(.32,.69,h))
    let val=mix(base,rock,alpine)
    val=mix(val,[216,202,147][a],beach*.72)
    val=mix(val,[190,204,200][a],cold*.82)
    val=mix(val,[240,247,249][a],snow)
    data[o+a]=val*slope+grain*(10+water*7)+(a===2?Math.max(0,1-slope)*34:0)
  }
}
function light(h,i) {
  const dx=(h[i+1]-h[i-1])*20+(h[i+4]-h[i-4])*3.7
  const dy=(h[i+W]-h[i-W])*20+(h[i+W*4]-h[i-W*4])*3.7
  const norm=Math.sqrt(1+dx*dx+dy*dy)
  const illumination=(.66+.49*dx+.58*dy)/norm
  const occlusion=(4*h[i]-h[i-5]-h[i+5]-h[i-5*W]-h[i+5*W])
  return Math.max(.36,Math.min(1.48,.56+.71*illumination+Math.max(-.17,Math.min(.17,occlusion*.86))))
}
export function paintTerrain({land,rain},height,config) {
  const data=new Uint8ClampedArray(N*4),f=noise('ocean-1'),grain=random('grain-1')
  for(let y=0,i=0;y<H;y++) for(let x=0;x<W;x++,i++) {
    const p=i*4,z=land[i],h=height[i]
    const g=grain()-.5
    const lat=latitude(config,y/H)
    if(z<=0) {
      const wave=fractal(f,x*.009,y*.012,4,.54)
      const depth=clamp(-z*.76)
      const q=Math.min(5.999,1.04+wave*.58+4.91*Math.exp(5.6*z)-depth*.56)
      const k=Math.max(0,Math.floor(q))
      const foam=fade(-.02,0,z)
      const polar=fade(.95,1.08,lat+wave*.10)
      const ripple=2.7*fractal(f,x*.027,y*.13+wave,3)
      for(let a=0;a<3;a++) {
        let color=mix(sea[k][a],sea[k+1][a],Math.max(0,q-k))
        color=mix(color,[151,191,215][a],polar*.72)
        data[p+a]=color+g*7+foam*22+ripple
      }
    } else {
      const slope=x<5||y<5||x>=W-5||y>=H-5?1:light(height,i)
      shaded(data,p,h,clamp(rain[i]+.13*fade(.27,0,z)+g*.064),lat,slope,z,g)
    }
    data[p+3]=255
  }
  return data
}

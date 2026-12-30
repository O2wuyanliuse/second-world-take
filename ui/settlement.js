// A low-resolution drainage and transport mesh follows the full resolution relief.
// Priority flooding gives inland depressions an outlet. Roads stay on connected land.
import { W,H,random,noise,margin } from './terrain.js'
let w=W/4,h=H/4,n=w*h
const xy=i=>[(i%w+.5)/w,(Math.floor(i/w)+.5)/h]
const snap=([x,y])=>Math.min(w-1,Math.floor(x*w))+Math.min(h-1,Math.floor(y*h))*w
const dx=[-1,0,1,-1,1,-1,0,1],dy=[-1,-1,-1,0,0,1,1,1]
let steps=dx.map((x,i)=>x+dy[i]*w)
function align(){
  if(w===W/4&&h===H/4)return
  w=W/4;h=H/4;n=w*h
  steps=dx.map((x,i)=>x+dy[i]*w)
}
const layer={rivers:'水系',towns:'聚落',roads:'道路',states:'疆界'}
function feature(group,name,points,note='') {
  return {name,layer:layer[group],generated:group,type:group==='towns'?'point':'line',
    points:points.map(p=>p.map(v=>+v.toFixed(6))),node:null,period:null,note}
}
function heap(cost) {
  const list=[]
  function push(i) {
    let k=list.length
    while(k>0) {
      const p=(k-1)>>1
      if(cost[list[p]]<=cost[i]) break
      list[k]=list[p];k=p
    }
    list[k]=i
  }
  function pop() {
    const first=list[0],last=list.pop()
    if(list.length) {
      let k=0
      while(2*k+1<list.length) {
        let c=2*k+1
        if(c+1<list.length&&cost[list[c+1]]<cost[list[c]]) c++
        if(cost[last]<=cost[list[c]]) break
        list[k]=list[c];k=c
      }
      list[k]=last
    }
    return first
  }
  return {push,pop,any:()=>list.length>0}
}

function grid(height) {
  const z=new Float32Array(n)
  for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++) {
    const i=(y*4+2)*W+x*4+2
    z[y*w+x]=height[i]
  }
  return z
}

function watershed(z,seed) {
  const rng=random(seed+'water'),filled=new Float32Array(z),down=new Int32Array(n).fill(-1)
  const q=heap(filled),flow=new Float32Array(n),order=[]
  for(let i=w;i<n-w;i++) if(z[i]>0) {
    flow[i]=.4+rng()*1.2
    for(const step of steps) if(z[i+step]<=0) {
      down[i]=i+step;q.push(i);break
    }
  }
  while(q.any()) {
    const i=q.pop()
    order.push(i)
    for(const step of steps) {
      const j=i+step
      if(z[j]<=0||down[j]!==-1) continue
      down[j]=i
      filled[j]=Math.max(filled[i]+.00001,z[j]+rng()*.006)
      q.push(j)
    }
  }
  for(let k=order.length-1;k>=0;k--) flow[down[order[k]]]+=flow[order[k]]
  return {order,down,flow}
}

function waterways(z,seed) {
  const {order,down,flow}=watershed(z,seed)
  const rng=random(seed+'springs'),taken=new Uint8Array(n),out=[]
  order.sort((a,b)=>flow[b]-flow[a])
  for(const i of order) {
    if(flow[i]<55||out.length>=96) break
    if(taken[i]) continue
    const path=[i]
    let j=i
    while(z[j]>0&&path.length<190) {
      const up=steps.map(k=>j+k).filter(k=>down[k]===j&&!taken[k])
      if(!up.length) break
      j=up.reduce((a,b)=>flow[a]>flow[b]?a:b)
      path.push(j)
    }
    if(path.length<7) continue
    path.reverse()
    j=i
    while(z[j]>0&&!taken[j]&&path.length<242) {j=down[j];path.push(j)}
    for(const k of path) taken[k]=1
    const points=[]
    for(const [idx,k] of path.entries()) {
      const p=xy(k)
      if(idx) {
        const a=xy(path[idx-1])
        points.push([(a[0]+p[0])/2+(rng()-.5)*.62/w,(a[1]+p[1])/2+(rng()-.5)*.62/h])
      }
      points.push(p)
    }
    out.push(feature('rivers','水道 '+(out.length+1),points,'沿地形汇流的候选水系，内洼地按溢流处理。'))
  }
  return out
}
const dist=(a,b)=>Math.hypot(a%w-b%w,Math.floor(a/w)-Math.floor(b/w))
function locations(grid,seed,count,rivers) {
  const rng=random(seed+'town'),towns=[],occupied=[],scores=[[],[],[]]
  if(!count) return towns
  const wet=new Uint8Array(n)
  for(const f of rivers) for(const p of f.points) wet[snap(p)]=1
  for(let i=0;i<n;i++) {
    if(grid[i]<=.003||grid[i]>.26) continue
    const port=steps.some(k=>grid[i+k]<=0)
    const water=steps.some(k=>wet[i+k])
    const score=rng()+Number(water)*.065-grid[i]*.37
    scores[port?0:water?1:2].push({i,port,water,score})
  }
  for(const pool of scores) pool.sort((a,b)=>a.score-b.score)
  const names1='白苍云青松星风灰鸣银镜岚落夜潮东雪月赤金鸥蓝榆雾海千长暮春玉霜流旧石南龙寒秋'
  const names2='泉沙梧溪苇潮杉岬桥鹿洲桐崖枫鹭湾'
  const pick=s=>s[Math.floor(rng()*s.length)]
  while(towns.length<count) {
    const pool=scores[towns.length%3]
    const candidate=pool.pop()||scores[0].pop()||scores[1].pop()||scores[2].pop()
    if(!candidate) break
    const {i,port,water}=candidate
    if(occupied.some(p=>dist(p,i)<Math.sqrt(15000/count))) continue
    occupied.push(i)
    let name
    do {name=pick(names1)+pick(names2)+(port?'港':water?'镇':'城')} while(towns.some(t=>t.name===name))
    towns.push(feature('towns',name,[xy(i)],port?'沿岸低地，适合作为港口备选。':water?'临近河流，需评估洪水风险。':'地势较缓，需核对水源。'))
  }
  return towns
}

export function route(a,b,z,rng) {
  align()
  const cost=new Float32Array(n).fill(Infinity),prev=new Int32Array(n).fill(-1)
  const total=new Float32Array(n).fill(Infinity),visited=new Uint8Array(n),q=heap(total)
  cost[a]=total[a]=0;q.push(a)
  while(q.any()) {
    const i=q.pop()
    if(visited[i]) continue
    if(i===b) break
    visited[i]=1
    for(let d=0;d<8;d++) {
      const j=i+steps[d]
      if(!(z[j]>0)||visited[j]) continue
      const v=cost[i]+(dx[d]*dy[d]?1.414:1)*(1+8*z[j]+17*Math.abs(z[j]-z[i])+rng()*.68)
      if(v>=cost[j]) continue
      cost[j]=v;prev[j]=i
      total[j]=v+dist(j,b)
      q.push(j)
    }
  }
  if(prev[b]<0) return []
  const path=[]
  for(let i=b;i>=0;i=prev[i]) path.push(xy(i))
  return path.reverse()
}

function roads(z,seed,towns) {
  const rng=random(seed+'road'),paths=[],edges=[],seen=new Set()
  for(const f of towns) {
    const a=snap(f.points[0])
    if(z[a]<=0) continue
    const near=towns.map(g=>snap(g.points[0])).filter(b=>b!==a&&z[b]>0&&dist(a,b)<110)
    near.sort((i,j)=>dist(a,i)-dist(a,j))
    for(const b of near.slice(0,2)) {
      const key=Math.min(a,b)*n+Math.max(a,b)
      if(seen.has(key)) continue
      seen.add(key);edges.push([a,b])
    }
  }
  for(const [a,b] of edges) {
    const p=route(a,b,z,rng)
    if(p.length>1&&p.length<512) paths.push(feature('roads','驿路 '+(paths.length+1),p,'优先经过陆地和缓坡，不推断通行权。'))
  }
  return paths
}

function frontiers(z,seed,count) {
  const f=noise(seed+'front'),rng=random(seed+'realm'),centers=[]
  const candidates=[]
  for(let i=0;i<n;i++) if(z[i]>0) candidates.push(i)
  if(!candidates.length||!count) return []
  for(let c=0;c<count;c++) {
    let best,d=-1
    for(let j=0;j<80;j++) {
      const p=candidates[Math.floor(rng()*candidates.length)]
      const gap=Math.min(...centers.map(k=>dist(p,k)))
      if(gap>d) {best=p;d=gap}
    }
    centers.push(best)
  }
  const owner=new Int16Array(n).fill(-1),edges=new Map()
  for(const i of candidates) {
    const x=i%w,y=Math.floor(i/w)
    const u=x+f(x/21,y/21)*8+f(x/8,y/8)*2
    const v=y+f(x/22+6,y/22)*8+f(x/8+19,y/8)*2
    let md=Infinity
    for(const [j,k] of centers.entries()) {
      const d=(u-k%w)**2+(v-Math.floor(k/w))**2
      if(d<md) {md=d;owner[i]=j}
    }
    if(owner[i-w]>=0&&owner[i-w]!==owner[i]) join(edges,i,i+1)
    if(owner[i-1]>=0&&owner[i-1]!==owner[i]) join(edges,i,i+w)
  }
  return trace(edges)
}
function join(edges,a,b) {
  for(const [p,q] of [[a,b],[b,a]]) {
    if(!edges.has(p)) edges.set(p,new Set())
    edges.get(p).add(q)
  }
}
function trace(edges) {
  const features=[]
  const ordered=[...edges.keys()].sort((a,b)=>edges.get(a).size-edges.get(b).size)
  for(let i of ordered) {
    if(!edges.get(i).size) continue
    const points=[xy(i)]
    while(edges.get(i).size&&points.length<500) {
      const j=edges.get(i).values().next().value
      edges.get(i).delete(j);edges.get(j).delete(i)
      points.push(xy(j));i=j
    }
    if(points.length>3) features.push(feature('states','分界 '+(features.length+1),points,'候选分区，不改变正式管辖。'))
  }
  return features
}

function editable(f,op) {
  if(!op.rect&&!op.locks.length) return true
  return f.points.every(([x,y])=>margin(x*W,y*H,op)>7)
}
export function populate(height,prior,op) {
  align()
  const z=grid(height),{config:c}=op,output=[...prior]
  function update(key,make) {
    if(!op.layers.includes(key)) return
    for(let i=output.length-1;i>=0;i--) {
      const f=output[i]
      if(f.generated===key&&!f.node&&editable(f,op)) output.splice(i,1)
    }
    const existing=output.filter(f=>f.generated===key)
    for(const f of make()) {
      if(!editable(f,op)) continue
      if(key==='towns'&&existing.some(t=>dist(snap(t.points[0]),snap(f.points[0]))<14)) continue
      output.push(f)
    }
  }
  const of=group=>output.filter(f=>f.generated===group)
  update('rivers',()=>waterways(z,c.seed))
  update('towns',()=>locations(z,c.seed,c.towns,of('rivers')))
  update('roads',()=>roads(z,c.seed,of('towns')))
  update('states',()=>frontiers(z,c.seed,c.states))
  return {features:output,conflicts:output.filter(f=>f.type==='point'&&height[Math.min(H-1,Math.round(f.points[0][1]*H))*W+
    Math.min(W-1,Math.round(f.points[0][0]*W))]<=0).map(f=>f.name)}
}

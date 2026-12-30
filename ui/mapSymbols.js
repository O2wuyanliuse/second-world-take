// The natural relief is raster. These marks remain independently editable vectors.
const pen={
  rivers:['#77cfdf',.84,[]],
  states:['#fae5b9',1.25,[4,3,1,3]],
  roads:['#ffc975',1.25,[4,2.8]]
}

function route(ctx,f,w,h,scale) {
  const [color,size,dashes]=pen[f.generated]
  const points=f.points
  ctx.beginPath()
  ctx.moveTo(points[0][0]*w,points[0][1]*h)
  for(let i=1;i<points.length-1;i++) {
    const a=points[i],b=points[i+1]
    ctx.quadraticCurveTo(a[0]*w,a[1]*h,(a[0]+b[0])*w/2,(a[1]+b[1])*h/2)
  }
  ctx.lineTo(points.at(-1)[0]*w,points.at(-1)[1]*h)
  ctx.setLineDash(dashes.map(k=>k*scale))
  ctx.strokeStyle=f.generated==='rivers'?'#08354d70':'#331d1e99'
  ctx.lineWidth=(size+1.5)*scale
  ctx.stroke()
  ctx.strokeStyle=color
  ctx.lineWidth=size*scale
  ctx.stroke()
}
function town(ctx,f,w,h,scale,labels) {
  const x=f.points[0][0]*w,y=f.points[0][1]*h
  ctx.font='bold '+Math.round(11.6*scale)+'px "Microsoft YaHei",sans-serif'
  const width=ctx.measureText(f.name).width
  const dx=6*scale,dy=16*scale
  const offsets=[[dx,-dx],[-dx-width,-dx],[dx,dy],[-dx-width,dy],[-width/2,-dy]]
  const point=offsets.find(([a,b])=>x+a>=0&&x+a+width<w&&y+b>dy&&y+b<h&&
    labels.every(l=>Math.abs(l.y-y-b)>dy||l.left>x+a+width+dx||l.right<x+a-dx))
  ctx.beginPath()
  ctx.arc(x,y,3.4*scale,0,Math.PI*2)
  ctx.fillStyle='#422d24';ctx.fill()
  ctx.lineWidth=1.4*scale;ctx.strokeStyle='#ffebbb';ctx.stroke()
  if(!point) return
  const tx=x+point[0],ty=y+point[1]
  labels.push({left:tx,right:tx+width,y:ty})
  ctx.lineWidth=3*scale
  ctx.strokeStyle='#102635df';ctx.fillStyle='#fff3cc'
  ctx.strokeText(f.name,tx,ty);ctx.fillText(f.name,tx,ty)
}
export function symbols(ctx,features,w,h,labels=[]) {
  const scale=Math.max(.68,Math.min(1.65,w/1120))
  ctx.save()
  ctx.lineJoin='round'
  ctx.lineCap='round'
  for(const key of ['rivers','states','roads','towns']) {
    for(const f of features) if(f.generated===key) {
      if(key==='towns') town(ctx,f,w,h,scale,labels)
      else route(ctx,f,w,h,scale)
    }
  }
  ctx.restore()
}

export function compass(ctx,w,h) {
  const k=Math.min(w/1150,1.7)
  ctx.save()
  ctx.translate(.065*w,.87*h);ctx.scale(k,k)
  ctx.lineWidth=.8
  ctx.strokeStyle='#f4d69c'
  ctx.fillStyle='#12283a99'
  ctx.beginPath();ctx.arc(0,0,23,0,2*Math.PI);ctx.fill();ctx.stroke()
  ctx.beginPath();ctx.arc(0,0,20,0,2*Math.PI);ctx.stroke()
  for(let a=0;a<8;a++) {
    const r=a%2?16:32
    for(const sign of [-1,1]) {
      ctx.fillStyle=sign>0?'#866838':'#ffe5ac'
      ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(sign*4,-5);ctx.lineTo(0,-r);ctx.closePath()
      ctx.fill();ctx.stroke()
    }
    ctx.rotate(Math.PI/4)
  }
  ctx.fillStyle='#ffedba';ctx.font='bold 12px Georgia';ctx.textAlign='center'
  ctx.fillText('N',0,-36)
  ctx.restore()
}

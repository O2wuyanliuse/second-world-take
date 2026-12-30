// Read-only projection from visible yearbook rows to the matching event identity.
// These wires do not participate in relation editing, deletion, export or inference.
let request=0
const point=(r,base,z)=>({x:(r.left+r.width/2-base.left)/z,y:(r.top+r.height/2-base.top)/z})

function draw(highlight){
  const host=document.getElementById('timeThreads')
  const shelf=document.querySelector('.timeSheet:not(.foldSheet)')
  host.replaceChildren()
  for(const n of document.querySelectorAll('.node.threadFocus'))n.classList.remove('threadFocus')
  if(!shelf||shelf.closest('[hidden]'))return
  const base=document.getElementById('plane').getBoundingClientRect()
  const rect=shelf.getBoundingClientRect(),z=rect.width/shelf.offsetWidth
  if(!z)return
  const here=point(rect,base,z)
  const visible=shelf.querySelector('.sheetBody').getBoundingClientRect()
  const nodes=new Map([...document.querySelectorAll('#nodes .node')].map(n=>[n.dataset.id,n]))
  const list=shelf.querySelectorAll('[data-event]')
  for(const row of list){
    const node=nodes.get(row.dataset.event)
    if(!node||node.classList.contains('fixed'))continue
    const r=row.getBoundingClientRect(),selected=node.classList.contains('chosen')||highlight===row.dataset.event
    if(!selected&&(r.bottom<=visible.top||r.top>=visible.bottom))continue
    const target=node.getBoundingClientRect(),to=point(target,base,z)
    const dir=here.x<=to.x?1:-1
    const x=here.x+dir*shelf.offsetWidth/2
    const y=(Math.min(visible.bottom-5,Math.max(visible.top+5,r.top+r.height/2))-base.top)/z
    const flat=Math.abs(to.x-here.x)>(shelf.offsetWidth+node.offsetWidth)/2
    const end=flat?to.x-dir*node.offsetWidth/2:to.x+dir*node.offsetWidth/2
    const turn=dir*Math.max(42,Math.abs(end-x)*.45)
    const edge=document.createElementNS('http://www.w3.org/2000/svg','path')
    edge.setAttribute('d','M'+x+' '+y+' C'+(x+turn)+' '+y+' '+(flat?end-turn:end+turn)+' '+to.y+' '+end+' '+to.y)
    edge.dataset.event=row.dataset.event
    edge.classList.toggle('hot',selected)
    if(highlight===row.dataset.event)node.classList.add('threadFocus')
    host.append(edge)
  }
}

export function queueThreads(id){
  cancelAnimationFrame(request)
  request=requestAnimationFrame(()=>draw(typeof id==='string'?id:null))
}

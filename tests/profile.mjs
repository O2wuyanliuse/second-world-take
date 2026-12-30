// Same workload for the previous build and the release candidate. Real SQLite through Loopback.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {performance} from 'node:perf_hooks'

const elapsed=start=>Math.round(performance.now()-start)
const paint=p=>p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true)))))

async function picture(p) {
  await p.click('#hero .create')
  await p.getByLabel('世界名称').fill('离线图库')
  await p.click('#buttons .primary')
  await p.getByText('跳过引导').click()
  const size=await p.evaluate(async()=>{
    const c=document.createElement('canvas')
    c.width=c.height=4096
    const ctx=c.getContext('2d')
    for(let i=0;i<4096;i++) {
      ctx.fillStyle='hsl('+i+' 65% 60%)'
      ctx.fillRect(0,i,4096,1)
    }
    const file=await new Promise(done=>c.toBlob(done))
    const dataTransfer=new DataTransfer()
    dataTransfer.items.add(new File([file],'彩带.png',{type:'image/png'}))
    window.startImage=performance.now()
    document.querySelector('#stage').dispatchEvent(new DragEvent('drop',{dataTransfer,clientX:430,clientY:260,bubbles:true}))
    return file.size
  })
  await p.waitForFunction(()=>document.querySelector('.preview img')?.naturalWidth===640)
  console.log('PNG 4096² bytes',size,'drop-to-thumb ms',await p.evaluate(()=>Math.round(performance.now()-window.startImage)))
  await p.screenshot({path:'build/profile-drop.png'})
  assert.ok(await p.locator('.node b').evaluate(title => {
    const r = title.getBoundingClientRect()
    return title.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
  }))
  await p.locator('.node b').dblclick()
  await p.waitForFunction(()=>document.querySelector('.photo img')?.naturalWidth===4096)
  await p.click('#dismiss')
  await p.click('#home')
}

function fixture() {
  const nodes=Array.from({length:1000},(_,i)=>({
    id:randomUUID(),kind:'地点',title:'海岬'+i,body:i<100?'潮汐'.repeat(2000):'航标'
  }))
  const placements=nodes.map((n,i)=>({nodeId:n.id,x:(i%40-20)*320,y:(Math.floor(i/40)-12)*158}))
  const links=nodes.slice(1).map((n,i)=>({id:randomUUID(),from:nodes[i].id,to:n.id,label:'航路'}))
  return {name:'千岛航线',nodes,placements,links}
}

async function measure(p,drag,replies) {
  let t=performance.now()
  await p.click('.open:has-text("千岛航线")')
  await p.waitForSelector('.node:nth-child(1000)',{state:'attached'})
  await paint(p)
  const open=elapsed(t)
  t=performance.now()
  await p.click('#drawer')
  await p.fill('#search','海岬999')
  await p.waitForSelector('#matches:text("1 处匹配")')
  await paint(p)
  const search=elapsed(t)
  await p.click('#closePanel')
  t=performance.now()
  const before=replies.get('moveRoot')||replies.get('change')
  await drag(p.locator('.node').nth(500),40,20)
  await p.waitForSelector('#undo:enabled')
  await paint(p)
  assert.notEqual(replies.get('moveRoot')||replies.get('change'),before)
  const move=elapsed(t)
  await p.click('#undo')
  await p.waitForSelector('#redo:enabled')
  await p.reload()
  await p.waitForSelector('.open')
  return {open,search,move}
}

export async function profile(p,calls,replies,drag) {
  p.setDefaultTimeout(24000)
  await p.screenshot({path:'build/profile-home.png'})
  await picture(p)
  const graph=fixture(),t=performance.now()
  const result=await p.evaluate(graph=>window.request({token:-812,op:'create',graph}).then(r=>r.error||'ok'),graph)
  assert.equal(result,'ok')
  console.log('SQLite create ms',elapsed(t))
  await p.reload()
  await p.waitForSelector('.open')
  for(let i=0;i<3;i++) console.log('1000+999, 100 x 4000 CJK ms',await measure(p,drag,replies))
  await p.setViewportSize({width:840,height:560})
  await p.click('.open:has-text("离线图库")')
  await p.waitForSelector('.preview img')
  await p.fill('#draft','拟写一段中文')
  await p.dispatchEvent('#draft','keydown',{key:'Enter',code:'Enter',isComposing:true})
  assert.equal(await p.inputValue('#draft'),'拟写一段中文')
  await p.screenshot({path:'build/profile-narrow.png'})
  const hidden=await p.evaluate(()=>[...document.querySelectorAll('#toolbar button,header button,#submit')].filter(b=>{
    const r=b.getBoundingClientRect()
    if (!r.width) return false
    return r.x<0||r.right>innerWidth||!b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
  }).map(b=>b.id||b.textContent))
  console.log('narrow unavailable',hidden)
  assert.deepEqual(hidden,[])
  assert.ok(!calls.some(op=>/assistant|dsh|tool|geography/i.test(op)))
  console.log('PASS T49 persistence, search, move, undo, 4096 original, composition and narrow targets')
}

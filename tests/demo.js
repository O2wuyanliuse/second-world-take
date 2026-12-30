// Loaded only by the browser harness and the isolated Smoke host.
const uid = () => crypto.randomUUID()

function demo() {
  const nodes = [
    { id:uid(), title:'北境议会', kind:'组织', x:-225, y:-100, body:'沿岸聚落的管理者。在哪一年交出管辖权？' },
    { id:uid(), title:'岚港', kind:'地点', x:180, y:-100, body:'世界历 100 年建港，最早坐落在西岸。' },
    { id:uid(), title:'港口迁址', kind:'事件', x:-25, y:125, body:'世界历 300 年，港口迁往东岸。' }
  ]
  const links = [0,2].map((i, j) => ({
    id:uid(), from:nodes[i].id, to:nodes[1].id, label:j ? '迁移地点' : '管辖'
  }))
  return {
    name:'岚港 · 示例', links,
    nodes:nodes.map(({ id, title, kind, body }) => ({ id, title, kind, body,details:kind==='事件'?{when:'世界历 300 年'}:{} })),
    placements:nodes.map(({ id, x, y }) => ({ nodeId:id, canvasId:'root', x, y }))
  }
}

async function installDemo() {
  const { createWorld } = await import(new URL('app.js',location.href).href)
  const button = document.createElement('button')
  button.id = 'demo'
  button.textContent = '探索岚港示例'
  button.onclick = () => createWorld(demo(), '创建可编辑示例')
  document.querySelector('#hero .actions').append(button)
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',installDemo,{once:true})
else installDemo()
